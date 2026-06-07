from __future__ import annotations

from typing import Any

from .listings import ParsedEmail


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
    parts = []
    for key in ("body", "body_text", "bodyText", "snippet", "text", "plain"):
        value = message.get(key)
        if value:
            parts.append(str(value))
    payload = message.get("payload")
    if isinstance(payload, dict):
        for key in ("body", "text", "snippet"):
            value = payload.get(key)
            if value:
                parts.append(str(value))
    return "\n".join(parts)
