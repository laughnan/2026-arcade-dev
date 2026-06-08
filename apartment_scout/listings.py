from __future__ import annotations

import re
from dataclasses import dataclass, field
from textwrap import shorten
from urllib.parse import urlparse


UNKNOWN = "unknown"


@dataclass(frozen=True)
class Listing:
    title: str = UNKNOWN
    source: str = UNKNOWN
    url: str = ""
    price: int | None = None
    neighborhood: str = UNKNOWN
    bedrooms: float | None = None
    bathrooms: float | None = None
    parking: str = UNKNOWN
    laundry: str = UNKNOWN
    pet_policy: str = UNKNOWN
    availability: str = UNKNOWN
    contact: str = UNKNOWN
    gmail_thread_id: str = ""
    score: int = 0
    notes: tuple[str, ...] = field(default_factory=tuple)
    source_summary: str = ""

    @property
    def price_label(self) -> str:
        return f"${self.price:,}" if self.price is not None else "unknown price"


@dataclass(frozen=True)
class ParsedEmail:
    thread_id: str
    subject: str
    sender: str
    body: str


@dataclass(frozen=True)
class Preferences:
    max_budget: int = 3600
    preferred_neighborhoods: tuple[str, ...] = (
        "mission",
        "mission dolores",
        "noe valley",
        "hayes valley",
        "castro",
        "lower haight",
    )
    require_parking: bool = False
    prefer_parking: bool = True
    prefer_in_unit_laundry: bool = True


PRICE_RE = re.compile(r"\$([1-9]\d{2,4})(?:,\d{3})?")
URL_RE = re.compile(r"https?://[^\s<>\")]+", re.IGNORECASE)
EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")


def parse_listing(email: ParsedEmail, preferences: Preferences | None = None) -> Listing | None:
    text = normalize_text(f"{email.subject}\n{email.sender}\n{email.body}")
    price = extract_price(text)
    url = choose_listing_url(URL_RE.findall(text))
    listing = Listing(
        title=extract_title(email.subject, text),
        source=extract_source(email.sender, url),
        url=url,
        price=price,
        neighborhood=extract_neighborhood(text),
        bedrooms=extract_bedrooms(text),
        bathrooms=extract_bathrooms(text),
        parking=extract_parking(text),
        laundry=extract_laundry(text),
        pet_policy=extract_pet_policy(text),
        availability=extract_availability(text),
        contact=extract_contact(text, email.sender),
        gmail_thread_id=email.thread_id,
        source_summary=shorten(text, width=420, placeholder="..."),
    )

    if not has_minimum_listing_signal(listing):
        return None
    return score_listing(listing, preferences or Preferences())


def parse_listings(email: ParsedEmail, preferences: Preferences | None = None) -> list[Listing]:
    text = normalize_text(f"{email.subject}\n{email.sender}\n{email.body}")
    url_matches = [match for match in URL_RE.finditer(text) if is_listing_url(match.group(0))]
    unique_matches = unique_url_matches(url_matches)

    if len(unique_matches) <= 1:
        listing = parse_listing(email, preferences)
        return [listing] if listing else []

    listings: list[Listing] = []
    for index, match in enumerate(unique_matches):
        url = match.group(0).rstrip(".,)")
        window_start = unique_matches[index - 1].end() if index > 0 else 0
        window_end = unique_matches[index + 1].start() if index + 1 < len(unique_matches) else len(text)
        window = f"{text[window_start:window_end]} {url}"
        title = title_from_listing_url(url)
        listing = parse_listing(
            ParsedEmail(
                thread_id=email.thread_id,
                subject=title or email.subject,
                sender=email.sender,
                body=window,
            ),
            preferences,
        )
        if listing is None:
            continue
        if not any(existing.url == listing.url for existing in listings):
            listings.append(listing)
    return listings


def normalize_text(value: str) -> str:
    return re.sub(r"\s+", " ", value.replace("\u00a0", " ")).strip()


def has_minimum_listing_signal(listing: Listing) -> bool:
    return bool(listing.url or listing.price is not None or listing.bedrooms is not None) and (
        listing.price is not None or listing.url
    )


def extract_price(text: str) -> int | None:
    match = PRICE_RE.search(text.replace(",", ""))
    if not match:
        return None
    return int(match.group(1))


def choose_listing_url(urls: list[str]) -> str:
    if not urls:
        return ""
    cleaned = [url.rstrip(".,)") for url in urls]
    preferred_hosts = ("craigslist.org", "zillow.com", "apartments.com", "zumper.com", "hotpads.com")
    for url in cleaned:
        host = urlparse(url).netloc.lower()
        if any(preferred in host for preferred in preferred_hosts):
            return url
    return cleaned[0]


def is_listing_url(url: str) -> bool:
    host = urlparse(url).netloc.lower()
    path = urlparse(url).path.lower()
    if "craigslist.org" in host and "/apa/" in path:
        return True
    return any(preferred in host for preferred in ("zillow.com", "apartments.com", "zumper.com", "hotpads.com"))


def unique_url_matches(matches: list[re.Match[str]]) -> list[re.Match[str]]:
    seen: set[str] = set()
    unique: list[re.Match[str]] = []
    for match in matches:
        url = match.group(0).rstrip(".,)")
        if url in seen:
            continue
        seen.add(url)
        unique.append(match)
    return unique


def title_from_listing_url(url: str) -> str:
    path_parts = [part for part in urlparse(url).path.split("/") if part]
    for part in reversed(path_parts):
        if part.endswith(".html") or part in {"apa", "d"}:
            continue
        if re.search(r"[A-Za-z]", part):
            return cleanup_phrase(part.replace("-", " ").title())
    return ""


