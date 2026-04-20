/**
 * PI Extension entry point.
 *
 * Registers the following tools with the PI coding agent:
 *  - email_read
 *  - email_reply
 *  - email_search
 *  - email_list_folders
 *  - email_revoke_access
 *
 * SDK import strategy (per protocol):
 *  1. Try @mariozechner/pi-coding-agent (canonical package).
 *  2. Fall back to globalThis.pi if available (injected by pi runtime).
 *  3. Provide no-op shims if neither is available (for testing).
 */

import type { ToolResult } from "@pi-email-bridge/shared";
import { ACCOUNT_IDS, ACCOUNT_MAP, DEFAULT_ACCOUNT_ID } from "./config/accounts.js";
import { tokenCache } from "./utils/token-cache.js";
import { destroyHttpAgent } from "@pi-email-bridge/shared";

// Tools
import { emailRead, EmailReadSchema } from "./tools/email-read.js";
import { emailReply, EmailReplySchema } from "./tools/email-reply.js";
import { emailSearch, EmailSearchSchema } from "./tools/email-search.js";
import { emailListFolders, EmailListFoldersSchema } from "./tools/email-list-folders.js";

// Auth revocation
import { revokeOutlookTokens } from "./outlook/auth.js";
import { revokeGmailTokens } from "./gmail/auth.js";

// Token pre-warm for auth
import { getOutlookAccessToken } from "./outlook/auth.js";
import { getGmailAccessToken } from "./gmail/auth.js";

import { Type, type Static } from "@sinclair/typebox";

/* ── PI SDK resolution ──────────────────────────────────────────────────────── */

interface PIExtensionAPI {
  registerTool: (definition: {
    name: string;
    description: string;
    parameters: unknown;
    handler: (params: unknown, signal?: AbortSignal) => Promise<ToolResult>;
  }) => void;
  on: (event: string, handler: (...args: unknown[]) => unknown) => void;
}

/**
 * Resolves the PI Extension API from available sources.
 * Never throws — returns a no-op shim if unavailable (enables dry-run / tests).
 */
async function resolvePIApi(): Promise<PIExtensionAPI> {
  // Attempt 1: canonical npm package
  try {
    const mod = await import("@mariozechner/pi-coding-agent");
    if (mod && typeof (mod as unknown as Record<string, unknown>)["registerTool"] === "function") {
      return mod as unknown as PIExtensionAPI;
    }
  } catch {
    // Not installed — try next
  }

  // Attempt 2: pi runtime global injection
  const globalPi = (globalThis as unknown as { pi?: PIExtensionAPI }).pi;
  if (globalPi && typeof globalPi.registerTool === "function") {
    return globalPi;
  }

  // Attempt 3: no-op shim (allows local testing without pi runtime)
  console.warn(
    "[pi-extension] PI SDK not found. Running in no-op shim mode. " +
      "Tools will not be registered with the PI agent."
  );
  return {
    registerTool: (def) => {
      console.log(`[pi-extension][shim] Would register tool: ${def.name}`);
    },
    on: (event, _handler) => {
      console.log(`[pi-extension][shim] Would listen for event: ${event}`);
    },
  };
}

/* ── Revoke access tool ─────────────────────────────────────────────────────── */

const EmailRevokeSchema = Type.Object({
  accountId: Type.Union(
    ACCOUNT_IDS.map((id) => Type.Literal(id)) as [
      ReturnType<typeof Type.Literal>,
      ...ReturnType<typeof Type.Literal>[]
    ]
  ),
});

type EmailRevokeParams = Static<typeof EmailRevokeSchema>;

