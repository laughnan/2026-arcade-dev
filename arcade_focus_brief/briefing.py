from __future__ import annotations

from dataclasses import dataclass
from textwrap import shorten
from typing import Iterable


@dataclass(frozen=True)
class NewsItem:
    title: str
    source: str = "Unknown source"
    link: str = ""
    summary: str = ""


def normalize_news_results(raw_results: object) -> list[NewsItem]:
    if not isinstance(raw_results, list):
        return []

    items: list[NewsItem] = []
    for result in raw_results:
        if not isinstance(result, dict):
            continue
        title = str(result.get("title") or "").strip()
        if not title:
            continue
        items.append(
            NewsItem(
                title=title,
                source=str(result.get("source") or "Unknown source").strip(),
                link=str(result.get("link") or result.get("url") or "").strip(),
                summary=str(result.get("summary") or result.get("snippet") or "").strip(),
            )
        )
    return items


def build_brief(topic: str, context: str, news_items: Iterable[NewsItem]) -> str:
    items = list(news_items)
    lines = [
        f"# Focus Brief: {topic}",
        "",
        "## Local Context",
        context.strip() or "No local context file was provided.",
        "",
        "## Current Signals",
    ]

    if not items:
        lines.append("- No news results were returned. Use the local context to choose the next small action.")
    else:
        for index, item in enumerate(items[:5], start=1):
            detail = shorten(item.summary, width=180, placeholder="...") if item.summary else "No summary returned."
            link = f" ({item.link})" if item.link else ""
            lines.append(f"{index}. {item.source}: {item.title}{link}")
            lines.append(f"   - Signal: {detail}")

    lines.extend(
        [
            "",
            "## Recommended Next Actions",
            "- Pick one signal that maps directly to the local priorities.",
            "- Turn it into a demo-sized task that can be completed and explained in under 30 minutes.",
            "- Capture the Arcade tool calls and final artifact in the demo notes.",
        ]
    )
    return "\n".join(lines)


def sample_news_results(topic: str) -> list[NewsItem]:
    return [
        NewsItem(
            source="Sample",
            title=f"New examples show practical uses for {topic}",
            link="https://example.com/sample-arcade-signal",
            summary="A placeholder result for local dry runs before Arcade credentials are configured.",
        ),
        NewsItem(
            source="Sample",
            title="Developers are focusing on auth, traces, and reliable tool execution",
            link="https://example.com/sample-agent-platforms",
            summary="A second placeholder result that exercises the brief renderer without network access.",
        ),
    ]