def extract_bedrooms(text: str) -> float | None:
    lower = text.lower()
    if re.search(r"\bstudio\b|\b0\s*(?:br|bed(?:room)?s?)\b", lower):
        return 0
    match = re.search(r"\b([1-5](?:\.\d)?)\s*(?:br|bed(?:room)?s?)\b", lower)
    return float(match.group(1)) if match else None


def extract_bathrooms(text: str) -> float | None:
    match = re.search(r"\b([1-5](?:\.\d)?)\s*(?:ba|bath(?:room)?s?)\b", text.lower())
    return float(match.group(1)) if match else None


def extract_neighborhood(text: str) -> str:
    patterns = (
        r"(?:neighborhood|area|location)\s*[:\-]\s*([A-Za-z][A-Za-z .'-]{2,40})",
        r"\bin\s+([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,3})\b",
    )
    for pattern in patterns:
        match = re.search(pattern, text)
        if match:
            return cleanup_phrase(match.group(1))
    return UNKNOWN


def extract_title(subject: str, text: str) -> str:
    cleaned_subject = re.sub(r"^(?:re|fwd?):\s*", "", subject, flags=re.IGNORECASE).strip()
    if cleaned_subject:
        return cleaned_subject
    for marker in ("title:", "listing:"):
        index = text.lower().find(marker)
        if index >= 0:
            return cleanup_phrase(text[index + len(marker) : index + len(marker) + 80])
    return "Apartment listing"


def extract_source(sender: str, url: str) -> str:
    combined = f"{sender} {url}".lower()
    if "craigslist" in combined:
        return "Craigslist"
    if "zillow" in combined:
        return "Zillow"
    if "apartments.com" in combined:
        return "Apartments.com"
    if "zumper" in combined:
        return "Zumper"
    if sender:
        name = sender.split("<", 1)[0].strip().strip('"')
        return name or "Email"
    return "Email"


def extract_parking(text: str) -> str:
    lower = text.lower()
    if re.search(r"\b(no parking|street parking only)\b", lower):
        return "none"
    if re.search(r"\b(garage|assigned parking|parking included|parking spot|off-street parking)\b", lower):
        return "included"
    if "parking" in lower:
        return "available"
    return UNKNOWN


def extract_laundry(text: str) -> str:
    lower = text.lower()
    if re.search(r"\b(in-?unit laundry|washer.?dryer|w/d in unit|laundry in unit)\b", lower):
        return "in-unit"
    if re.search(r"\b(laundry room|shared laundry|laundry in building|on-site laundry|coin laundry)\b", lower):
        return "in-building"
    if re.search(r"\b(no laundry)\b", lower):
        return "none"
    return UNKNOWN


def extract_pet_policy(text: str) -> str:
    lower = text.lower()
    if re.search(r"\b(no pets|sorry,? no pets)\b", lower):
        return "no pets"
    cats = bool(re.search(r"\bcats?\s+(?:ok|allowed|welcome)\b", lower))
    dogs = bool(re.search(r"\bdogs?\s+(?:ok|allowed|welcome)\b", lower))
    if cats and dogs:
        return "cats and dogs ok"
    if cats:
        return "cats ok"
    if dogs:
        return "dogs ok"
    if "pet" in lower:
        return "ask"
    return UNKNOWN


def extract_availability(text: str) -> str:
    match = re.search(
        r"\b(?:available|move[- ]?in|availability)\s*[:\-]?\s*((?:now|immediately)|(?:\d{1,2}/\d{1,2}(?:/\d{2,4})?)|(?:[A-Z][a-z]+ \d{1,2}))",
        text,
        flags=re.IGNORECASE,
    )
    return cleanup_phrase(match.group(1)) if match else UNKNOWN


def extract_contact(text: str, sender: str) -> str:
    match = EMAIL_RE.search(text)
    if match:
        return match.group(0)
    return sender or UNKNOWN


def cleanup_phrase(value: str) -> str:
    cleaned = re.split(r"[|,.;\n]", value, maxsplit=1)[0].strip(" -")
    return cleaned.strip() or UNKNOWN


def score_listing(listing: Listing, preferences: Preferences) -> Listing:
    score = 50
    reasons: list[str] = []

    if listing.price is None:
        reasons.append("Price missing")
    elif listing.price <= preferences.max_budget:
        score += 20
        reasons.append(f"Within ${preferences.max_budget:,} budget")
    else:
        overage = listing.price - preferences.max_budget
        score -= min(25, 10 + overage // 250)
        reasons.append(f"${overage:,} over budget")

    neighborhood_lower = listing.neighborhood.lower()
    if neighborhood_lower != UNKNOWN and any(n in neighborhood_lower for n in preferences.preferred_neighborhoods):
        score += 12
        reasons.append("Preferred neighborhood")

    if listing.parking == "included":
        score += 10
        reasons.append("Parking included")
    elif listing.parking == "available" and preferences.prefer_parking:
        score += 5
        reasons.append("Parking may be available")
    elif listing.parking == "none" and preferences.require_parking:
        score -= 20
        reasons.append("Parking required but not available")

    if listing.laundry == "in-unit" and preferences.prefer_in_unit_laundry:
        score += 10
        reasons.append("In-unit laundry")
    elif listing.laundry == "in-building":
        score += 4
        reasons.append("Laundry in building")
    elif listing.laundry == "none":
        score -= 8
        reasons.append("No laundry")

    if listing.pet_policy in {"cats and dogs ok", "cats ok", "dogs ok"}:
        score += 4
        reasons.append(f"Pet policy: {listing.pet_policy}")

    bounded = max(0, min(100, score))
    return Listing(**{**listing.__dict__, "score": bounded, "notes": tuple(reasons)})