async function emailRevokeAccess(
  params: EmailRevokeParams
): Promise<ToolResult<string>> {
  const account = ACCOUNT_MAP.get(params.accountId);
  if (!account) {
    return { isError: true, content: `Unknown account: ${params.accountId}` };
  }

  try {
    if (account.provider === "outlook") {
      await revokeOutlookTokens(params.accountId);
    } else {
      await revokeGmailTokens(params.accountId);
    }
  } catch (err) {
    return {
      isError: true,
      content: `Failed to revoke access for ${params.accountId}: ${(err as Error).message}`,
    };
  }

  return {
    isError: false,
    content: `Access tokens revoked for ${account.email}. You will need to re-authenticate on next use.`,
  };
}

/* ── Pre-warm helper ────────────────────────────────────────────────────────── */

/**
 * Non-blocking token pre-warm for the default account.
 * Runs in the background without blocking extension registration.
 */
function prewarmDefaultAccount(): void {
  const account = ACCOUNT_MAP.get(DEFAULT_ACCOUNT_ID);
  if (!account) return;

  const preWarm =
    account.provider === "outlook"
      ? getOutlookAccessToken(DEFAULT_ACCOUNT_ID)
      : getGmailAccessToken(DEFAULT_ACCOUNT_ID);

  preWarm.catch((err: unknown) => {
    console.warn(
      `[pi-extension] Pre-warm for ${DEFAULT_ACCOUNT_ID} failed (non-fatal):`,
      (err as Error).message
    );
  });
}

/* ── Extension registration ─────────────────────────────────────────────────── */

/**
 * Main entry point — called by the PI runtime when loading the extension.
 */
export async function activate(): Promise<void> {
  const pi = await resolvePIApi();

  // ── Register tools ─────────────────────────────────────────────────────────

  pi.registerTool({
    name: "email_read",
    description:
      "Read a single email message by its ID. Returns subject, sender, recipients, date, and body.",
    parameters: EmailReadSchema,
    handler: async (params, signal) =>
      emailRead(params as Parameters<typeof emailRead>[0], signal) as Promise<ToolResult>,
  });

  pi.registerTool({
    name: "email_reply",
    description:
      "Reply to or forward an email message. Supports reply, reply-all, and forward.",
    parameters: EmailReplySchema,
    handler: async (params, signal) =>
      emailReply(params as Parameters<typeof emailReply>[0], signal) as Promise<ToolResult>,
  });

  pi.registerTool({
    name: "email_search",
    description:
      "Search for emails using natural language or provider-native query syntax. " +
      "Supports filtering by date, folder, attachment presence, and read status.",
    parameters: EmailSearchSchema,
    handler: async (params, signal) =>
      emailSearch(params as Parameters<typeof emailSearch>[0], signal) as Promise<ToolResult>,
  });

  pi.registerTool({
    name: "email_list_folders",
    description:
      "List all mail folders (Outlook) or labels (Gmail) for an account. " +
      "Returns folder IDs to use as 'folder' parameter in email_search.",
    parameters: EmailListFoldersSchema,
    handler: async (params, signal) =>
      emailListFolders(
        params as Parameters<typeof emailListFolders>[0],
        signal
      ) as Promise<ToolResult>,
  });

  pi.registerTool({
    name: "email_revoke_access",
    description:
      "Revoke stored OAuth2 tokens for a specific email account. " +
      "The user will need to re-authenticate on next use.",
    parameters: EmailRevokeSchema,
    handler: async (params) =>
      emailRevokeAccess(params as EmailRevokeParams) as Promise<ToolResult>,
  });

  // ── Session lifecycle hooks ────────────────────────────────────────────────

  pi.on("session_start", () => {
    prewarmDefaultAccount();
    console.log("[pi-extension] Session started. Email bridge active.");
  });

  pi.on("session_end", async () => {
    // Flush token cache to keytar and close HTTP connections
    await Promise.all([tokenCache.flush(), destroyHttpAgent()]);
    console.log("[pi-extension] Session ended. Cache flushed.");
  });

  console.log("[pi-extension] Email bridge activated. Tools registered:");
  console.log("  email_read, email_reply, email_search, email_list_folders, email_revoke_access");
}

// Auto-activate when loaded as ESM
await activate();
