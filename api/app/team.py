"""Who can sign in, and what each role may do.

A login ID and a password start a session. The browser keeps a random key for it, and only a hash
of that key is stored, so a session can be ended here at any time. STAFF_API_TOKEN also works as
the owner's password, so the owner can always get back in.
"""

import hashlib
import hmac
import secrets
from uuid import uuid4

from psycopg import Connection

from .orders import OrderError

# sell: orders, messages, offers and customers.   pack: ready and handed over.
# take_money: record payments and send links.     refund: discounts, cancelling, money back.
# stock: counts and deliveries.                   parts: the catalogue and its prices.
# reports: overview, the bill list, phone alerts, WhatsApp.   setup: bill setup and the team.
ROLES = {
    "owner": ("sell", "pack", "take_money", "refund", "stock", "parts", "reports", "setup"),
    "manager": ("sell", "pack", "take_money", "refund", "stock", "parts", "reports"),
    "counter": ("sell", "pack", "take_money"),
    "stock": ("pack", "stock"),
}
SESSION_DAYS = 7
# No letters that look alike, because people copy these by hand.
LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"


def _new_password() -> str:
    return "-".join("".join(secrets.choice(LETTERS) for _ in range(4)) for _ in range(3))


def _scrypt(password: str, salt: bytes) -> str:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32).hex()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}${_scrypt(password, salt)}"


def _matches(password: str, stored: str | None) -> bool:
    # An unknown login ID takes just as long, so nobody can find out which ones exist.
    salt, _, wanted = (stored or f"{'00' * 16}$").partition("$")
    return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)), wanted)


def _key_hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def sign_in(conn: Connection, login: str, password: str, owner_key: str) -> str | None:
    """The key of a new session, or None if the login ID or the password is wrong."""
    row = conn.execute("SELECT id, role, active, password_hash FROM staff WHERE login = %s",
                       (login.strip().lower(),)).fetchone()
    right = _matches(password, row and row["password_hash"])
    if row and row["role"] == "owner" and owner_key:
        right |= hmac.compare_digest(password.encode(), owner_key.encode())
    if not row or not right or not row["active"]:
        return None
    key = "s_" + secrets.token_urlsafe(32)
    conn.execute("DELETE FROM staff_sessions WHERE expires_at < now()")
    conn.execute("INSERT INTO staff_sessions (key_hash, staff_id, expires_at) "
                 "VALUES (%s, %s, now() + make_interval(days => %s))",
                 (_key_hash(key), row["id"], SESSION_DAYS))
    conn.execute("UPDATE staff SET last_seen = now() WHERE id = %s", (row["id"],))
    return key


def who(conn: Connection, key: str) -> dict | None:
    return conn.execute("""
        UPDATE staff p SET last_seen = CASE WHEN p.last_seen > now() - interval '5 minutes'
                                            THEN p.last_seen ELSE now() END
        FROM staff_sessions s
        WHERE s.key_hash = %s AND s.expires_at > now() AND p.id = s.staff_id AND p.active
        RETURNING p.id::text, p.name, p.login, p.role""", (_key_hash(key),)).fetchone()


def sign_out(conn: Connection, key: str) -> None:
    conn.execute("DELETE FROM staff_sessions WHERE key_hash = %s", (_key_hash(key),))


def _sign_out_everywhere(conn: Connection, staff_id, but: str = "") -> None:
    conn.execute("DELETE FROM staff_sessions WHERE staff_id = %s AND key_hash <> %s",
                 (staff_id, _key_hash(but)))


def set_password(conn: Connection, staff_id, old: str, new: str, owner_key: str,
                 session: str) -> None:
    """Someone changes their own password. Their other devices are signed out."""
    row = conn.execute("SELECT login, role, password_hash FROM staff WHERE id = %s FOR UPDATE",
                       (staff_id,)).fetchone()
    right = _matches(old, row["password_hash"])
    if row["role"] == "owner" and owner_key:
        right |= hmac.compare_digest(old.encode(), owner_key.encode())
    if not right:
        raise OrderError("Your current password isn't right.", "wrong_password")
    if new == old:
        raise OrderError("Choose a password you aren't using now.")
    if new.lower() == row["login"]:
        raise OrderError("Your password can't be your login ID.")
    conn.execute("UPDATE staff SET password_hash = %s WHERE id = %s",
                 (hash_password(new), staff_id))
    _sign_out_everywhere(conn, staff_id, but=session)


def people(conn: Connection) -> list[dict]:
    return conn.execute("""
        SELECT id::text, name, login, role, active, last_seen, password_hash IS NOT NULL AS ready
        FROM staff WHERE role <> 'owner' ORDER BY active DESC, name""").fetchall()


def _check_new(conn: Connection, name: str | None, login: str | None, person_id=None) -> None:
    if name and conn.execute("SELECT 1 FROM staff WHERE lower(name) = lower(%s) AND active "
                             "AND id IS DISTINCT FROM %s::uuid", (name, person_id)).fetchone():
        raise OrderError("Someone on the team already has that name.")
    if login and conn.execute("SELECT 1 FROM staff WHERE login = %s "
                              "AND id IS DISTINCT FROM %s::uuid", (login, person_id)).fetchone():
        raise OrderError("That login ID is taken. Choose another.")


def add(conn: Connection, name: str, login: str, role: str) -> dict:
    """A new person and their first password, which is shown once."""
    # One at a time, so the same person added twice at once is caught.
    conn.execute("SELECT pg_advisory_xact_lock(hashtext('team'))")
    _check_new(conn, name, login)
    password = _new_password()
    conn.execute("INSERT INTO staff (name, login, role, email, password_hash) "
                 "VALUES (%s, %s, %s, %s, %s)",
                 (name, login, role, f"{uuid4().hex}@staff.invalid", hash_password(password)))
    return {"name": name, "login": login, "password": password}


def change(conn: Connection, person_id, name: str | None = None, login: str | None = None,
           role: str | None = None, active: bool | None = None) -> dict | None:
    """A new name, login ID or role, or on and off. All of it counts from the next click."""
    conn.execute("SELECT pg_advisory_xact_lock(hashtext('team'))")
    if active and not name:  # someone else may have taken the name since
        name = (conn.execute("SELECT name FROM staff WHERE id = %s", (person_id,)).fetchone()
                or {}).get("name")
    _check_new(conn, name, login, person_id)
    row = conn.execute("""
        UPDATE staff SET name = coalesce(%s, name), login = coalesce(%s, login),
               role = coalesce(%s, role), active = coalesce(%s, active)
        WHERE id = %s AND role <> 'owner' RETURNING name, login, NULL AS password""",
        (name, login, role, active, person_id)).fetchone()
    if row and active is False:
        _sign_out_everywhere(conn, person_id)
    return row


def reset(conn: Connection, person_id) -> dict | None:
    """A new password for someone who lost theirs."""
    password = _new_password()
    row = conn.execute("UPDATE staff SET password_hash = %s WHERE id = %s AND role <> 'owner' "
                       "RETURNING name, login", (hash_password(password), person_id)).fetchone()
    if not row:
        return None
    _sign_out_everywhere(conn, person_id)
    return {**row, "password": password}


def change_own(conn: Connection, staff_id, name: str, login: str) -> None:
    """The owner's own name and login ID. The owner sets everyone else's."""
    _check_new(conn, name, login, staff_id)
    conn.execute("UPDATE staff SET name = %s, login = %s WHERE id = %s", (name, login, staff_id))
