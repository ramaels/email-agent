/**
 * Account allowlist configuration.
 *
 * Edit this file (or override via environment variables) to configure which
 * email accounts are available to the AI agent.
 *
 * Account IDs must be unique slugs. They are used as:
 *   - Tool parameter values (account parameter)
 *   - Token-cache keys (provider:id:tokens)
 *   - Audit log identifiers
 *
 * NEVER store credentials here — credentials come from .env / keytar only.
 */

import type { AccountConfig } from "@pi-email-bridge/shared";

export const ACCOUNTS: AccountConfig[] = [
  {
    id: "live1",
    provider: "outlook",
    email: process.env["LIVE1_EMAIL"] ?? "user@live.co.uk",
  },
  {
    id: "hotmail1",
    provider: "outlook",
    email: process.env["HOTMAIL1_EMAIL"] ?? "user@hotmail.com",
  },
  {
    id: "gmail1",
    provider: "gmail",
    email: process.env["GMAIL1_EMAIL"] ?? "user1@gmail.com",
  },
  {
    id: "gmail2",
    provider: "gmail",
    email: process.env["GMAIL2_EMAIL"] ?? "user2@gmail.com",
  },
  {
    id: "gmail3",
    provider: "gmail",
    email: process.env["GMAIL3_EMAIL"] ?? "user3@gmail.com",
  },
];

/** Fast lookup by ID. */
export const ACCOUNT_MAP = new Map<string, AccountConfig>(
  ACCOUNTS.map((a) => [a.id, a])
);

/** All valid account IDs — used in TypeBox enum schemas. */
export const ACCOUNT_IDS = ACCOUNTS.map((a) => a.id) as [string, ...string[]];

export const DEFAULT_ACCOUNT_ID =
  process.env["DEFAULT_ACCOUNT"] ?? ACCOUNTS[0]?.id ?? "live1";
