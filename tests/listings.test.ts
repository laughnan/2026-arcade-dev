import test from "node:test";
import assert from "node:assert/strict";
import { buildCreateTaskInput } from "../src/integrations/asana";
import { parseListing, parseListings } from "../src/listings";
import type { ParsedEmail } from "../src/types";

const CRAIGSLIST_BODY = `
Sunny 1 bed / 1 bath apartment in Mission Dolores.
Rent is $3,200. Available 7/1.
Listing: https://example.com/tracker
https://sfbay.craigslist.org/sfc/apa/d/san-francisco-sunny-mission-dolores/1234567890.html
Garage parking included. In-unit laundry. Cats ok.
Contact Alex at alex.landlord@example.com.
`;

test("parses Craigslist-style email", () => {
  const listing = parseListing({
    threadId: "thread-123",
    subject: "$3,200 / 1BR - Sunny Mission Dolores apartment",
    sender: "craigslist reply <reply@sfbay.craigslist.org>",
    body: CRAIGSLIST_BODY,
  });
  assert.ok(listing);
  assert.equal(listing.source, "Craigslist");
  assert.equal(listing.price, 3200);
  assert.equal(listing.bedrooms, 1);
  assert.equal(listing.bathrooms, 1);
  assert.equal(listing.parking, "included");
  assert.equal(listing.laundry, "in-unit");
  assert.equal(listing.petPolicy, "cats ok");
  assert.match(listing.url, /craigslist\.org/);
});

test("unknown optional fields remain unknown", () => {
  const listing = parseListing({
    threadId: "thread-456",
    subject: "Studio near transit - $2,450",
    sender: "manager@example.com",
    body: "Studio apartment. https://example.com/listing/1",
  });
  assert.ok(listing);
  assert.equal(listing.bedrooms, 0);
  assert.equal(listing.parking, "unknown");
  assert.equal(listing.laundry, "unknown");
  assert.equal(listing.petPolicy, "unknown");
});

test("Craigslist digest splits into individual listing URLs", () => {
  const listings = parseListings({
    threadId: "digest-1",
    subject: "(2 new results) apartments / housing for rent",
    sender: "craigslist <alerts@craigslist.org>",
    body: `
      $2,950 / 1br - Sunny Mission flat
      https://sfbay.craigslist.org/sfc/apa/d/san-francisco-sunny-mission-flat/111.html
      parking included

      $3,450 / 2br - Noe Valley top floor
      https://sfbay.craigslist.org/sfc/apa/d/san-francisco-noe-valley-top-floor/222.html
      in-unit laundry
    `,
  });
  assert.equal(listings.length, 2);
  assert.equal(listings[0].price, 2950);
  assert.match(listings[0].url, /111\.html/);
  assert.match(listings[1].title, /Noe Valley/);
});

test("optimized Asana payload leaves assignee unset and keeps metadata in description", () => {
  const listing = parseListing({
    threadId: "thread-123",
    subject: "$3,200 / 1BR - Sunny Mission Dolores apartment",
    sender: "craigslist reply <reply@sfbay.craigslist.org>",
    body: CRAIGSLIST_BODY,
  });
  assert.ok(listing);
  const payload = buildCreateTaskInput("project-1", listing);
  assert.equal("assignee" in payload, false);
  assert.equal("assignee_id" in payload, false);
  assert.match(String(payload.description), /Gmail Thread ID/);
  assert.match(String(payload.description), /thread-123/);
});

test("under-budget listing with amenities scores higher", () => {
  const good = parseListing(
    {
      threadId: "good",
      subject: "1BR - $3,000 Mission Dolores",
      sender: "craigslist",
      body: "https://sfbay.craigslist.org/listing 1 bed 1 bath parking included in-unit laundry",
    },
    { maxBudget: 3400, preferredNeighborhoods: ["mission"], requireParking: false, preferParking: true, preferInUnitLaundry: true },
  );
  const expensive = parseListing(
    {
      threadId: "bad",
      subject: "1BR - $4,200 Mission Dolores",
      sender: "craigslist",
      body: "https://sfbay.craigslist.org/listing2 1 bed 1 bath no parking no laundry",
    },
    { maxBudget: 3400, preferredNeighborhoods: ["mission"], requireParking: false, preferParking: true, preferInUnitLaundry: true },
  );
  assert.ok(good);
  assert.ok(expensive);
  assert.ok(good.score > expensive.score);
});
