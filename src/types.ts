export const UNKNOWN = "unknown";

export interface Listing {
  title: string;
  source: string;
  url: string;
  price: number | null;
  neighborhood: string;
  bedrooms: number | null;
  bathrooms: number | null;
  parking: string;
  laundry: string;
  petPolicy: string;
  availability: string;
  contact: string;
  gmailThreadId: string;
  score: number;
  notes: string[];
  sourceSummary: string;
}

export interface ParsedEmail {
  threadId: string;
  subject: string;
  sender: string;
  body: string;
  messageIds?: string[];
}

export interface Preferences {
  maxBudget: number;
  preferredNeighborhoods: string[];
  requireParking: boolean;
  preferParking: boolean;
  preferInUnitLaundry: boolean;
}

export const defaultPreferences: Preferences = {
  maxBudget: 3600,
  preferredNeighborhoods: [
    "mission",
    "mission dolores",
    "noe valley",
    "hayes valley",
    "castro",
    "lower haight",
  ],
  requireParking: false,
  preferParking: true,
  preferInUnitLaundry: true,
};

export interface RunSummary {
  parsed: Listing[];
  created: string[];
  duplicates: Listing[];
  skipped: string[];
  failed: string[];
  diagnostics: string[];
}

export function emptyRunSummary(): RunSummary {
  return { parsed: [], created: [], duplicates: [], skipped: [], failed: [], diagnostics: [] };
}

export function priceLabel(listing: Listing): string {
  return listing.price === null ? "unknown price" : `$${listing.price.toLocaleString("en-US")}`;
}
