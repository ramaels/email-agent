/**
 * Paperclip Plugin Service Worker.
 *
 * Mirrors all PI extension tools and registers them with the Paperclip runtime.
 * SDK import strategy:
 *  1. Try @paperclip-ai/plugin-sdk (canonical)
 *  2. Try @paperclipai/plugin-sdk (alt name)
 *  3. Fall back to no-op shim for testing
 */

import type { ToolResult } from "@pi-email-bridge/shared";
import { tokenCache } from "@pi-email-bridge/pi-extension/src/utils/token-cache.js";
import { destroyHttpAgent } from "@pi-email-bridge/shared";
import { ACCOUNT_MAP, ACCOUNT_IDS, DEFAULT_ACCOUNT_ID } from "@pi-email-bridge/pi-extension/src/config/accounts.js";

// Tools (re-export from pi-extension)
import { emailRead, EmailReadSchema } from "@pi-email-bridge/pi-extension/src/tools/email-read.js";
import { emailReply, EmailReplySchema } from "@pi-email-bridge/pi-extension/src/tools/email-reply.js";
import { emailSearch, EmailSearchSchema } from "@pi-email-bridge/pi-extension/src/tools/email-search.js";
import { emailListFolders, EmailListFoldersSchema } from "@pi-email-bridge/pi-extension/src/tools/email-list-folders.js";
import { revokeOutlookTokens } from "@pi-email-bridge/pi-extension/src/outlook/auth.js";
import { revokeGmailTokens, getGmailAccessToken } from "@pi-email-bridge/pi-extension/src/gmail/auth.js";
import { getOutlookAccessToken } from "@pi-email-bridge/pi-extension/src/outlook/auth.js";
import { Type, type Static } from "@sinclair/typebox";

/* ── Paperclip SDK resolution ───────────────────────────────────────────────── */

interface PaperclipPlugin {
  name: string;
  version: string;
  tools: PaperclipToolDef[];
  onLoad?: () => void | Promise<void>;
  onUnload?: () => void | Promise<void>;
  onEvent?: (event: PaperclipEvent) => void | Promise<void>;
}

interface PaperclipToolDef {
  name: string;
  description: string;
  parameters: unknown;
  handler: (params: unknown, signal?: AbortSignal) => Promise<ToolResult>;
}

interface PaperclipEvent {
  type: string;
  payload?: unknown;
}

type DefinePLuginFn = (plugin: PaperclipPlugin) => PaperclipPlugin;

async function resolveDefinePlugin(): Promise<DefinePLuginFn> {
  // Attempt 1: canonical package
  try {
    const mod = await import("@paperclip-ai/plugin-sdk");
    if (mod.definePlugin) return mod.definePlugin as DefinePLuginFn;
  } catch {
    // Not installed
  }

  // Attempt 2: alternate package name
  try {
    const mod = await import("@paperclipai/plugin-sdk");
    if (mod.definePlugin) return mod.definePlugin as DefinePLuginFn;
  } catch {
    // Not installed
  }

  // Attempt 3: no-op shim
  console.warn(
    "[paperclip-plugin] Paperclip SDK not found. Running in no-op shim mode."
  );
  return (plugin: PaperclipPlugin) => {
    console.log(`[paperclip-plugin][shim] Plugin registered: ${plugin.name}`);
    return plugin;
  };
}

/* ── Revoke tool schema ─────────────────────────────────────────────────────── */

const EmailRevokeSchema = Type.Object({
  accountId: Type.Union(
    ACCOUNT_IDS.map((id) => Type.Literal(id)) as [
      ReturnType<typeof Type.Literal>,
      ...ReturnType<typeof Type.Literal>[]
    ]
  ),
});

type EmailRevokeParams = Static<typeof EmailRevokeSchema>;

async function emailRevokeAccess(params: EmailRevokeParams): Promise<ToolResult<string>> {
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
      content: `Failed to revoke access: ${(err as Error).message}`,
    };
  }
  return {
    isError: false,
    content: `Tokens revoked for ${account.email}.`,
  };
}

/* ── Plugin definition ──────────────────────────────────────────────────────── */

async function buildPlugin(): Promise<PaperclipPlugin> {
  return {
    name: "pi-paperclip-email-bridge",
    version: "0.1.0",

    tools: [
      {
        name: "email_read",
        description:
          "Read a single email message by its ID. Returns subject, sender, recipients, date, and body.",
        parameters: EmailReadSchema,
        handler: async (params, signal) =>
          emailRead(params as Parameters<typeof emailRead>[0], signal) as Promise<ToolResult>,
      },
      {
        name: "email_reply",
        description:
          "Reply to or forward an email message. Supports reply, reply-all, and forward.",
        parameters: EmailReplySchema,
        handler: async (params, signal) =>
          emailReply(params as Parameters<typeof emailReply>[0], signal) as Promise<ToolResult>,
      },
      {
        name: "email_search",
        description:
          "Search for emails using natural language or provider-native query syntax.",
        parameters: EmailSearchSchema,
        handler: async (params, signal) =>
          emailSearch(params as Parameters<typeof emailSearch>[0], signal) as Promise<ToolResult>,
      },
      {
        name: "email_list_folders",
        description:
          "List all mail folders (Outlook) or labels (Gmail) for an account.",
        parameters: EmailListFoldersSchema,
        handler: async (params, signal) =>
          emailListFolders(
            params as Parameters<typeof emailListFolders>[0],
            signal
          ) as Promise<ToolResult>,
      },
      {
        name: "email_revoke_access",
        description: "Revoke stored OAuth2 tokens for a specific email account.",
        parameters: EmailRevokeSchema,
        handler: async (params) =>
          emailRevokeAccess(params as EmailRevokeParams) as Promise<ToolResult>,
      },
    ],

    onLoad: async () => {
      // Non-blocking pre-warm for default account
      const account = ACCOUNT_MAP.get(DEFAULT_ACCOUNT_ID);
      if (account) {
        const preWarm =
          account.provider === "outlook"
            ? getOutlookAccessToken(DEFAULT_ACCOUNT_ID)
            : getGmailAccessToken(DEFAULT_ACCOUNT_ID);

        preWarm.catch((err: unknown) => {
          console.warn(
            `[paperclip-plugin] Pre-warm failed (non-fatal):`,
            (err as Error).message
          );
        });
      }
      console.log("[paperclip-plugin] Unified Email Bridge loaded.");
    },

    onUnload: async () => {
      await Promise.all([tokenCache.flush(), destroyHttpAgent()]);
      console.log("[paperclip-plugin] Plugin unloaded. Cache flushed.");
    },

    onEvent: async (event: PaperclipEvent) => {
      // Auto-suggest email tools when a task involving email is assigned
      if (event.type === "task.assigned") {
        const payload = event.payload as { description?: string } | undefined;
        const desc = (payload?.description ?? "").toLowerCase();
        const emailKeywords = ["email", "inbox", "message", "reply", "forward", "mail"];

        if (emailKeywords.some((kw) => desc.includes(kw))) {
          console.log(
            "[paperclip-plugin] Email-related task detected. " +
              "Suggested tools: email_read, email_search, email_reply, email_list_folders"
          );
        }
      }
    },
  };
}

/* ── Bootstrap ──────────────────────────────────────────────────────────────── */

const definePlugin = await resolveDefinePlugin();
const plugin = await buildPlugin();
export default definePlugin(plugin);
