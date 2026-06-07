from __future__ import annotations

from typing import Any

from .listings import Listing, UNKNOWN


def build_task_name(listing: Listing) -> str:
    subject = listing.title if listing.title != UNKNOWN else listing.neighborhood
    if subject == UNKNOWN:
        subject = "Apartment listing"
    return f"[{listing.source}] {listing.price_label} - {subject}"


def build_task_description(listing: Listing) -> str:
    rows = [
        ("Source", listing.source),
        ("Listing URL", listing.url or UNKNOWN),
        ("Price", listing.price_label),
        ("Neighborhood", listing.neighborhood),
        ("Bedrooms", format_number(listing.bedrooms)),
        ("Bathrooms", format_number(listing.bathrooms)),
        ("Parking", listing.parking),
        ("Laundry", listing.laundry),
        ("Pet Policy", listing.pet_policy),
        ("Availability", listing.availability),
        ("Contact", listing.contact),
        ("Match Score", f"{listing.score}/100"),
        ("Gmail Thread ID", listing.gmail_thread_id or UNKNOWN),
    ]
    lines = [
        "Apartment Scout import",
        "",
        "| Field | Value |",
        "| --- | --- |",
    ]
    lines.extend(f"| {field} | {escape_table(value)} |" for field, value in rows)
    lines.extend(
        [
            "",
            "Match notes:",
            *[f"- {note}" for note in listing.notes or ("No scoring notes.",)],
            "",
            "Source email summary:",
            listing.source_summary or UNKNOWN,
        ]
    )
    return "\n".join(lines)


def build_create_task_input(project_id: str, listing: Listing) -> dict[str, Any]:
    return {
        "project": project_id,
        "name": build_task_name(listing),
        "description": build_task_description(listing),
    }


def is_duplicate_listing(listing: Listing, tasks: list[dict[str, Any]]) -> bool:
    identifiers = [value for value in (listing.url, listing.gmail_thread_id) if value]
    if not identifiers:
        return False
    for task in tasks:
        haystack = " ".join(
            str(task.get(key) or "") for key in ("name", "notes", "description", "permalink_url", "permalinkUrl")
        )
        if any(identifier in haystack for identifier in identifiers):
            return True
    return False


def normalize_tasks(raw: Any) -> list[dict[str, Any]]:
    if isinstance(raw, list):
        return [task for task in raw if isinstance(task, dict)]
    if isinstance(raw, dict):
        for key in ("tasks", "data", "results"):
            value = raw.get(key)
            if isinstance(value, list):
                return [task for task in value if isinstance(task, dict)]
    return []


def format_number(value: float | None) -> str:
    if value is None:
        return UNKNOWN
    return str(int(value)) if value.is_integer() else str(value)


def escape_table(value: object) -> str:
    return str(value).replace("|", "\\|").replace("\n", " ")
