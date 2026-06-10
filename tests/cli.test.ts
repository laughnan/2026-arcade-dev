import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, runCli } from "../src/cli/index";
import { buildInboxSearchInput } from "../src/integrations/gmail";

test("agent timeout defaults to two minutes", () => {
  const args = parseArgs([], {});
  assert.equal(args.agentTimeout, 120);
});

test("query is explicit-only so stale env values do not filter the inbox", () => {
  assert.equal(parseArgs([], { APARTMENT_SEARCH_QUERY: "from:zillow" }).query, "");
  assert.equal(parseArgs(["--query", "from:craigslist"], {}).query, "from:craigslist");
});

test("Gmail search uses unread inbox labels instead of all mail", () => {
  assert.deepEqual(buildInboxSearchInput(5, "from:craigslist"), {
    label_ids: ["INBOX", "UNREAD"],
    max_results: 5,
    include_spam_trash: false,
    exclude_automated: false,
    body: "from:craigslist",
  });
  assert.deepEqual(buildInboxSearchInput(5, ""), {
    label_ids: ["INBOX", "UNREAD"],
    max_results: 5,
    include_spam_trash: false,
    exclude_automated: false,
  });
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
    await assert.rejects(() => runCli(["--max-threads", "1", "--query", "from:craigslist"]), /ARCADE_API_KEY/);
  } finally {
    process.env = originalEnv;
  }
});

test("live Gmail mode requires OpenAI API key", async () => {
  const originalEnv = { ...process.env };
  process.env = { ARCADE_API_KEY: "test", ARCADE_USER_ID: "test" };
  try {
    await assert.rejects(() => runCli(["--dry-run", "--max-threads", "1", "--query", "from:craigslist"]), /OPENAI_API_KEY/);
  } finally {
    process.env = originalEnv;
  }
});
