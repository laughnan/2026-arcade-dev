import { readFileSync } from "node:fs";
import { Listing, UNKNOWN, priceLabel } from "./types.js";

export interface ProjectMetadata {
  project?: { workspace_gid?: string };
  custom_fields?: Array<{
    gid: string;
    name: string;
    type: string;
    enum_options?: Array<{ gid: string; name: string; enabled?: boolean }>;
  }>;
}

type CustomFieldMetadata = NonNullable<ProjectMetadata["custom_fields"]>[number];

export function buildTaskName(listing: Listing): string {
  const subject = listing.title !== UNKNOWN ? listing.title : listing.neighborhood !== UNKNOWN ? listing.neighborhood : "Apartment listing";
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
    assignee_id: null,
  };
}

export function buildApiCreateTaskInput(projectId: string, listing: Listing, metadata: ProjectMetadata): Record<string, unknown> {
  const data: Record<string, unknown> = {
    name: buildTaskName(listing),
    notes: buildTaskDescription(listing),
    projects: [projectId],
  };
  if (metadata.project?.workspace_gid) data.workspace = metadata.project.workspace_gid;
  const customFields = buildCustomFields(listing, metadata);
  if (Object.keys(customFields).length) data.custom_fields = customFields;
  return {
    mode: "execute",
    include_optional_fields: ["gid", "permalink_url", "custom_fields"],
    request_body: JSON.stringify({ data }),
  };
}

export function loadProjectMetadata(path?: string | null): ProjectMetadata | null {
  if (!path) return null;
  return JSON.parse(readFileSync(path, "utf8")) as ProjectMetadata;
}

export function buildCustomFields(listing: Listing, metadata: ProjectMetadata | null): Record<string, unknown> {
  if (!metadata?.custom_fields) return {};
  const fieldMap = new Map(metadata.custom_fields.map((field) => [field.name.trim().toLowerCase(), field]));
  const customFields: Record<string, unknown> = {};
  const sourceField = fieldMap.get("source");
  const sourceGid = enumOptionGid(sourceField, listing.source) ?? enumOptionGid(sourceField, "Manual");
  if (sourceField && sourceGid) customFields[sourceField.gid] = sourceGid;
  const rentField = fieldMap.get("rent cost");
  if (rentField && listing.price !== null) customFields[rentField.gid] = listing.price;
  const neighborhoodField = fieldMap.get("neighborhood");
  if (neighborhoodField && listing.neighborhood !== UNKNOWN) customFields[neighborhoodField.gid] = listing.neighborhood;
  const uniqueIdField = fieldMap.get("unique id");
  const uniqueIdValue = listing.url || listing.gmailThreadId;
  if (uniqueIdField && uniqueIdValue) customFields[uniqueIdField.gid] = uniqueIdValue;
  const gmailThreadField = fieldMap.get("gmail thread id");
  if (gmailThreadField && listing.gmailThreadId) customFields[gmailThreadField.gid] = listing.gmailThreadId;
  return customFields;
}

function enumOptionGid(field: CustomFieldMetadata | undefined, optionName: string): string | null {
  const normalized = optionName.trim().toLowerCase();
  for (const option of field?.enum_options ?? []) {
    if (option.enabled === false) continue;
    if (option.name.trim().toLowerCase() === normalized) return option.gid;
  }
  return null;
}

export function isDuplicateListing(listing: Listing, tasks: Record<string, unknown>[], metadata?: ProjectMetadata | null): boolean {
  const uniqueId = listing.url || listing.gmailThreadId;
  if (!uniqueId) return false;
  const uniqueIdFieldGid = metadata?.custom_fields?.find((f) => f.name.trim().toLowerCase() === "unique id")?.gid;
  return tasks.some((task) => {
    if (uniqueIdFieldGid && Array.isArray(task.custom_fields)) {
      for (const field of task.custom_fields) {
        if (isRecord(field) && field.gid === uniqueIdFieldGid && String(field.text_value ?? "").trim() === uniqueId.trim()) {
          return true;
        }
      }
    }
    // Fall back to haystack search on task text fields
    const haystack = ["name", "notes", "description", "permalink_url", "permalinkUrl"].map((key) => String(task[key] ?? "")).join(" ");
    return [listing.url, listing.gmailThreadId].filter(Boolean).some((id) => haystack.includes(id));
  });
}

export function normalizeTasks(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) return raw.filter(isRecord);
  if (isRecord(raw)) {
    for (const key of ["tasks", "data", "results"]) {
      if (Array.isArray(raw[key])) return raw[key].filter(isRecord);
    }
  }
  return [];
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
