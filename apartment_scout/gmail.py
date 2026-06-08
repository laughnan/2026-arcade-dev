from __future__ import annotations

import re
from typing import Any

from .listings import ParsedEmail


SOURCE_TERMS = {"craigslist", "zillow", "apartments", "apartments.com", "zumper", "hotpads"}


def build_search_inputs(query: str, max_threads: int) -> list[dict[str, Any]]:
    terms = extract_search_terms(query)
    inputs: list[dict[str, Any]] = []

    def add(payload: dict[str, Any]) -> None:
        payload = {**payload, "max_results": max_threads, "exclude_automated": False}
        if payload not in inputs:
            inputs.append(payload)

    if query.strip():
        add({"body": query.strip()})
        add({"subject": query.strip()})
    for term in terms:
        add({"body": term})
        add({"subject": term})
        if term in SOURCE_TERMS or "@" in term or "." in term:
            add({"sender": term})
    return inputs or [{"max_results": max_threads, "exclude_automated": False}]


def extract_search_terms(query: str) -> list[str]:
    cleaned = re.sub(r"\b(?:from|subject|body|newer_than|older_than):\S+", " ", query, flags=re.IGNORECASE)
    terms = re.findall(r"[A-Za-z0-9@.-]{3,}", cleaned.lower())
    return list(dict.fromkeys(terms))


def normalize_search_threads(raw: Any) -> list[dict[str, Any]]:
    if isinstance(raw, list):
        return [item for item in raw if isinstance(item, dict)]
    if isinstance(raw, dict):
        for key in ("threads", "email_threads", "results", "data"):
            value = raw.get(key)
            if isinstance(value, list):
                return [item for item in value if isinstance(item, dict)]
    return []


def thread_id_from_search_result(result: dict[str, Any]) -> str:
    for key in ("id", "thread_id", "threadId", "gmail_thread_id"):
        value = result.get(key)
        if value:
            return str(value)
    return ""


def normalize_thread(raw: Any, fallback_thread_id: str = "") -> ParsedEmail:
    if isinstance(raw, dict):
        thread = raw.get("thread") if isinstance(raw.get("thread"), dict) else raw
        messages = thread.get("messages") if isinstance(thread, dict) else None
        if isinstance(messages, list) and messages:
            subject = first_text(messages, ("subject", "title"))
            sender = first_text(messages, ("from", "sender", "from_email", "fromEmail"))
            body = "\n\n".join(extract_message_body(message) for message in messages if isinstance(message, dict))
        else:
            subject = str(thread.get("subject") or thread.get("title") or "")
            sender = str(thread.get("from") or thread.get("sender") or "")
            body = extract_message_body(thread)
        thread_id = str(thread.get("id") or thread.get("thread_id") or thread.get("threadId") or fallback_thread_id)
        return ParsedEmail(thread_id=thread_id, subject=subject, sender=sender, body=body)
    return ParsedEmail(thread_id=fallback_thread_id, subject="", sender="", body=str(raw or ""))


def first_text(messages: list[dict[str, Any]], keys: tuple[str, ...]) -> str:
    for message in messages:
        for key in keys:
            value = message.get(key)
            if value:
                return str(value)
    return ""


def extract_message_body(message: dict[str, Any]) -> str:
    parts: list[str] = []
    for key in (
        "body",
        "body_text",
        "bodyText",
        "snippet",
        "text",
        "plain",
        "plain_text",
        "plainText",
        "text_content",
        "textContent",
    ):
        value = message.get(key)
        parts.extend(collect_text(value))
    payload = message.get("payload")
    if isinstance(payload, dict):
        parts.extend(collect_text(payload))
    return "\n".join(dict.fromkeys(part for part in parts if part.strip()))


def collect_text(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        parts: list[str] = []
        for key, child in value.items():
            if key.lower() in {"data", "attachmentid", "filename", "mimeType".lower()}:
                continue
            parts.extend(collect_text(child))
        return parts
    if isinstance(value, list):
        parts: list[str] = []
        for child in value:
            parts.extend(collect_text(child))
        return parts
    return []
