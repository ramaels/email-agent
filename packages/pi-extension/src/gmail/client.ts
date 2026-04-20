/**
 * Gmail API client.
 *
 * Features:
 *  - googleapis gmail_v1 SDK
 *  - Field selection via `fields` parameter
 *  - Label / folder response caching (5 min TTL)
 *  - RFC 2822 message construction for replies
 *  - HTML sanitisation for email bodies
 *  - AbortSignal propagation
 *  - Rate limiter integration
 */

import type {
  EmailMessage,
  MailFolder,
  SearchParams,
  ReplyParams,
} from "@pi-email-bridge/shared";
import { getAuthenticatedGmailClient } from "./auth.js";
import { rateLimiter } from "../utils/rate-limit.js";
import type { GmailMessage, GmailMessagePart, GmailLabel } from "./types.js";

/* ── Constants ─────────────────────────────────────────────────────────────── */

const LABEL_CACHE_TTL =
  parseInt(process.env["FOLDER_CACHE_TTL_MS"] ?? "300000", 10);

/* ── Caches ─────────────────────────────────────────────────────────────────── */

const labelCache = new Map<string, { data: MailFolder[]; expiresAt: number }>();

/* ── Helpers ────────────────────────────────────────────────────────────────── */

type GmailApi = {
  users: {
    messages: {
      get: (params: Record<string, unknown>) => Promise<{ data: GmailMessage }>;
      list: (params: Record<string, unknown>) => Promise<{ data: { messages?: Array<{id: string}>; nextPageToken?: string } }>;
      send: (params: Record<string, unknown>) => Promise<unknown>;
    };
    labels: {
      list: (params: Record<string, unknown>) => Promise<{ data: { labels?: GmailLabel[] } }>;
    };
  };
};

async function getGmailApi(
  accountId: string,
  signal?: AbortSignal
): Promise<GmailApi> {
  await rateLimiter.acquire(`gmail:${accountId}`);
  const auth = await getAuthenticatedGmailClient(accountId, signal);
  const { google } = await import("googleapis");
  return google.gmail({ version: "v1", auth }) as unknown as GmailApi;
}

/** Strips dangerous tags from HTML email bodies. */
function sanitiseHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/on\w+\s*=\s*["'][^"']*["']/gi, "")
    .replace(/javascript:/gi, "");
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s{2,}/g, " ").trim();
}

function decodeBase64Url(data: string): string {
  const base64 = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(base64, "base64").toString("utf8");
}

function extractHeader(part: GmailMessagePart, name: string): string {
  return (
    (part.headers ?? []).find((h) => h.name.toLowerCase() === name.toLowerCase())
      ?.value ?? ""
  );
}

function extractBody(part: GmailMessagePart): { text: string; html?: string } {
  if (part.mimeType === "text/plain" && part.body?.data) {
    return { text: decodeBase64Url(part.body.data) };
  }
  if (part.mimeType === "text/html" && part.body?.data) {
    const html = sanitiseHtml(decodeBase64Url(part.body.data));
    return { text: stripTags(html), html };
  }
  if (part.parts && part.parts.length > 0) {
    let text = "";
    let html: string | undefined;
    for (const sub of part.parts) {
      const result = extractBody(sub);
      if (result.text) text = result.text;
      if (result.html) html = result.html;
    }
    return { text, html };
  }
  return { text: "" };
}

function normaliseMessage(msg: GmailMessage): EmailMessage {
  const payload = msg.payload ?? {};
  const { text, html } = extractBody(payload);

  return {
    id: msg.id,
    conversationId: msg.threadId,
    subject: extractHeader(payload, "subject") || "(no subject)",
    from: parseEmailAddress(extractHeader(payload, "from")),
    to: extractHeader(payload, "to")
      .split(",")
      .map((s) => parseEmailAddress(s.trim()))
      .filter((a) => a.address),
    cc: extractHeader(payload, "cc")
      ? extractHeader(payload, "cc")
          .split(",")
          .map((s) => parseEmailAddress(s.trim()))
          .filter((a) => a.address)
      : undefined,
    date: msg.internalDate
      ? new Date(parseInt(msg.internalDate, 10)).toISOString()
      : new Date().toISOString(),
    bodyText: text,
    bodyHtml: html,
    hasAttachments:
      (msg.payload?.parts ?? []).some(
        (p) => p.mimeType && !p.mimeType.startsWith("text/") && !p.mimeType.startsWith("multipart/")
      ),
    isRead: !(msg.labelIds ?? []).includes("UNREAD"),
    labels: msg.labelIds,
  };
}

