import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { type Listing, type ParsedEmail, UNKNOWN } from "./types";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
  return {
    threadId: `fixture:${basename(path)}`,
    subject,
    sender,
    body: bodyLines.join("\n"),
    messageIds: [],
  };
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

export function writeReport(path: string, content: string): void {
  writeFileSync(path, content, "utf8");
}
