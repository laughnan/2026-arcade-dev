import { Agent, run } from "@openai/agents";
import { z } from "zod";
import { scoreListing } from "../listings";
import {
  defaultPreferences,
  type Listing,
  type ParsedEmail,
  type Preferences,
  UNKNOWN,
} from "../types";

const AgentListingSchema = z.object({
  title: z.string().default(UNKNOWN),
  source: z.string().default(UNKNOWN),
  url: z.string().default(""),
  price: z.number().nullable().default(null),
  neighborhood: z.string().default(UNKNOWN),
  bedrooms: z.number().nullable().default(null),
  bathrooms: z.number().nullable().default(null),
  parking: z.string().default(UNKNOWN),
  laundry: z.string().default(UNKNOWN),
  petPolicy: z.string().default(UNKNOWN),
  availability: z.string().default(UNKNOWN),
  contact: z.string().default(UNKNOWN),
  notes: z.array(z.string()).default([]),
});

const AgentListingBatchSchema = z.object({
  listings: z.array(AgentListingSchema).default([]),
});

type AgentListingBatch = z.infer<typeof AgentListingBatchSchema>;

export function missingOpenAIKeyMessage(): string {
  return "Missing required environment variable for --agent-parse: OPENAI_API_KEY";
}

export async function parseListingsWithAgent(
  email: ParsedEmail,
  preferences: Preferences = defaultPreferences,
  model = process.env.OPENAI_MODEL || "gpt-5.4",
  timeoutSeconds = 120,
): Promise<Listing[]> {
  if (!process.env.OPENAI_API_KEY?.trim()) throw new Error(missingOpenAIKeyMessage());
  const agent = new Agent({
    name: "Apartment listing extractor",
    model,
    instructions:
      "You extract apartment rental listings from email text. First decide if the email is rental-related — it must be an individual listing, a digest of listings, or a direct inquiry about a rental unit. If the email is clearly not about apartment rentals (newsletters, receipts, promotions, non-housing content), return an empty listings array. If it is rental-related, return one listing per actual rental unit or listing URL, not one row for the digest itself. A valid listing must have at least a price or a direct listing URL on a known rental platform (craigslist.org, zillow.com, apartments.com, zumper.com, hotpads.com). Do not return entries where the only URL is a tracking or redirect link (e.g. URLs containing /click, /redirect, or opaque query parameters with no recognizable listing path). Use only facts present in the email. If a field is missing, use unknown or null. Normalize parking to included, available, none, or unknown. Normalize laundry to in-unit, in-building, none, or unknown. Use integer monthly rent in USD for price. Do not invent contact details.",
    outputType: AgentListingBatchSchema,
  });
  const result = await withTimeout(
    run(agent, buildAgentPrompt(email), { maxTurns: 3 }),
    timeoutSeconds,
  );
  const batch = AgentListingBatchSchema.parse(result.finalOutput);
  return agentBatchToListings(batch, email, preferences);
}

function buildAgentPrompt(email: ParsedEmail): string {
  const body = email.body.replace(/\s+/g, " ").trim().slice(0, 18000);
  return [
    `Gmail thread ID: ${email.threadId}`,
    `Subject: ${email.subject}`,
    `Sender: ${email.sender}`,
    "",
    "Email body:",
    body,
  ].join("\n");
}

function withTimeout<T>(promise: Promise<T>, timeoutSeconds: number): Promise<T> {
  if (timeoutSeconds <= 0) return promise;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`OpenAI agent parse timed out after ${timeoutSeconds} seconds`)),
      timeoutSeconds * 1000,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function urlPathKey(url: string): string {
  try {
    const { hostname, pathname } = new URL(url);
    return `${hostname}${pathname}`;
  } catch {
    return url;
  }
}

