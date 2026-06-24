/**
 * Offline CI fixture corpus test.
 *
 * Discovers all *.txt + *.ground_truth.json pairs under fixtures/ and runs
 * the deterministic parseListings against each. Asserts:
 *   - listing count matches expectedListingCount
 *   - each ground-truth listing's fields match the parsed output
 *
 * No network calls, no API key required.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseListings } from "../src/listings";
import type { Listing, ParsedEmail } from "../src/types";

interface GroundTruthListing {
  price?: number | null;
  bedrooms?: number | null;
  parking?: string;
  laundry?: string;
}

interface GroundTruth {
  expectedListingCount: number;
  deterministic_false_positives?: number;
  listings?: GroundTruthListing[];
  _note?: string;
}

const FIXTURES_DIR = path.resolve(import.meta.dirname ?? __dirname, "../fixtures");

function readEmailFixture(txtPath: string): ParsedEmail {
  const raw = fs.readFileSync(txtPath, "utf8");
  const lines = raw.split("\n");
  const fromLine = lines.find((l) => l.startsWith("From: ")) ?? "";
  const subjectLine = lines.find((l) => l.startsWith("Subject: ")) ?? "";
  const bodyStart = lines.findIndex((l) => l === "") + 1;
  return {
    threadId: path.basename(txtPath, ".txt"),
    subject: subjectLine.replace(/^Subject: /, ""),
    sender: fromLine.replace(/^From: /, ""),
    body: lines.slice(bodyStart).join("\n"),
  };
}

function matchesGroundTruth(listing: Listing, expected: GroundTruthListing): boolean {
  if ("price" in expected && listing.price !== expected.price) return false;
  if ("bedrooms" in expected && listing.bedrooms !== expected.bedrooms) return false;
  if ("parking" in expected && listing.parking !== expected.parking) return false;
  if ("laundry" in expected && listing.laundry !== expected.laundry) return false;
  return true;
}

// Discover fixture pairs
const pairs = fs
  .readdirSync(FIXTURES_DIR)
  .filter((f) => f.endsWith(".txt"))
  .map((f) => f.replace(/\.txt$/, ""))
  .filter((name) => fs.existsSync(path.join(FIXTURES_DIR, `${name}.ground_truth.json`)));

assert.ok(pairs.length > 0, "No fixture pairs found in fixtures/ directory");

for (const name of pairs) {
  const txtPath = path.join(FIXTURES_DIR, `${name}.txt`);
  const gtPath = path.join(FIXTURES_DIR, `${name}.ground_truth.json`);
  const gt: GroundTruth = JSON.parse(fs.readFileSync(gtPath, "utf8"));

  test(`fixture: ${name} — count`, () => {
    const email = readEmailFixture(txtPath);
    const listings = parseListings(email);
    assert.equal(
      listings.length,
      gt.expectedListingCount,
      `Expected ${gt.expectedListingCount} listings, got ${listings.length}${gt._note ? `\n  Note: ${gt._note}` : ""}`,
    );
  });

  for (const [i, expected] of (gt.listings ?? []).entries()) {
    test(`fixture: ${name} — listing[${i}] fields`, () => {
      const email = readEmailFixture(txtPath);
      const listings = parseListings(email);
      const listing = listings[i];
      assert.ok(listing, `No listing at index ${i}`);
      assert.ok(
        matchesGroundTruth(listing, expected),
        `Field mismatch for listing[${i}]:\n  got:      price=${listing.price} bedrooms=${listing.bedrooms} parking=${listing.parking} laundry=${listing.laundry}\n  expected: price=${expected.price} bedrooms=${expected.bedrooms} parking=${expected.parking} laundry=${expected.laundry}`,
      );
    });
  }
}
