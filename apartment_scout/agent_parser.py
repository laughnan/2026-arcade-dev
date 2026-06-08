from __future__ import annotations

import os
import signal
from typing import Any

from pydantic import BaseModel, Field

from .listings import Listing, ParsedEmail, Preferences, UNKNOWN, normalize_text, score_listing


class AgentListing(BaseModel):
    title: str = Field(default=UNKNOWN)
    source: str = Field(default=UNKNOWN)
    url: str = Field(default="")
    price: int | None = Field(default=None)
    neighborhood: str = Field(default=UNKNOWN)
    bedrooms: float | None = Field(default=None)
    bathrooms: float | None = Field(default=None)
    parking: str = Field(default=UNKNOWN)
    laundry: str = Field(default=UNKNOWN)
    pet_policy: str = Field(default=UNKNOWN)
    availability: str = Field(default=UNKNOWN)
    contact: str = Field(default=UNKNOWN)
    notes: list[str] = Field(default_factory=list)


class AgentListingBatch(BaseModel):
    listings: list[AgentListing] = Field(default_factory=list)


def parse_listings_with_agent(
    email: ParsedEmail,
    preferences: Preferences | None = None,
    model: str | None = None,
    timeout_seconds: int = 45,
) -> list[Listing]:
    if not os.getenv("OPENAI_API_KEY", "").strip():
        raise RuntimeError(missing_openai_key_message())

    from agents import Agent, Runner

    agent = Agent(
        name="Apartment listing extractor",
        model=model or os.getenv("OPENAI_MODEL", "gpt-5.4"),
        instructions=(
            "Extract individual apartment rental listings from email text. "
            "Many inputs are digest emails from Craigslist, Zillow, Apartments.com, or similar services. "
            "Return one listing per actual rental unit or listing URL, not one row for the digest itself. "
            "Use only facts present in the email. If a field is missing, use unknown or null. "
            "Normalize parking to included, available, none, or unknown. "
            "Normalize laundry to in-unit, in-building, none, or unknown. "
            "Use integer monthly rent in USD for price. Do not invent contact details."
        ),
        output_type=AgentListingBatch,
    )
    prompt = build_agent_prompt(email)
    result = run_agent_with_timeout(agent, prompt, timeout_seconds)
    batch = coerce_agent_batch(result.final_output)
    return agent_batch_to_listings(batch, email, preferences or Preferences())


def run_agent_with_timeout(agent: Any, prompt: str, timeout_seconds: int) -> Any:
    from agents import Runner

    if timeout_seconds <= 0:
        return Runner.run_sync(agent, prompt, max_turns=3)

    def timeout_handler(_signum: int, _frame: Any) -> None:
        raise TimeoutError(f"OpenAI agent parse timed out after {timeout_seconds} seconds")

    previous_handler = signal.signal(signal.SIGALRM, timeout_handler)
    signal.alarm(timeout_seconds)
    try:
        return Runner.run_sync(agent, prompt, max_turns=3)
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, previous_handler)


def build_agent_prompt(email: ParsedEmail) -> str:
    body = normalize_text(email.body)
    if len(body) > 18000:
        body = body[:18000]
    return "\n".join(
        [
            f"Gmail thread ID: {email.thread_id}",
            f"Subject: {email.subject}",
            f"Sender: {email.sender}",
            "",
            "Email body:",
            body,
        ]
    )


def coerce_agent_batch(value: Any) -> AgentListingBatch:
    if isinstance(value, AgentListingBatch):
        return value
    if isinstance(value, dict):
        return AgentListingBatch.model_validate(value)
    if isinstance(value, str):
        return AgentListingBatch.model_validate_json(value)
    raise RuntimeError(f"Unexpected agent output type: {type(value).__name__}")


def agent_batch_to_listings(batch: AgentListingBatch, email: ParsedEmail, preferences: Preferences) -> list[Listing]:
    listings: list[Listing] = []
    for item in batch.listings:
        if not item.url and item.price is None:
            continue
        listing = Listing(
            title=item.title or UNKNOWN,
            source=item.source or source_from_sender(email.sender),
            url=item.url or "",
            price=item.price,
            neighborhood=item.neighborhood or UNKNOWN,
            bedrooms=item.bedrooms,
            bathrooms=item.bathrooms,
            parking=normalize_choice(item.parking, {"included", "available", "none", UNKNOWN}),
            laundry=normalize_choice(item.laundry, {"in-unit", "in-building", "none", UNKNOWN}),
            pet_policy=item.pet_policy or UNKNOWN,
            availability=item.availability or UNKNOWN,
            contact=item.contact or UNKNOWN,
            gmail_thread_id=email.thread_id,
            notes=tuple(item.notes),
            source_summary=normalize_text(email.body)[:420],
        )
        listings.append(score_listing(listing, preferences))
    return dedupe_listings(listings)


def missing_openai_key_message() -> str:
    return "Missing required environment variable for --agent-parse: OPENAI_API_KEY"


def source_from_sender(sender: str) -> str:
    lower = sender.lower()
    if "craigslist" in lower:
        return "Craigslist"
    if "zillow" in lower:
        return "Zillow"
    if "apartments" in lower:
        return "Apartments.com"
    if "zumper" in lower:
        return "Zumper"
    return "Email"


def normalize_choice(value: str, allowed: set[str]) -> str:
    normalized = (value or UNKNOWN).strip().lower()
    return normalized if normalized in allowed else UNKNOWN


def dedupe_listings(listings: list[Listing]) -> list[Listing]:
    seen: set[tuple[str, str, int | None]] = set()
    unique: list[Listing] = []
    for listing in listings:
        key = (listing.url, listing.title.lower(), listing.price)
        if key in seen:
            continue
        seen.add(key)
        unique.append(listing)
    return unique
