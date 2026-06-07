import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from apartment_scout.cli import run


class CliTests(unittest.TestCase):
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


if __name__ == "__main__":
    unittest.main()
