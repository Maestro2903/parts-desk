import httpx
import pytest

from app import twilio_setup as setup

ACCOUNT, TOKEN = "AC" + "0" * 32, "1" * 32


@pytest.fixture
def run(monkeypatch, tmp_path):
    """Run it with typed answers against a stand-in Twilio."""
    env, calls, real = tmp_path / ".env", [], httpx.Client
    env.write_text("STAFF_API_TOKEN=keep\nTWILIO_AUTH_TOKEN=\n")

    def go(services=(), sends=None, code="424242", trial=False):
        def twilio(request):
            path, body = request.url.path, request.content.decode()
            calls.append((request.method, path, body))
            if path.startswith("/2010"):
                return httpx.Response(200, json={"type": "Trial" if trial else "Full"})
            if path.endswith("/Verifications"):
                return sends or httpx.Response(201, json={"status": "pending"})
            if path.endswith("/VerificationCheck"):
                good = "Code=424242" in body
                return httpx.Response(200, json={"status": "approved" if good else "pending"})
            if request.method == "GET":
                return httpx.Response(200, json={"services": list(services)})
            return httpx.Response(201, json={"sid": "VAnew"})
        typed = iter([ACCOUNT, "98765 43210", code])
        monkeypatch.setattr("builtins.input", lambda _: next(typed))
        monkeypatch.setattr(setup, "getpass", lambda _: TOKEN)
        monkeypatch.setattr(setup, "ENV", env)
        monkeypatch.setattr(httpx, "Client", lambda **k: real(
            transport=httpx.MockTransport(twilio), **k))
        setup.main()
    return go, env, calls


def test_it_makes_the_service_and_saves_the_keys(run, capsys):
    go, env, calls = run
    go()
    assert env.read_text() == (f"STAFF_API_TOKEN=keep\nTWILIO_AUTH_TOKEN={TOKEN}\n"
                               f"TWILIO_ACCOUNT_SID={ACCOUNT}\nTWILIO_VERIFY_SID=VAnew\n")
    assert ("POST", "/v2/Services", "FriendlyName=Parts+Desk&CodeLength=6") in calls
    assert TOKEN not in capsys.readouterr().out


def test_it_uses_the_service_made_before(run):
    go, env, calls = run
    go(services=[{"friendly_name": "Parts Desk", "code_length": 6, "sid": "VAold"}])
    assert "TWILIO_VERIFY_SID=VAold" in env.read_text()
    assert not [c for c in calls if c[:2] == ("POST", "/v2/Services")]


@pytest.mark.parametrize("problem, says", [
    ({"code": "111111"}, "isn't the code"),
    ({"sends": httpx.Response(400, json={"code": 21608})}, "trial account"),
    ({"sends": httpx.Response(403, json={"code": 60605})}, "allow India"),
    ({"sends": httpx.Response(401, text="")}, "doesn't accept")])
def test_nothing_is_saved_until_a_code_works(run, problem, says):
    go, env, _ = run
    before = env.read_text()
    with pytest.raises(setup.Refused, match=says):
        go(**problem)
    assert env.read_text() == before
