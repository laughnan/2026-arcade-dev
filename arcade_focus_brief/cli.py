from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

from .arcade_client import authorize_and_run_tool, build_arcade_client
from .briefing import build_brief, normalize_news_results, sample_news_results


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Build an Arcade-powered focus brief from live news and local priorities."
    )
    parser.add_argument("--topic", default=os.getenv("DEFAULT_BRIEF_TOPIC", "AI agent tooling"))
    parser.add_argument(
        "--context-file",
        default=os.getenv("DEFAULT_CONTEXT_FILE", "data/priorities.example.md"),
        help="Markdown file with local priorities or constraints.",
    )
    parser.add_argument("--dry-run", action="store_true", help="Use sample tool output instead of Arcade.")
    parser.add_argument("--create-doc", action="store_true", help="Create a Google Doc through Arcade.")
    parser.add_argument("--email", action="store_true", help="Email the generated document or brief through Arcade.")
    parser.add_argument("--output", default="brief.md", help="Local file to write the generated brief.")
    return parser.parse_args(argv)


def read_context(path: str) -> str:
    context_path = Path(path)
    if not context_path.exists():
        raise FileNotFoundError(f"Context file not found: {context_path}")
    return context_path.read_text(encoding="utf-8")


def require_env(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


def get_news_results(topic: str, dry_run: bool, client: Any | None, user_id: str | None):
    if dry_run:
        return sample_news_results(topic)

    raw = authorize_and_run_tool(
        client=client,
        tool_name="GoogleNews.SearchNewsStories",
        input={"keywords": topic},
        user_id=user_id or "",
    )
    return normalize_news_results(raw.get("news_results") if isinstance(raw, dict) else raw)


def maybe_create_doc(client: Any, user_id: str, topic: str, brief: str) -> str | None:
    raw = authorize_and_run_tool(
        client=client,
        tool_name="GoogleDocs.CreateDocumentFromText",
        input={"title": f"Focus Brief: {topic}", "text_content": brief},
        user_id=user_id,
    )
    if isinstance(raw, dict):
        return raw.get("documentUrl") or raw.get("url")
    return None


def maybe_email(client: Any, user_id: str, topic: str, body: str) -> Any:
    return authorize_and_run_tool(
        client=client,
        tool_name="Gmail.SendEmail",
        input={"recipient": user_id, "subject": f"Focus Brief: {topic}", "body": body},
        user_id=user_id,
    )


def run(argv: list[str] | None = None) -> int:
    load_dotenv()
    args = parse_args(argv)
    context = read_context(args.context_file)

    client = None
    user_id = None
    if not args.dry_run:
        api_key = require_env("ARCADE_API_KEY")
        user_id = require_env("ARCADE_USER_ID")
        client = build_arcade_client(api_key)

    print(f"[1/4] Building brief for topic: {args.topic}")
    news_items = get_news_results(args.topic, args.dry_run, client, user_id)
    print(f"[2/4] Found {len(news_items)} signal(s)")

    brief = build_brief(args.topic, context, news_items)
    output_path = Path(args.output)
    output_path.write_text(brief, encoding="utf-8")
    print(f"[3/4] Wrote {output_path}")

    doc_url = None
    if args.create_doc:
        if args.dry_run:
            print("[4/4] Skipped Google Doc creation in dry-run mode")
        else:
            doc_url = maybe_create_doc(client, user_id or "", args.topic, brief)
            print(f"[4/4] Created Google Doc: {doc_url or 'URL not returned'}")
    else:
        print("[4/4] Arcade document action not requested")

    if args.email:
        if args.dry_run:
            print("Skipped email in dry-run mode")
        else:
            body = f"Your focus brief is ready: {doc_url}" if doc_url else brief
            maybe_email(client, user_id or "", args.topic, body)
            print(f"Emailed focus brief to {user_id}")

    return 0


def main() -> None:
    try:
        raise SystemExit(run())
    except (FileNotFoundError, RuntimeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()

