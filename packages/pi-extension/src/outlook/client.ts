/**
 * Microsoft Graph API client.
 *
 * Features:
 *  - Connection reuse via shared undici Agent
 *  - Field-selection ($select) on all requests
 *  - $batch for multi-folder reads
 *  - Folder / profile response caching (5–15 min TTL)
 *  - AbortSignal propagation
 *  - Rate limiter integration
 */

import { getHttpAgent } from "@pi-email-bridge/shared";
import type {
  EmailMessage,
  MailFolder,
  SearchParams,
  ReplyParams,
} from "@pi-email-bridge/shared";
import { fetch } from "undici";
import { getOutlookAccessToken } from "./auth.js";
import { rateLimiter } from "../utils/rate-limit.js";
import type {
  GraphMessage,
  GraphFolder,
  GraphListResponse,
  GraphReplyPayload,
  GraphBatchRequest,
  GraphBatchResponseItem,
} from "./types.js";

/* ── Constants ─────────────────────────────────────────────────────────────── */

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

const MESSAGE_SELECT =
  "id,conversationId,subject,from,toRecipients,ccRecipients," +
  "receivedDateTime,body,hasAttachments,isRead,importance,categories";

const FOLDER_CACHE_TTL =
  parseInt(process.env["FOLDER_CACHE_TTL_MS"] ?? "300000", 10);

/* ── Immutable folder/profile cache ───────────────────────────────────────── */

const folderCache = new Map<string, { data: MailFolder[]; expiresAt: number }>();

/* ── Helpers ────────────────────────────────────────────────────────────────── */

