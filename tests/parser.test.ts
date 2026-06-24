import test from "node:test";
import assert from "node:assert/strict";
import { parseListing, parseListings, scoreListing } from "../src/listings";
import { type Listing, defaultPreferences, UNKNOWN } from "../src/types";

// ---------------------------------------------------------------------------
// extractPrice
// ---------------------------------------------------------------------------

test("extractPrice: standard $3,200 format", () => {
  const listing = parseListing({
    threadId: "t1",
    subject: "Apt for rent",
    sender: "landlord@example.com",
    body: "https://sfbay.craigslist.org/sfc/apa/d/test/1.html Rent is $3,200 per month.",
  });
  assert.ok(listing);
  assert.equal(listing.price, 3200);
});

test("extractPrice: no-comma $1800 format", () => {
  const listing = parseListing({
    threadId: "t2",
    subject: "Studio $1800",
    sender: "mgr@example.com",
    body: "Studio apartment for $1800. https://zumper.com/apartments-for-rent/test",
  });
  assert.ok(listing);
  assert.equal(listing.price, 1800);
});

test("extractPrice: $50 deposit not matched (too small)", () => {
  // $50 has only 2 digits — PRICE_RE requires 3–5 digits; deposit should not become price
  const listing = parseListing({
    threadId: "t3",
    subject: "Application fee $50",
    sender: "mgr@example.com",
    body: "https://apartments.com/test Non-refundable application fee: $50.",
  });
  // price should be null — $50 below PRICE_RE minimum of $100
  assert.ok(listing);
  assert.equal(listing.price, null);
});

test("extractPrice: price from subject line", () => {
  const listing = parseListing({
    threadId: "t4",
    subject: "$2,750 / 1BR - Lower Haight",
    sender: "craigslist reply <reply@sfbay.craigslist.org>",
    body: "https://sfbay.craigslist.org/sfc/apa/d/lower-haight/999.html Move in 8/1.",
  });
  assert.ok(listing);
  assert.equal(listing.price, 2750);
});

// ---------------------------------------------------------------------------
// extractBedrooms
// ---------------------------------------------------------------------------

test("extractBedrooms: 2br/1ba combined format", () => {
  const listing = parseListing({
    threadId: "t5",
    subject: "2br/1ba - Noe Valley",
    sender: "mgr@example.com",
    body: "https://zillow.com/rentals/test 2br/1ba apartment in Noe Valley. $3,400.",
  });
  assert.ok(listing);
  assert.equal(listing.bedrooms, 2);
  assert.equal(listing.bathrooms, 1);
});

test("extractBedrooms: studio = 0", () => {
  const listing = parseListing({
    threadId: "t6",
    subject: "Studio near BART",
    sender: "mgr@example.com",
    body: "Studio apartment. https://zumper.com/apartments-for-rent/studio Rent $2,200.",
  });
  assert.ok(listing);
  assert.equal(listing.bedrooms, 0);
});

test("extractBedrooms: null when absent", () => {
  const listing = parseListing({
    threadId: "t7",
    subject: "Flat for rent $3,000",
    sender: "mgr@example.com",
    body: "Great flat. https://apartments.com/unit123 $3,000/mo.",
  });
  assert.ok(listing);
  assert.equal(listing.bedrooms, null);
});

// ---------------------------------------------------------------------------
// parseListing returns null
// ---------------------------------------------------------------------------

test("parseListing returns null: no URL, no price", () => {
  const result = parseListing({
    threadId: "null1",
    subject: "Best apartments of 2025",
    sender: "newsletter@apartmenttherapy.com",
    body: "Here are our top picks for apartments this year. Read more on our website.",
  });
  assert.equal(result, null);
});

test("parseListing returns null: payment receipt ($50 too small)", () => {
  const result = parseListing({
    threadId: "null2",
    subject: "Your receipt - $50 application fee",
    sender: "noreply@apartments.com",
    body: "Thank you for your payment of $50 for your rental application.",
  });
  assert.equal(result, null);
});

test("parseListing returns null: calendar invite with no listing signal", () => {
  const result = parseListing({
    threadId: "null3",
    subject: "Apartment viewing - Thursday 2pm",
    sender: "landlord@example.com",
    body: "You have been invited to view the apartment at 123 Main St on Thursday at 2pm.",
  });
  assert.equal(result, null);
});

// ---------------------------------------------------------------------------
// parseListings: multi-listing digest
// ---------------------------------------------------------------------------

test("parseListings: price attribution per listing in digest", () => {
  const listings = parseListings({
    threadId: "digest1",
    subject: "2 new Craigslist results",
    sender: "alerts@craigslist.org",
    body: `
      $2,800 / 1br - Mission flat
      https://sfbay.craigslist.org/sfc/apa/d/mission-flat/111.html

      $3,600 / 2br - Hayes Valley
      https://sfbay.craigslist.org/sfc/apa/d/hayes-valley/222.html
    `,
  });
  assert.equal(listings.length, 2);
  assert.equal(listings[0].price, 2800);
  assert.equal(listings[1].price, 3600);
});

