/**
 * email_search tool — searches for email messages across accounts.
 */

import { Type, type Static } from "@sinclair/typebox";
import type { ToolResult, EmailMessage } from "@pi-email-bridge/shared";
import { ACCOUNT_IDS, ACCOUNT_MAP } from "../config/accounts.js";
import { graphSearchMessages } from "../outlook/client.js";
import { gmailSearchMessages } from "../gmail/client.js";
import { truncateHead } from "../utils/truncation.js";

/* ── Schema ─────────────────────────────────────────────────────────────────── */

export const EmailSearchSchema = Type.Object({
  accountId: Type.Union(
    ACCOUNT_IDS.map((id) => Type.Literal(id)) as [
      ReturnType<typeof Type.Literal>,
      ...ReturnType<typeof Type.Literal>[]
    ]
  ),
  query: Type.String({ minLength: 1, maxLength: 1024 }),
  folder: Type.Optional(Type.String({ maxLength: 256 })),
  maxResults: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, default: 10 })),
  after: Type.Optional(
    Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}(T.*)?$" })
  ),
  before: Type.Optional(
    Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}(T.*)?$" })
  ),
  hasAttachment: Type.Optional(Type.Boolean()),
  isUnread: Type.Optional(Type.Boolean()),
});

export type EmailSearchParams = Static<typeof EmailSearchSchema>;

/* ── Tool implementation ─────────────────────────────────────────────────────── */

/**
 * Searches email messages using provider-native search.
 */
export async function emailSearch(
  params: EmailSearchParams,
  signal?: AbortSignal
): Promise<ToolResult<string>> {
  const account = ACCOUNT_MAP.get(params.accountId);

  if (!account) {
    return {
      isError: true,
      content: `Unknown account: ${params.accountId}`,
    };
  }

  const start = Date.now();
  let messages: EmailMessage[];

  const searchParams = {
    query: params.query,
    folder: params.folder,
    maxResults: params.maxResults ?? 10,
    after: params.after,
    before: params.before,
    hasAttachment: params.hasAttachment,
    isUnread: params.isUnread,
  };

  try {
    if (account.provider === "outlook") {
      messages = await graphSearchMessages(params.accountId, searchParams, signal);
    } else {
      messages = await gmailSearchMessages(params.accountId, searchParams, signal);
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        operation: "email_search",
        account: params.accountId,
        query: params.query,
        durationMs: Date.now() - start,
        error: (err as Error).message,
      })
    );
    return {
      isError: true,
      content: `Search failed: ${(err as Error).message}`,
    };
  }

  console.log(
    JSON.stringify({
      operation: "email_search",
      account: params.accountId,
      resultCount: messages.length,
      durationMs: Date.now() - start,
    })
  );

  if (messages.length === 0) {
    return { isError: false, content: "No messages found matching your search." };
  }

  const summary = messages
    .map((msg, i) => formatSummaryLine(i + 1, msg))
    .join("\n");

  return {
    isError: false,
    content: truncateHead(
      `Found ${messages.length} message(s):\n\n${summary}`
    ),
  };
}

/* ── Formatters ─────────────────────────────────────────────────────────────── */

function formatSummaryLine(index: number, msg: EmailMessage): string {
  const read = msg.isRead ? "  " : "* ";
  const from = msg.from.name ?? msg.from.address;
  const date = msg.date.substring(0, 10);
  return `${read}${index}. [${msg.id}] ${date} ${from} — ${msg.subject}`;
}