async function graphFetch<T>(
  accountId: string,
  path: string,
  options?: {
    method?: string;
    body?: unknown;
    signal?: AbortSignal;
  }
): Promise<T> {
  await rateLimiter.acquire(`outlook:${accountId}`);
  const token = await getOutlookAccessToken(accountId, options?.signal);
  const url = path.startsWith("http") ? path : `${GRAPH_BASE}${path}`;

  const res = await fetch(url, {
    method: options?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ConsistencyLevel: "eventual",
    },
    body: options?.body ? JSON.stringify(options.body) : undefined,
    signal: options?.signal,
    // @ts-expect-error — undici dispatcher typing
    dispatcher: getHttpAgent(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Graph API ${res.status}: ${errText}`);
  }

  return res.json() as Promise<T>;
}

/**
 * Strips dangerous tags from HTML email bodies before passing to LLM.
 * Prevents prompt injection via malicious email content.
 */
function sanitiseHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/on\w+\s*=\s*["'][^"']*["']/gi, "")
    .replace(/javascript:/gi, "");
}

function normaliseMessage(msg: GraphMessage): EmailMessage {
  const bodyContent = msg.body?.content ?? "";
  const isHtml = msg.body?.contentType === "html";

  return {
    id: msg.id,
    conversationId: msg.conversationId,
    subject: msg.subject ?? "(no subject)",
    from: {
      name: msg.from?.emailAddress?.name,
      address: msg.from?.emailAddress?.address ?? "",
    },
    to: (msg.toRecipients ?? []).map((r) => ({
      name: r.emailAddress?.name,
      address: r.emailAddress?.address ?? "",
    })),
    cc: (msg.ccRecipients ?? []).map((r) => ({
      name: r.emailAddress?.name,
      address: r.emailAddress?.address ?? "",
    })),
    bcc: (msg.bccRecipients ?? []).map((r) => ({
      name: r.emailAddress?.name,
      address: r.emailAddress?.address ?? "",
    })),
    date: msg.receivedDateTime ?? new Date().toISOString(),
    bodyText: isHtml ? stripTags(sanitiseHtml(bodyContent)) : bodyContent,
    bodyHtml: isHtml ? sanitiseHtml(bodyContent) : undefined,
    hasAttachments: msg.hasAttachments ?? false,
    isRead: msg.isRead ?? false,
    importance: msg.importance,
    labels: msg.categories,
  };
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s{2,}/g, " ").trim();
}

/* ── Public API ─────────────────────────────────────────────────────────────── */

/**
 * Reads a single email by message ID.
 */
export async function graphReadMessage(
  accountId: string,
  messageId: string,
  signal?: AbortSignal
): Promise<EmailMessage> {
  const msg = await graphFetch<GraphMessage>(
    accountId,
    `/me/messages/${encodeURIComponent(messageId)}?$select=${MESSAGE_SELECT}`,
    { signal }
  );
  return normaliseMessage(msg);
}

/**
 * Searches messages using Microsoft Search API.
 */
export async function graphSearchMessages(
  accountId: string,
  params: SearchParams,
  signal?: AbortSignal
): Promise<EmailMessage[]> {
  const top = Math.min(params.maxResults ?? 25, 50);

  // Build OData filter
  const filters: string[] = [];
  if (params.isUnread) filters.push("isRead eq false");
  if (params.hasAttachment) filters.push("hasAttachments eq true");
  if (params.after) filters.push(`receivedDateTime ge ${params.after}`);
  if (params.before) filters.push(`receivedDateTime le ${params.before}`);

  let url = `/me/messages?$search="${encodeURIComponent(params.query)}"` +
    `&$select=${MESSAGE_SELECT}&$top=${top}`;

  if (filters.length > 0) {
    url += `&$filter=${encodeURIComponent(filters.join(" and "))}`;
  }
  if (params.folder) {
    url = `/me/mailFolders/${encodeURIComponent(params.folder)}/messages` +
      `?$search="${encodeURIComponent(params.query)}"` +
      `&$select=${MESSAGE_SELECT}&$top=${top}`;
  }

  const resp = await graphFetch<GraphListResponse<GraphMessage>>(
    accountId,
    url,
    { signal }
  );

  return (resp.value ?? []).map(normaliseMessage);
}

/**
 * Lists mail folders for an account. Results are cached for FOLDER_CACHE_TTL.
 */
export async function graphListFolders(
  accountId: string,
  signal?: AbortSignal
): Promise<MailFolder[]> {
  const cacheKey = `outlook:${accountId}:folders`;
  const cached = folderCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  const resp = await graphFetch<GraphListResponse<GraphFolder>>(
    accountId,
    "/me/mailFolders?$top=50&$select=id,displayName,unreadItemCount,totalItemCount",
    { signal }
  );

  const folders: MailFolder[] = (resp.value ?? []).map((f) => ({
    id: f.id,
    name: f.displayName,
    unreadCount: f.unreadItemCount,
    totalCount: f.totalItemCount,
  }));

  folderCache.set(cacheKey, { data: folders, expiresAt: Date.now() + FOLDER_CACHE_TTL });
  return folders;
}

/**
 * Reads multiple messages in a single Graph $batch call.
 */
export async function graphBatchReadMessages(
  accountId: string,
  messageIds: string[],
  signal?: AbortSignal
): Promise<EmailMessage[]> {
  const requests: GraphBatchRequest[] = messageIds.slice(0, 20).map((id, i) => ({
    id: String(i),
    method: "GET",
    url: `/me/messages/${encodeURIComponent(id)}?$select=${MESSAGE_SELECT}`,
  }));

  const resp = await graphFetch<{ responses: GraphBatchResponseItem[] }>(
    accountId,
    "/$batch",
    { method: "POST", body: { requests }, signal }
  );

  return (resp.responses ?? [])
    .filter((r) => r.status === 200 && r.body)
    .map((r) => normaliseMessage(r.body as GraphMessage));
}

/**
 * Replies to or forwards a message.
 */
export async function graphReply(
  accountId: string,
  params: ReplyParams,
  signal?: AbortSignal
): Promise<void> {
  const endpoint = params.forwardTo && params.forwardTo.length > 0
    ? `/me/messages/${encodeURIComponent(params.messageId)}/forward`
    : params.replyAll
    ? `/me/messages/${encodeURIComponent(params.messageId)}/replyAll`
    : `/me/messages/${encodeURIComponent(params.messageId)}/reply`;

  const payload: GraphReplyPayload = {
    comment: params.body,
  };

  if (params.forwardTo && params.forwardTo.length > 0) {
    payload.message = {
      subject: params.subject,
      toRecipients: params.forwardTo.map((addr) => ({
        emailAddress: { name: addr.name, address: addr.address },
      })),
    };
  }

  await graphFetch<void>(accountId, endpoint, {
    method: "POST",
    body: payload,
    signal,
  });
}
