import test from "node:test";
import assert from "node:assert/strict";
import { buildJsonReport } from "../src/report.js";
import { emptyRunSummary } from "../src/types.js";

test("JSON report is machine-readable and summarizes counts", () => {
  const summary = emptyRunSummary();
  summary.skipped.push("thread-1: not enough listing data");

  const report = JSON.parse(buildJsonReport(summary, true, { gmailQuery: "from:craigslist" }));

  assert.equal(report.mode, "dry_run");
  assert.equal(report.gmailQuery, "from:craigslist");
  assert.equal(report.summary.parsedListings, 0);
  assert.equal(report.summary.skippedThreads, 1);
  assert.deepEqual(report.skippedThreads, ["thread-1: not enough listing data"]);
});
