"""Run the Postman collection against a throwaway shop: uv run python -m tests.postman.run

The real app and a real database, with a pretend Razorpay and the offline order reader. Needs the
Postman CLI. It gets an empty home folder, so it is never signed in and uploads nothing.
"""
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

import httpx
import psycopg
import uvicorn

from app.extract import rule_extract
from app.main import create_app
from app.pay import Razorpay
from tests.conftest import ADMIN_URL, settings_for
from tests.test_billing import Bank

HERE = Path(__file__).parent


def main() -> int:
    postman = shutil.which("postman")
    if not postman:
        print("Install the Postman CLI first: npm install -g postman-cli")
        return 1
    name = f"parts_postman_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
        conn.execute(f'CREATE DATABASE "{name}"')
    listener = socket.create_server(("127.0.0.1", 0))
    try:
        url = ADMIN_URL.rsplit("/", 1)[0] + f"/{name}"
        app = create_app(settings_for(url, proxy_secret="postman"), extract=rule_extract)
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
        running = threading.Thread(target=server.run, kwargs={"sockets": [listener]})
        running.start()
        while not server.started and running.is_alive():
            time.sleep(0.05)
        if not server.started:
            return 1
        app.state.desk.till.razorpay = Razorpay(
            "rzp_test_x", "secret", "hook", transport=httpx.MockTransport(Bank()))
        values = {"base": f"http://127.0.0.1:{listener.getsockname()[1]}",
                  "staff_password": "test-staff", "proxy_secret": "postman",
                  "razorpay_secret": "hook"}
        with tempfile.TemporaryDirectory() as home:
            done = subprocess.run(
                [postman, "collection", "run", HERE / "parts-desk.postman_collection.json",
                 *(x for k, v in values.items() for x in ("--env-var", f"{k}={v}")),
                 *sys.argv[1:]],
                env={"PATH": os.environ["PATH"], "HOME": home}, cwd=home, check=False)
        server.should_exit = True
        running.join()
        return done.returncode
    finally:
        listener.close()
        with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
            conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')


if __name__ == "__main__":
    sys.exit(main())
