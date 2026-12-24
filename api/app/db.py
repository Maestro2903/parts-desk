"""Connection pool and a small migration runner."""

from pathlib import Path

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import get_settings

MIGRATIONS = Path(__file__).parent / "migrations"


def make_pool(url: str | None = None) -> ConnectionPool:
    # min_size=0 and the check let the hosted database sleep and wake without broken connections.
    return ConnectionPool(
        url or get_settings().database_url,
        min_size=0,
        max_size=16,
        max_idle=120,
        timeout=20,
        kwargs={"row_factory": dict_row},
        check=ConnectionPool.check_connection,
        open=False,
    )


def migrate(pool: ConnectionPool) -> list[str]:
    applied = []
    with pool.connection() as conn:
        conn.execute("SELECT pg_advisory_xact_lock(727001)")
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations "
            "(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
        )
        done = {r["name"] for r in conn.execute("SELECT name FROM schema_migrations")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name in done:
                continue
            conn.execute(path.read_text())
            conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (path.name,))
            applied.append(path.name)
    return applied
