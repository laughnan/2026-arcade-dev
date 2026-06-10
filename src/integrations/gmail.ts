import type { ParsedEmail } from "../types";
import { type ArcadeClient, authorizeAndRunTool } from "./arcadeClient";

export function buildInboxSearchInput(maxThreads: number, query: string): Record<string, unknown> {
  const input: Record<string, unknown> = {
    label_ids: ["INBOX", "UNREAD"],
    max_results: maxThreads,
    include_spam_trash: false,
    exclude_automated: false,
  };
  const trimmed = query.trim();
  if (trimmed) {
    input.body = trimmed;
  }
  return input;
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

export async function fetchUnreadInboxThreads(
  client: ArcadeClient,
  userId: string,
  maxThreads: number,
  query: string,
): Promise<ParsedEmail[]> {
  const raw = await authorizeAndRunTool(
    client,
    "Gmail.SearchThreads",
    buildInboxSearchInput(maxThreads, query),
    userId,
  );
  const emails: ParsedEmail[] = [];
  for (const result of normalizeSearchThreads(raw).slice(0, maxThreads)) {
    const threadId = threadIdFromSearchResult(result);
    if (!threadId) continue;
    const threadRaw = await authorizeAndRunTool(
      client,
      "Gmail.GetThread",
      { thread_id: threadId },
      userId,
    );
    emails.push(normalizeThread(threadRaw, threadId));
  }
  return emails;
}

export async function trashThreadMessages(
  client: ArcadeClient,
  userId: string,
  threadId: string,
  emailIds: string[],
): Promise<void> {
  if (!emailIds.length) throw new Error(`No Gmail message IDs found for thread ${threadId}`);
  for (const emailId of emailIds) {
    await authorizeAndRunTool(client, "Gmail.TrashEmail", { email_id: emailId }, userId);
  }
}

export function normalizeThread(raw: unknown, fallbackThreadId = ""): ParsedEmail {
  if (!isRecord(raw)) {
    return {
      threadId: fallbackThreadId,
      subject: "",
      sender: "",
      body: String(raw ?? ""),
      messageIds: [],
    };
  }
  const thread = isRecord(raw.thread) ? raw.thread : raw;
  const messages = Array.isArray(thread.messages) ? thread.messages.filter(isRecord) : null;
  if (messages?.length) {
    return {
      threadId: String(thread.id ?? thread.thread_id ?? thread.threadId ?? fallbackThreadId),
      subject: firstText(messages, ["subject", "title"]),
      sender: firstText(messages, ["from", "sender", "from_email", "fromEmail"]),
      body: messages.map(extractMessageBody).filter(Boolean).join("\n\n"),
      messageIds: messages.map(messageIdFromRecord).filter(Boolean),
    };
  }
  return {
    threadId: String(thread.id ?? thread.thread_id ?? thread.threadId ?? fallbackThreadId),
    subject: String(thread.subject ?? thread.title ?? ""),
    sender: String(thread.from ?? thread.sender ?? ""),
    body: extractMessageBody(thread),
    messageIds: [messageIdFromRecord(thread)].filter(Boolean),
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
  for (const key of [
    "body",
    "body_text",
    "bodyText",
    "snippet",
    "text",
    "plain",
    "plain_text",
    "plainText",
    "text_content",
    "textContent",
  ]) {
    parts.push(...collectText(message[key]));
  }
  if (isRecord(message.payload)) parts.push(...collectText(message.payload));
  return [...new Set(parts.filter((part) => part.trim()))].join("\n");
}

function messageIdFromRecord(message: Record<string, unknown>): string {
  for (const key of ["id", "email_id", "emailId", "message_id", "messageId"]) {
    if (message[key]) return String(message[key]);
  }
  return "";
}

function collectText(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(collectText);
  if (isRecord(value)) {
    return Object.entries(value)
      .filter(
        ([key]) => !["data", "attachmentid", "filename", "mimetype"].includes(key.toLowerCase()),
      )
      .flatMap(([, child]) => collectText(child));
  }
  return [];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
