from __future__ import annotations

import json
from pathlib import Path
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


def build_create_task_input(
    project_id: str,
    listing: Listing,
    project_metadata: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "project": project_id,
        "name": build_task_name(listing),
        "description": build_task_description(listing),
        "assignee_id": None,
    }
    return payload


def build_api_create_task_input(project_id: str, listing: Listing, project_metadata: dict[str, Any]) -> dict[str, Any]:
    data: dict[str, Any] = {
        "name": build_task_name(listing),
        "notes": build_task_description(listing),
        "projects": [project_id],
    }
    workspace_gid = project_metadata.get("project", {}).get("workspace_gid")
    if workspace_gid:
        data["workspace"] = workspace_gid
    custom_fields = build_custom_fields(listing, project_metadata)
    if custom_fields:
        data["custom_fields"] = custom_fields
    return {
        "mode": "execute",
        "include_optional_fields": ["gid", "permalink_url", "custom_fields"],
        "request_body": json.dumps({"data": data}),
    }


def load_project_metadata(path: str | Path | None) -> dict[str, Any] | None:
    if not path:
        return None
    metadata_path = Path(path)
    if not metadata_path.exists():
        raise FileNotFoundError(f"Asana project metadata file not found: {metadata_path}")
    return json.loads(metadata_path.read_text(encoding="utf-8"))


def build_custom_fields(listing: Listing, project_metadata: dict[str, Any] | None) -> dict[str, Any]:
    if not project_metadata:
        return {}
    field_map = {field.get("name", "").strip().lower(): field for field in project_metadata.get("custom_fields", [])}
    custom_fields: dict[str, Any] = {}

    source_field = field_map.get("source")
    source_gid = enum_option_gid(source_field, listing.source) or enum_option_gid(source_field, "Manual")
    if source_field and source_gid:
        custom_fields[str(source_field["gid"])] = source_gid

    rent_field = field_map.get("rent cost")
    if rent_field and listing.price is not None:
        custom_fields[str(rent_field["gid"])] = listing.price

    neighborhood_field = field_map.get("neighborhood")
    if neighborhood_field and listing.neighborhood != UNKNOWN:
        custom_fields[str(neighborhood_field["gid"])] = listing.neighborhood

    return custom_fields


def enum_option_gid(field: dict[str, Any] | None, option_name: str) -> str | None:
    if not field:
        return None
    normalized = option_name.strip().casefold()
    for option in field.get("enum_options", []):
        if option.get("enabled") is False:
            continue
        if str(option.get("name", "")).strip().casefold() == normalized:
            return str(option.get("gid"))
    return None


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
