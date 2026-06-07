from __future__ import annotations

from dataclasses import dataclass, field

from .asana import build_task_name
from .listings import Listing


@dataclass
class RunSummary:
    parsed: list[Listing] = field(default_factory=list)
    created: list[str] = field(default_factory=list)
    duplicates: list[Listing] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)
    failed: list[str] = field(default_factory=list)


def build_markdown_report(summary: RunSummary, dry_run: bool) -> str:
    lines = [
        "# Apartment Scout Import Report",
        "",
        f"Mode: {'dry run' if dry_run else 'live'}",
        "",
        "## Summary",
        f"- Parsed listings: {len(summary.parsed)}",
        f"- Created tasks: {len(summary.created)}",
        f"- Skipped duplicates: {len(summary.duplicates)}",
        f"- Skipped threads: {len(summary.skipped)}",
        f"- Failed actions: {len(summary.failed)}",
        "",
        "## Listings",
    ]
    if not summary.parsed:
        lines.append("- No listing data was parsed.")
    for listing in summary.parsed:
        lines.extend(
            [
                f"### {build_task_name(listing)}",
                f"- Score: {listing.score}/100",
                f"- URL: {listing.url or 'unknown'}",
                f"- Gmail thread ID: {listing.gmail_thread_id or 'unknown'}",
                f"- Neighborhood: {listing.neighborhood}",
                f"- Beds/Baths: {format_optional(listing.bedrooms)} / {format_optional(listing.bathrooms)}",
                f"- Parking: {listing.parking}",
                f"- Laundry: {listing.laundry}",
                f"- Notes: {', '.join(listing.notes) if listing.notes else 'none'}",
                "",
            ]
        )
    if summary.skipped:
        lines.extend(["## Skipped Threads", *[f"- {item}" for item in summary.skipped], ""])
    if summary.failed:
        lines.extend(["## Failed Actions", *[f"- {item}" for item in summary.failed], ""])
    return "\n".join(lines).rstrip() + "\n"


def format_optional(value: float | None) -> str:
    if value is None:
        return "unknown"
    return str(int(value)) if value.is_integer() else str(value)