function parseEmailAddress(raw: string): { name?: string; address: string } {
  const match = /^"?([^"<]*)"?\s*<([^>]+)>/.exec(raw.trim());
  if (match) {
    return { name: match[1]?.trim() || undefined, address: match[2]!.trim() };
  }
  return { address: raw.trim() };
}

/** Constructs a RFC 2822 message and base64url-encodes it for Gmail send API. */
function buildRawMessage(
  from: string,
  to: string,
  subject: string,
  body: string,
  threadId?: string,
  inReplyTo?: string
): string {
  const lines: string[] = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 7bit",
  ];

  if (inReplyTo) {
    lines.push(`In-Reply-To: ${inReplyTo}`);
    lines.push(`References: ${inReplyTo}`);
  }
  if (threadId) {
    lines.push(`Thread-Id: ${threadId}`);
  }

  lines.push("", body);
  const raw = lines.join("\r\n");
  return Buffer.from(raw).toString("base64url");
}

/* ── Public API ─────────────────────────────────────────────────────────────── */

/**
 * Reads a single Gmail message by ID.
 */
export async function gmailReadMessage(
  accountId: string,
  messageId: string,
  signal?: AbortSignal
): Promise<EmailMessage> {
  const gmail = await getGmailApi(accountId, signal);
  const { data } = await gmail.users.messages.get({
    userId: "me",
    id: messageId,
    format: "full",
    fields: "id,threadId,labelIds,internalDate,payload",
  });
  return normaliseMessage(data);
}

/**
 * Searches Gmail messages using the Gmail query syntax.
 */
export async function gmailSearchMessages(
  accountId: string,
  params: SearchParams,
  signal?: AbortSignal
): Promise<EmailMessage[]> {
  const gmail = await getGmailApi(accountId, signal);

  let q = params.query;
  if (params.isUnread) q += " is:unread";
  if (params.hasAttachment) q += " has:attachment";
  if (params.after) q += ` after:${params.after.substring(0, 10)}`;
  if (params.before) q += ` before:${params.before.substring(0, 10)}`;
  if (params.folder) q += ` in:${params.folder}`;

  const { data: listData } = await gmail.users.messages.list({
    userId: "me",
    q: q.trim(),
    maxResults: Math.min(params.maxResults ?? 25, 50),
    fields: "messages(id),nextPageToken",
  });

  const ids = (listData.messages ?? []).map((m) => m.id);
  if (ids.length === 0) return [];

  // Fetch message details in parallel (respect rate limiter in getGmailApi)
  const messages = await Promise.all(
    ids.map((id) => gmailReadMessage(accountId, id, signal))
  );

  return messages;
}

/**
 * Lists Gmail labels. Results are cached for LABEL_CACHE_TTL.
 */
export async function gmailListLabels(
  accountId: string,
  signal?: AbortSignal
): Promise<MailFolder[]> {
  const cacheKey = `gmail:${accountId}:labels`;
  const cached = labelCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  const gmail = await getGmailApi(accountId, signal);
  const { data } = await gmail.users.labels.list({
    userId: "me",
    fields: "labels(id,name,messagesUnread,messagesTotal,type)",
  });

  const folders: MailFolder[] = (data.labels ?? []).map((l) => ({
    id: l.id,
    name: l.name,
    unreadCount: l.messagesUnread,
    totalCount: l.messagesTotal,
  }));

  labelCache.set(cacheKey, { data: folders, expiresAt: Date.now() + LABEL_CACHE_TTL });
  return folders;
}

/**
 * Replies to or forwards a Gmail message.
 */
export async function gmailReply(
  accountId: string,
  params: ReplyParams,
  fromEmail: string,
  signal?: AbortSignal
): Promise<void> {
  // First, read the original message to get thread info
  const original = await gmailReadMessage(accountId, params.messageId, signal);
  const gmail = await getGmailApi(accountId, signal);

  let toAddress: string;
  let subject = params.subject ?? `Re: ${original.subject}`;

  if (params.forwardTo && params.forwardTo.length > 0) {
    toAddress = params.forwardTo.map((a) => a.address).join(", ");
    subject = params.subject ?? `Fwd: ${original.subject}`;
  } else if (params.replyAll) {
    const allTo = [original.from, ...(original.cc ?? [])]
      .map((a) => a.address)
      .filter((addr) => addr !== fromEmail)
      .join(", ");
    toAddress = allTo;
  } else {
    toAddress = original.from.address;
  }

  const raw = buildRawMessage(
    fromEmail,
    toAddress,
    subject,
    params.body,
    original.conversationId
  );

  await gmail.users.messages.send({
    userId: "me",
    requestBody: { raw, threadId: original.conversationId },
  });
}
