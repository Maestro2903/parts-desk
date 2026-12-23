import hashlib
import hmac
import logging
import secrets
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, StringConstraints

from . import orders
from .config import Settings, get_settings
from .db import make_pool, migrate
from .embeddings import fill_missing, make_embedder
from .extract import make_extractor
from .seed import STAFF_EMAIL, seed
from .service import Desk, LimitReached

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
    part_id: UUID
    qty: int = Field(ge=1, le=9999)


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

    def staff_member(d: Annotated[Desk, Depends(desk)],
                     authorization: Annotated[str, Header()] = "") -> str:
        expected = f"Bearer {settings.staff_api_token}"
        if not settings.staff_api_token or not hmac.compare_digest(
                authorization.encode(), expected.encode()):
            raise HTTPException(401, "Staff sign-in needed.")
        with d.pool.connection() as conn:
            row = conn.execute("SELECT id FROM staff WHERE email = %s AND active",
                               (STAFF_EMAIL,)).fetchone()
        if not row:
            raise HTTPException(403, "This staff account is turned off.")
        return str(row["id"])

    DeskDep = Annotated[Desk, Depends(desk)]
    Customer = Annotated[dict, Depends(session_customer)]
    Staff = Annotated[str, Depends(staff_member)]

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
        token = secrets.token_urlsafe(24)
        d.customer("web", hashlib.sha256(token.encode()).hexdigest(),
                   f"Visitor {secrets.randbelow(9000) + 1000}")
        return {"session": token}

    def conversation(d: Desk, customer: dict, after: int) -> dict:
        with d.pool.connection() as conn:
            rows = conn.execute("""
                SELECT m.seq, m.external_id, m.direction, m.kind, m.body, m.options, m.status,
                       m.created_at
                FROM messages m WHERE m.customer_id = %s AND m.seq > %s ORDER BY m.seq LIMIT 200""",
                (customer["id"], after)).fetchall()
            latest = conn.execute("SELECT id FROM orders WHERE customer_id = %s "
                                  "ORDER BY order_no DESC LIMIT 1", (customer["id"],)).fetchone()
            slip = public_slip(orders.get_order(conn, latest["id"])) if latest else None
        return {"messages": rows, "slip": slip}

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
    def search_parts(d: DeskDep, search: str = "", limit: int = 20):
        with d.pool.connection() as conn:
            return {"parts": conn.execute("""
                SELECT id::text, sku, name, brand, category, unit, price_paise, stock_qty
                FROM parts WHERE active AND (name ILIKE %(s)s OR sku ILIKE %(s)s)
                ORDER BY name LIMIT %(n)s""",
                {"s": f"%{search[:60]}%", "n": max(1, min(limit, 200))}).fetchall()}

    @app.get("/api/staff/orders")
    def list_orders(d: DeskDep, _: Staff, status: str = "awaiting_approval"):
        with d.pool.connection() as conn:
            ids = conn.execute("SELECT id FROM orders WHERE status = %s ORDER BY created_at DESC "
                               "LIMIT 100", (status,)).fetchall()
            return {"orders": [orders.get_order(conn, r["id"]) for r in ids]}

    @app.post("/api/staff/orders/{order_id}/approve")
    def approve(order_id: UUID, body: Decision, d: DeskDep, staff: Staff):
        return d.approve(order_id, staff, body.version)

    @app.post("/api/staff/orders/{order_id}/reject")
    def reject(order_id: UUID, body: Rejection, d: DeskDep, staff: Staff):
        return d.reject(order_id, staff, body.version, body.reason)

    @app.put("/api/staff/orders/{order_id}/lines")
    def edit(order_id: UUID, body: Edit, d: DeskDep, staff: Staff):
        lines = [{"line_id": str(x.line_id) if x.line_id else None, "part_id": str(x.part_id),
                  "qty": x.qty} for x in body.lines]
        return d.edit(order_id, staff, body.version, lines)

    return app


app = create_app()
