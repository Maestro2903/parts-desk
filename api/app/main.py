import hmac
import json
import logging
import re
import threading
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Annotated, Literal
from uuid import UUID

import segno
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Path, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, PlainTextResponse, Response
from psycopg import DataError
from psycopg.types.json import Jsonb
from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from . import billing, hsn, media, offers, orders, photos, shop, team, whatsapp
from .alerts import PushFailed
from .config import Settings, get_settings
from .db import make_pool, migrate
from .embeddings import fill_missing, make_embedder
from .extract import make_extractor
from .pay import PayError
from .samples import add_samples
from .seed import STAFF_EMAIL, seed
from .service import Desk, LimitReached, webhook_secret
from .text import VEHICLES
from .till import address_for, parcel_for

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

# It logs whole addresses, and some of those open a customer's file.
logging.getLogger("httpx").setLevel(logging.WARNING)

log = logging.getLogger("parts_desk")


class NewMessage(BaseModel):
    id: UUID
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]


def as_phone(text: str) -> str:
    """A number people can call. Ten digits are taken as Indian."""
    digits = re.sub(r"[\s().-]", "", text)
    if re.fullmatch(r"0?[6-9][0-9]{9}", digits):
        return "+91" + digits[-10:]
    if re.fullmatch(r"\+91[6-9][0-9]{9}|\+(?!91)[1-9][0-9]{7,14}", digits):
        return digits
    raise ValueError("Enter a 10-digit mobile number, or one that starts with + and the "
                     "country code.")


class Contact(BaseModel):
    phone: Annotated[str, StringConstraints(max_length=30)]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


class Code(BaseModel):
    id: UUID
    code: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[0-9]{6}$")]


class Decision(BaseModel):
    version: int


class Rejection(Decision):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class EditLine(BaseModel):
    line_id: UUID | None = None
    part_id: UUID | None
    qty: int | None = Field(ge=1, le=9999)


@dataclass
class ShopUser:
    id: str
    name: str
    login: str
    role: str

    def can(self, what: str) -> bool:
        return what in team.ROLES[self.role]


Words = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)]
PartTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=90)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
Kind = Literal["brakes", "cables", "engine", "filters", "drive", "body", "electrical", "oils",
               "tyres"]
Unit = Literal["piece", "set", "pair", "bottle", "kit"]
Price = Annotated[int, Field(ge=100, le=100_000_00)]
Cost = Annotated[int, Field(ge=0, le=100_000_00)]
Count = Annotated[int, Field(ge=0, le=99999)]
GST = Literal[0, 5, 18, 40]
Hsn = Annotated[str, StringConstraints(strip_whitespace=True,
                                         pattern=r"^([0-9]{4}|[0-9]{6}|[0-9]{8})?$")]
Month = Annotated[str, Path(pattern=r"^20[0-9][0-9]-(0[1-9]|1[0-2])$")]
Bike = Annotated[str, AfterValidator(lambda name: known_bike(name))]


def known_bike(name: str) -> str:
    if name not in VEHICLES:
        raise ValueError("Choose a bike from the list.")
    return name


class PartUpdate(BaseModel):
    """Only the fields that are sent change. The part number never does."""
    name: PartTitle = None
    brand: Words = None
    category: Kind = None
    unit: Unit = None
    price_paise: Price = None
    cost_paise: Cost | None = None
    stock_qty: Count = None
    min_stock: Count = None
    location: Short = None
    notes: Note = None
    hsn: Hsn | None = None
    gst_rate: GST | None = None
    vehicles: list[Bike] = None
    active: bool = None


class NewPart(BaseModel):
    name: Words
    category: Kind
    price_paise: Price
    stock_qty: Count
    brand: Words = "Shop"
    unit: Unit = "piece"
    cost_paise: Cost | None = None
    min_stock: Count = 3
    location: Short = ""
    notes: Note = ""
    hsn: Hsn | None = None
    gst_rate: GST | None = None
    vehicles: list[Bike] = []
    names: list[Words] = Field(default=[], max_length=20)


State = Annotated[str, AfterValidator(lambda code: known_state(code))]


def known_state(code: str) -> str:
    if code and code not in billing.STATES:
        raise ValueError("Choose a state from the list.")
    return code


Pincode = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^([1-9][0-9]{5})?$")]


class Profile(BaseModel):
    """Everything on the shop's bills, saved together."""
    name: Words
    address: Annotated[str, StringConstraints(strip_whitespace=True, max_length=250)] = ""
    state: Annotated[State, StringConstraints(min_length=2)]
    phone: Short = ""
    email: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] = ""
    tax_mode: Literal["none", "regular", "composition"]
    gstin: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True,
                                            max_length=15)] = ""
    gst_rate: GST
    hsn: Hsn
    prefix: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True,
                                             pattern=r"^[A-Za-z0-9]{1,3}$")]
    footer: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""
    upi_id: Short = ""
    place: Short = ""
    pincode: Pincode = ""
    eway_limit_paise: int = Field(default=50_000_00, ge=50_000_00, le=5_00_000_00)


class SendTo(BaseModel):
    """Everything a parcel needs. The person it goes to may not be the one who ordered."""
    name: Words
    phone: Annotated[str, StringConstraints(max_length=30), AfterValidator(lambda x: as_phone(x))]
    address: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5,
                                              max_length=200)]
    place: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=50)]
    pincode: Annotated[Pincode, StringConstraints(min_length=6)]
    state: Annotated[State, StringConstraints(min_length=2)]


class Parcel(BaseModel):
    method: Literal["post", "courier", "transport", "own"]
    carrier: Short = ""
    tracking_no: Short = ""
    tracking_url: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300,
                                                   pattern=r"^(https://\S+)?$")] = ""
    vehicle_no: Annotated[str, StringConstraints(max_length=20)] = ""
    transporter_id: Annotated[str, StringConstraints(max_length=20)] = ""
    distance_km: int | None = Field(default=None, ge=1, le=4000)
    eway_no: Annotated[str, StringConstraints(max_length=25)] = ""
    eway_by_carrier: bool = False
    # True when the parts leave the shop now. Otherwise the details are only saved.
    send: bool = False


class UseCode(BaseModel):
    ids: list[UUID] = Field(min_length=1, max_length=500)
    # What isn't sent stays as it is. None goes back to the one in Bill setup.
    hsn: Annotated[Hsn, StringConstraints(min_length=4)] | None = None
    gst_rate: GST | None = None


class BillTo(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=90)] = ""
    address: Annotated[str, StringConstraints(strip_whitespace=True, max_length=250)] = ""
    gstin: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True,
                                            max_length=15)] = ""
    state: State = ""


class Taken(BaseModel):
    """Without an amount, it is everything still owed."""
    method: Literal["cash", "upi", "card", "bank"]
    note: Short = ""
    amount_paise: int | None = Field(default=None, ge=1, le=10_000_000_000)
    due_paise: int | None = None


class GiveBack(BaseModel):
    payment_id: UUID


class StockMove(BaseModel):
    reason: Literal["delivery", "returned", "damaged", "lost", "count"]
    qty: int = Field(ge=0, le=99999)
    note: Short = ""


class Bulk(BaseModel):
    ids: list[UUID] = Field(min_length=1, max_length=500)
    price_percent: float | None = Field(default=None, ge=-90, le=500)
    min_stock: Count | None = None
    active: bool | None = None


class ImportRow(BaseModel):
    sku: Short = ""
    name: PartTitle
    category: Kind
    price_paise: Price
    stock_qty: Count
    brand: Words | None = None
    min_stock: Count | None = None
    location: Short | None = None


