import hashlib
import hmac
import logging
import secrets
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Annotated, Literal
from uuid import UUID

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, Response
from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from . import orders, photos, shop
from .config import Settings, get_settings
from .db import make_pool, migrate
from .embeddings import fill_missing, make_embedder
from .extract import make_extractor
from .samples import add_samples
from .seed import STAFF_EMAIL, VISITOR_EMAIL, refill, seed
from .service import Desk, LimitReached
from .text import VEHICLES

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

log = logging.getLogger("parts_desk")


class NewMessage(BaseModel):
    id: UUID
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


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
    # Set for a visitor trying the shop side: they can only reach their own demo orders.
    customer_id: str | None = None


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
    vehicles: list[Bike] = []
    names: list[Words] = Field(default=[], max_length=20)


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


class Edit(Decision):
    lines: list[EditLine] = Field(min_length=1, max_length=50)


def public_slip(order: dict) -> dict:
    """What the customer may see. Staff notes and exact stock counts stay out."""
    return {
        "order_no": order["order_no"], "status": order["status"],
        "created_at": order["created_at"],
        "lines": [{
            "id": x["id"], "qty": x["qty"], "name": x["part_name"] or x["raw_text"],
            "short": bool(x["part_id"] and x["qty"] and not x["stock_ok"]),
            "settled": bool(x["part_id"] and x["qty"] and x["stock_ok"]),
            "unit_price_paise": x["unit_price_paise"], "line_total_paise": x["line_total_paise"],
        } for x in order["lines"]]}