test("parseListings: malformed URL doesn't throw", () => {
  assert.doesNotThrow(() => {
    parseListings({
      threadId: "bad-url",
      subject: "Listing digest",
      sender: "craigslist",
      body: "Check out https://sfbay.craigslist.org/sfc/apa/d/test/1.html and also ://broken-url$$$",
    });
  });
});

// ---------------------------------------------------------------------------
// scoreListing — table-driven
// ---------------------------------------------------------------------------

function baseListing(overrides: Partial<Listing> = {}): Listing {
  return {
    title: "Test listing",
    source: "Craigslist",
    url: "https://sfbay.craigslist.org/sfc/apa/d/test/1.html",
    price: null,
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

const prefs = defaultPreferences; // maxBudget: 3600

test("scoreListing: base score is 50 when no signals", () => {
  const result = scoreListing(baseListing({ price: null }), prefs);
  assert.equal(result.score, 50);
});

test("scoreListing: within budget adds 20", () => {
  const result = scoreListing(baseListing({ price: 3000 }), prefs);
  assert.equal(result.score, 70);
});

test("scoreListing: at exact budget adds 20", () => {
  const result = scoreListing(baseListing({ price: 3600 }), prefs);
  assert.equal(result.score, 70);
});

test("scoreListing: $250 over budget subtracts 11", () => {
  // overage=250, penalty = min(25, 10 + floor(250/250)) = min(25,11) = 11
  const result = scoreListing(baseListing({ price: 3850 }), prefs);
  assert.equal(result.score, 39);
});

test("scoreListing: far over budget subtracts up to 25", () => {
  // overage=6400, penalty = min(25, 10+25) = 25
  const result = scoreListing(baseListing({ price: 10000 }), prefs);
  assert.equal(result.score, 25);
});

test("scoreListing: preferred neighborhood adds 12", () => {
  const result = scoreListing(baseListing({ price: 3000, neighborhood: "Mission Dolores" }), prefs);
  assert.equal(result.score, 82);
});

test("scoreListing: non-preferred neighborhood adds 0", () => {
  const result = scoreListing(baseListing({ price: 3000, neighborhood: "SoMa" }), prefs);
  assert.equal(result.score, 70);
});

test("scoreListing: parking included adds 10", () => {
  const result = scoreListing(baseListing({ price: 3000, parking: "included" }), prefs);
  assert.equal(result.score, 80);
});

test("scoreListing: parking available adds 5 when preferParking=true", () => {
  const result = scoreListing(
    baseListing({ price: 3000, parking: "available" }),
    { ...prefs, preferParking: true },
  );
  assert.equal(result.score, 75);
});

test("scoreListing: parking none subtracts 20 when requireParking=true", () => {
  const result = scoreListing(
    baseListing({ price: 3000, parking: "none" }),
    { ...prefs, requireParking: true },
  );
  assert.equal(result.score, 50);
});

test("scoreListing: in-unit laundry adds 10 when preferInUnitLaundry=true", () => {
  const result = scoreListing(
    baseListing({ price: 3000, laundry: "in-unit" }),
    { ...prefs, preferInUnitLaundry: true },
  );
  assert.equal(result.score, 80);
});

test("scoreListing: in-building laundry adds 4", () => {
  const result = scoreListing(baseListing({ price: 3000, laundry: "in-building" }), prefs);
  assert.equal(result.score, 74);
});

test("scoreListing: no laundry subtracts 8", () => {
  const result = scoreListing(baseListing({ price: 3000, laundry: "none" }), prefs);
  assert.equal(result.score, 62);
});

test("scoreListing: cats ok adds 4", () => {
  const result = scoreListing(baseListing({ price: 3000, petPolicy: "cats ok" }), prefs);
  assert.equal(result.score, 74);
});

test("scoreListing: dogs ok adds 4", () => {
  const result = scoreListing(baseListing({ price: 3000, petPolicy: "dogs ok" }), prefs);
  assert.equal(result.score, 74);
});

test("scoreListing: cats and dogs ok adds 4", () => {
  const result = scoreListing(baseListing({ price: 3000, petPolicy: "cats and dogs ok" }), prefs);
  assert.equal(result.score, 74);
});

test("scoreListing: score clamped to 0 minimum", () => {
  // Far over budget + require parking (none) + no laundry
  const result = scoreListing(
    baseListing({ price: 20000, parking: "none", laundry: "none" }),
    { ...prefs, requireParking: true },
  );
  assert.ok(result.score >= 0);
});

test("scoreListing: score clamped to 100 maximum", () => {
  // Under budget + preferred neighborhood + parking included + in-unit laundry + pets ok
  const result = scoreListing(
    baseListing({
      price: 2000,
      neighborhood: "mission dolores",
      parking: "included",
      laundry: "in-unit",
      petPolicy: "cats and dogs ok",
    }),
    { ...prefs, preferInUnitLaundry: true },
  );
  assert.ok(result.score <= 100);
});