class Import(BaseModel):
    rows: list[ImportRow] = Field(min_length=1, max_length=2000)
    save: bool = False


class PartName(BaseModel):
    name: Words


class Extras(Decision):
    discount_paise: int = Field(ge=0, le=100_000_000)
    delivery_paise: int = Field(ge=0, le=10_000_000)


class CustomerChange(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    phone: Annotated[str, StringConstraints(max_length=30)] = ""
    note: Note = ""


class TakenLine(BaseModel):
    part_id: UUID
    qty: int = Field(ge=1, le=9999)


class TakenOrder(BaseModel):
    """A known customer by ID, or a name for a new one."""
    id: UUID
    customer_id: UUID | None = None
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] = ""
    phone: Annotated[str, StringConstraints(max_length=30)] = ""
    lines: list[TakenLine] = Field(min_length=1, max_length=50)


class OfferLine(BaseModel):
    line_id: UUID
    part_id: UUID
    qty: int = Field(ge=0, le=9999)


class Offer(Decision):
    """Lines left out are worked out from the stock."""
    lines: list[OfferLine] = Field(default=[], max_length=50)
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""

    def changes(self) -> list[dict]:
        return [{"line_id": str(x.line_id), "part_id": str(x.part_id), "qty": x.qty}
                for x in self.lines]


class OfferAnswer(BaseModel):
    answer: Literal["yes", "wait", "stop"]


PersonName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=40)]
Login = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=3,
                                         max_length=30, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]*$")]
Role = Literal["manager", "counter", "stock"]


class SignIn(BaseModel):
    login: Annotated[str, StringConstraints(max_length=60)]
    password: Annotated[str, StringConstraints(max_length=200)]


class NewPassword(BaseModel):
    old: Annotated[str, StringConstraints(max_length=200)]
    new: Annotated[str, StringConstraints(min_length=8, max_length=200)]


class Myself(BaseModel):
    name: PersonName
    login: Login


class Person(BaseModel):
    name: PersonName
    login: Login
    role: Role


class PersonChange(BaseModel):
    """Only what is sent changes. With nothing, the person gets a new password."""
    active: bool | None = None
    name: PersonName | None = None
    login: Login | None = None
    role: Role | None = None


class Edit(Decision):
    lines: list[EditLine] = Field(min_length=1, max_length=50)


def public_slip(order: dict) -> dict:
    """What the customer may see. Staff notes and exact stock counts stay out."""
    return {
        "order_no": order["order_no"], "status": order["status"],
        "created_at": order["created_at"],
        # The payment page and the bill. Only approved orders have them.
        "token": order["token"] if order["payable"] else None,
        "pay_state": order["pay_state"], "paid_paise": order["paid_paise"],
        "due_paise": order["due_paise"], "bill_no": order["bill_no"],
        "handed_over": order["handed_over_at"] is not None,
        "ready": order["ready_at"] is not None,
        "says_paid": order["says_paid"], "cancel_asked": order["news"] == "cancel_asked",
        "discount_paise": order["discount_paise"], "delivery_paise": order["delivery_paise"],
        "address": address_for(order), "parcel": parcel_for(order),
        "lines": [{
            "id": x["id"], "qty": x["qty"], "name": x["part_name"] or x["raw_text"],
            "short": bool(x["part_id"] and x["qty"] and not x["stock_ok"]),
            "settled": bool(x["part_id"] and x["qty"] and x["stock_ok"]),
            "unit_price_paise": x["unit_price_paise"], "line_total_paise": x["line_total_paise"],
        } for x in order["lines"]]}


