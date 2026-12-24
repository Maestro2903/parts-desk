"""Set up real sign-in codes: uv run python -m app.twilio_setup

Asks for the Twilio keys, makes the service that sends codes, texts one to you, and saves the
settings in .env once it worked. The keys are never printed.
"""

import re
import sys
from getpass import getpass
from pathlib import Path

import httpx

ENV = Path(__file__).parents[2] / ".env"
VERIFY = "https://verify.twilio.com/v2/Services"
NAME = "Parts Desk"
REASONS = {
    20003: "Twilio doesn't accept these keys. Copy both again from the Twilio start page.",
    21608: "A trial account only texts numbers verified with Twilio. Verify this one there first.",
    60200: "Twilio says that number isn't valid.",
    60203: "Too many codes were sent to this number. Try again in 10 minutes.",
    60605: "Texts to India are off. In Twilio, open Verify, then Geo permissions, and allow India.",
}


class Refused(Exception):
    pass


def call(http: httpx.Client, method: str, url: str, **data) -> dict:
    answer = http.request(method, url, data=data or None)
    if answer.is_error:
        try:
            found = answer.json()
        except ValueError:
            found = {}
        code = 20003 if answer.status_code == 401 else found.get("code")
        raise Refused(REASONS.get(code) or
                      f"Twilio said no ({code}): {found.get('message', answer.status_code)}")
    return answer.json()


def service(http: httpx.Client) -> str:
    """The one made before, or a new one with 6-digit codes."""
    for found in call(http, "GET", f"{VERIFY}?PageSize=100")["services"]:
        if found["friendly_name"] == NAME and found["code_length"] == 6:
            return found["sid"]
    return call(http, "POST", VERIFY, FriendlyName=NAME, CodeLength="6")["sid"]


def save(path: Path, values: dict[str, str]) -> None:
    text = path.read_text() if path.exists() else ""
    for name, value in values.items():
        line = f"{name}={value}"
        text, changed = re.subn(rf"^{name}=.*$", line, text, flags=re.MULTILINE)
        if not changed:
            text = text.rstrip("\n") + f"\n{line}\n"
    path.write_text(text)
    path.chmod(0o600)


def main() -> None:
    from .main import as_phone

    account = input("Account SID (starts with AC): ").strip()
    token = getpass("Auth token (stays hidden while you paste it): ").strip()
    if not re.fullmatch(r"AC[0-9a-f]{32}", account) or not re.fullmatch(r"[0-9a-f]{32}", token):
        raise Refused("Those don't look right. The SID is AC and 32 characters, the token is 32.")
    with httpx.Client(auth=(account, token), timeout=20) as http:
        who = call(http, "GET", f"https://api.twilio.com/2010-04-01/Accounts/{account}.json")
        if who.get("type") == "Trial":
            print("This is a trial account, so it only texts numbers you verified with Twilio.")
        made = service(http)
        phone = as_phone(input("Your phone number, for a test: "))
        call(http, "POST", f"{VERIFY}/{made}/Verifications", To=phone, Channel="sms")
        code = input("Code from the text: ").strip()
        found = call(http, "POST", f"{VERIFY}/{made}/VerificationCheck", To=phone, Code=code)
        if found["status"] != "approved":
            raise Refused("That isn't the code Twilio sent. Run this again.")
    save(ENV, {"TWILIO_ACCOUNT_SID": account, "TWILIO_AUTH_TOKEN": token,
               "TWILIO_VERIFY_SID": made})
    print(f"It works. The three TWILIO_ settings are saved in {ENV}.")


if __name__ == "__main__":
    try:
        main()
    except (Refused, ValueError, httpx.HTTPError) as error:
        sys.exit(str(error) or "Couldn't reach Twilio. Try again.")
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nStopped. Nothing was saved.")
