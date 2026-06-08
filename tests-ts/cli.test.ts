import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, runCli } from "../src/cli.js";

test("agent timeout defaults to two minutes", () => {
  const args = parseArgs([], {});
  assert.equal(args.agentTimeout, 120);
});

test("fixture mode writes a report without Arcade credentials", async () => {
  const output = join(mkdtempSync(join(tmpdir(), "apartment-scout-")), "report.json");
  const originalEnv = { ...process.env };
  process.env = {};
  try {
    const result = await runCli(["--fixture", "--dry-run", "--output", output]);
    assert.equal(result, 0);
    const report = JSON.parse(readFileSync(output, "utf8"));
    assert.equal(report.mode, "dry_run");
    assert.equal(report.summary.parsedListings, 1);
    assert.equal(report.listings[0].source, "Craigslist");
  } finally {
    process.env = originalEnv;
  }
});

test("missing Arcade API key errors in live mode", async () => {
  const originalEnv = { ...process.env };
  process.env = {};
  try {
    await assert.rejects(() => runCli(["--max-threads", "1"]), /ARCADE_API_KEY/);
  } finally {
    process.env = originalEnv;
  }
});

test("live Gmail mode requires OpenAI API key", async () => {
  const originalEnv = { ...process.env };
  process.env = { ARCADE_API_KEY: "test", ARCADE_USER_ID: "test" };
  try {
    await assert.rejects(() => runCli(["--dry-run", "--max-threads", "1"]), /OPENAI_API_KEY/);
  } finally {
    process.env = originalEnv;
  }
});
