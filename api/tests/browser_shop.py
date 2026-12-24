"""A clean shop for the browser tests, started by web/playwright.config.ts.

The real app and a real database, made again each time, with a pretend Razorpay and the offline
order reader. Nothing leaves this computer.
"""
import sys
import threading
import time

import httpx
import psycopg
import uvicorn

from app.extract import rule_extract
from app.main import create_app
from app.pay import Razorpay
from tests.conftest import ADMIN_URL, settings_for
from tests.test_billing import Bank

NAME = "parts_browser_tests"


def main(port: int, chat_url: str) -> None:
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        conn.execute(f'DROP DATABASE IF EXISTS "{NAME}" WITH (FORCE)')
        conn.execute(f'CREATE DATABASE "{NAME}"')
    app = create_app(settings_for(ADMIN_URL.rsplit("/", 1)[0] + f"/{NAME}", chat_url=chat_url),
                     extract=rule_extract)
    server = uvicorn.Server(uvicorn.Config(app, port=port, log_level="warning"))

    def pretend() -> None:
        while not server.started:
            time.sleep(0.05)
        app.state.desk.till.razorpay = Razorpay(
            "rzp_test_x", "secret", "hook", transport=httpx.MockTransport(Bank()))
    threading.Thread(target=pretend, daemon=True).start()
    server.run()


if __name__ == "__main__":
    main(int(sys.argv[1]), sys.argv[2])
