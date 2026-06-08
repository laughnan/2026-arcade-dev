import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from apartment_scout.cli import fetch_gmail_threads, parse_args, run


class CliTests(unittest.TestCase):
    def test_agent_timeout_defaults_to_two_minutes(self):
        with patch.dict(os.environ, {}, clear=True):
            args = parse_args([])

        self.assertEqual(args.agent_timeout, 120)

    def test_openai_model_defaults_to_env_or_none_for_agent_default(self):
        with patch.dict(os.environ, {}, clear=True):
            args = parse_args([])

        self.assertIsNone(args.openai_model)

    def test_fixture_mode_writes_report_without_arcade_credentials(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            output = Path(tmpdir) / "report.md"
            with patch("apartment_scout.cli.load_dotenv", lambda: None), patch.dict(os.environ, {}, clear=True):
                result = run(["--fixture", "--dry-run", "--output", str(output)])

            self.assertEqual(result, 0)
            report = output.read_text(encoding="utf-8")
            self.assertIn("# Apartment Scout Import Report", report)
            self.assertIn("Craigslist", report)

    def test_missing_arcade_api_key_in_live_mode_returns_clear_error(self):
        with patch("apartment_scout.cli.load_dotenv", lambda: None), patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(RuntimeError, "ARCADE_API_KEY"):
                run(["--query", "apartment", "--max-threads", "1"])

    def test_missing_asana_project_id_in_write_mode_returns_clear_error(self):
        env = {"ARCADE_API_KEY": "test-key", "ARCADE_USER_ID": "user@example.com"}
        with patch("apartment_scout.cli.load_dotenv", lambda: None), patch.dict(os.environ, env, clear=True):
            with self.assertRaisesRegex(RuntimeError, "ASANA_PROJECT_ID"):
                run(["--query", "apartment", "--max-threads", "1"])

    def test_live_gmail_dry_run_does_not_require_asana_project_id(self):
        env = {"ARCADE_API_KEY": "test-key", "ARCADE_USER_ID": "user@example.com"}
        with (
            tempfile.TemporaryDirectory() as tmpdir,
            patch("apartment_scout.cli.load_dotenv", lambda: None),
            patch.dict(os.environ, env, clear=True),
            patch("apartment_scout.cli.build_arcade_client", return_value=object()),
            patch("apartment_scout.cli.fetch_gmail_threads", return_value=[]),
        ):
            output = Path(tmpdir) / "report.md"
            result = run(["--dry-run", "--query", "apartment", "--max-threads", "1", "--output", str(output)])

        self.assertEqual(result, 0)

    def test_agent_parse_requires_openai_api_key_before_loading_threads(self):
        with (
            patch("apartment_scout.cli.load_dotenv", lambda: None),
            patch.dict(os.environ, {}, clear=True),
            patch("apartment_scout.cli.load_fixture") as load_fixture,
        ):
            with self.assertRaisesRegex(RuntimeError, "OPENAI_API_KEY"):
                run(["--fixture", "--dry-run", "--agent-parse"])

        load_fixture.assert_not_called()

    def test_fetch_gmail_threads_searches_body_subject_and_sender_terms(self):
        calls = []

        def fake_tool(client, tool_name, input, user_id):
            calls.append(input)
            if tool_name == "Gmail.SearchThreads":
                if input.get("subject") == "craigslist":
                    return {"threads": [{"id": "thread-1"}]}
                return {"threads": []}
            if tool_name == "Gmail.GetThread":
                return {"id": input["thread_id"], "subject": "1BR - $3,000", "sender": "craigslist"}
            raise AssertionError(tool_name)

        with patch("apartment_scout.cli.authorize_and_run_tool", fake_tool):
            emails = fetch_gmail_threads(object(), "user@example.com", "craigslist apartment", 5)

        self.assertEqual(len(emails), 1)
        self.assertIn({"subject": "craigslist", "max_results": 5, "exclude_automated": False}, calls)


if __name__ == "__main__":
    unittest.main()
