/**
 * email_read tool — reads a single email message by ID.
 *
 * Provider routing: outlook → Microsoft Graph; gmail → Gmail API.
 * All output is truncated via truncateHead before being returned to the LLM.
 */

import { Type, type Static } from "@sinclair/typebox";
import type { ToolResult, EmailMessage } from "@pi-email-bridge/shared";
import { ACCOUNT_IDS, ACCOUNT_MAP } from "../config/accounts.js";
import { graphReadMessage } from "../outlook/client.js";
import { gmailReadMessage } from "../gmail/client.js";
import { truncateHead } from "../utils/truncation.js";

/* ── Schema ─────────────────────────────────────────────────────────────────── */

export const EmailReadSchema = Type.Object({
  accountId: Type.Union(
    ACCOUNT_IDS.map((id) => Type.Literal(id)) as [
      ReturnType<typeof Type.Literal>,
      ...ReturnType<typeof Type.Literal>[]
    ]
  ),
  messageId: Type.String({ minLength: 1, maxLength: 512 }),
});

export type EmailReadParams = Static<typeof EmailReadSchema>;

/* ── Tool implementation ─────────────────────────────────────────────────────── */

/**
 * Reads a single email by message ID.
 *
 * @param params - Validated input parameters.
 * @param signal - Optional AbortSignal for cancellation.
 */
export async function emailRead(
  params: EmailReadParams,
  signal?: AbortSignal
): Promise<ToolResult<string>> {
  const account = ACCOUNT_MAP.get(params.accountId);

  if (!account) {
    return {
      isError: true,
      content: `Unknown account: ${params.accountId}. Valid accounts: ${ACCOUNT_IDS.join(", ")}`,
    };
  }

  const start = Date.now();
  let message: EmailMessage;

  try {
    if (account.provider === "outlook") {
      message = await graphReadMessage(params.accountId, params.messageId, signal);
    } else {
      message = await gmailReadMessage(params.accountId, params.messageId, signal);
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        operation: "email_read",
        account: params.accountId,
        durationMs: Date.now() - start,
        error: (err as Error).message,
      })
    );
    return {
      isError: true,
      content: `Failed to read message: ${(err as Error).message}`,
    };
  }

  console.log(
    JSON.stringify({
      operation: "email_read",
      account: params.accountId,
      durationMs: Date.now() - start,
    })
  );

  return {
    isError: false,
    content: truncateHead(formatMessage(message)),
  };
}

/* ── Formatters ─────────────────────────────────────────────────────────────── */

function formatMessage(msg: EmailMessage): string {
  const lines: string[] = [
    `Subject: ${msg.subject}`,
    `From: ${msg.from.name ? `${msg.from.name} <${msg.from.address}>` : msg.from.address}`,
    `To: ${msg.to.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(", ")}`,
    msg.cc && msg.cc.length > 0
      ? `CC: ${msg.cc.map((a) => a.address).join(", ")}`
      : "",
    `Date: ${msg.date}`,
    `Read: ${msg.isRead ? "Yes" : "No"}`,
    msg.hasAttachments ? "Has Attachments: Yes" : "",
    msg.labels ? `Labels: ${msg.labels.join(", ")}` : "",
    "",
    "─".repeat(60),
    "",
    msg.bodyText,
  ];

  return lines.filter((l) => l !== "").join("\n");
}
