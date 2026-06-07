from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

from .arcade_client import authorize_and_run_tool, build_arcade_client
from .asana import build_create_task_input, build_task_name, is_duplicate_listing, normalize_tasks
from .gmail import normalize_search_threads, normalize_thread, thread_id_from_search_result
from .listings import ParsedEmail, parse_listing
from .report import RunSummary, build_markdown_report


DEFAULT_QUERY = "apartment craigslist rental"
DEFAULT_FIXTURE = Path("fixtures/craigslist_listing_email.txt")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Import apartment-listing Gmail threads into Asana.")
    parser.add_argument("--query", default=os.getenv("APARTMENT_SEARCH_QUERY", DEFAULT_QUERY))
    parser.add_argument("--max-threads", type=int, default=int(os.getenv("MAX_THREADS", "10")))
    parser.add_argument("--dry-run", action="store_true", help="Write a local report without creating Asana tasks.")
    parser.add_argument("--fixture", nargs="?", const=str(DEFAULT_FIXTURE), help="Parse a local fixture email file.")
    parser.add_argument("--output", default="apartment-import-report.md", help="Markdown report path.")
    return parser.parse_args(argv)


def require_env(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


def load_fixture(path: str) -> ParsedEmail:
    fixture_path = Path(path)
    if not fixture_path.exists():
        raise FileNotFoundError(f"Fixture file not found: {fixture_path}")
    raw = fixture_path.read_text(encoding="utf-8")
    subject = ""
    sender = ""
    body_lines: list[str] = []
    for line in raw.splitlines():
        if line.lower().startswith("subject:"):
            subject = line.split(":", 1)[1].strip()
        elif line.lower().startswith("from:"):
            sender = line.split(":", 1)[1].strip()
        else:
            body_lines.append(line)
    return ParsedEmail(thread_id=f"fixture:{fixture_path.name}", subject=subject, sender=sender, body="\n".join(body_lines))


def fetch_gmail_threads(client: Any, user_id: str, query: str, max_threads: int) -> list[ParsedEmail]:
    raw_search = authorize_and_run_tool(
        client=client,
        tool_name="Gmail.SearchThreads",
        input={"body": query, "max_results": max_threads, "exclude_automated": False},
        user_id=user_id,
    )
    results = normalize_search_threads(raw_search)
    emails: list[ParsedEmail] = []
    for result in results[:max_threads]:
        thread_id = thread_id_from_search_result(result)
        if not thread_id:
            continue
        raw_thread = authorize_and_run_tool(
            client=client,
            tool_name="Gmail.GetThread",
            input={"thread_id": thread_id},
            user_id=user_id,
        )
        emails.append(normalize_thread(raw_thread, fallback_thread_id=thread_id))
    return emails


def fetch_existing_asana_tasks(client: Any, user_id: str, project_id: str) -> tuple[list[dict[str, Any]], str | None]:
    tool_attempts = (
        ("Asana.GetTasksWithoutId", {"project": project_id}),
        ("Asana.SearchTasks", {"project": project_id}),
    )
    errors: list[str] = []
    for tool_name, input_payload in tool_attempts:
        try:
            raw = authorize_and_run_tool(client=client, tool_name=tool_name, input=input_payload, user_id=user_id)
            return normalize_tasks(raw), None
        except Exception as exc:  # pragma: no cover - live Arcade behavior only
            errors.append(f"{tool_name}: {exc}")
    return [], "; ".join(errors)


def create_asana_task(client: Any, user_id: str, project_id: str, listing) -> str:
    raw = authorize_and_run_tool(
        client=client,
        tool_name="Asana.CreateTask",
        input=build_create_task_input(project_id, listing),
        user_id=user_id,
    )
    if isinstance(raw, dict):
        return str(raw.get("permalink_url") or raw.get("permalinkUrl") or raw.get("gid") or raw.get("id") or "created")
    return "created"


def run(argv: list[str] | None = None) -> int:
    load_dotenv()
    args = parse_args(argv)
    summary = RunSummary()

    use_gmail = not args.fixture
    write_asana = not args.dry_run
    client = None
    user_id = ""
    project_id = ""

    if use_gmail or write_asana:
        api_key = require_env("ARCADE_API_KEY")
        user_id = require_env("ARCADE_USER_ID")
        client = build_arcade_client(api_key)
    if write_asana:
        project_id = require_env("ASANA_PROJECT_ID")

    print("[1/4] Loading candidate Gmail threads")
    if args.fixture:
        emails = [load_fixture(args.fixture)]
    else:
        emails = fetch_gmail_threads(client, user_id, args.query, args.max_threads)
    print(f"[2/4] Loaded {len(emails)} thread(s)")

    for email in emails:
        listing = parse_listing(email)
        if listing is None:
            summary.skipped.append(f"{email.thread_id or 'unknown'}: not enough listing data")
            continue
        summary.parsed.append(listing)

    existing_tasks: list[dict[str, Any]] = []
    duplicate_note = None
    if write_asana and summary.parsed:
        existing_tasks, duplicate_note = fetch_existing_asana_tasks(client, user_id, project_id)
        if duplicate_note:
            summary.failed.append(f"Duplicate check best-effort only: {duplicate_note}")

    print(f"[3/4] Parsed {len(summary.parsed)} listing(s)")
    for listing in summary.parsed:
        if write_asana and is_duplicate_listing(listing, existing_tasks):
            summary.duplicates.append(listing)
            print(f"Skipped duplicate: {build_task_name(listing)}")
            continue
        if write_asana:
            try:
                created_ref = create_asana_task(client, user_id, project_id, listing)
                summary.created.append(created_ref)
                print(f"Created Asana task: {build_task_name(listing)}")
            except Exception as exc:  # pragma: no cover - live Arcade behavior only
                summary.failed.append(f"{build_task_name(listing)}: {exc}")
        else:
            print(f"Dry run listing: {build_task_name(listing)}")

    report = build_markdown_report(summary, dry_run=not write_asana)
    output_path = Path(args.output)
    output_path.write_text(report, encoding="utf-8")
    print(f"[4/4] Wrote {output_path}")

    if summary.failed:
        print("Completed with warnings:")
        for item in summary.failed:
            print(f"- {item}")
    return 0


def main() -> None:
    try:
        raise SystemExit(run())
    except (FileNotFoundError, RuntimeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
