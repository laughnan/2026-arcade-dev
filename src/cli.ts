#!/usr/bin/env node
import "dotenv/config";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { authorizeAndRunTool, buildArcadeClient, ArcadeClient } from "./arcadeClient.js";
import { buildCreateTaskInput, buildTaskName } from "./asana.js";
import { missingOpenAIKeyMessage, parseListingsWithAgent, reviewListings } from "./agentParser.js";
import { buildInboxSearchInput, normalizeSearchThreads, normalizeThread, threadIdFromSearchResult } from "./gmail.js";
import { parseListings } from "./listings.js";
import { buildJsonReport } from "./report.js";
import { emptyRunSummary, Listing, ParsedEmail, UNKNOWN } from "./types.js";

const DEFAULT_FIXTURE = "fixtures/craigslist_listing_email.txt";
const DEFAULT_QUERY = "";

interface CliArgs {
  query: string;
  maxThreads: number;
  dryRun: boolean;
  listThreads: boolean;
  fixture?: string;
  asanaFromReport?: string;
  openaiModel?: string;
  agentTimeout: number;
  output: string;
}

export function parseArgs(argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): CliArgs {
  const args: CliArgs = {
    query: DEFAULT_QUERY,
    maxThreads: Number.parseInt(env.MAX_THREADS || "10", 10),
    dryRun: false,
    listThreads: false,
    openaiModel: env.OPENAI_MODEL || undefined,
    agentTimeout: Number.parseInt(env.AGENT_PARSE_TIMEOUT || "120", 10),
    output: "apartment-import-report.json",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--query") args.query = requireValue(argv, ++index, arg);
    else if (arg === "--max-threads") args.maxThreads = Number.parseInt(requireValue(argv, ++index, arg), 10);
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--list-threads") args.listThreads = true;
    else if (arg === "--dry-run-asana") args.asanaFromReport = argv[index + 1] && !argv[index + 1].startsWith("--") ? argv[++index] : args.output;
    else if (arg === "--fixture") args.fixture = argv[index + 1] && !argv[index + 1].startsWith("--") ? argv[++index] : DEFAULT_FIXTURE;
    else if (arg === "--openai-model") args.openaiModel = requireValue(argv, ++index, arg);
    else if (arg === "--agent-timeout") args.agentTimeout = Number.parseInt(requireValue(argv, ++index, arg), 10);
    else if (arg === "--output") args.output = requireValue(argv, ++index, arg);
    else if (arg === "-h" || arg === "--help") {
      printHelp();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function requireValue(argv: string[], index: number, flag: string): string {
  const value = argv[index];
  if (!value || value.startsWith("--")) throw new Error(`Missing value for ${flag}`);
  return value;
}

function printHelp(): void {
  console.log(`Usage: apartment-scout [options]

Options:
  --max-threads <n>           Maximum unread inbox threads to inspect (default: 10)
  --query <query>             Optional Gmail body keyword filter; omitted means all unread inbox threads
  --list-threads              List unread inbox threads from Gmail and exit (1 tool call, no OpenAI)
  --dry-run                   Write report without creating Asana tasks or trashing threads
  --dry-run-asana [path]      Push listings from an existing JSON report to Asana (skips Gmail)
  --fixture [path]            Parse a local fixture email file (no Gmail or OpenAI required)
  --openai-model <model>      OpenAI model for listing extraction
  --agent-timeout <seconds>   Per-thread timeout for OpenAI extraction (default: 120)
  --output <path>             JSON report path
`);
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export function loadFixture(path: string): ParsedEmail {
  if (!existsSync(path)) throw new Error(`Fixture file not found: ${path}`);
  const raw = readFileSync(path, "utf8");
  let subject = "";
  let sender = "";
  const bodyLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (line.toLowerCase().startsWith("subject:")) subject = line.split(":", 2)[1].trim();
    else if (line.toLowerCase().startsWith("from:")) sender = line.split(":", 2)[1].trim();
    else bodyLines.push(line);
  }
  return { threadId: `fixture:${basename(path)}`, subject, sender, body: bodyLines.join("\n"), messageIds: [] };
}

export function loadReportListings(path: string): Listing[] {
  if (!existsSync(path)) throw new Error(`Report file not found: ${path}`);
  const raw = JSON.parse(readFileSync(path, "utf8")) as { listings?: unknown[] };
  if (!Array.isArray(raw.listings)) throw new Error(`No listings array found in ${path}`);
  return raw.listings.flatMap((item) => {
    if (!isRecord(item) || item.price === null || item.price === undefined) return [];
    return [
      {
        title: String(item.title ?? UNKNOWN),
        source: String(item.source ?? UNKNOWN),
        url: String(item.url ?? ""),
        price: typeof item.price === "number" ? item.price : null,
        neighborhood: String(item.neighborhood ?? UNKNOWN),
        bedrooms: typeof item.bedrooms === "number" ? item.bedrooms : null,
        bathrooms: typeof item.bathrooms === "number" ? item.bathrooms : null,
        parking: String(item.parking ?? UNKNOWN),
        laundry: String(item.laundry ?? UNKNOWN),
        petPolicy: String(item.petPolicy ?? UNKNOWN),
        availability: String(item.availability ?? UNKNOWN),
        contact: String(item.contact ?? UNKNOWN),
        gmailThreadId: String(item.gmailThreadId ?? ""),
        score: typeof item.score === "number" ? item.score : 0,
        notes: Array.isArray(item.scoreReasons) ? item.scoreReasons.map(String) : [],
        sourceSummary: String(item.sourceSummary ?? ""),
      } satisfies Listing,
    ];
  });
}

export async function fetchGmailThreads(client: ArcadeClient, userId: string, maxThreads: number, query: string): Promise<ParsedEmail[]> {
  const raw = await authorizeAndRunTool(client, "Gmail.SearchThreads", buildInboxSearchInput(maxThreads, query), userId);
  const emails: ParsedEmail[] = [];
  for (const result of normalizeSearchThreads(raw).slice(0, maxThreads)) {
    const threadId = threadIdFromSearchResult(result);
    if (!threadId) continue;
    const threadRaw = await authorizeAndRunTool(client, "Gmail.GetThread", { thread_id: threadId }, userId);
    emails.push(normalizeThread(threadRaw, threadId));
  }
  return emails;
}

async function createAsanaTask(
  client: ArcadeClient,
  userId: string,
  projectId: string,
  listing: Parameters<typeof buildTaskName>[0],
): Promise<string> {
  const raw = await authorizeAndRunTool(client, "Asana.CreateTask", buildCreateTaskInput(projectId, listing), userId);
  if (isRecord(raw)) {
    const task = isRecord(raw.data) ? raw.data : raw;
    return String(task.permalink_url ?? task.permalinkUrl ?? task.gid ?? task.id ?? "created");
  }
  return "created";
}

async function trashThreadMessages(client: ArcadeClient, userId: string, threadId: string, emailIds: string[]): Promise<void> {
  if (!emailIds.length) throw new Error(`No Gmail message IDs found for thread ${threadId}`);
  for (const emailId of emailIds) {
    await authorizeAndRunTool(client, "Gmail.TrashEmail", { email_id: emailId }, userId);
  }
}

export async function runCli(argv: string[] = process.argv.slice(2)): Promise<number> {
  const args = parseArgs(argv);
  const summary = emptyRunSummary();
  const useGmail = !args.fixture && !args.asanaFromReport;
  const writeAsana = !args.dryRun && !args.listThreads;
  const emailIdsByThreadId = new Map<string, string[]>();

  let client: ArcadeClient | null = null;
  let userId = "";
  let projectId = "";
  if (useGmail || writeAsana || args.listThreads) {
    client = buildArcadeClient(requireEnv("ARCADE_API_KEY"));
    userId = requireEnv("ARCADE_USER_ID");
  }
  if (writeAsana) projectId = requireEnv("ASANA_PROJECT_ID");
  if (useGmail && !args.listThreads && !process.env.OPENAI_API_KEY?.trim()) throw new Error(missingOpenAIKeyMessage());

  if (args.listThreads) {
    const raw = await authorizeAndRunTool(client!, "Gmail.SearchThreads", buildInboxSearchInput(args.maxThreads, args.query), userId);
    const threads = normalizeSearchThreads(raw);
    console.log(`Found ${threads.length} unread inbox thread(s)${args.query ? ` matching body filter: ${args.query}` : ""}`);
    for (const t of threads) {
      const id = threadIdFromSearchResult(t);
      const snippet = String(t.snippet ?? "").replace(/\s+/g, " ").slice(0, 80);
      console.log(`  ${id}  ${snippet || "(no snippet)"}`);
    }
    return 0;
  }

  if (args.asanaFromReport) {
    console.log(`[1/3] Loading listings from ${args.asanaFromReport}`);
    summary.parsed.push(...loadReportListings(args.asanaFromReport));
    console.log(`[2/3] Loaded ${summary.parsed.length} listing(s)`);
  } else {
    console.log("[1/4] Loading unread inbox Gmail threads");
    const emails = args.fixture ? [loadFixture(args.fixture)] : await fetchGmailThreads(client!, userId, args.maxThreads, args.query);
    console.log(`[2/4] Loaded ${emails.length} thread(s)`);
    for (const email of emails) {
      if (email.threadId) emailIdsByThreadId.set(email.threadId, email.messageIds ?? []);
    }

    for (const email of emails) {
      let listings;
      if (useGmail) {
        console.log(`Parsing thread ${email.threadId || "unknown"}: ${email.subject || "no subject"}`);
        try {
          listings = await parseListingsWithAgent(email, undefined, args.openaiModel, args.agentTimeout);
          summary.diagnostics.push(`${email.threadId || "unknown"}: agent extracted ${listings.length} listing(s)`);
        } catch (error) {
          summary.failed.push(`${email.threadId || "unknown"}: agent parse failed: ${String(error)}`);
          listings = parseListings(email);
          if (listings.length) console.log(`Fell back to deterministic parser for ${email.threadId || "unknown"} (${listings.length} listing(s))`);
          summary.diagnostics.push(`${email.threadId || "unknown"}: deterministic fallback extracted ${listings.length} listing(s)`);
        }
      } else {
        listings = parseListings(email);
        summary.diagnostics.push(`${email.threadId || "unknown"}: deterministic parser extracted ${listings.length} listing(s)`);
      }
      const validListings = listings.filter((l) => l.price !== null);
      if (!validListings.length) {
        const preview = email.body.replace(/\s+/g, " ").slice(0, 180) || "no body text extracted";
        summary.skipped.push(`${email.threadId || "unknown"}: not enough listing data | ${email.subject || "no subject"} | ${email.sender || "unknown sender"} | ${preview}`);
      } else {
        summary.parsed.push(...validListings);
      }
    }
  }

  const totalSteps = args.asanaFromReport ? 3 : 5;

  if (!args.asanaFromReport) {
    console.log(`[3/${totalSteps}] Parsed ${summary.parsed.length} listing(s)`);
    if (useGmail && summary.parsed.length) {
      try {
        const before = summary.parsed.length;
        summary.parsed = await reviewListings(summary.parsed, args.openaiModel, args.agentTimeout);
        console.log(`[4/${totalSteps}] Review kept ${summary.parsed.length}/${before} listing(s)`);
        summary.diagnostics.push(`review kept ${summary.parsed.length}/${before} listing(s)`);
      } catch (error) {
        console.log(`[4/${totalSteps}] Review failed, proceeding with all parsed listings: ${String(error)}`);
        summary.diagnostics.push(`review failed: ${String(error)}`);
      }
    }
  }

  const trashEligibleThreadIds = new Set<string>();
  const failedThreadIds = new Set<string>();

  for (const listing of summary.parsed) {
    const threadId = listing.gmailThreadId;
    if (writeAsana && useGmail && threadId && !threadId.startsWith("fixture:")) {
      trashEligibleThreadIds.add(threadId);
    }
    if (writeAsana) {
      try {
        summary.created.push(await createAsanaTask(client!, userId, projectId, listing));
        console.log(`Created Asana task: ${buildTaskName(listing)}`);
      } catch (error) {
        if (threadId) failedThreadIds.add(threadId);
        summary.failed.push(`${buildTaskName(listing)}: ${String(error)}`);
      }
    } else {
      console.log(`Dry run listing: ${buildTaskName(listing)}`);
    }
  }

  writeFileSync(args.output, buildJsonReport(summary, !writeAsana, { gmailQuery: args.fixture ? undefined : args.query }), "utf8");
  console.log(`[${totalSteps}/${totalSteps}] Wrote ${args.output}`);

  for (const threadId of failedThreadIds) trashEligibleThreadIds.delete(threadId);

  if (writeAsana && trashEligibleThreadIds.size) {
    console.log(`[${totalSteps}/${totalSteps}] Trashing ${trashEligibleThreadIds.size} processed thread(s)`);
    for (const threadId of trashEligibleThreadIds) {
      try {
        await trashThreadMessages(client!, userId, threadId, emailIdsByThreadId.get(threadId) ?? []);
        console.log(`Trashed thread ${threadId}`);
      } catch (error) {
        console.log(`Could not trash thread ${threadId}: ${String(error)}`);
      }
    }
  }

  if (summary.failed.length) {
    console.log("Completed with warnings:");
    for (const item of summary.failed) console.log(`- ${item}`);
  }
  return 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runCli().then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    },
  );
}
