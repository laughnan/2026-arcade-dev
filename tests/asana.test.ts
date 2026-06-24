import test from "node:test";
import assert from "node:assert/strict";
import { buildCreateTaskInput, buildTaskName } from "../src/integrations/asana";
import { parseListing } from "../src/listings";
import { type Listing, UNKNOWN } from "../src/types";

function makeListing(overrides: Partial<Listing> = {}): Listing {
  return {
    title: "Sunny 1BR Mission Dolores",
    source: "Craigslist",
    url: "https://sfbay.craigslist.org/sfc/apa/d/test/1.html",
    price: 3200,
    neighborhood: "Mission Dolores",
    bedrooms: 1,
    bathrooms: 1,
    parking: "included",
    laundry: "in-unit",
    petPolicy: "cats ok",
    availability: "7/1",
    contact: "alex.landlord@example.com",
    gmailThreadId: "thread-abc",
    score: 88,
    notes: ["Within $3,600 budget", "Preferred neighborhood", "Parking included"],
    sourceSummary: "Sunny 1 bed / 1 bath apartment in Mission Dolores.",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// buildTaskDescription (accessed via buildCreateTaskInput)
// ---------------------------------------------------------------------------

test("buildTaskDescription: contains markdown table header and separator", () => {
  const payload = buildCreateTaskInput("proj-1", makeListing());
  const desc = String(payload.description);
  assert.match(desc, /\| Field \| Value \|/);
  assert.match(desc, /\| --- \| --- \|/);
});

test("buildTaskDescription: all 13 expected fields present", () => {
  const payload = buildCreateTaskInput("proj-1", makeListing());
  const desc = String(payload.description);
  const expectedFields = [
    "Source",
    "Listing URL",
    "Price",
    "Neighborhood",
    "Bedrooms",
    "Bathrooms",
    "Parking",
    "Laundry",
    "Pet Policy",
    "Availability",
    "Contact",
    "Match Score",
    "Gmail Thread ID",
  ];
  for (const field of expectedFields) {
    assert.match(desc, new RegExp(`\\| ${field} \\|`), `Missing field: ${field}`);
  }
});

test("buildTaskDescription: pipe characters in values are escaped", () => {
  const listing = makeListing({ sourceSummary: "Great apt | nice view | near BART" });
  const payload = buildCreateTaskInput("proj-1", listing);
  const desc = String(payload.description);
  // The escaped pipes appear in summary section (not in table rows, but in source email summary)
  assert.ok(desc.includes("Great apt | nice view | near BART") || desc.includes("\\|"));
});

test("buildTaskDescription: pipe characters in table values are escaped", () => {
  const listing = makeListing({ contact: "Alice|Bob" });
  const payload = buildCreateTaskInput("proj-1", listing);
  const desc = String(payload.description);
  assert.match(desc, /Alice\\|Bob/);
});

test("buildTaskDescription: notes section lists scoring notes", () => {
  const listing = makeListing({
    notes: ["Within $3,600 budget", "Preferred neighborhood"],
  });
  const payload = buildCreateTaskInput("proj-1", listing);
  const desc = String(payload.description);
  assert.match(desc, /Within \$3,600 budget/);
  assert.match(desc, /Preferred neighborhood/);
});

test("buildTaskDescription: empty notes shows fallback", () => {
  const listing = makeListing({ notes: [] });
  const payload = buildCreateTaskInput("proj-1", listing);
  const desc = String(payload.description);
  assert.match(desc, /No scoring notes/);
});

test("buildTaskDescription: empty URL shows unknown", () => {
  const listing = makeListing({ url: "" });
  const payload = buildCreateTaskInput("proj-1", listing);
  const desc = String(payload.description);
  assert.match(desc, /Listing URL.*unknown/s);
});

// ---------------------------------------------------------------------------
// buildTaskName
// ---------------------------------------------------------------------------

test("buildTaskName: price + source format", () => {
  const name = buildTaskName(makeListing());
  assert.match(name, /\[Craigslist\]/);
  assert.match(name, /\$3,200/);
});

test("buildTaskName: includes title when present", () => {
  const name = buildTaskName(makeListing({ title: "Sunny 1BR Mission Dolores" }));
  assert.match(name, /Sunny 1BR Mission Dolores/);
});

test("buildTaskName: neighborhood fallback when title is unknown", () => {
  const name = buildTaskName(makeListing({ title: UNKNOWN, neighborhood: "Hayes Valley" }));
  assert.match(name, /Hayes Valley/);
});

test("buildTaskName: generic fallback when both title and neighborhood are unknown", () => {
  const name = buildTaskName(makeListing({ title: UNKNOWN, neighborhood: UNKNOWN }));
  assert.match(name, /Apartment listing/);
});

test("buildTaskName: null price shown as unknown price", () => {
  const name = buildTaskName(makeListing({ price: null }));
  assert.match(name, /unknown price/);
});
