import { ParsedEmail } from "./types.js";

export function buildInboxSearchInput(maxThreads: number): Record<string, unknown> {
  return { label: "INBOX", max_results: maxThreads, exclude_automated: false };
}

export function normalizeSearchThreads(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) return raw.filter(isRecord);
  if (isRecord(raw)) {
    for (const key of ["threads", "email_threads", "results", "data"]) {
      const value = raw[key];
      if (Array.isArray(value)) return value.filter(isRecord);
    }
  }
  return [];
}

export function threadIdFromSearchResult(result: Record<string, unknown>): string {
  for (const key of ["id", "thread_id", "threadId", "gmail_thread_id"]) {
    if (result[key]) return String(result[key]);
  }
  return "";
}

export function normalizeThread(raw: unknown, fallbackThreadId = ""): ParsedEmail {
  if (!isRecord(raw)) {
    return { threadId: fallbackThreadId, subject: "", sender: "", body: String(raw ?? "") };
  }
  const thread = isRecord(raw.thread) ? raw.thread : raw;
  const messages = Array.isArray(thread.messages) ? thread.messages.filter(isRecord) : null;
  if (messages?.length) {
    return {
      threadId: String(thread.id ?? thread.thread_id ?? thread.threadId ?? fallbackThreadId),
      subject: firstText(messages, ["subject", "title"]),
      sender: firstText(messages, ["from", "sender", "from_email", "fromEmail"]),
      body: messages.map(extractMessageBody).filter(Boolean).join("\n\n"),
    };
  }
  return {
    threadId: String(thread.id ?? thread.thread_id ?? thread.threadId ?? fallbackThreadId),
    subject: String(thread.subject ?? thread.title ?? ""),
    sender: String(thread.from ?? thread.sender ?? ""),
    body: extractMessageBody(thread),
  };
}

function firstText(messages: Record<string, unknown>[], keys: string[]): string {
  for (const message of messages) {
    for (const key of keys) {
      if (message[key]) return String(message[key]);
    }
  }
  return "";
}

function extractMessageBody(message: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of ["body", "body_text", "bodyText", "snippet", "text", "plain", "plain_text", "plainText", "text_content", "textContent"]) {
    parts.push(...collectText(message[key]));
  }
  if (isRecord(message.payload)) parts.push(...collectText(message.payload));
  return [...new Set(parts.filter((part) => part.trim()))].join("\n");
}

function collectText(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(collectText);
  if (isRecord(value)) {
    return Object.entries(value)
      .filter(([key]) => !["data", "attachmentid", "filename", "mimetype"].includes(key.toLowerCase()))
      .flatMap(([, child]) => collectText(child));
  }
  return [];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
