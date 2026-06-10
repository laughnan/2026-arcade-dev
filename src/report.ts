import { buildTaskName } from "./integrations/asana";
import type { RunSummary } from "./types";

export interface ReportContext {
  gmailQuery?: string;
}

export function buildJsonReport(
  summary: RunSummary,
  dryRun: boolean,
  context: ReportContext = {},
): string {
  return `${JSON.stringify(
    {
      mode: dryRun ? "dry_run" : "live",
      gmailQuery: context.gmailQuery ?? null,
      summary: {
        parsedListings: summary.parsed.length,
        createdTasks: summary.created.length,
        skippedDuplicates: summary.duplicates.length,
        skippedThreads: summary.skipped.length,
        failedActions: summary.failed.length,
      },
      listings: summary.parsed.map((listing) => ({
        taskName: buildTaskName(listing),
        title: listing.title,
        source: listing.source,
        url: listing.url || null,
        price: listing.price,
        neighborhood: listing.neighborhood,
        bedrooms: listing.bedrooms,
        bathrooms: listing.bathrooms,
        parking: listing.parking,
        laundry: listing.laundry,
        petPolicy: listing.petPolicy,
        availability: listing.availability,
        contact: listing.contact,
        gmailThreadId: listing.gmailThreadId || null,
        score: listing.score,
        scoreReasons: listing.notes,
        sourceSummary: listing.sourceSummary,
      })),
      createdTasks: summary.created,
      duplicates: summary.duplicates.map((listing) => ({
        taskName: buildTaskName(listing),
        url: listing.url || null,
        gmailThreadId: listing.gmailThreadId || null,
      })),
      skippedThreads: summary.skipped,
      failedActions: summary.failed,
      diagnostics: summary.diagnostics,
    },
    null,
    2,
  )}\n`;
}
