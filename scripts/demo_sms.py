"""Optional DailyHello classroom SMS. Offline preview unless --check or --send is explicit."""

import argparse
import json
import re
import sys
import warnings
from datetime import datetime, timedelta, timezone
from getpass import GetPassWarning, getpass
from http.client import HTTPConnection, HTTPException, HTTPSConnection
from pathlib import Path
from urllib.parse import urlsplit


SGT = timezone(timedelta(hours=8))
LOCK_DIR = Path(__file__).resolve().parents[1] / "output" / "demo-sms"
MESSAGE = "DailyHello demo: a fictional check-in was missed. Practise replying on the family page."
PROVIDER = "https://textbelt.com"


class Stop(Exception):
    """Only these messages are safe to print. Never echo an upstream response or credentials."""


def api_origin(value):
    url = urlsplit(value)
    local = url.hostname in {"127.0.0.1", "localhost", "::1"}
    if (not url.hostname or url.username is not None or url.path not in ("", "/") or url.query or url.fragment
            or url.scheme != "https" and not (local and url.scheme == "http")
            or any(c.isspace() or c == "\\" for c in value) or url.port == 0):
        raise argparse.ArgumentTypeError("Use a trusted HTTPS origin or a loopback HTTP origin only.")
    return value.rstrip("/")


def request_json(origin, path, *, data=None, token=None):
    """One request. No redirects, retries, shared headers or proxy configuration."""
    url = urlsplit(origin)
    connect = HTTPSConnection if url.scheme == "https" else HTTPConnection
    conn = connect(url.hostname, url.port, timeout=12)
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        conn.request("POST" if data is not None else "GET", path,
                     body=json.dumps(data) if data is not None else None, headers=headers)
        response = conn.getresponse()
        if response.status != 200:
            raise HTTPException()
        return json.loads(response.read(1_000_000))
    finally:
        conn.close()


def sg_time(stamp):
    parsed = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise Stop("The demo time is missing a time zone.")
    return parsed.astimezone(SGT)


def pending_case(origin, token):
    clock = request_json(origin, "/api/demo-clock", token=token)
    if clock["is_demo"] is not True:
        raise Stop("This command works only with a demo centre.")
    now = sg_time(clock["now"])
    people = request_json(origin, "/api/family/seniors", token=token)
    # Messages have no case ID. Only the single-resident demo account is unambiguous.
    if len(people) != 1 or people[0]["name"] != "Lim Boon Huat":
        raise Stop("The single-resident family demo is required.")
    person = people[0]
    case = person["open_escalation_id"]
    waiting = any(day["day"] == now.date().isoformat() and day["state"] == "FAMILY_ALERTED"
                  for day in person["days"])
    if not waiting or type(case) is not int or case <= 0 or person["family_reply"] is not None:
        raise Stop("No open case waiting for a family response. Check the 10:00 scene.")
    # FAMILY_ALERTED alone can be inferred from the clock before the tick writes a notice.
    inbox = request_json(origin, "/api/me/messages", token=token)
    for item in inbox:
        if item["channel"] == "sms" and person["name"] in item["body"]:
            at = sg_time(item["created_at"])
            if at.date() == now.date() and at <= now:
                return case, at
    raise Stop("No pending family notice for today's demo. Check the 10:00 scene before the family replies.")


def attempt_file():
    # The rehearsal clock and reset button must never renew the free allowance.
    return LOCK_DIR / (datetime.now(SGT).date().isoformat() + ".attempt")


def run(args):
    if not sys.stdin.isatty():
        raise Stop("Use an interactive terminal for the demo. No batch sending.")
    if args.send and attempt_file().exists():
        raise Stop("Today's local SMS attempt is already used. Continue with in-app notices.")
    print(f"Demo API: {args.api}")
    password = getpass("Demo password for meiling@example.com: ")
    if not password:
        raise Stop("Cancelled.")
    login = request_json(args.api, "/api/auth/login", data={"email": "meiling@example.com", "password": password})
    token = login["access_token"]
    if login["user"]["role"] != "family" or not token:
        raise Stop("The demo family account is required.")
    case = pending_case(args.api, token)
    if args.check:
        print("Demo family notice ready. No phone number requested or SMS service contacted.")
        return

    print("One test only. Textbelt will receive your own number and the text above. Check your carrier terms.")
    phone = getpass("Your Singapore mobile (+65 and eight digits): ").strip()
    if not re.fullmatch(r"\+65[89][0-9]{7}", phone) or phone.startswith("+658000000"):
        raise Stop("Use your own +65 mobile number, excluding the fictional demo numbers.")
    confirmation = f"SEND {phone[-4:]}"
    if input("To opt in for your own number, type SEND, a space and its last four digits: ") != confirmation:
        raise Stop("Cancelled.")
    if pending_case(args.api, token) != case:
        raise Stop("The case changed during confirmation. No SMS requested.")

    # Reserve before the POST. Even an ambiguous timeout consumes the single local attempt.
    LOCK_DIR.mkdir(parents=True, exist_ok=True)
    try:
        attempt_file().touch(mode=0o600, exist_ok=False)
    except FileExistsError:
        raise Stop("Today's local SMS attempt is already used. Continue with in-app notices.") from None
    try:
        result = request_json(PROVIDER, "/text", data={"phone": phone, "message": MESSAGE, "key": "textbelt"})
    except (HTTPException, OSError, ValueError):
        raise Stop("SMS outcome unknown. No retry. Continue with in-app notices.") from None
    if not isinstance(result, dict) or result.get("success") is not True or not result.get("textId"):
        raise Stop("Textbelt did not confirm acceptance. No retry or paid fallback. Use in-app notices.")
    print("Textbelt accepted the request. Delivery is unconfirmed. Check your phone.")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--check", action="store_true", help="check only the demo family case")
    modes.add_argument("--send", action="store_true", help="confirm one free test to your own phone")
    parser.add_argument("--api", type=api_origin, default="http://127.0.0.1:8102", help="DailyHello core API origin")
    args = parser.parse_args(argv)
    print(MESSAGE)
    if not args.check and not args.send:
        print("Offline preview only. No network requests.")
        return 0
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", GetPassWarning)
            run(args)
    except Stop as exc:
        print(exc, file=sys.stderr)
        return 1
    except (KeyboardInterrupt, EOFError, GetPassWarning, OSError, HTTPException, ValueError, KeyError, TypeError,
            AttributeError):
        print("Stopped. Check the terminal, demo API and local attempt file. No automatic retry.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
