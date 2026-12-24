"""Who can sign in. The owner uses STAFF_API_TOKEN; everyone else gets a password made here."""

import hashlib
import hmac
import secrets
from uuid import uuid4

from psycopg import Connection

from .orders import OrderError

# No letters that look alike, because people copy these by hand.
LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"


def _hash(password: str, key: str) -> str:
    return hmac.new(key.encode(), b"staff:" + password.encode(), hashlib.sha256).hexdigest()


def _password() -> str:
    return "-".join("".join(secrets.choice(LETTERS) for _ in range(4)) for _ in range(4))


def who(conn: Connection, password: str, key: str) -> dict | None:
    return conn.execute("""
        UPDATE staff SET last_seen = CASE WHEN last_seen > now() - interval '5 minutes'
                                          THEN last_seen ELSE now() END
        WHERE password_hash = %s AND active RETURNING id::text, name, role""",
        (_hash(password, key),)).fetchone()


def people(conn: Connection) -> list[dict]:
    return conn.execute("""
        SELECT id::text, name, active, last_seen FROM staff
        WHERE role = 'staff' AND password_hash IS NOT NULL ORDER BY active DESC, name""").fetchall()


def _check_name(conn: Connection, name: str, person_id=None) -> None:
    if conn.execute("SELECT 1 FROM staff WHERE lower(name) = lower(%s) AND active "
                    "AND id IS DISTINCT FROM %s::uuid", (name, person_id)).fetchone():
        raise OrderError("Someone on the team already has that name.")


def add(conn: Connection, name: str, key: str) -> dict:
    """A new person and their password, which is shown once."""
    _check_name(conn, name)
    password = _password()
    conn.execute("INSERT INTO staff (name, email, password_hash) VALUES (%s, %s, %s)",
                 (name, f"{uuid4().hex}@staff.invalid", _hash(password, key)))
    return {"name": name, "password": password}


def change(conn: Connection, person_id, key: str, active: bool | None) -> dict | None:
    """Turn someone off or on. Without `active`, give them a new password instead."""
    password = None if active is not None else _password()
    row = conn.execute("""
        UPDATE staff SET active = coalesce(%s, active), password_hash = coalesce(%s, password_hash)
        WHERE id = %s AND role = 'staff' AND password_hash IS NOT NULL RETURNING name""",
        (active, password and _hash(password, key), person_id)).fetchone()
    return row and {"name": row["name"], "password": password}


def rename(conn: Connection, person_id, name: str) -> dict | None:
    _check_name(conn, name, person_id)
    return conn.execute("""
        UPDATE staff SET name = %s WHERE id = %s AND role = 'staff' AND password_hash IS NOT NULL
        RETURNING name, NULL AS password""", (name, person_id)).fetchone()
