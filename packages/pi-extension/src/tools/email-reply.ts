/**
 * email_reply tool — replies to or forwards an email message.
 */

import { Type, type Static } from "@sinclair/typebox";
import type { ToolResult } from "@pi-email-bridge/shared";
import { ACCOUNT_IDS, ACCOUNT_MAP } from "../config/accounts.js";
import { graphReply } from "../outlook/client.js";
import { gmailReply } from "../gmail/client.js";

/* ── Schema ─────────────────────────────────────────────────────────────────── */

const EmailAddressSchema = Type.Object({
  name: Type.Optional(Type.String({ maxLength: 256 })),
  address: Type.String({ format: "email", maxLength: 320 }),
});

export const EmailReplySchema = Type.Object({
  accountId: Type.Union(
    ACCOUNT_IDS.map((id) => Type.Literal(id)) as [
      ReturnType<typeof Type.Literal>,
      ...ReturnType<typeof Type.Literal>[]
    ]
  ),
  messageId: Type.String({ minLength: 1, maxLength: 512 }),
  body: Type.String({ minLength: 1, maxLength: 50_000 }),
  replyAll: Type.Optional(Type.Boolean()),
  forwardTo: Type.Optional(Type.Array(EmailAddressSchema, { maxItems: 50 })),
  subject: Type.Optional(Type.String({ maxLength: 998 })),
});

export type EmailReplyParams = Static<typeof EmailReplySchema>;

/* ── Tool implementation ─────────────────────────────────────────────────────── */

/**
 * Replies to or forwards a message.
 */
export async function emailReply(
  params: EmailReplyParams,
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

  const replyParams = {
    messageId: params.messageId,
    body: params.body,
    replyAll: params.replyAll,
    forwardTo: params.forwardTo,
    subject: params.subject,
  };

  try {
    if (account.provider === "outlook") {
      await graphReply(params.accountId, replyParams, signal);
    } else {
      await gmailReply(params.accountId, replyParams, account.email, signal);
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        operation: "email_reply",
        account: params.accountId,
        durationMs: Date.now() - start,
        error: (err as Error).message,
      })
    );
    return {
      isError: true,
      content: `Failed to send reply: ${(err as Error).message}`,
    };
  }

  console.log(
    JSON.stringify({
      operation: "email_reply",
      account: params.accountId,
      durationMs: Date.now() - start,
    })
  );

  return {
    isError: false,
    content: params.forwardTo
      ? `Message forwarded successfully to ${params.forwardTo.map((a) => a.address).join(", ")}.`
      : `Reply sent successfully.`,
  };
}
