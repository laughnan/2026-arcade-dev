import { type Listing, priceLabel, UNKNOWN } from "../types";
import { type ArcadeClient, authorizeAndRunTool } from "./arcadeClient";

export function buildTaskName(listing: Listing): string {
  const subject =
    listing.title !== UNKNOWN
      ? listing.title
      : listing.neighborhood !== UNKNOWN
        ? listing.neighborhood
        : "Apartment listing";
  return `[${listing.source}] ${priceLabel(listing)} - ${subject}`;
}

export function buildTaskDescription(listing: Listing): string {
  const rows: Array<[string, string]> = [
    ["Source", listing.source],
    ["Listing URL", listing.url || UNKNOWN],
    ["Price", priceLabel(listing)],
    ["Neighborhood", listing.neighborhood],
    ["Bedrooms", formatNumber(listing.bedrooms)],
    ["Bathrooms", formatNumber(listing.bathrooms)],
    ["Parking", listing.parking],
    ["Laundry", listing.laundry],
    ["Pet Policy", listing.petPolicy],
    ["Availability", listing.availability],
    ["Contact", listing.contact],
    ["Match Score", `${listing.score}/100`],
    ["Gmail Thread ID", listing.gmailThreadId || UNKNOWN],
  ];
  return [
    "Apartment Scout import",
    "",
    "| Field | Value |",
    "| --- | --- |",
    ...rows.map(([field, value]) => `| ${field} | ${escapeTable(value)} |`),
    "",
    "Match notes:",
    ...(listing.notes.length ? listing.notes.map((note) => `- ${note}`) : ["- No scoring notes."]),
    "",
    "Source email summary:",
    listing.sourceSummary || UNKNOWN,
  ].join("\n");
}

export function buildCreateTaskInput(projectId: string, listing: Listing): Record<string, unknown> {
  return {
    project: projectId,
    name: buildTaskName(listing),
    description: buildTaskDescription(listing),
  };
}

export async function createListingTask(
  client: ArcadeClient,
  userId: string,
  projectId: string,
  listing: Listing,
): Promise<string> {
  const raw = await authorizeAndRunTool(
    client,
    "Asana.CreateTask",
    buildCreateTaskInput(projectId, listing),
    userId,
  );
  if (isRecord(raw)) {
    const task = isRecord(raw.data) ? raw.data : raw;
    return String(task.permalink_url ?? task.permalinkUrl ?? task.gid ?? task.id ?? "created");
  }
  return "created";
}

function formatNumber(value: number | null): string {
  if (value === null) return UNKNOWN;
  return Number.isInteger(value) ? String(value) : String(value);
}

function escapeTable(value: string): string {
  return String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