def create_app(settings: Settings | None = None, extract=None) -> FastAPI:
    settings = settings or get_settings()
    sessions_by_ip: dict[str, deque] = defaultdict(deque)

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
        if embed:
            try:
                with pool.connection() as conn:
                    fill_missing(conn, embed)
            except Exception:
                log.exception("could not fill embeddings; name search still works")
        app.state.desk = Desk(pool, settings, extract or make_extractor(settings), embed)
        retried = app.state.desk.retry_unfinished()
        log.info("ready: migrations=%s parts_added=%s retried=%s", applied, added, retried)
        yield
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

    @app.exception_handler(LimitReached)
    async def too_many(_, error: LimitReached):
        return JSONResponse({"detail": str(error)}, 429)

    @app.exception_handler(orders.OrderError)
    async def cannot(_, error: orders.OrderError):
        return JSONResponse({"detail": str(error), "code": error.code}, 409)

    @app.exception_handler(shop.PartError)
    async def bad_part(_, error: shop.PartError):
        return JSONResponse({"detail": str(error)}, 409)

    def desk(request: Request) -> Desk:
        return request.app.state.desk

    def session_customer(d: Annotated[Desk, Depends(desk)],
                         x_chat_session: Annotated[str, Header(max_length=100)] = "") -> dict:
        key = hashlib.sha256(x_chat_session.encode()).hexdigest()
        with d.pool.connection() as conn:
            row = conn.execute("SELECT * FROM customers WHERE channel = 'web' AND external_id = %s",
                               (key,)).fetchone()
        if not row:
            raise HTTPException(401, "This chat has expired. Reload the page to start a new one.")
        return row

    def shop_user(d: Annotated[Desk, Depends(desk)],
                  authorization: Annotated[str, Header()] = "",
                  x_chat_session: Annotated[str, Header(max_length=100)] = "") -> ShopUser:
        expected = f"Bearer {settings.staff_api_token}"
        signed_in = settings.staff_api_token and hmac.compare_digest(
            authorization.encode(), expected.encode())
        if authorization and not signed_in:
            raise HTTPException(401, "That password isn't right.")
        customer = None if signed_in else session_customer(d, x_chat_session)
        with d.pool.connection() as conn:
            row = conn.execute("SELECT id::text, name FROM staff WHERE email = %s AND active",
                               (STAFF_EMAIL if signed_in else VISITOR_EMAIL,)).fetchone()
        if not row:
            raise HTTPException(403, "This staff account is turned off.")
        return ShopUser(row["id"], row["name"], str(customer["id"]) if customer else None)

    def viewer(d: Annotated[Desk, Depends(desk)],
               authorization: Annotated[str, Header()] = "",
               x_chat_session: Annotated[str, Header(max_length=100)] = "") -> ShopUser:
        """Stock and totals are open to someone who hasn't chatted yet. They own no orders."""
        try:
            return shop_user(d, authorization, x_chat_session)
        except HTTPException:
            if authorization:
                raise
            return ShopUser("", "Visitor", str(UUID(int=0)))

    def reachable(order_id: UUID, d: Annotated[Desk, Depends(desk)],
                  user: Annotated[ShopUser, Depends(shop_user)]) -> UUID:
        """Every route for one order goes through here, so scope can't be forgotten."""
        with d.pool.connection() as conn:
            row = conn.execute("SELECT customer_id::text FROM orders WHERE id = %s",
                               (order_id,)).fetchone()
        if not row or (user.customer_id and row["customer_id"] != user.customer_id):
            raise HTTPException(404, "Order not found.")
        return order_id

    DeskDep = Annotated[Desk, Depends(desk)]
    Customer = Annotated[dict, Depends(session_customer)]
    Shop = Annotated[ShopUser, Depends(shop_user)]
    Viewer = Annotated[ShopUser, Depends(viewer)]
    OrderId = Annotated[UUID, Depends(reachable)]

    @app.get("/healthz")
    def health():
        # Pinged every 10 minutes. It must not touch the database, which needs to sleep.
        return {"ok": True}

    @app.get("/api/ready")
    def ready(d: DeskDep):
        with d.pool.connection() as conn:
            conn.execute("SELECT 1")
        return {"ok": True}

    @app.post("/api/chat/session", status_code=201)
    def start_session(request: Request, d: DeskDep):
        # The visitor's address is only trusted when the request came through our Worker.
        ip = request.client.host if request.client else "unknown"
        if settings.proxy_secret:
            ip = request.headers.get("x-visitor-ip", ip)
        recent, now = sessions_by_ip[ip], time.monotonic()
        while recent and recent[0] < now - 3600:
            recent.popleft()
        if len(recent) >= settings.sessions_per_hour_per_ip:
            raise LimitReached("Too many new chats from this connection. Try again in an hour.")
        recent.append(now)
        with d.pool.connection() as conn:
            refill(conn)
        token = secrets.token_urlsafe(24)
        d.customer("web", hashlib.sha256(token.encode()).hexdigest(),
                   f"Visitor {secrets.randbelow(9000) + 1000}")
        return {"session": token}

    def conversation(d: Desk, customer: dict, after: int) -> dict:
        with d.pool.connection() as conn:
            rows = conn.execute("""
                SELECT m.seq, m.external_id, m.direction, m.kind, m.body, m.options, m.status,
                       m.created_at, m.order_id::text
                FROM messages m WHERE m.customer_id = %s AND m.seq > %s ORDER BY m.seq LIMIT 200""",
                (customer["id"], after)).fetchall()
            recent = conn.execute("SELECT id::text FROM orders WHERE customer_id = %s "
                                  "ORDER BY order_no DESC LIMIT 10", (customer["id"],)).fetchall()
            slips = {o["id"]: public_slip(orders.get_order(conn, o["id"])) for o in recent}
        return {"messages": rows, "orders": slips, "slip": next(iter(slips.values()), None)}

    @app.get("/api/chat/messages")
    def read_messages(d: DeskDep, customer: Customer, after: int = 0):
        return conversation(d, customer, after)

    @app.post("/api/chat/messages")
    def send_message(message: NewMessage, d: DeskDep, customer: Customer, after: int = 0):
        try:
            d.receive(customer, str(message.id), message.text)
        except ValueError as error:
            raise HTTPException(409, str(error)) from error
        except LimitReached:
            raise
        except Exception as error:
            raise HTTPException(503, "Your message is saved but not answered yet. "
                                     "Try again.") from error
        return conversation(d, customer, after)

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
    def summary(d: DeskDep, user: Viewer,
                days: Annotated[int, Query(ge=1, le=90)] = 14):
        with d.pool.connection() as conn:
            totals = shop.summary(conn, days)
            # What the AI costs is the shop's business, not a visitor's.
            totals["model"] = None if user.customer_id else shop.model_use(conn, days)
        return totals

    def staff_only(user: Shop) -> ShopUser:
        if user.customer_id:
            raise HTTPException(403, "Sign in as staff to do that.")
        return user

    Staff = Annotated[ShopUser, Depends(staff_only)]

    @app.get("/api/staff/parts")
    def staff_parts(d: DeskDep, user: Viewer):
        with d.pool.connection() as conn:
            return {"parts": shop.list_parts(conn, staff=not user.customer_id)}

    def found(part: dict | None) -> dict:
        if not part:
            raise HTTPException(404, "Part not found.")
        return part

    @app.get("/api/staff/parts/{part_id}")
    def one_part(part_id: UUID, d: DeskDep, user: Viewer):
        with d.pool.connection() as conn:
            return found(shop.part_detail(conn, part_id, user.customer_id))

    @app.patch("/api/staff/parts/{part_id}")
    def update_part(part_id: UUID, body: PartUpdate, d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            return found(shop.update_part(conn, part_id, user.id,
                                          body.model_dump(exclude_unset=True)))

    @app.post("/api/staff/parts/{part_id}/stock")
    def move_stock(part_id: UUID, body: StockMove, d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            return found(shop.move_stock(conn, part_id, user.id, body.reason, body.qty, body.note))

    @app.post("/api/staff/parts", status_code=201)
    def add_part(body: NewPart, d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            return shop.add_part(conn, user.id, **body.model_dump())

    @app.post("/api/staff/parts/bulk")
    def bulk(body: Bulk, d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            return {"changed": shop.bulk(conn, user.id, **body.model_dump())}

    @app.post("/api/staff/parts/import")
    def import_parts(body: Import, d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            rows = [row.model_dump() for row in body.rows]
            return {"rows": shop.import_parts(conn, user.id, rows, body.save)}

    @app.put("/api/staff/parts/{part_id}/photo")
    async def set_photo(part_id: UUID, request: Request, d: DeskDep, user: Staff):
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
    def remove_photo(part_id: UUID, d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            photos.remove(conn, found(shop.get_part(conn, part_id))["id"], user.id)
            return shop.get_part(conn, part_id)

    @app.get("/api/staff/customers")
    def customers(d: DeskDep, user: Staff, search: Annotated[str, Query(max_length=60)] = "",
                  page: Annotated[int, Query(ge=1, le=10000)] = 1,
                  size: Annotated[int, Query(ge=1, le=100)] = 25):
        with d.pool.connection() as conn:
            return shop.customers(conn, search, page, size)

    @app.get("/api/staff/customers/{customer_id}")
    def customer_orders(customer_id: UUID, d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            return {"orders": shop.customer_orders(conn, customer_id)}

    @app.post("/api/staff/parts/{part_id}/names", status_code=201)
    def add_name(part_id: UUID, body: PartName, d: DeskDep, user: Staff):
        one_part(part_id, d, user)
        with d.pool.connection() as conn:
            shop.add_name(conn, part_id, body.name)
        return one_part(part_id, d, user)

    @app.delete("/api/staff/parts/{part_id}/names/{name_id}")
    def remove_name(part_id: UUID, name_id: int, d: DeskDep, user: Staff):
        with d.pool.connection() as conn:
            shop.remove_name(conn, part_id, name_id)
        return one_part(part_id, d, user)

    @app.get("/api/staff/me")
    def me(user: Shop):
        return {"name": user.name, "scope": "own" if user.customer_id else "shop"}

    @app.get("/api/staff/orders")
    def list_orders(d: DeskDep, user: Shop,
                    status: Literal["awaiting_approval", "confirmed", "rejected"]
                    = "awaiting_approval",
                    search: Annotated[str, Query(max_length=60)] = "",
                    page: Annotated[int, Query(ge=1, le=10000)] = 1,
                    size: Annotated[int, Query(ge=1, le=100)] = 20):
        # Declined and cancelled orders share a tab.
        shown = ["rejected", "cancelled"] if status == "rejected" else [status]
        scope = {"c": user.customer_id, "s": shown, "q": shop.like(search),
                 "n": size, "skip": (page - 1) * size}
        with d.pool.connection() as conn:
            counts = conn.execute("""
                SELECT CASE status WHEN 'cancelled' THEN 'rejected' ELSE status END AS status,
                       count(*) AS n FROM orders
                WHERE (%(c)s::uuid IS NULL OR customer_id = %(c)s::uuid) GROUP BY 1""",
                scope).fetchall()
            rows = conn.execute("""
                SELECT o.id::text, o.order_no, c.name AS customer_name, o.status, o.needs_person,
                       o.total_paise, o.created_at, o.approved_at, count(*) OVER () AS found,
                       (SELECT array_agg(coalesce(p.name, l.raw_text) ORDER BY l.position)
                        FROM order_lines l LEFT JOIN parts p ON p.id = l.part_id
                        WHERE l.order_id = o.id) AS items
                FROM orders o JOIN customers c ON c.id = o.customer_id
                WHERE o.status = ANY(%(s)s) AND (%(c)s::uuid IS NULL OR o.customer_id = %(c)s::uuid)
                  AND (o.order_no::text LIKE %(q)s OR c.name ILIKE %(q)s OR EXISTS (
                      SELECT 1 FROM order_lines l LEFT JOIN parts p ON p.id = l.part_id
                      WHERE l.order_id = o.id AND (p.name ILIKE %(q)s OR l.raw_text ILIKE %(q)s)))
                ORDER BY o.created_at DESC, o.order_no DESC
                LIMIT %(n)s OFFSET %(skip)s""", scope).fetchall()
        total = rows[0]["found"] if rows else 0
        return {"orders": rows, "total": total, "counts": {r["status"]: r["n"] for r in counts}}

    @app.get("/api/staff/orders/{order_id}")
    def one_order(order_id: OrderId, d: DeskDep):
        with d.pool.connection() as conn:
            order = orders.get_order(conn, order_id)
            chat = conn.execute("""
                SELECT * FROM (
                    SELECT seq, external_id, direction, kind, body, options, status, created_at,
                           coalesce(order_id = %(o)s, false) AS about_this_order
                    FROM messages WHERE customer_id = %(c)s ORDER BY seq DESC LIMIT 60) recent
                ORDER BY seq""", {"o": order_id, "c": order["customer_id"]}).fetchall()
            events = conn.execute("""
                SELECT e.id, e.action, e.created_at, e.after,
                       coalesce(s.name, 'Parts Desk') AS actor
                FROM order_events e LEFT JOIN staff s ON e.actor = 'staff:' || s.id::text
                WHERE e.order_id = %s ORDER BY e.id""", (order_id,)).fetchall()
        return {"order": order, "messages": chat, "events": events}

    @app.post("/api/staff/orders/{order_id}/approve")
    def approve(order_id: OrderId, body: Decision, d: DeskDep, user: Shop):
        return d.approve(order_id, user.id, body.version)

    @app.post("/api/staff/orders/{order_id}/reject")
    def reject(order_id: OrderId, body: Rejection, d: DeskDep, user: Shop):
        return d.reject(order_id, user.id, body.version, body.reason)

    @app.post("/api/staff/orders/{order_id}/cancel")
    def cancel(order_id: OrderId, body: Rejection, d: DeskDep, user: Shop):
        return d.cancel(order_id, user.id, body.version, body.reason)

    @app.put("/api/staff/orders/{order_id}/lines")
    def edit(order_id: OrderId, body: Edit, d: DeskDep, user: Shop):
        lines = [{"line_id": str(x.line_id) if x.line_id else None,
                  "part_id": str(x.part_id) if x.part_id else None, "qty": x.qty}
                 for x in body.lines]
        return d.edit(order_id, user.id, body.version, lines)

    return app


app = create_app()
