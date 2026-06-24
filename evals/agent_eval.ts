#!/usr/bin/env npx tsx
/**
 * Manual agent eval harness.
 *
 * Runs parseListingsWithAgent against fixture files and measures:
 *   - Precision / recall vs. ground-truth listing count
 *   - Per-field accuracy (price, bedrooms, parking, laundry)
 *
 * Results are cached by content hash to avoid redundant API calls.
 *
 * Usage:
 *   npx tsx evals/agent_eval.ts
 *   npx tsx evals/agent_eval.ts --fixture craigslist_listing_email
 *   npx tsx evals/agent_eval.ts --no-cache
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { parseListingsWithAgent } from "../src/extraction/agentParser";
import type { Listing, ParsedEmail } from "../src/types";

const FIXTURES_DIR = path.resolve(import.meta.dirname, "../fixtures");
const CACHE_DIR = path.resolve(import.meta.dirname, ".cache");

interface GroundTruthListing {
  price?: number | null;
  bedrooms?: number | null;
  parking?: string;
  laundry?: string;
}

interface GroundTruth {
  expectedListingCount: number;
  listings?: GroundTruthListing[];
  _note?: string;
}

interface CachedResult {
  contentHash: string;
  listings: Listing[];
  timestamp: string;
}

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

function contentHash(email: ParsedEmail): string {
  const content = `${email.subject}\n${email.sender}\n${email.body}`;
  return crypto.createHash("sha256").update(content).digest("hex").slice(0, 16);
}

function loadCache(name: string, hash: string): Listing[] | null {
  const cachePath = path.join(CACHE_DIR, `${name}.json`);
  if (!fs.existsSync(cachePath)) return null;
  const cached: CachedResult = JSON.parse(fs.readFileSync(cachePath, "utf8"));
  return cached.contentHash === hash ? cached.listings : null;
}

function saveCache(name: string, hash: string, listings: Listing[]): void {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cached: CachedResult = {
    contentHash: hash,
    listings,
    timestamp: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(CACHE_DIR, `${name}.json`), JSON.stringify(cached, null, 2));
}

function greedyMatch(actual: Listing[], expected: GroundTruthListing[]): number {
  const used = new Set<number>();
  let matched = 0;
  for (const exp of expected) {
    for (let i = 0; i < actual.length; i++) {
      if (used.has(i)) continue;
      if (fieldsMatch(actual[i], exp)) {
        used.add(i);
        matched++;
        break;
      }
    }
  }
  return matched;
}

function fieldsMatch(listing: Listing, expected: GroundTruthListing): boolean {
  if ("price" in expected && listing.price !== expected.price) return false;
  if ("bedrooms" in expected && listing.bedrooms !== expected.bedrooms) return false;
  if ("parking" in expected && listing.parking !== expected.parking) return false;
  if ("laundry" in expected && listing.laundry !== expected.laundry) return false;
  return true;
}

function fieldAccuracy(
  actual: Listing[],
  expected: GroundTruthListing[],
  field: keyof GroundTruthListing,
): { correct: number; total: number } {
  let correct = 0;
  let total = 0;
  const used = new Set<number>();
  for (const exp of expected) {
    if (!(field in exp)) continue;
    total++;
    for (let i = 0; i < actual.length; i++) {
      if (used.has(i)) continue;
      const a = actual[i] as Record<string, unknown>;
      if (a[field] === exp[field]) {
        used.add(i);
        correct++;
        break;
      }
    }
  }
  return { correct, total };
}

async function runFixture(
  name: string,
  useCache: boolean,
): Promise<{
  name: string;
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  fieldAccuracy: Record<string, string>;
  note?: string;
}> {
  const txtPath = path.join(FIXTURES_DIR, `${name}.txt`);
  const gtPath = path.join(FIXTURES_DIR, `${name}.ground_truth.json`);
  const gt: GroundTruth = JSON.parse(fs.readFileSync(gtPath, "utf8"));
  const email = readEmailFixture(txtPath);
  const hash = contentHash(email);

  let listings: Listing[];
  if (useCache) {
    const cached = loadCache(name, hash);
    if (cached) {
      process.stdout.write(`  [cache hit] ${name}\n`);
      listings = cached;
    } else {
      process.stdout.write(`  [api call] ${name}...\n`);
      listings = await parseListingsWithAgent(email);
      saveCache(name, hash, listings);
    }
  } else {
    process.stdout.write(`  [api call] ${name}...\n`);
    listings = await parseListingsWithAgent(email);
    saveCache(name, hash, listings);
  }

  const expectedListings = gt.listings ?? [];
  const gtCount = gt.expectedListingCount;

  // Count-based TP/FP/FN
  const tp = Math.min(listings.length, gtCount);
  const fp = Math.max(0, listings.length - gtCount);
  const fn = Math.max(0, gtCount - listings.length);
  const precision = listings.length === 0 ? 1 : tp / listings.length;
  const recall = gtCount === 0 ? 1 : tp / gtCount;

  // Field accuracy against ground-truth listing objects
  const fields: Array<keyof GroundTruthListing> = ["price", "bedrooms", "parking", "laundry"];
  const fieldAcc: Record<string, string> = {};
  for (const f of fields) {
    const { correct, total } = fieldAccuracy(listings, expectedListings, f);
    fieldAcc[f] = total === 0 ? "n/a" : `${correct}/${total}`;
  }

  return { name, tp, fp, fn, precision, recall, fieldAccuracy: fieldAcc, note: gt._note };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const fixtureArg = args.indexOf("--fixture");
  const targetFixture = fixtureArg >= 0 ? args[fixtureArg + 1] : null;
  const useCache = !args.includes("--no-cache");

  const pairs = fs
    .readdirSync(FIXTURES_DIR)
    .filter((f) => f.endsWith(".txt"))
    .map((f) => f.replace(/\.txt$/, ""))
    .filter((name) => fs.existsSync(path.join(FIXTURES_DIR, `${name}.ground_truth.json`)))
    .filter((name) => !targetFixture || name === targetFixture);

  if (pairs.length === 0) {
    console.error(
      targetFixture ? `No fixture found: ${targetFixture}` : "No fixture pairs found",
    );
    process.exit(1);
  }

  console.log(`\nAgent eval — ${pairs.length} fixture(s), cache=${useCache}\n`);

  const results = [];
  for (const name of pairs) {
    try {
      const result = await runFixture(name, useCache);
      results.push(result);
    } catch (err) {
      console.error(`  ERROR ${name}:`, err);
    }
  }

  // Summary table
  console.log("\n" + "─".repeat(90));
  console.log(
    "Fixture".padEnd(40) +
      "TP  FP  FN".padEnd(14) +
      "Prec".padEnd(8) +
      "Rec".padEnd(8) +
      "price  beds  park  laun",
  );
  console.log("─".repeat(90));

  let totalTp = 0;
  let totalFp = 0;
  let totalFn = 0;
  for (const r of results) {
    totalTp += r.tp;
    totalFp += r.fp;
    totalFn += r.fn;
    const fa = r.fieldAccuracy;
    console.log(
      r.name.slice(0, 39).padEnd(40) +
        `${r.tp}   ${r.fp}   ${r.fn}`.padEnd(14) +
        `${(r.precision * 100).toFixed(0)}%`.padEnd(8) +
        `${(r.recall * 100).toFixed(0)}%`.padEnd(8) +
        `${fa.price}  ${fa.bedrooms}  ${fa.parking}  ${fa.laundry}`,
    );
  }

  console.log("─".repeat(90));
  const overallPrec = totalTp + totalFp === 0 ? 1 : totalTp / (totalTp + totalFp);
  const overallRec = totalTp + totalFn === 0 ? 1 : totalTp / (totalTp + totalFn);
  console.log(
    "TOTAL".padEnd(40) +
      `${totalTp}   ${totalFp}   ${totalFn}`.padEnd(14) +
      `${(overallPrec * 100).toFixed(0)}%`.padEnd(8) +
      `${(overallRec * 100).toFixed(0)}%`.padEnd(8),
  );
  console.log();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
