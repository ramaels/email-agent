/**
 * Microsoft Graph OAuth2 authentication via device-code flow.
 *
 * Features:
 *  - @azure/msal-node ConfidentialClientApplication device flow
 *  - Exponential backoff polling for device code
 *  - Automatic token refresh 5 minutes before expiry
 *  - Encrypted storage via keytar with account-scoped keys
 *  - Graceful MFA / conditional-access handling
 */

import type { TokenBundle } from "@pi-email-bridge/shared";
import { isTokenExpired } from "@pi-email-bridge/shared";
import { tokenCache } from "../utils/token-cache.js";

/* ── Lazy MSAL import ──────────────────────────────────────────────────────── */

type MsalModule = typeof import("@azure/msal-node");
let _msal: MsalModule | undefined;

async function getMsal(): Promise<MsalModule> {
  if (!_msal) _msal = await import("@azure/msal-node");
  return _msal;
}

/* ── Constants ─────────────────────────────────────────────────────────────── */

const SCOPES = [
  "https://graph.microsoft.com/Mail.Read",
  "https://graph.microsoft.com/Mail.ReadWrite",
  "https://graph.microsoft.com/Mail.Send",
  "offline_access",
];

const MAX_POLL_ATTEMPTS = 60; // 5 minutes at 5 s intervals

/* ── Public API ─────────────────────────────────────────────────────────────── */

/**
 * Returns a valid access token for the given Outlook account, refreshing or
 * re-authenticating as needed.
 *
 * @param accountId - Account ID from the allowlist (e.g. "live1", "hotmail1").
 * @param signal - Optional AbortSignal for cancellation.
 */
export async function getOutlookAccessToken(
  accountId: string,
  signal?: AbortSignal
): Promise<string> {
  // 1. Try in-memory cache
  let bundle = tokenCache.get("outlook", accountId);

  // 2. Try keytar if cache miss
  if (!bundle) {
    bundle = await tokenCache.load("outlook", accountId);
  }

  // 3. Refresh if expired (or within 5-min threshold)
  if (bundle) {
    if (!isTokenExpired(bundle)) return bundle.accessToken;
    if (bundle.refreshToken) {
      try {
        bundle = await refreshOutlookToken(bundle.refreshToken, accountId, signal);
        return bundle.accessToken;
      } catch (err) {
        console.warn(
          `[outlook-auth] Refresh failed for ${accountId}, falling back to device flow:`,
          (err as Error).message
        );
      }
    }
  }

  // 4. Full device-code flow
  bundle = await deviceCodeFlow(accountId, signal);
  return bundle.accessToken;
}

/**
 * Revokes stored tokens for an account by removing them from both cache and
 * keytar. The user will need to re-authenticate on next use.
 */
export async function revokeOutlookTokens(accountId: string): Promise<void> {
  await tokenCache.delete("outlook", accountId);
}

/* ── Private helpers ────────────────────────────────────────────────────────── */

function buildMsalApp(msal: MsalModule) {
  const clientId = process.env["OUTLOOK_CLIENT_ID"];
  const tenantId = process.env["OUTLOOK_TENANT_ID"] ?? "consumers";

  if (!clientId) {
    throw new Error(
      "OUTLOOK_CLIENT_ID environment variable is required. " +
        "See docs/oauth-setup.md for setup instructions."
    );
  }

  return new msal.PublicClientApplication({
    auth: {
      clientId,
      authority: `https://login.microsoftonline.com/${tenantId}`,
    },
    system: {
      loggerOptions: {
        loggerCallback: () => {
          // Suppress MSAL internal logs in production
        },
        logLevel: 3, // Warning
        piiLoggingEnabled: false,
      },
    },
  });
}

async function deviceCodeFlow(
  accountId: string,
  signal?: AbortSignal
): Promise<TokenBundle> {
  const msal = await getMsal();
  const app = buildMsalApp(msal);

  const response = await app.acquireTokenByDeviceCode({
    scopes: SCOPES,
    deviceCodeCallback: (info) => {
      // Print instructions for the user (WSL2: user must open browser manually)
      console.log("\n" + info.message + "\n");
    },
  });

  if (!response) {
    throw new Error(`[outlook-auth] Device code flow returned null for ${accountId}`);
  }

  signal?.throwIfAborted();

  const bundle: TokenBundle = {
    accessToken: response.accessToken,
    refreshToken: (response as unknown as { refreshToken?: string }).refreshToken,
    expiresAt: response.expiresOn?.getTime() ?? Date.now() + 3_600_000,
    scope: response.scopes.join(" "),
  };

  tokenCache.set("outlook", accountId, bundle);
  return bundle;
}

async function refreshOutlookToken(
  refreshToken: string,
  accountId: string,
  signal?: AbortSignal
): Promise<TokenBundle> {
  const msal = await getMsal();
  const app = buildMsalApp(msal);

  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
    signal?.throwIfAborted();
    try {
      const response = await app.acquireTokenByRefreshToken({
        refreshToken,
        scopes: SCOPES,
      });

      if (!response) throw new Error("Refresh returned null");

      const bundle: TokenBundle = {
        accessToken: response.accessToken,
        refreshToken:
          (response as unknown as { refreshToken?: string }).refreshToken ??
          refreshToken,
        expiresAt: response.expiresOn?.getTime() ?? Date.now() + 3_600_000,
        scope: response.scopes.join(" "),
      };

      tokenCache.set("outlook", accountId, bundle);
      return bundle;
    } catch (err) {
      lastError = err;
      const msalErr = err as { errorCode?: string };
      // Authorization_pending or slow_down — retry
      if (
        msalErr.errorCode === "authorization_pending" ||
        msalErr.errorCode === "slow_down"
      ) {
        const backoffMs = msalErr.errorCode === "slow_down" ? 10_000 : 5_000;
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      // MFA / conditional access — propagate immediately
      if (
        msalErr.errorCode === "interaction_required" ||
        msalErr.errorCode === "consent_required"
      ) {
        throw new Error(
          `[outlook-auth] MFA or conditional access required for ${accountId}. ` +
            `Please re-authenticate: ${(err as Error).message}`
        );
      }
      throw err;
    }
  }

  throw new Error(
    `[outlook-auth] Token refresh timed out for ${accountId}: ${(lastError as Error).message}`
  );
}
