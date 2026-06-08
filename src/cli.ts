#!/usr/bin/env node
import "dotenv/config";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { authorizeAndRunTool, buildArcadeClient, ArcadeClient } from "./arcadeClient.js";
import {
  buildApiCreateTaskInput,
  buildCreateTaskInput,
  buildTaskName,
  isDuplicateListing,
  loadProjectMetadata,
  normalizeTasks,
  ProjectMetadata,
} from "./asana.js";
import { missingOpenAIKeyMessage, parseListingsWithAgent } from "./agentParser.js";
import { buildInboxSearchInput, normalizeSearchThreads, normalizeThread, threadIdFromSearchResult } from "./gmail.js";
import { parseListings } from "./listings.js";
import { buildJsonReport } from "./report.js";
import { emptyRunSummary, ParsedEmail } from "./types.js";

const DEFAULT_FIXTURE = "fixtures/craigslist_listing_email.txt";

interface CliArgs {
  maxThreads: number;
  dryRun: boolean;
  fixture?: string;
  openaiModel?: string;
  agentTimeout: number;
  asanaMetadata: string;
  output: string;
}

export function parseArgs(argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): CliArgs {
  const args: CliArgs = {
    maxThreads: Number.parseInt(env.MAX_THREADS || "10", 10),
    dryRun: false,
    openaiModel: env.OPENAI_MODEL || undefined,
    agentTimeout: Number.parseInt(env.AGENT_PARSE_TIMEOUT || "120", 10),
    asanaMetadata: env.ASANA_METADATA_FILE || "asana_project_metadata.json",
    output: "apartment-import-report.json",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--max-threads") args.maxThreads = Number.parseInt(requireValue(argv, ++index, arg), 10);
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--fixture") args.fixture = argv[index + 1] && !argv[index + 1].startsWith("--") ? argv[++index] : DEFAULT_FIXTURE;
    else if (arg === "--openai-model") args.openaiModel = requireValue(argv, ++index, arg);
    else if (arg === "--agent-timeout") args.agentTimeout = Number.parseInt(requireValue(argv, ++index, arg), 10);
    else if (arg === "--asana-metadata") args.asanaMetadata = requireValue(argv, ++index, arg);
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
  --max-threads <n>           Maximum inbox threads to inspect (default: 10)
  --dry-run                   Write report without creating Asana tasks or archiving threads
  --fixture [path]            Parse a local fixture email file (no Gmail or OpenAI required)
  --openai-model <model>      OpenAI model for listing extraction
  --agent-timeout <seconds>   Per-thread timeout for OpenAI extraction (default: 120)
  --asana-metadata <path>     Asana project metadata JSON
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
  return { threadId: `fixture:${basename(path)}`, subject, sender, body: bodyLines.join("\n") };
}

export async function fetchGmailThreads(client: ArcadeClient, userId: string, maxThreads: number): Promise<ParsedEmail[]> {
  const raw = await authorizeAndRunTool(client, "Gmail.SearchThreads", buildInboxSearchInput(maxThreads), userId);
  const emails: ParsedEmail[] = [];
  for (const result of normalizeSearchThreads(raw).slice(0, maxThreads)) {
    const threadId = threadIdFromSearchResult(result);
    if (!threadId) continue;
    const threadRaw = await authorizeAndRunTool(client, "Gmail.GetThread", { thread_id: threadId }, userId);
    emails.push(normalizeThread(threadRaw, threadId));
  }
  return emails;
}

async function fetchExistingAsanaTasks(client: ArcadeClient, userId: string, projectId: string): Promise<[Record<string, unknown>[], string | null]> {
  const attempts: Array<[string, Record<string, unknown>]> = [
    ["Asana.GetTasksWithoutId", { project: projectId }],
    ["Asana.SearchTasks", { project: projectId }],
  ];
  const errors: string[] = [];
  for (const [toolName, input] of attempts) {
    try {
      return [normalizeTasks(await authorizeAndRunTool(client, toolName, input, userId)), null];
    } catch (error) {
      errors.push(`${toolName}: ${String(error)}`);
    }
  }
  return [[], errors.join("; ")];
}

async function createAsanaTask(
  client: ArcadeClient,
  userId: string,
  projectId: string,
  listing: Parameters<typeof buildTaskName>[0],
  metadata: ProjectMetadata | null,
): Promise<string> {
  const toolName = metadata ? "AsanaApi.AddAsanaTask" : "Asana.CreateTask";
  const input = metadata ? buildApiCreateTaskInput(projectId, listing, metadata) : buildCreateTaskInput(projectId, listing);
  const raw = await authorizeAndRunTool(client, toolName, input, userId);
  if (isRecord(raw)) {
    const task = isRecord(raw.data) ? raw.data : raw;
    return String(task.permalink_url ?? task.permalinkUrl ?? task.gid ?? task.id ?? "created");
  }
  return "created";
}

async function archiveThread(client: ArcadeClient, userId: string, threadId: string): Promise<void> {
  await authorizeAndRunTool(client, "Gmail.ArchiveThread", { thread_id: threadId }, userId);
}

export async function runCli(argv: string[] = process.argv.slice(2)): Promise<number> {
  const args = parseArgs(argv);
  const summary = emptyRunSummary();
  const useGmail = !args.fixture;
  const writeAsana = !args.dryRun;

  let client: ArcadeClient | null = null;
  let userId = "";
  let projectId = "";
  if (useGmail || writeAsana) {
    client = buildArcadeClient(requireEnv("ARCADE_API_KEY"));
    userId = requireEnv("ARCADE_USER_ID");
  }
  if (writeAsana) projectId = requireEnv("ASANA_PROJECT_ID");
  if (useGmail && !process.env.OPENAI_API_KEY?.trim()) throw new Error(missingOpenAIKeyMessage());

  console.log("[1/4] Loading inbox Gmail threads");
  const emails = args.fixture ? [loadFixture(args.fixture)] : await fetchGmailThreads(client!, userId, args.maxThreads);
  console.log(`[2/4] Loaded ${emails.length} thread(s)`);

  const threadIdsToArchive = new Set<string>();

  for (const email of emails) {
    let listings;
    if (useGmail) {
      console.log(`Parsing thread ${email.threadId || "unknown"}: ${email.subject || "no subject"}`);
      try {
        listings = await parseListingsWithAgent(email, undefined, args.openaiModel, args.agentTimeout);
      } catch (error) {
        summary.failed.push(`${email.threadId || "unknown"}: agent parse failed: ${String(error)}`);
        listings = parseListings(email);
        if (listings.length) console.log(`Fell back to deterministic parser for ${email.threadId || "unknown"} (${listings.length} listing(s))`);
      }
    } else {
      listings = parseListings(email);
    }
    const validListings = listings.filter((l) => l.price !== null);
    if (!validListings.length) {
      const preview = email.body.replace(/\s+/g, " ").slice(0, 180) || "no body text extracted";
      summary.skipped.push(`${email.threadId || "unknown"}: not enough listing data | ${email.subject || "no subject"} | ${email.sender || "unknown sender"} | ${preview}`);
    } else {
      summary.parsed.push(...validListings);
      if (email.threadId && !email.threadId.startsWith("fixture:")) {
        threadIdsToArchive.add(email.threadId);
      }
    }
  }

  const metadata = writeAsana ? loadProjectMetadata(args.asanaMetadata) : null;
  let existingTasks: Record<string, unknown>[] = [];
  if (writeAsana && summary.parsed.length) {
    const [tasks, duplicateNote] = await fetchExistingAsanaTasks(client!, userId, projectId);
    existingTasks = tasks;
    if (duplicateNote) summary.failed.push(`Duplicate check best-effort only: ${duplicateNote}`);
  }

  console.log(`[3/4] Parsed ${summary.parsed.length} listing(s)`);
  for (const listing of summary.parsed) {
    if (writeAsana && isDuplicateListing(listing, existingTasks, metadata)) {
      summary.duplicates.push(listing);
      console.log(`Skipped duplicate: ${buildTaskName(listing)}`);
      continue;
    }
    if (writeAsana) {
      try {
        summary.created.push(await createAsanaTask(client!, userId, projectId, listing, metadata));
        console.log(`Created Asana task: ${buildTaskName(listing)}`);
      } catch (error) {
        summary.failed.push(`${buildTaskName(listing)}: ${String(error)}`);
      }
    } else {
      console.log(`Dry run listing: ${buildTaskName(listing)}`);
    }
  }

  writeFileSync(args.output, buildJsonReport(summary, !writeAsana), "utf8");
  console.log(`[4/4] Wrote ${args.output}`);

  if (writeAsana && threadIdsToArchive.size) {
    console.log(`[5/5] Archiving ${threadIdsToArchive.size} processed thread(s)`);
    for (const threadId of threadIdsToArchive) {
      try {
        await archiveThread(client!, userId, threadId);
        console.log(`Archived thread ${threadId}`);
      } catch (error) {
        console.log(`Could not archive thread ${threadId}: ${String(error)}`);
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
