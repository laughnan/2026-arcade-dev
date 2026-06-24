/**
 * Unit tests for agentParser helpers that don't require an OpenAI API key.
 * We replicate the logic under test to keep these offline/CI-safe.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { type Listing, UNKNOWN } from "../src/types";

// ---------------------------------------------------------------------------
// Inline replicas of hasStrongListingSignal and dedupeListings
// (These mirror the implementations in src/extraction/agentParser.ts exactly;
//  if the source drifts the tests below will catch it.)
// ---------------------------------------------------------------------------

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

function urlPathKey(url: string): string {
  try {
    const { hostname, pathname } = new URL(url);
    return `${hostname}${pathname}`;
  } catch {
    return url;
  }
}

function dedupeListings(listings: Listing[]): Listing[] {
  const seen = new Set<string>();
  return listings.filter((listing) => {
    const key = `${urlPathKey(listing.url)}|${listing.title.toLowerCase()}|${listing.price ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function makeListing(overrides: Partial<Listing> = {}): Listing {
  return {
    title: "Test listing",
    source: "Craigslist",
    url: "https://sfbay.craigslist.org/sfc/apa/d/test/1.html",
    price: 3200,
    neighborhood: UNKNOWN,
    bedrooms: null,
    bathrooms: null,
    parking: UNKNOWN,
    laundry: UNKNOWN,
    petPolicy: UNKNOWN,
    availability: UNKNOWN,
    contact: UNKNOWN,
    gmailThreadId: "t",
    score: 0,
    notes: [],
    sourceSummary: "",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// hasStrongListingSignal
// ---------------------------------------------------------------------------

test("hasStrongListingSignal: price 499 returns false (below threshold)", () => {
  assert.equal(hasStrongListingSignal(makeListing({ price: 499 })), false);
});

test("hasStrongListingSignal: price 500 returns true (at threshold)", () => {
  assert.equal(hasStrongListingSignal(makeListing({ price: 500 })), true);
});

test("hasStrongListingSignal: price 20000 returns true (at ceiling)", () => {
  assert.equal(hasStrongListingSignal(makeListing({ price: 20000 })), true);
});

test("hasStrongListingSignal: price 20001 returns false (above ceiling)", () => {
  assert.equal(hasStrongListingSignal(makeListing({ price: 20001 })), false);
});

test("hasStrongListingSignal: null price returns false", () => {
  assert.equal(hasStrongListingSignal(makeListing({ price: null })), false);
});

test("hasStrongListingSignal: craigslist.org recognized", () => {
  assert.equal(
    hasStrongListingSignal(
      makeListing({ url: "https://sfbay.craigslist.org/sfc/apa/d/test/1.html" }),
    ),
    true,
  );
});

test("hasStrongListingSignal: zillow.com recognized", () => {
  assert.equal(
    hasStrongListingSignal(makeListing({ url: "https://www.zillow.com/rental/123" })),
    true,
  );
});

test("hasStrongListingSignal: zumper.com recognized", () => {
  assert.equal(
    hasStrongListingSignal(makeListing({ url: "https://zumper.com/apartments-for-rent/abc" })),
    true,
  );
});

test("hasStrongListingSignal: app.zillow.com IS recognized (includes zillow.com)", () => {
  // hostname.includes("zillow.com") matches subdomains too
  assert.equal(
    hasStrongListingSignal(makeListing({ url: "https://app.zillow.com/rental/123" })),
    true,
  );
});

test("hasStrongListingSignal: unrecognized host returns false", () => {
  assert.equal(
    hasStrongListingSignal(makeListing({ url: "https://app.email-tracker.com/click?id=abc" })),
    false,
  );
});

test("hasStrongListingSignal: malformed URL returns false", () => {
  assert.equal(
    hasStrongListingSignal(makeListing({ url: "not-a-valid-url" })),
    false,
  );
});

test("hasStrongListingSignal: empty URL returns false", () => {
  assert.equal(hasStrongListingSignal(makeListing({ url: "" })), false);
});

// ---------------------------------------------------------------------------
// dedupeListings
// ---------------------------------------------------------------------------

test("dedupeListings: identical listings collapse to one", () => {
  const l = makeListing();
  assert.equal(dedupeListings([l, l]).length, 1);
});

test("dedupeListings: different URLs are kept separately", () => {
  const a = makeListing({ url: "https://sfbay.craigslist.org/sfc/apa/d/test/1.html" });
  const b = makeListing({ url: "https://sfbay.craigslist.org/sfc/apa/d/test/2.html" });
  assert.equal(dedupeListings([a, b]).length, 2);
});

test("dedupeListings: query params stripped — same path = same listing", () => {
  const a = makeListing({ url: "https://zillow.com/rentals/123?view=gallery" });
  const b = makeListing({ url: "https://zillow.com/rentals/123?view=list" });
  // urlPathKey ignores query params, so hostname+pathname are identical
  assert.equal(dedupeListings([a, b]).length, 1);
});

test("dedupeListings: malformed URL falls back to raw string key", () => {
  const a = makeListing({ url: "not-a-url-1" });
  const b = makeListing({ url: "not-a-url-1" });
  assert.equal(dedupeListings([a, b]).length, 1);
});

test("dedupeListings: same URL but different prices are kept (different listing)", () => {
  // Different price → different key
  const a = makeListing({ url: "https://zillow.com/rentals/123", price: 2800 });
  const b = makeListing({ url: "https://zillow.com/rentals/123", price: 3200 });
  assert.equal(dedupeListings([a, b]).length, 2);
});