function agentBatchToListings(
  batch: AgentListingBatch,
  email: ParsedEmail,
  preferences: Preferences,
): Listing[] {
  const listings: Listing[] = [];
  for (const item of batch.listings) {
    if (item.price === null) continue;
    listings.push(
      scoreListing(
        {
          title: item.title || UNKNOWN,
          source: item.source || sourceFromSender(email.sender),
          url: item.url || "",
          price: item.price,
          neighborhood: item.neighborhood || UNKNOWN,
          bedrooms: item.bedrooms,
          bathrooms: item.bathrooms,
          parking: normalizeChoice(
            item.parking,
            new Set(["included", "available", "none", UNKNOWN]),
          ),
          laundry: normalizeChoice(
            item.laundry,
            new Set(["in-unit", "in-building", "none", UNKNOWN]),
          ),
          petPolicy: item.petPolicy || UNKNOWN,
          availability: item.availability || UNKNOWN,
          contact: item.contact || UNKNOWN,
          gmailThreadId: email.threadId,
          score: 0,
          notes: item.notes,
          sourceSummary: email.body.replace(/\s+/g, " ").trim().slice(0, 420),
        },
        preferences,
      ),
    );
  }
  return dedupeListings(listings);
}

function sourceFromSender(sender: string): string {
  const lower = sender.toLowerCase();
  if (lower.includes("craigslist")) return "Craigslist";
  if (lower.includes("zillow")) return "Zillow";
  if (lower.includes("apartments")) return "Apartments.com";
  if (lower.includes("zumper")) return "Zumper";
  return "Email";
}

function normalizeChoice(value: string, allowed: Set<string>): string {
  const normalized = (value || UNKNOWN).trim().toLowerCase();
  return allowed.has(normalized) ? normalized : UNKNOWN;
}

const ReviewSchema = z.object({
  keep_indices: z.array(z.number()).describe("Zero-based indices of listings to keep"),
});

export async function reviewListings(
  listings: Listing[],
  model = process.env.OPENAI_MODEL || "gpt-5.4",
  timeoutSeconds = 60,
): Promise<Listing[]> {
  if (!listings.length) return listings;
  const agent = new Agent({
    name: "Listing metadata reviewer",
    model,
    instructions:
      "Review extracted apartment listing metadata conservatively. Default to KEEPING listings. For listing digests, keep one row per actual rental unit even when listings share the same email summary or source. Keep listings with a plausible monthly rent and a known rental-platform URL, even if some optional fields are missing. Drop only entries that are clearly not rental units, such as navigation/app links, tracking links, notification labels, impossible prices, or rows where the metadata clearly contradicts the source. If uncertain, keep the listing. Return only the zero-based indices of listings to KEEP.",
    outputType: ReviewSchema,
  });
  const input = listings.map((l, i) => ({
    index: i,
    title: l.title,
    source: l.source,
    price: l.price,
    neighborhood: l.neighborhood,
    url: l.url,
    bedrooms: l.bedrooms,
    bathrooms: l.bathrooms,
    summary: l.sourceSummary.slice(0, 1000),
  }));
  const result = await withTimeout(
    run(
      agent,
      `Review these ${listings.length} parsed listings and return which to keep:\n${JSON.stringify(input, null, 2)}`,
      { maxTurns: 2 },
    ),
    timeoutSeconds,
  );
  const { keep_indices } = ReviewSchema.parse(result.finalOutput);
  const keep = new Set(keep_indices);
  listings.forEach((listing, index) => {
    if (hasStrongListingSignal(listing)) keep.add(index);
  });
  return listings.filter((_, i) => keep.has(i));
}

function hasStrongListingSignal(listing: Listing): boolean {
  if (
    listing.price === null ||
    !Number.isFinite(listing.price) ||
    listing.price < 500 ||
    listing.price > 20000
  )
    return false;
  try {
    const host = new URL(listing.url).hostname.toLowerCase();
    return ["craigslist.org", "zillow.com", "apartments.com", "zumper.com", "hotpads.com"].some(
      (domain) => host.includes(domain),
    );
  } catch {
    return false;
  }
}

function dedupeListings(listings: Listing[]): Listing[] {
  const seen = new Set<string>();
  return listings.filter((listing) => {
    // Strip query params before comparing so the same listing linked twice (e.g. gallery vs view_listing) is treated as one
    const key = `${urlPathKey(listing.url)}|${listing.title.toLowerCase()}|${listing.price ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
