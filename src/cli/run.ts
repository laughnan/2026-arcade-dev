import {
  missingOpenAIKeyMessage,
  parseListingsWithAgent,
  reviewListings,
} from "../extraction/agentParser";
import {
  type ArcadeClient,
  authorizeAndRunTool,
  buildArcadeClient,
} from "../integrations/arcadeClient";
import { buildTaskName, createListingTask } from "../integrations/asana";
import {
  buildInboxSearchInput,
  fetchUnreadInboxThreads,
  normalizeSearchThreads,
  threadIdFromSearchResult,
  trashThreadMessages,
} from "../integrations/gmail";
import { parseListings } from "../listings";
import { loadFixture, loadReportListings, writeReport } from "../nodeFs";
import { buildJsonReport } from "../report";
import { emptyRunSummary, type Listing } from "../types";
import { parseArgs } from "./args";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function requireClient(client: ArcadeClient | null): ArcadeClient {
  if (!client) throw new Error("Arcade client was not initialized");
  return client;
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
  if (useGmail && !args.listThreads && !process.env.OPENAI_API_KEY?.trim())
    throw new Error(missingOpenAIKeyMessage());

  if (args.listThreads) {
    const raw = await authorizeAndRunTool(
      requireClient(client),
      "Gmail.SearchThreads",
      buildInboxSearchInput(args.maxThreads, args.query),
      userId,
    );
    const threads = normalizeSearchThreads(raw);
    console.log(
      `Found ${threads.length} unread inbox thread(s)${args.query ? ` matching body filter: ${args.query}` : ""}`,
    );
    for (const t of threads) {
      const id = threadIdFromSearchResult(t);
      const snippet = String(t.snippet ?? "")
        .replace(/\s+/g, " ")
        .slice(0, 80);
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
    const emails = args.fixture
      ? [loadFixture(args.fixture)]
      : await fetchUnreadInboxThreads(requireClient(client), userId, args.maxThreads, args.query);
    console.log(`[2/4] Loaded ${emails.length} thread(s)`);
    for (const email of emails) {
      if (email.threadId) emailIdsByThreadId.set(email.threadId, email.messageIds ?? []);
    }

    for (const email of emails) {
      let listings: Listing[];
      if (useGmail) {
        console.log(
          `Parsing thread ${email.threadId || "unknown"}: ${email.subject || "no subject"}`,
        );
        try {
          listings = await parseListingsWithAgent(
            email,
            undefined,
            args.openaiModel,
            args.agentTimeout,
          );
          summary.diagnostics.push(
            `${email.threadId || "unknown"}: agent extracted ${listings.length} listing(s)`,
          );
        } catch (error) {
          summary.failed.push(
            `${email.threadId || "unknown"}: agent parse failed: ${String(error)}`,
          );
          listings = parseListings(email);
          if (listings.length)
            console.log(
              `Fell back to deterministic parser for ${email.threadId || "unknown"} (${listings.length} listing(s))`,
            );
          summary.diagnostics.push(
            `${email.threadId || "unknown"}: deterministic fallback extracted ${listings.length} listing(s)`,
          );
        }
      } else {
        listings = parseListings(email);
        summary.diagnostics.push(
          `${email.threadId || "unknown"}: deterministic parser extracted ${listings.length} listing(s)`,
        );
      }
      const validListings = listings.filter((l) => l.price !== null);
      if (!validListings.length) {
        const preview = email.body.replace(/\s+/g, " ").slice(0, 180) || "no body text extracted";
        summary.skipped.push(
          `${email.threadId || "unknown"}: not enough listing data | ${email.subject || "no subject"} | ${email.sender || "unknown sender"} | ${preview}`,
        );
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
        console.log(
          `[4/${totalSteps}] Review failed, proceeding with all parsed listings: ${String(error)}`,
        );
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
        summary.created.push(
          await createListingTask(requireClient(client), userId, projectId, listing),
        );
        console.log(`Created Asana task: ${buildTaskName(listing)}`);
      } catch (error) {
        if (threadId) failedThreadIds.add(threadId);
        summary.failed.push(`${buildTaskName(listing)}: ${String(error)}`);
      }
    } else {
      console.log(`Dry run listing: ${buildTaskName(listing)}`);
    }
  }

  writeReport(
    args.output,
    buildJsonReport(summary, !writeAsana, { gmailQuery: args.fixture ? undefined : args.query }),
  );
  console.log(`[${totalSteps}/${totalSteps}] Wrote ${args.output}`);

  for (const threadId of failedThreadIds) trashEligibleThreadIds.delete(threadId);

  if (writeAsana && trashEligibleThreadIds.size) {
    console.log(
      `[${totalSteps}/${totalSteps}] Trashing ${trashEligibleThreadIds.size} processed thread(s)`,
    );
    for (const threadId of trashEligibleThreadIds) {
      try {
        await trashThreadMessages(
          requireClient(client),
          userId,
          threadId,
          emailIdsByThreadId.get(threadId) ?? [],
        );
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
