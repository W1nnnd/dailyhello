"""Offline checks for the optional SMS demo. No real accounts, phones or providers."""

import io
import tempfile
import unittest
from contextlib import ExitStack, redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

import demo_sms as sms


LOCAL = "http://127.0.0.1:8102"
REMOTE = "https://demo.example.com"
PHONE = "+6590001234"  # Only ever passed to a mock.
PASSWORD = "mock-secret"
TOKEN = "mock-access-token"


class DemoSmsTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.locks = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        stack.enter_context(patch.object(sms, "LOCK_DIR", self.locks))
        stack.enter_context(patch.object(sms.sys.stdin, "isatty", return_value=True))
        self.request = stack.enter_context(patch.object(sms, "request_json", side_effect=self.respond))
        self.getpass = stack.enter_context(patch.object(sms, "getpass"))
        self.confirm = stack.enter_context(patch("builtins.input", return_value="SEND 1234"))
        self.output = io.StringIO()
        stack.enter_context(redirect_stdout(self.output))
        stack.enter_context(redirect_stderr(self.output))

        self.origin = LOCAL
        self.user = {"id": 7, "role": "family", "name": "Lim Mei Ling", "centre_id": 1, "language": "en"}
        self.clock = {"is_demo": True, "now": "2026-12-18T10:05:00+08:00", "offset_minutes": 125}
        self.day = {"day": "2026-12-18", "state": "FAMILY_ALERTED", "checked_in_at": None}
        self.senior = {"senior_id": 18, "name": "Lim Boon Huat", "days": [self.day],
                       "open_escalation_id": 97, "family_reply": None}
        self.people = [self.senior]
        self.notice = {"id": 1, "channel": "sms", "created_at": "2026-12-18T02:00:00Z", "read_at": None,
                       "body": "DailyHello: Lim Boon Huat has not checked in today. "
                               "Please reply in the app once you have reached them."}
        self.sent = []
        self.result = {"success": True, "textId": "test"}

    def respond(self, origin, path, *, data=None, token=None):
        if path == "/text":
            self.assertEqual(origin, "https://textbelt.com")
            self.assertIsNone(token)
            self.sent.append(data)
            if isinstance(self.result, Exception):
                raise self.result
            return self.result
        self.assertEqual(origin, self.origin)
        if path == "/api/auth/login":
            self.assertIsNone(token)
            self.assertEqual(data, {"email": "meiling@example.com", "password": PASSWORD})
            return {"access_token": TOKEN, "token_type": "bearer", "user": self.user}
        self.assertEqual(token, TOKEN)
        self.assertIsNone(data)
        return {
            "/api/demo-clock": self.clock,
            "/api/family/seniors": self.people,
            "/api/me/messages": [dict(self.notice, id=2, channel="in_app"), self.notice],
        }[path]

    def cli(self, *args, phone=PHONE):
        self.getpass.side_effect = [PASSWORD, phone]
        try:
            return sms.main(list(args))
        except SystemExit as exc:  # argparse errors
            return exc.code

    def test_preview_is_offline(self):
        self.assertEqual(self.cli(), 0)
        self.request.assert_not_called()
        self.getpass.assert_not_called()
        self.confirm.assert_not_called()
        self.assertFalse(list(self.locks.iterdir()))

    def test_invalid_arguments_stop_before_login(self):
        self.assertNotEqual(self.cli("--check", "--send"), 0)
        for origin in ("http://demo.example.com", "https://user:pass@example.com", REMOTE + "/api"):
            with self.subTest(origin=origin):
                self.assertNotEqual(self.cli("--check", "--api", origin), 0)
        self.request.assert_not_called()
        self.getpass.assert_not_called()

    def test_piped_input_cannot_send(self):
        sms.sys.stdin.isatty.return_value = False
        self.assertNotEqual(self.cli("--send"), 0)
        self.request.assert_not_called()
        self.getpass.assert_not_called()

    def test_check_accepts_https_but_never_sends_or_takes_the_lock(self):
        self.origin = REMOTE
        self.assertEqual(self.cli("--check", "--api", REMOTE), 0)
        self.assertEqual(self.getpass.call_count, 1)
        self.confirm.assert_not_called()
        self.assertFalse(self.sent)
        self.assertFalse(list(self.locks.iterdir()))

    def test_requires_an_unanswered_case_for_the_expected_demo_family_today(self):
        for obj, change in (
            (self.user, {"role": "staff"}), (self.clock, {"is_demo": False}),
            (self.senior, {"name": "Another Senior"}), (self.senior, {"open_escalation_id": None}),
            (self.senior, {"open_escalation_id": 0}), (self.senior, {"open_escalation_id": True}),
            (self.senior, {"family_reply": "not_reached"}), (self.day, {"day": "2026-12-17"}),
            (self.day, {"state": "CENTRE_ALERTED"}), (self.day, {"state": "CLOSED"}),
        ):
            with self.subTest(change=change), patch.dict(obj, change):
                self.assertNotEqual(self.cli("--check"), 0)
        self.assertFalse(self.sent)

    def test_requires_a_current_sms_even_when_family_status_looks_ready(self):
        for change in ({"channel": "in_app"}, {"body": "A different resident missed check-in."},
                       {"created_at": "2026-12-17T15:59:59Z"},
                       {"created_at": "2026-12-18T02:06:00Z"}):
            with self.subTest(change=change), patch.dict(self.notice, change):
                self.assertNotEqual(self.cli("--check"), 0)
        self.assertFalse(self.sent)

    def test_ambiguous_family_links_stop_before_the_phone_prompt(self):
        self.people.append(dict(self.senior, senior_id=21))
        self.assertNotEqual(self.cli("--send"), 0)
        self.assertEqual(self.getpass.call_count, 1)
        self.assertFalse(self.sent)

    def test_invalid_or_seed_numbers_do_not_reach_the_provider(self):
        for phone in ("+6580000001", "+6580000008", "+6560001234", "+659000123", "+65900012345"):
            with self.subTest(phone=phone):
                self.assertNotEqual(self.cli("--send", phone=phone), 0)
        self.confirm.assert_not_called()
        self.assertFalse(self.sent)

    def test_wrong_confirmation_does_not_consume_the_daily_attempt(self):
        self.confirm.return_value = "SEND 9999"
        self.assertNotEqual(self.cli("--send"), 0)
        self.confirm.assert_called_once()
        self.assertFalse(self.sent)
        self.assertFalse(list(self.locks.iterdir()))

    def test_rechecks_the_case_after_confirmation(self):
        def close_case(_prompt):
            self.day["state"] = "CLOSED"
            return "SEND 1234"

        self.confirm.side_effect = close_case
        self.assertNotEqual(self.cli("--send"), 0)
        self.confirm.assert_called_once()
        self.assertFalse(self.sent)

    def test_only_one_generic_message_and_no_private_fields(self):
        self.assertEqual(self.cli("--send"), 0)
        self.confirm.assert_called_once()
        self.assertIn("Delivery is unconfirmed", self.output.getvalue())
        self.assertEqual(len(self.sent), 1)
        payload = self.sent[0]
        self.assertEqual(set(payload), {"phone", "message", "key"})
        self.assertEqual((payload["phone"], payload["key"]), (PHONE, "textbelt"))
        self.assertTrue(payload["message"].strip())
        for value in (PASSWORD, TOKEN, PHONE, self.user["name"], self.senior["name"]):
            self.assertNotIn(value, payload["message"])
            self.assertNotIn(value, self.output.getvalue())
        self.assertNotEqual(self.cli("--send"), 0)
        self.assertEqual(len(self.sent), 1)

    def test_provider_refusal_is_not_retried(self):
        self.result = {"success": False, "error": "No quota for " + PHONE}
        self.assertNotEqual(self.cli("--send"), 0)
        self.assertNotIn(PHONE, self.output.getvalue())
        self.assertEqual(len(self.sent), 1)

    def test_duplicate_attempt_during_confirmation_is_blocked(self):
        def competing_send(_prompt):
            sms.attempt_file().touch()
            return "SEND 1234"

        self.confirm.side_effect = competing_send
        self.assertNotEqual(self.cli("--send"), 0)
        self.assertFalse(self.sent)

    def test_timeout_consumes_the_attempt_without_exposing_the_error(self):
        self.result = TimeoutError(PHONE)
        self.assertNotEqual(self.cli("--send"), 0)
        self.assertNotEqual(self.cli("--send"), 0)
        self.assertNotIn(PHONE, self.output.getvalue())
        self.assertEqual(len(self.sent), 1)


class TransportTests(unittest.TestCase):
    def test_never_forward_a_number_or_password_to_a_redirect(self):
        with patch.object(sms, "HTTPSConnection") as connect:
            connection = connect.return_value
            connection.getresponse.return_value.status = 307
            with self.assertRaises(sms.HTTPException):
                sms.request_json(REMOTE, "/text", data={"phone": PHONE})
            connection.request.assert_called_once()
            self.assertNotIn("Authorization", connection.request.call_args.kwargs["headers"])
            connection.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
