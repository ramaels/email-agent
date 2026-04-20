/**
 * email_list_folders tool — lists mail folders (Outlook) or labels (Gmail).
 */

import { Type, type Static } from "@sinclair/typebox";
import type { ToolResult, MailFolder } from "@pi-email-bridge/shared";
import { ACCOUNT_IDS, ACCOUNT_MAP } from "../config/accounts.js";
import { graphListFolders } from "../outlook/client.js";
import { gmailListLabels } from "../gmail/client.js";
import { truncateHead } from "../utils/truncation.js";

/* ── Schema ─────────────────────────────────────────────────────────────────── */

export const EmailListFoldersSchema = Type.Object({
  accountId: Type.Union(
    ACCOUNT_IDS.map((id) => Type.Literal(id)) as [
      ReturnType<typeof Type.Literal>,
      ...ReturnType<typeof Type.Literal>[]
    ]
  ),
});

export type EmailListFoldersParams = Static<typeof EmailListFoldersSchema>;

/* ── Tool implementation ─────────────────────────────────────────────────────── */

/**
 * Lists mail folders or Gmail labels for an account.
 * Results are immutable-cached (5 min TTL) by the client layer.
 */
export async function emailListFolders(
  params: EmailListFoldersParams,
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
  let folders: MailFolder[];

  try {
    if (account.provider === "outlook") {
      folders = await graphListFolders(params.accountId, signal);
    } else {
      folders = await gmailListLabels(params.accountId, signal);
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        operation: "email_list_folders",
        account: params.accountId,
        durationMs: Date.now() - start,
        error: (err as Error).message,
      })
    );
    return {
      isError: true,
      content: `Failed to list folders: ${(err as Error).message}`,
    };
  }

  console.log(
    JSON.stringify({
      operation: "email_list_folders",
      account: params.accountId,
      count: folders.length,
      durationMs: Date.now() - start,
    })
  );

  const lines = folders.map((f) =>
    `  ${f.id.padEnd(40)} ${f.name}` +
    (f.unreadCount !== undefined ? ` (${f.unreadCount} unread)` : "")
  );

  return {
    isError: false,
    content: truncateHead(
      `Folders/Labels for ${account.email} (${folders.length}):\n\n${lines.join("\n")}`
    ),
  };
}
