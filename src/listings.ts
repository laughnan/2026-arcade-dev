import {
  defaultPreferences,
  type Listing,
  type ParsedEmail,
  type Preferences,
  UNKNOWN,
} from "./types";

const PRICE_RE = /\$([1-9]\d{2,4})(?:,\d{3})?/;
const URL_RE = /https?:\/\/[^\s<>")]+/gi;
const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;

export function parseListing(
  email: ParsedEmail,
  preferences: Preferences = defaultPreferences,
): Listing | null {
  const text = normalizeText(`${email.subject}\n${email.sender}\n${email.body}`);
  const listing: Listing = {
    title: extractTitle(email.subject, text),
    source: extractSource(
      email.sender,
      chooseListingUrl([...text.matchAll(URL_RE)].map((m) => m[0])),
    ),
    url: chooseListingUrl([...text.matchAll(URL_RE)].map((m) => m[0])),
    price: extractPrice(text),
    neighborhood: extractNeighborhood(text),
    bedrooms: extractBedrooms(text),
    bathrooms: extractBathrooms(text),
    parking: extractParking(text),
    laundry: extractLaundry(text),
    petPolicy: extractPetPolicy(text),
    availability: extractAvailability(text),
    contact: extractContact(text, email.sender),
    gmailThreadId: email.threadId,
    score: 0,
    notes: [],
    sourceSummary: shorten(text, 420),
  };
  if (!hasMinimumListingSignal(listing)) {
    return null;
  }
  return scoreListing(listing, preferences);
}

export function parseListings(
  email: ParsedEmail,
  preferences: Preferences = defaultPreferences,
): Listing[] {
  const text = normalizeText(`${email.subject}\n${email.sender}\n${email.body}`);
  const matches = uniqueUrlMatches(
    [...text.matchAll(URL_RE)].filter((match) => isListingUrl(match[0])),
  );
  if (matches.length <= 1) {
    const listing = parseListing(email, preferences);
    return listing ? [listing] : [];
  }

  const listings: Listing[] = [];
  for (const [index, match] of matches.entries()) {
    const url = trimUrl(match[0]);
    const start = index > 0 ? (matches[index - 1].index ?? 0) + matches[index - 1][0].length : 0;
    const end =
      index + 1 < matches.length ? (matches[index + 1].index ?? text.length) : text.length;
    const body = `${text.slice(start, end)} ${url}`;
    const listing = parseListing(
      {
        threadId: email.threadId,
        subject: titleFromListingUrl(url) || email.subject,
        sender: email.sender,
        body,
      },
      preferences,
    );
    if (listing && !listings.some((existing) => existing.url === listing.url)) {
      listings.push(listing);
    }
  }
  return listings;
}

export function normalizeText(value: string): string {
  return value
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function shorten(value: string, width: number): string {
  return value.length <= width ? value : `${value.slice(0, width - 3)}...`;
}

function hasMinimumListingSignal(listing: Listing): boolean {
  return (
    Boolean(listing.url || listing.price !== null || listing.bedrooms !== null) &&
    Boolean(listing.price !== null || listing.url)
  );
}

function extractPrice(text: string): number | null {
  const match = text.replace(/,/g, "").match(PRICE_RE);
  return match ? Number.parseInt(match[1], 10) : null;
}

function chooseListingUrl(urls: string[]): string {
  const cleaned = urls.map(trimUrl);
  const preferredHosts = [
    "craigslist.org",
    "zillow.com",
    "apartments.com",
    "zumper.com",
    "hotpads.com",
  ];
  return (
    cleaned.find((url) =>
      preferredHosts.some((host) => new URL(url).hostname.toLowerCase().includes(host)),
    ) ??
    cleaned[0] ??
    ""
  );
}

function trimUrl(url: string): string {
  return url.replace(/[.,)]+$/, "");
}

function isListingUrl(url: string): boolean {
  const parsed = new URL(trimUrl(url));
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();
  return (
    (host.includes("craigslist.org") && path.includes("/apa/")) ||
    ["zillow.com", "apartments.com", "zumper.com", "hotpads.com"].some((source) =>
      host.includes(source),
    )
  );
}

function uniqueUrlMatches(matches: RegExpMatchArray[]): RegExpMatchArray[] {
  const seen = new Set<string>();
  const unique: RegExpMatchArray[] = [];
  for (const match of matches) {
    const url = trimUrl(match[0]);
    if (!seen.has(url)) {
      seen.add(url);
      unique.push(match);
    }
  }
  return unique;
}

function titleFromListingUrl(url: string): string {
  const parts = new URL(trimUrl(url)).pathname.split("/").filter(Boolean);
  for (const part of parts.reverse()) {
    if (part.endsWith(".html") || part === "apa" || part === "d") continue;
    if (/[A-Za-z]/.test(part)) return cleanupPhrase(toTitle(part.replace(/-/g, " ")));
  }
  return "";
}

function toTitle(value: string): string {
  return value.replace(
    /\w\S*/g,
    (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
  );
}

function extractBedrooms(text: string): number | null {
  const lower = text.toLowerCase();
  if (/\bstudio\b|\b0\s*(?:br|bed(?:room)?s?)\b/.test(lower)) return 0;
  const match = lower.match(/\b([1-5](?:\.\d)?)\s*(?:br|bed(?:room)?s?)\b/);
  return match ? Number.parseFloat(match[1]) : null;
}

function extractBathrooms(text: string): number | null {
  const match = text.toLowerCase().match(/\b([1-5](?:\.\d)?)\s*(?:ba|bath(?:room)?s?)\b/);
  return match ? Number.parseFloat(match[1]) : null;
}

function extractNeighborhood(text: string): string {
  for (const pattern of [
    /(?:neighborhood|area|location)\s*[:-]\s*([A-Za-z][A-Za-z .'-]{2,40})/,
    /\bin\s+([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,3})\b/,
  ]) {
    const match = text.match(pattern);
    if (match) return cleanupPhrase(match[1]);
  }
  return UNKNOWN;
}

function extractTitle(subject: string, text: string): string {
  const cleanedSubject = subject.replace(/^(?:re|fwd?):\s*/i, "").trim();
  if (cleanedSubject) return cleanedSubject;
  for (const marker of ["title:", "listing:"]) {
    const index = text.toLowerCase().indexOf(marker);
    if (index >= 0)
      return cleanupPhrase(text.slice(index + marker.length, index + marker.length + 80));
  }
  return "Apartment listing";
}

function extractSource(sender: string, url: string): string {
  const combined = `${sender} ${url}`.toLowerCase();
  if (combined.includes("craigslist")) return "Craigslist";
  if (combined.includes("zillow")) return "Zillow";
  if (combined.includes("apartments.com")) return "Apartments.com";
  if (combined.includes("zumper")) return "Zumper";
  return sender ? sender.split("<", 1)[0].trim().replace(/^"|"$/g, "") || "Email" : "Email";
}

function extractParking(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(no parking|street parking only)\b/.test(lower)) return "none";
  if (/\b(garage|assigned parking|parking included|parking spot|off-street parking)\b/.test(lower))
    return "included";
  return lower.includes("parking") ? "available" : UNKNOWN;
}

function extractLaundry(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(in-?unit laundry|washer.?dryer|w\/d in unit|laundry in unit)\b/.test(lower))
    return "in-unit";
  if (
    /\b(laundry room|shared laundry|laundry in building|on-site laundry|coin laundry)\b/.test(lower)
  )
    return "in-building";
  if (/\b(no laundry)\b/.test(lower)) return "none";
  return UNKNOWN;
}

function extractPetPolicy(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(no pets|sorry,? no pets)\b/.test(lower)) return "no pets";
  const cats = /\bcats?\s+(?:ok|allowed|welcome)\b/.test(lower);
  const dogs = /\bdogs?\s+(?:ok|allowed|welcome)\b/.test(lower);
  if (cats && dogs) return "cats and dogs ok";
  if (cats) return "cats ok";
  if (dogs) return "dogs ok";
  return lower.includes("pet") ? "ask" : UNKNOWN;
}

function extractAvailability(text: string): string {
  const match = text.match(
    /\b(?:available|move[- ]?in|availability)\s*[:-]?\s*((?:now|immediately)|(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)|(?:[A-Z][a-z]+ \d{1,2}))/i,
  );
  return match ? cleanupPhrase(match[1]) : UNKNOWN;
}

function extractContact(text: string, sender: string): string {
  const match = text.match(EMAIL_RE);
  return match ? match[0] : sender || UNKNOWN;
}

function cleanupPhrase(value: string): string {
  return (
    value
      .split(/[|,.;\n]/, 1)[0]
      .trim()
      .replace(/^[- ]+|[- ]+$/g, "") || UNKNOWN
  );
}

export function scoreListing(
  listing: Listing,
  preferences: Preferences = defaultPreferences,
): Listing {
  let score = 50;
  const reasons: string[] = [];
  if (listing.price === null) {
    reasons.push("Price missing");
  } else if (listing.price <= preferences.maxBudget) {
    score += 20;
    reasons.push(`Within $${preferences.maxBudget.toLocaleString("en-US")} budget`);
  } else {
    const overage = listing.price - preferences.maxBudget;
    score -= Math.min(25, 10 + Math.floor(overage / 250));
    reasons.push(`$${overage.toLocaleString("en-US")} over budget`);
  }
  const neighborhood = listing.neighborhood.toLowerCase();
  if (
    neighborhood !== UNKNOWN &&
    preferences.preferredNeighborhoods.some((name) => neighborhood.includes(name))
  ) {
    score += 12;
    reasons.push("Preferred neighborhood");
  }
  if (listing.parking === "included") {
    score += 10;
    reasons.push("Parking included");
  } else if (listing.parking === "available" && preferences.preferParking) {
    score += 5;
    reasons.push("Parking may be available");
  } else if (listing.parking === "none" && preferences.requireParking) {
    score -= 20;
    reasons.push("Parking required but not available");
  }
  if (listing.laundry === "in-unit" && preferences.preferInUnitLaundry) {
    score += 10;
    reasons.push("In-unit laundry");
  } else if (listing.laundry === "in-building") {
    score += 4;
    reasons.push("Laundry in building");
  } else if (listing.laundry === "none") {
    score -= 8;
    reasons.push("No laundry");
  }
  if (["cats and dogs ok", "cats ok", "dogs ok"].includes(listing.petPolicy)) {
    score += 4;
    reasons.push(`Pet policy: ${listing.petPolicy}`);
  }
  return { ...listing, score: Math.max(0, Math.min(100, score)), notes: reasons };
}