def create_app(settings: Settings | None = None, extract=None) -> FastAPI:
    settings = settings or get_settings()
    sessions_by_ip: dict[str, deque] = defaultdict(deque)
    wrong_by_ip: dict[str, deque] = defaultdict(deque)
    wrong_by_login: dict[str, deque] = defaultdict(deque)
    counting = threading.Lock()

    def visitor_ip(request: Request) -> str:
        # The visitor's address is only trusted when the request came through our own site.
        ip = request.client.host if request.client else "unknown"
        return request.headers.get("x-visitor-ip", ip) if settings.proxy_secret else ip

    def recent(seen: dict[str, deque], ip: str, seconds: int) -> deque:
        times, now = seen[ip], time.monotonic()
        while times and times[0] < now - seconds:
            times.popleft()
        return times

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        pool = make_pool(settings.database_url)
        pool.open()
        applied = migrate(pool)
        embed = make_embedder(settings)
        with pool.connection() as conn:
            added = seed(conn)
            if settings.sample_history:
                add_samples(conn)
            media.forget_old(conn)
        if embed:
            try:
                with pool.connection() as conn:
                    fill_missing(conn, embed)
            except Exception:
                log.exception("could not fill embeddings; name search still works")
        app.state.desk = Desk(pool, settings, extract or make_extractor(settings), embed)
        retried = app.state.desk.retry_unfinished()
        app.state.desk.deliver()
        watch = app.state.desk.watch
        threading.Thread(target=watch.run, daemon=True).start()
        log.info("ready: migrations=%s parts_added=%s retried=%s", applied, added, retried)
        yield
        watch.stop.set()
        pool.close()

    app = FastAPI(title="Parts Desk", lifespan=lifespan, docs_url=None, redoc_url=None,
                  openapi_url=None)

    @app.middleware("http")
    async def only_from_worker(request: Request, call_next):
        if settings.proxy_secret and request.url.path != "/healthz":
            sent = request.headers.get("x-proxy-secret", "")
            if not hmac.compare_digest(sent.encode(), settings.proxy_secret.encode()):
                return JSONResponse({"detail": "Not found"}, 404)
        return await call_next(request)

    @app.exception_handler(RequestValidationError)
    async def not_valid(_, error: RequestValidationError):
        # What was sent is left out, since some of it can't be written back.
        problems = [{"loc": [str(x) for x in e["loc"]], "msg": e["msg"], "type": e["type"]}
                    for e in error.errors()]
        return JSONResponse({"detail": problems}, 422)

    @app.exception_handler(DataError)
    @app.exception_handler(UnicodeEncodeError)
    async def not_text(_, error: Exception):
        return JSONResponse({"detail": "That has a character that can't be saved."}, 422)

    @app.exception_handler(LimitReached)
    async def too_many(_, error: LimitReached):
        return JSONResponse({"detail": str(error)}, 429)

    @app.exception_handler(orders.OrderError)
    async def cannot(_, error: orders.OrderError):
        return JSONResponse({"detail": str(error), "code": error.code}, 409)

    @app.exception_handler(PayError)
    async def no_payment(_, error: PayError):
        return JSONResponse({"detail": str(error)}, 503)

    @app.exception_handler(shop.PartError)
    async def bad_part(_, error: shop.PartError):
        return JSONResponse({"detail": str(error)}, 409)

    def desk(request: Request) -> Desk:
        return request.app.state.desk

    def session_customer(d: Annotated[Desk, Depends(desk)],
                         x_chat_session: Annotated[str, Header(max_length=100)] = "") -> dict:
        row = d.login.who(x_chat_session)
        if not row:
            raise HTTPException(401, "You've been signed out. Sign in again.")
        return row

    def not_guessing(request: Request, login: str = "") -> None:
        """Few tries from one place, and not many more for one login ID from everywhere."""
        few, ip, now = settings.wrong_passwords_per_ip, visitor_ip(request), time.monotonic()
        with counting:
            if (len(recent(wrong_by_ip, ip, 900)) >= few
                    or login and len(recent(wrong_by_login, login, 900)) >= few * 3):
                raise LimitReached("Too many wrong passwords. Try again in 15 minutes.")
            # Counted as wrong until it turns out right, so tries sent at once don't get past.
            wrong_by_ip[ip].append(now)
            if login:
                wrong_by_login[login].append(now)

    def was_right(request: Request, login: str = "") -> None:
        with counting:
            for seen, key in ((wrong_by_ip, visitor_ip(request)), (wrong_by_login, login)):
                if seen[key]:
                    seen[key].pop()
                if not seen[key]:
                    del seen[key]

    def key_of(authorization: str) -> str:
        return authorization.removeprefix("Bearer ")

    def shop_user(request: Request, d: Annotated[Desk, Depends(desk)],
                  authorization: Annotated[str, Header()] = "") -> ShopUser:
        if not authorization:
            raise HTTPException(401, "Sign in to open the shop.")
        key = key_of(authorization)
        with d.pool.connection() as conn:
            if key.startswith("s_"):
                # Too long to guess, so an ended session isn't counted as a wrong password.
                person = team.who(conn, key)
                if not person:
                    raise HTTPException(401, "You've been signed out. Sign in again.")
                return ShopUser(**person)
            # Scripts use the owner's key as it is.
            not_guessing(request)
            if not settings.staff_api_token or not hmac.compare_digest(
                    key.encode(), settings.staff_api_token.encode()):
                raise HTTPException(401, "That password isn't right.")
            was_right(request)
            row = conn.execute("SELECT id::text, name, login, role FROM staff WHERE email = %s "
                               "AND active", (STAFF_EMAIL,)).fetchone()
        if not row:
            raise HTTPException(403, "This staff account is turned off.")
        return ShopUser(**row)

    def may(what: str):
        def check(user: Annotated[ShopUser, Depends(shop_user)]) -> ShopUser:
            if not user.can(what):
                raise HTTPException(403, "Only the owner can do this." if what == "setup"
                                    else "Your role doesn't allow this. Ask a manager.")
            return user
        return Annotated[ShopUser, Depends(check)]

    def existing(order_id: UUID, d: Annotated[Desk, Depends(desk)],
                 _: Annotated[ShopUser, Depends(shop_user)]) -> UUID:
        with d.pool.connection() as conn:
            if not conn.execute("SELECT 1 FROM orders WHERE id = %s", (order_id,)).fetchone():
                raise HTTPException(404, "Order not found.")
        return order_id

    DeskDep = Annotated[Desk, Depends(desk)]
    Customer = Annotated[dict, Depends(session_customer)]
    Staff = Annotated[ShopUser, Depends(shop_user)]
    Sell, Pack, TakeMoney, Refund, Stock, Parts, Reports, Owner = (
        may(x) for x in ("sell", "pack", "take_money", "refund", "stock", "parts", "reports",
                         "setup"))
    OrderId = Annotated[UUID, Depends(existing)]

    @app.get("/healthz")
    def health():
        # Pinged every 10 minutes. It must not touch the database, which needs to sleep.
        return {"ok": True}

    @app.get("/api/ready")
    def ready(d: DeskDep):
        with d.pool.connection() as conn:
            conn.execute("SELECT 1")
        return {"ok": True, "voice": d.hear is not None, "photos": d.look is not None}

    @app.post("/api/chat/code", status_code=201)
    def send_code(body: Contact, request: Request, d: DeskDep):
        phone = phone_in(body.phone)
        with counting:
            for ip in [ip for ip in sessions_by_ip if not recent(sessions_by_ip, ip, 3600)]:
                del sessions_by_ip[ip]
            asked = recent(sessions_by_ip, visitor_ip(request), 3600)
            if len(asked) >= settings.sessions_per_hour_per_ip:
                raise LimitReached("Too many codes from this connection. Try again in an hour.")
            asked.append(time.monotonic())
        return d.login.send(phone, body.name)

    @app.post("/api/chat/session", status_code=201)
    def start_session(body: Code, d: DeskDep):
        return {"session": d.login.check(body.id, body.code)}

    @app.delete("/api/chat/session")
    def end_session(d: DeskDep, x_chat_session: Annotated[str, Header(max_length=100)] = ""):
        d.login.end(x_chat_session)
        return {"ok": True}

    def conversation(d: Desk, customer: dict, after: int) -> dict:
        with d.pool.connection() as conn:
            rows = conn.execute("""
                SELECT m.seq, m.external_id, m.direction, m.kind, m.body, m.options, m.status,
                       m.created_at, m.order_id::text, m.staff_id IS NOT NULL AS staff,
                       EXISTS (SELECT 1 FROM message_media f WHERE f.message_id = m.id) AS media
                FROM messages m WHERE m.customer_id = %(c)s AND m.seq > %(a)s
                -- The first look starts with the newest, and later ones go on from there.
                ORDER BY CASE WHEN %(a)s = 0 THEN -m.seq ELSE m.seq END LIMIT 200""",
                {"c": customer["id"], "a": after}).fetchall()
            rows.sort(key=lambda m: m["seq"])
            # The newest ten, and any older one that is still open.
            recent = conn.execute("""
                SELECT id::text, n FROM (
                    SELECT id, order_no, status, handed_over_at, count(*) OVER () AS n,
                           row_number() OVER (ORDER BY order_no DESC) AS place
                    FROM orders WHERE customer_id = %s) o
                WHERE place <= 10 OR (place <= 40 AND handed_over_at IS NULL AND status IN
                                      ('collecting', 'awaiting_approval', 'confirmed'))
                ORDER BY order_no DESC""", (customer["id"],)).fetchall()
            slips = {o["id"]: public_slip(orders.get_order(conn, o["id"])) for o in recent}
        return {"messages": rows, "orders": slips, "slip": next(iter(slips.values()), None),
                "order_count": recent[0]["n"] if recent else 0,
                "phone": customer["phone"], "name": customer["name"]}

    @app.get("/api/chat/messages")
    def read_messages(d: DeskDep, customer: Customer, after: int = 0):
        return conversation(d, customer, after)

    @app.post("/api/chat/messages")
    def send_message(message: NewMessage, d: DeskDep, customer: Customer, after: int = 0):
        return answered(d, customer, after, str(message.id), message.text)

    def phone_in(text: str) -> str:
        try:
            return as_phone(text)
        except ValueError as error:
            raise HTTPException(409, str(error)) from error

    @app.post("/api/chat/orders/{order_no}/cancel")
    def cancel_own(order_no: int, d: DeskDep, customer: Customer, after: int = 0):
        d.withdraw(customer, order_no)
        return conversation(d, customer, after)

    @app.post("/api/chat/media/{message_id}")
    async def send_media(message_id: UUID, request: Request, d: DeskDep, customer: Customer,
                         after: int = 0):
        """A voice note or photo, as the whole request body."""
        kind = "image" if request.headers.get("content-type", "").startswith("image/") else "voice"
        data = b""
        async for piece in request.stream():
            data += piece
            if len(data) > media.MAX_BYTES:
                raise HTTPException(413, "That file is over 4 MB. Send a shorter or smaller one.")

        def work() -> dict:
            return answered(d, customer, after, str(message_id),
                            "Photo" if kind == "image" else "Voice note", kind,
                            d.checked(kind, data))
        return await run_in_threadpool(work)

    def media_file(d: Desk, seq: int, customer_id=None) -> Response:
        with d.pool.connection() as conn:
            row = conn.execute("""
                SELECT f.data, f.mime FROM message_media f JOIN messages m ON m.id = f.message_id
                WHERE m.seq = %s AND (%s::uuid IS NULL OR m.customer_id = %s)""",
                (seq, customer_id, customer_id)).fetchone()
        if not row:
            raise HTTPException(404, "That recording or photo has been deleted.")
        return Response(bytes(row["data"]), media_type=row["mime"])

    @app.get("/api/chat/media/{seq}")
    def own_media(seq: int, d: DeskDep, customer: Customer):
        return media_file(d, seq, customer["id"])

    @app.get("/api/staff/media/{seq}")
    def customer_media(seq: int, d: DeskDep, user: Staff):
        return media_file(d, seq)

    def answered(d: Desk, customer: dict, after: int, *message) -> dict:
        try:
            d.receive(customer, *message)
        except ValueError as error:
            raise HTTPException(409, str(error)) from error
        except LimitReached:
            raise
        except Exception as error:
            raise HTTPException(503, "Your message is saved but not answered yet. "
                                     "Try again.") from error
        return conversation(d, customer, after)

    @app.get("/api/whatsapp")
    def confirm_webhook(mode: Annotated[str, Query(alias="hub.mode")] = "",
                        token: Annotated[str, Query(alias="hub.verify_token")] = "",
                        challenge: Annotated[str, Query(alias="hub.challenge")] = ""):
        """Meta calls this once, when the address is saved in its dashboard."""
        ours = settings.whatsapp_verify_token
        if mode != "subscribe" or not ours or not hmac.compare_digest(token.encode(),
                                                                      ours.encode()):
            raise HTTPException(403, "The verify token doesn't match.")
        return PlainTextResponse(challenge)

    @app.post("/api/whatsapp")
    async def whatsapp_event(request: Request, d: DeskDep, later: BackgroundTasks,
                             x_hub_signature_256: Annotated[str, Header()] = ""):
        body = await request.body()
        if not whatsapp.signed_by_meta(body, x_hub_signature_256, settings.whatsapp_app_secret):
            raise HTTPException(401, "Not signed by Meta.")

        return await take_in(body, settings.whatsapp_phone_number_id, d, later)

    @app.post("/api/whatsapp/sandbox/{word}")
    async def sandbox_event(word: str, request: Request, d: DeskDep, later: BackgroundTasks):
        if not d.whatsapp.sandbox or not hmac.compare_digest(word.encode(),
                                                             d.whatsapp.sandbox_word().encode()):
            raise HTTPException(404, "Not found")
        return await take_in(await request.body(), None, d, later)

    async def take_in(body: bytes, number: str | None, d: Desk, later: BackgroundTasks) -> dict:
        def store() -> tuple[list[UUID], str]:
            messages, undelivered = whatsapp.read(json.loads(body), number)
            for lost in undelivered:
                d.not_delivered(lost.provider_id, lost.reason)
            saved = [d.save(d.customer("whatsapp", m.sender, m.name), m.id, m.text, m.kind,
                            m.media_id) for m in messages]
            return saved, messages[-1].id if messages else ""
        # Any error here makes WhatsApp send the event again, and saving twice is harmless.
        saved, newest = await run_in_threadpool(store)
        if saved:
            later.add_task(d.whatsapp.seen, newest)
            later.add_task(d.answer, saved)
        return {"ok": True}

    # Paying and bills. The long random token in the address is what lets a customer in.

    def payable(token: str, d: Desk) -> dict:
        found = d.till.page(token) if re.fullmatch(r"[0-9a-f]{32}", token) else None
        if not found:
            raise HTTPException(404, "There is no bill at this address.")
        return found

    def pay_page(token: str, d: Desk) -> dict:
        found = payable(token, d)
        svg = segno.make(found["upi"], error="m") if found["upi"] else None
        return {**{k: v for k, v in found.items() if k != "id"},
                "upi_qr": svg.svg_inline(scale=5, border=2, omitsize=True) if svg else None}

    @app.get("/api/bill/{token}")
    def read_bill(token: str, d: DeskDep):
        return pay_page(token, d)

    @app.post("/api/bill/{token}/pay")
    def start_payment(token: str, d: DeskDep):
        return {"url": d.till.start(payable(token, d)["id"])}

    @app.post("/api/bill/{token}/check")
    def check_payment(token: str, d: DeskDep, later: BackgroundTasks):
        d.till.check(payable(token, d)["id"])
        later.add_task(d.answer, [])
        return pay_page(token, d)

    @app.post("/api/bill/{token}/said-paid")
    def said_paid(token: str, d: DeskDep):
        d.till.says_paid(payable(token, d)["id"])
        return pay_page(token, d)

    @app.put("/api/bill/{token}/send-to")
    def send_to(token: str, body: SendTo, d: DeskDep):
        found = payable(token, d)
        if not found["address"]:
            raise HTTPException(409, "This order is collected at the shop.")
        d.dispatch.save_address(found["id"], body.model_dump(), "customer")
        return pay_page(token, d)

    def as_file(found: tuple[bytes, str] | None) -> Response:
        if not found:
            raise HTTPException(404, "There is no bill yet.")
        return Response(found[0], media_type="application/pdf",
                        headers={"Content-Disposition": f'inline; filename="{found[1]}"'})

    @app.get("/api/bill/{token}/{kind}.pdf")
    def bill_file(token: str, kind: Literal["bill", "credit"], d: DeskDep):
        return as_file(d.till.paper(payable(token, d)["id"], kind))

    @app.get("/api/logo/{version}")
    def shop_logo(version: str, d: DeskDep):
        with d.pool.connection() as conn:
            data = billing.logo(conn, version)
        if not data:
            raise HTTPException(404, "Not found")
        return Response(data, media_type="image/png",
                        headers={"Cache-Control": "public, max-age=31536000, immutable"})

    @app.post("/api/razorpay")
    async def razorpay_event(request: Request, d: DeskDep, later: BackgroundTasks,
                             x_razorpay_signature: Annotated[str, Header()] = ""):
        body = await request.body()
        if not d.till.razorpay.genuine(body, x_razorpay_signature):
            raise HTTPException(401, "That signature isn't right.")
        event = d.till.razorpay.read(body)
        if event:
            # An error here makes Razorpay send the event again.
            await run_in_threadpool(d.till.heard, event)
            later.add_task(d.answer, [])
        return {"ok": True}

    def setup(d: Desk, saved: dict) -> dict:
        return {"profile": saved, "sample": billing.sample(saved), "states": billing.STATES,
                "razorpay": {"ready": d.till.razorpay.ready, "test": d.till.razorpay.test,
                             "webhook": f"{settings.chat_url}/api/razorpay",
                             "secret": webhook_secret(settings)}}

    @app.get("/api/staff/billing")
    def bill_setup(d: DeskDep, user: Owner):
        with d.pool.connection() as conn:
            return setup(d, billing.profile(conn))

    @app.put("/api/staff/billing")
    def save_setup(body: Profile, d: DeskDep, user: Owner):
        with d.pool.connection() as conn:
            return setup(d, billing.save_profile(conn, body.model_dump()))

    @app.put("/api/staff/billing/logo")
    async def put_logo(request: Request, d: DeskDep, user: Owner):
        data = await request.body()
        if len(data) > photos.MAX_BYTES:
            raise HTTPException(413, "That file is over 4 MB. Choose a smaller one.")

        def store():
            with d.pool.connection() as conn:
                return setup(d, billing.save_logo(conn, data))
        return await run_in_threadpool(store)

    @app.delete("/api/staff/billing/logo")
    def drop_logo(d: DeskDep, user: Owner):
        with d.pool.connection() as conn:
            return setup(d, billing.save_logo(conn, None))

    @app.get("/api/staff/bills/{month}.csv")
    def bill_list(month: Month, d: DeskDep,
                  user: Reports):
        with d.pool.connection() as conn:
            text = billing.register(conn, month)
        name = f'attachment; filename="bills-{month}.csv"'
        return Response(text, media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": name})

    @app.get("/api/staff/bills/{month}/hsn.csv")
    def hsn_list(month: Month, d: DeskDep,
                 user: Reports):
        with d.pool.connection() as conn:
            text = billing.hsn_summary(conn, month)
        name = f'attachment; filename="hsn-{month}.csv"'
        return Response(text, media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": name})

    @app.get("/api/staff/hsn")
    def find_hsn(user: Parts, q: Annotated[str, Query(max_length=60)] = ""):
        return {"codes": hsn.search(q)}

    @app.get("/api/staff/hsn/check")
    def check_hsn(d: DeskDep, user: Parts):
        with d.pool.connection() as conn:
            profile = billing.profile(conn)
            parts = conn.execute("""
                SELECT id::text, name, sku, hsn, gst_rate FROM parts WHERE active
                ORDER BY name""").fetchall()
        return {"parts": hsn.check(parts, profile), "usual": hsn.about(profile["hsn"]),
                "tax_mode": profile["tax_mode"]}

    @app.post("/api/staff/hsn")
    def use_hsn(body: UseCode, d: DeskDep, user: Parts):
        """Set the code or the GST rate of several parts. `before` is what undoes it."""
        changes = body.model_dump(exclude_unset=True, exclude={"ids"})
        if not changes:
            raise HTTPException(422, "Send a code or a rate.")
        before = {}
        with d.pool.connection() as conn:
            for part_id in sorted(set(body.ids)):
                old = conn.execute("SELECT hsn, gst_rate FROM parts WHERE id = %s "
                                   "FOR NO KEY UPDATE",
                                   (part_id,)).fetchone()
                found(old)
                was = tuple(old[k] for k in changes)
                before.setdefault(was, []).append(str(part_id))
                shop.update_part(conn, part_id, user.id, changes)
        return {"changed": len(set(body.ids)), "before": [
            {"ids": ids, **dict(zip(changes, was, strict=True))} for was, ids in before.items()]}

    @app.get("/api/staff/bills")
    def bills(d: DeskDep, user: TakeMoney, search: Annotated[str, Query(max_length=60)] = "",
              kind: Literal["all", "bill", "credit"] = "all",
              month: Annotated[str, Query(pattern=r"^(20[0-9][0-9]-(0[1-9]|1[0-2]))?$")] = "",
              page: Annotated[int, Query(ge=1, le=10000)] = 1,
              size: Annotated[int, Query(ge=1, le=100)] = 25):
        with d.pool.connection() as conn:
            return billing.saved(conn, shop.like(search), kind, month, page, size)

    @app.get("/api/staff/payments")
    def ledger(d: DeskDep, user: TakeMoney,
               show: Literal["unpaid", "paid", "returns"] = "unpaid",
               search: Annotated[str, Query(max_length=60)] = "",
               page: Annotated[int, Query(ge=1, le=10000)] = 1,
               size: Annotated[int, Query(ge=1, le=100)] = 25):
        return d.till.ledger(show, search, page, size)

    @app.get("/api/staff/alerts")
    def alerts(d: DeskDep, user: Staff):
        d.watch.check()
        state = d.watch.state()
        # Anyone with the topic can read the phone alerts.
        return state if user.can("reports") else {**state, "topic": None}

    @app.post("/api/staff/alerts/phone")
    def phone_alerts(d: DeskDep, user: Reports):
        return {"topic": d.watch.start_pushing()}

    @app.post("/api/staff/alerts/test")
    def test_alert(d: DeskDep, user: Reports):
        with d.pool.connection() as conn:
            topic = d.watch.topic(conn)
        if not topic:
            raise HTTPException(409, "Set up phone alerts first.")
        try:
            d.watch.push(topic, "Parts Desk alerts are working", "This is a test.", "/shop/alerts")
        except PushFailed as error:
            raise HTTPException(503, f"The test wasn't sent: {error}.") from error
        return {"ok": True}

    @app.get("/api/staff/whatsapp")
    def whatsapp_state(d: DeskDep, user: Reports):
        state = {"missing": d.whatsapp.missing, "sandbox": d.whatsapp.sandbox,
                 "number": None, "name": None, "problem": None}
        if d.whatsapp.ready:
            try:
                state |= d.whatsapp.number()
            except whatsapp.SendFailed as error:
                state["problem"] = error.reason
        with d.pool.connection() as conn:
            state |= conn.execute("""
                SELECT max(created_at) FILTER (WHERE direction = 'in') AS last_message,
                       count(*) FILTER (WHERE direction = 'out' AND status <> 'queued') AS replies,
                       count(*) FILTER (WHERE direction = 'out' AND status = 'failed'
                                        AND created_at > now() - interval '7 days') AS failed
                FROM messages WHERE channel = 'whatsapp'""").fetchone()
        return state

    @app.get("/api/parts")
    def every_part(d: DeskDep):
        with d.pool.connection() as conn:
            return {"parts": shop.list_parts(conn, staff=False)}

    @app.get("/api/parts/{part_id}/photo")
    def photo(part_id: UUID, d: DeskDep, small: bool = False):
        with d.pool.connection() as conn:
            data = photos.read(conn, part_id, small)
        if not data:
            raise HTTPException(404, "This part has no photo.")
        # The address holds a hash of the photo, so a browser can keep it for good.
        return Response(data, media_type="image/webp",
                        headers={"Cache-Control": "public, max-age=31536000, immutable"})

    @app.get("/api/staff/summary")
    def summary(d: DeskDep, user: Reports,
                days: Annotated[int, Query(ge=1, le=90)] = 14):
        with d.pool.connection() as conn:
            totals = shop.summary(conn, days)
            totals["model"] = shop.model_use(conn, days)
        return totals

    @app.get("/api/staff/parts")
    def staff_parts(d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            found = shop.list_parts(conn, staff=True)
        return {"parts": found if user.can("parts") else [shop.no_cost(p) for p in found]}

    def found(part: dict | None) -> dict:
        if not part:
            raise HTTPException(404, "Part not found.")
        return part

    @app.get("/api/staff/parts/{part_id}")
    def one_part(part_id: UUID, d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            detail = found(shop.part_detail(conn, part_id))
        if user.can("parts"):
            return detail
        return {**detail, "part": shop.no_cost(detail["part"]),
                "changes": [c for c in detail["changes"] if c["field"] != "cost_paise"]}

    @app.patch("/api/staff/parts/{part_id}")
    def update_part(part_id: UUID, body: PartUpdate, d: DeskDep, user: Stock):
        if body.model_fields_set - {"stock_qty", "min_stock", "location"} and not user.can("parts"):
            raise HTTPException(403, "Your role can change stock, but not parts or prices.")
        with d.pool.connection() as conn:
            part = found(shop.update_part(conn, part_id, user.id,
                                          body.model_dump(exclude_unset=True)))
        return part if user.can("parts") else shop.no_cost(part)

    @app.post("/api/staff/parts/{part_id}/stock")
    def move_stock(part_id: UUID, body: StockMove, d: DeskDep, user: Stock):
        with d.pool.connection() as conn:
            part = found(shop.move_stock(conn, part_id, user.id, body.reason, body.qty, body.note))
        return part if user.can("parts") else shop.no_cost(part)

    @app.post("/api/staff/parts", status_code=201)
    def add_part(body: NewPart, d: DeskDep, user: Parts):
        with d.pool.connection() as conn:
            return shop.add_part(conn, user.id, **body.model_dump())

    @app.post("/api/staff/parts/bulk")
    def bulk(body: Bulk, d: DeskDep, user: Parts):
        with d.pool.connection() as conn:
            return {"changed": shop.bulk(conn, user.id, **body.model_dump())}

    @app.post("/api/staff/parts/import")
    def import_parts(body: Import, d: DeskDep, user: Parts):
        with d.pool.connection() as conn:
            rows = [row.model_dump() for row in body.rows]
            return {"rows": shop.import_parts(conn, user.id, rows, body.save)}

    @app.put("/api/staff/parts/{part_id}/photo")
    async def set_photo(part_id: UUID, request: Request, d: DeskDep, user: Parts):
        data = bytearray()
        async for chunk in request.stream():
            data += chunk
            if len(data) > photos.MAX_BYTES:
                raise HTTPException(413, "That photo is over 4 MB. Use a smaller one.")

        def store():
            photo, thumb = photos.clean(bytes(data))
            with d.pool.connection() as conn:
                found(shop.get_part(conn, part_id))
                photos.save(conn, part_id, user.id, photo, thumb)
                return shop.get_part(conn, part_id)
        return await run_in_threadpool(store)

    @app.delete("/api/staff/parts/{part_id}/photo")
    def remove_photo(part_id: UUID, d: DeskDep, user: Parts):
        with d.pool.connection() as conn:
            photos.remove(conn, found(shop.get_part(conn, part_id))["id"], user.id)
            return shop.get_part(conn, part_id)

    @app.get("/api/staff/customers")
    def customers(d: DeskDep, user: Sell, search: Annotated[str, Query(max_length=60)] = "",
                  page: Annotated[int, Query(ge=1, le=10000)] = 1,
                  size: Annotated[int, Query(ge=1, le=100)] = 25, owes: bool = False):
        with d.pool.connection() as conn:
            return shop.customers(conn, search, page, size, owes)

    @app.patch("/api/staff/customers/{customer_id}")
    def change_customer(customer_id: UUID, body: CustomerChange, d: DeskDep, user: Sell):
        with d.pool.connection() as conn:
            old = conn.execute("SELECT channel, phone FROM customers WHERE id = %s",
                               (customer_id,)).fetchone()
            if not old:
                raise HTTPException(404, "Customer not found.")
            # WhatsApp customers are called on the number they write from.
            phone = None if old["channel"] == "whatsapp" or not (
                body.phone.strip() or old["phone"]) else phone_in(body.phone)
            changed = shop.change_customer(conn, customer_id, body.name, phone, body.note)
        return changed

    @app.post("/api/staff/orders", status_code=201)
    def take_order(body: TakenOrder, d: DeskDep, user: Sell):
        if not body.customer_id and len(body.name) < 2:
            raise HTTPException(409, "Enter the customer's name.")
        return d.take_order(user.id, body.id, {
            "id": body.customer_id, "name": body.name,
            # A known customer's own number is used, if they have one.
            "phone": phone_in(body.phone) if body.phone or not body.customer_id else None},
            [{"part_id": str(x.part_id), "qty": x.qty} for x in body.lines])

    @app.get("/api/staff/customers/{customer_id}")
    def customer_orders(customer_id: UUID, d: DeskDep, user: Sell):
        with d.pool.connection() as conn:
            return {"orders": shop.customer_orders(conn, customer_id)}

    @app.post("/api/staff/parts/{part_id}/names", status_code=201)
    def add_name(part_id: UUID, body: PartName, d: DeskDep, user: Parts):
        one_part(part_id, d, user)
        with d.pool.connection() as conn:
            shop.add_name(conn, part_id, body.name)
        return one_part(part_id, d, user)

    @app.delete("/api/staff/parts/{part_id}/names/{name_id}")
    def remove_name(part_id: UUID, name_id: int, d: DeskDep, user: Parts):
        with d.pool.connection() as conn:
            shop.remove_name(conn, part_id, name_id)
        return one_part(part_id, d, user)

    # Signing in

    @app.post("/api/staff/session")
    def sign_in(body: SignIn, request: Request, d: DeskDep):
        login = body.login.strip().lower()
        not_guessing(request, login)
        with d.pool.connection() as conn:
            key = team.sign_in(conn, login, body.password, settings.staff_api_token)
        if not key:
            raise HTTPException(401, "That login ID or password isn't right.")
        was_right(request, login)
        return {"key": key, "days": team.SESSION_DAYS}

    @app.delete("/api/staff/session")
    def sign_out(d: DeskDep, authorization: Annotated[str, Header()] = ""):
        with d.pool.connection() as conn:
            team.sign_out(conn, key_of(authorization))
        return {"ok": True}

    @app.get("/api/staff/me")
    def me(user: Staff):
        return {"name": user.name, "login": user.login, "role": user.role,
                "owner": user.role == "owner", "can": team.ROLES[user.role]}

    @app.put("/api/staff/me")
    def change_me(body: Myself, d: DeskDep, user: Owner):
        with d.pool.connection() as conn:
            team.change_own(conn, user.id, body.name, body.login)
        return {"ok": True}

    @app.put("/api/staff/password")
    def change_password(body: NewPassword, request: Request, d: DeskDep, user: Staff,
                        authorization: Annotated[str, Header()] = ""):
        not_guessing(request, user.login)
        try:
            with d.pool.connection() as conn:
                team.set_password(conn, user.id, body.old, body.new, settings.staff_api_token,
                                  key_of(authorization))
        except orders.OrderError as error:
            if error.code != "wrong_password":
                was_right(request, user.login)
            raise
        was_right(request, user.login)
        return {"ok": True}

    @app.get("/api/staff/team")
    def list_team(d: DeskDep, user: Owner):
        with d.pool.connection() as conn:
            return {"people": team.people(conn)}

    @app.post("/api/staff/team", status_code=201)
    def add_person(body: Person, d: DeskDep, user: Owner):
        with d.pool.connection() as conn:
            return team.add(conn, body.name, body.login, body.role)

    @app.post("/api/staff/team/{person_id}")
    def change_person(person_id: UUID, body: PersonChange, d: DeskDep, user: Owner):
        change = body.model_dump(exclude_none=True)
        with d.pool.connection() as conn:
            changed = (team.change(conn, person_id, **change) if change
                       else team.reset(conn, person_id))
        if not changed:
            raise HTTPException(404, "That person isn't on the team.")
        return changed

    @app.get("/api/staff/orders")
    def list_orders(d: DeskDep, user: Staff,
                    status: Literal["awaiting_approval", "collecting", "confirmed", "rejected"]
                    = "awaiting_approval",
                    only: Literal["all", "to_give", "on_way", "unpaid", "look", "back"] = "all",
                    search: Annotated[str, Query(max_length=60)] = "",
                    page: Annotated[int, Query(ge=1, le=10000)] = 1,
                    size: Annotated[int, Query(ge=1, le=100)] = 20):
        # Declined and cancelled orders share a tab.
        shown = ["rejected", "cancelled"] if status == "rejected" else [status]
        scope = {"s": shown, "q": shop.like(search),
                 "n": size, "skip": (page - 1) * size}
        to_give = "(o.status = 'confirmed' AND o.payable AND o.handed_over_at IS NULL)"
        on_way = """(o.status = 'confirmed' AND EXISTS (SELECT 1 FROM shipments s
            WHERE s.order_id = o.id AND s.sent_at IS NOT NULL AND s.delivered_at IS NULL
            AND s.returned_at IS NULL))"""
        kept = {"all": "true", "to_give": to_give, "on_way": on_way, "unpaid": orders.UNPAID,
                "look": orders.LOOK, "back": orders.BACK}[only]
        with d.pool.connection() as conn:
            left = conn.execute(f"""
                SELECT count(*) FILTER (WHERE {to_give}) AS to_give,
                       count(*) FILTER (WHERE {on_way}) AS on_way,
                       count(*) FILTER (WHERE {orders.UNPAID}) AS unpaid,
                       count(*) FILTER (WHERE {orders.LOOK}) AS look,
                       count(*) FILTER (WHERE {orders.BACK}) AS back
                FROM orders o WHERE o.payable OR o.status = 'awaiting_approval'""").fetchone()  # noqa: S608
            counts = conn.execute("""
                SELECT CASE status WHEN 'cancelled' THEN 'rejected' ELSE status END AS status,
                       count(*) AS n FROM orders GROUP BY 1""").fetchall()
            rows = conn.execute(f"""
                SELECT o.id::text, o.order_no, c.name AS customer_name, o.status,
                       {orders.LOOK} AS needs_person,
                       o.reply_waiting, o.news, o.payable, o.ready_at IS NOT NULL AS ready,
                       o.to_send OR o.delivery_paise > 0 AS delivery, {on_way} AS on_way,
                       EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id
                               AND s.delivered_at IS NOT NULL) AS delivered,
                       CASE WHEN o.status <> 'awaiting_approval' THEN NULL
                            WHEN f.status = 'open' THEN 'asked'
                            WHEN {orders.SHORT}
                            THEN CASE WHEN f.status = 'waiting' THEN 'waiting' ELSE 'short' END
                            WHEN f.status = 'waiting' THEN 'back' END AS stock,
                       o.handed_over_at IS NOT NULL AS handed_over, {orders.UNPAID} AS unpaid,
                       {orders.RECEIVED} > 0 AS part_paid, o.total_paise, o.created_at,
                       o.approved_at, count(*) OVER () AS found,
                       (SELECT array_agg(coalesce(p.name, l.raw_text) ORDER BY l.position)
                        FROM order_lines l LEFT JOIN parts p ON p.id = l.part_id
                        WHERE l.order_id = o.id) AS items
                FROM orders o JOIN customers c ON c.id = o.customer_id
                LEFT JOIN offers f ON f.order_id = o.id AND f.status IN ('open', 'waiting')
                WHERE o.status = ANY(%(s)s) AND {kept}
                  AND (o.order_no::text LIKE %(q)s OR c.name ILIKE %(q)s
                      OR {orders.PHONE} LIKE %(q)s OR EXISTS (
                      SELECT 1 FROM order_lines l LEFT JOIN parts p ON p.id = l.part_id
                      WHERE l.order_id = o.id AND (p.name ILIKE %(q)s OR l.raw_text ILIKE %(q)s)))
                ORDER BY o.created_at DESC, o.order_no DESC
                LIMIT %(n)s OFFSET %(skip)s""", scope).fetchall()  # noqa: S608
            replied = conn.execute("""
                SELECT o.id::text, c.name AS customer_name, coalesce(o.news, 'replied') AS news
                FROM orders o JOIN customers c ON c.id = o.customer_id
                WHERE o.reply_waiting OR o.news IS NOT NULL
                ORDER BY o.updated_at DESC LIMIT 20""").fetchall()
        total = rows[0]["found"] if rows else 0
        return {"orders": rows, "total": total, "counts": {r["status"]: r["n"] for r in counts},
                "left": left, "replied": replied}

    @app.get("/api/staff/orders/{order_id}")
    def one_order(order_id: OrderId, d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            if user.can("sell"):
                # Seen. News that needs an answer stays until staff act on it.
                conn.execute("""
                    UPDATE orders SET reply_waiting = false,
                           news = CASE WHEN news NOT IN ('cancelled', 'paid') THEN news END
                    WHERE id = %s AND (reply_waiting OR news IS NOT NULL)""", (order_id,))
            order = orders.get_order(conn, order_id)
            chat = conn.execute("""
                SELECT * FROM (
                    SELECT seq, external_id, direction, kind, body, options, status, created_at,
                           CASE WHEN direction = 'out' THEN error END AS problem,
                           (SELECT name FROM staff s WHERE s.id = staff_id) AS staff,
                           coalesce(order_id = %(o)s, false) AS about_this_order,
                           EXISTS (SELECT 1 FROM message_media f
                                   WHERE f.message_id = messages.id) AS media
                    FROM messages WHERE customer_id = %(c)s ORDER BY seq DESC LIMIT 60) recent
                ORDER BY seq""", {"o": order_id, "c": order["customer_id"]}).fetchall()
            events = conn.execute("""
                SELECT e.id, e.action, e.created_at, e.after,
                       CASE e.actor WHEN 'customer' THEN 'Customer'
                            ELSE coalesce(s.name, 'Parts Desk') END AS actor
                FROM order_events e LEFT JOIN staff s ON e.actor = 'staff:' || s.id::text
                WHERE e.order_id = %s ORDER BY e.id""", (order_id,)).fetchall()
        return {"order": order, "messages": chat, "events": events}

    def tell(d: Desk, later: BackgroundTasks) -> None:
        """Send now, so staff see at once if WhatsApp refused. A slow network retries after."""
        if not d.deliver():
            later.add_task(d.answer, [])

    @app.post("/api/staff/orders/{order_id}/message")
    def write(order_id: OrderId, body: NewMessage, d: DeskDep, user: Sell,
              later: BackgroundTasks):
        order = d.write(order_id, user.id, body.id, body.text)
        tell(d, later)
        return order

    @app.post("/api/staff/orders/{order_id}/ask-again")
    def ask_again(order_id: OrderId, d: DeskDep, user: Sell, later: BackgroundTasks):
        order = d.ask_again(order_id)
        tell(d, later)
        return order

    @app.put("/api/staff/orders/{order_id}/extras")
    def extras(order_id: OrderId, body: Extras, d: DeskDep, user: Sell):
        with d.pool.connection() as conn:
            now = conn.execute("SELECT discount_paise FROM orders WHERE id = %s",
                               (order_id,)).fetchone()["discount_paise"]
            if body.discount_paise != now and not user.can("refund"):
                raise HTTPException(403, "Your role can't change a discount. Ask a manager.")
            return orders.set_extras(conn, order_id, user.id, body.version, body.discount_paise,
                                     body.delivery_paise)

    @app.post("/api/staff/orders/{order_id}/offer/draft")
    def draft_offer(order_id: OrderId, body: Offer, d: DeskDep, user: Sell):
        """What would be sent. Nothing is saved."""
        with d.pool.connection() as conn:
            return offers.draft(conn, orders.get_order(conn, order_id), body.changes(), body.note)

    @app.post("/api/staff/orders/{order_id}/offer")
    def send_offer(order_id: OrderId, body: Offer, d: DeskDep, user: Sell,
                   later: BackgroundTasks):
        order = d.offer(order_id, user.id, body.version, body.changes(), body.note)
        tell(d, later)
        return order

    @app.post("/api/staff/orders/{order_id}/offer/answer")
    def answer_offer(order_id: OrderId, body: OfferAnswer, d: DeskDep, user: Sell):
        return d.answer_offer(order_id, user.id, body.answer)

    @app.post("/api/staff/orders/{order_id}/take-over")
    def take_over(order_id: OrderId, body: Decision, d: DeskDep, user: Sell):
        return d.take_over(order_id, user.id, body.version)

    def fresh(d: Desk, order_id: UUID, later: BackgroundTasks) -> dict:
        tell(d, later)
        with d.pool.connection() as conn:
            return orders.get_order(conn, order_id)

    @app.get("/api/staff/orders/{order_id}/{kind}.pdf")
    def staff_bill_file(order_id: OrderId, kind: Literal["bill", "credit"], d: DeskDep):
        return as_file(d.till.paper(order_id, kind))

    @app.post("/api/staff/orders/{order_id}/paid")
    def mark_paid(order_id: OrderId, body: Taken, d: DeskDep, user: TakeMoney,
                  later: BackgroundTasks):
        d.till.take(order_id, user.id, body.method, body.note, body.amount_paise,
                    body.due_paise)
        return fresh(d, order_id, later)

    @app.post("/api/staff/orders/{order_id}/remind")
    def remind(order_id: OrderId, d: DeskDep, user: TakeMoney, later: BackgroundTasks):
        d.till.remind(order_id)
        return fresh(d, order_id, later)

    @app.post("/api/staff/orders/{order_id}/ready")
    def ready_to_collect(order_id: OrderId, d: DeskDep, user: Pack, later: BackgroundTasks):
        d.till.ready(order_id, user.id)
        return fresh(d, order_id, later)

    @app.put("/api/staff/orders/{order_id}/send-to")
    def staff_send_to(order_id: OrderId, body: SendTo, d: DeskDep, user: Pack,
                      later: BackgroundTasks):
        d.dispatch.save_address(order_id, body.model_dump(), f"staff:{user.id}")
        return fresh(d, order_id, later)

    @app.post("/api/staff/orders/{order_id}/ask-address")
    def ask_address(order_id: OrderId, d: DeskDep, user: Sell, later: BackgroundTasks):
        d.dispatch.ask_address(order_id)
        return fresh(d, order_id, later)

    @app.put("/api/staff/orders/{order_id}/shipment")
    def shipment(order_id: OrderId, body: Parcel, d: DeskDep, user: Pack,
                 later: BackgroundTasks):
        d.dispatch.save(order_id, user.id, body.model_dump(exclude={"send"}), body.send)
        return fresh(d, order_id, later)

    @app.post("/api/staff/orders/{order_id}/delivered")
    def delivered(order_id: OrderId, d: DeskDep, user: Pack, later: BackgroundTasks):
        d.dispatch.arrived(order_id, user.id)
        return fresh(d, order_id, later)

    @app.post("/api/staff/orders/{order_id}/came-back")
    def came_back(order_id: OrderId, d: DeskDep, user: Pack, later: BackgroundTasks):
        d.dispatch.came_back(order_id, user.id)
        return fresh(d, order_id, later)

    @app.get("/api/staff/orders/{order_id}/label")
    def address_label(order_id: OrderId, d: DeskDep, user: Pack):
        return as_file(d.dispatch.label(order_id))

    @app.post("/api/staff/orders/{order_id}/eway-file")
    def eway_file(order_id: OrderId, d: DeskDep, user: Pack, later: BackgroundTasks):
        """The file is made from the bill, so this makes the bill too."""
        with d.pool.connection() as conn:
            order = orders.get_order(conn, order_id)
        if not order or not order["send_to"]:
            raise orders.OrderError("Add the delivery address first.", "address")
        d.till.make_bill(order_id)
        data, name = d.dispatch.eway_file(order_id)
        tell(d, later)
        return {"name": name, "file": data}

    @app.post("/api/staff/orders/{order_id}/hand-over")
    def hand_over(order_id: OrderId, d: DeskDep, user: Pack, later: BackgroundTasks):
        d.till.hand_over(order_id, user.id)
        return fresh(d, order_id, later)

    @app.post("/api/staff/orders/{order_id}/bill")
    def make_bill(order_id: OrderId, d: DeskDep, user: TakeMoney, later: BackgroundTasks):
        d.till.make_bill(order_id)
        return fresh(d, order_id, later)

    @app.post("/api/staff/orders/{order_id}/refund")
    def refund(order_id: OrderId, body: GiveBack, d: DeskDep, user: Refund,
               later: BackgroundTasks):
        d.till.give_back(order_id, user.id, body.payment_id)
        return fresh(d, order_id, later)

    @app.post("/api/staff/orders/{order_id}/keep")
    def keep(order_id: OrderId, d: DeskDep, user: Sell, later: BackgroundTasks,
             not_paid: bool = False):
        """Staff decided against what the customer asked, or have dealt with it.

        With `not_paid` the money they said they sent never came. A wish to cancel stays open, as
        "I've paid" does when only the order is kept."""
        with d.pool.connection() as conn:
            conn.execute("""
                UPDATE orders SET says_paid = says_paid AND NOT %(p)s,
                       news = CASE WHEN %(p)s THEN CASE WHEN news = 'cancel_asked' THEN news END
                                   WHEN says_paid AND news = 'cancel_asked' THEN 'says_paid' END
                WHERE id = %(id)s""", {"p": not_paid, "id": order_id})
            orders.log_event(conn, order_id, f"staff:{user.id}", "kept")
        return fresh(d, order_id, later)

    @app.put("/api/staff/orders/{order_id}/bill-to")
    def bill_to(order_id: OrderId, body: BillTo, d: DeskDep, user: Sell,
                later: BackgroundTasks):
        if body.gstin and not billing.is_gstin(body.gstin):
            raise HTTPException(409, "That GSTIN isn't right. Check each letter and number.")
        with d.pool.connection() as conn:
            conn.execute("""
                UPDATE customers SET bill_to = %s
                WHERE id = (SELECT customer_id FROM orders WHERE id = %s)""",
                (Jsonb({k: v for k, v in body.model_dump().items() if v}), order_id))
        return fresh(d, order_id, later)

    @app.post("/api/staff/orders/{order_id}/approve")
    def approve(order_id: OrderId, body: Decision, d: DeskDep, user: Sell,
                later: BackgroundTasks):
        order = d.approve(order_id, user.id, body.version)
        tell(d, later)
        return order

    @app.post("/api/staff/orders/{order_id}/reject")
    def reject(order_id: OrderId, body: Rejection, d: DeskDep, user: Sell,
               later: BackgroundTasks):
        order = d.reject(order_id, user.id, body.version, body.reason)
        tell(d, later)
        return order

    @app.post("/api/staff/orders/{order_id}/cancel")
    def cancel(order_id: OrderId, body: Rejection, d: DeskDep, user: Refund,
               later: BackgroundTasks):
        order = d.cancel(order_id, user.id, body.version, body.reason)
        tell(d, later)
        return order

    @app.put("/api/staff/orders/{order_id}/lines")
    def edit(order_id: OrderId, body: Edit, d: DeskDep, user: Sell):
        lines = [{"line_id": str(x.line_id) if x.line_id else None,
                  "part_id": str(x.part_id) if x.part_id else None, "qty": x.qty}
                 for x in body.lines]
        return d.edit(order_id, user.id, body.version, lines)

    return app


app = create_app()
