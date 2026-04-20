/**
 * Gmail OAuth2 authentication via device-code flow.
 *
 * Features:
 *  - googleapis OAuth2Client device flow
 *  - PKCE support for enhanced security
 *  - In-memory access token cache + encrypted refresh token persistence via keytar
 *  - Multi-account routing via account identifier
 *  - Automatic token refresh 5 minutes before expiry
 */

import type { TokenBundle } from "@pi-email-bridge/shared";
import { isTokenExpired } from "@pi-email-bridge/shared";
import { tokenCache } from "../utils/token-cache.js";

/* ── Lazy googleapis import ─────────────────────────────────────────────────── */

type GoogleAuthModule = typeof import("googleapis").google.auth;
let _GoogleAuth: GoogleAuthModule | undefined;

async function getGoogleAuth(): Promise<GoogleAuthModule> {
  if (!_GoogleAuth) {
    const { google } = await import("googleapis");
    _GoogleAuth = google.auth;
  }
  return _GoogleAuth;
}

/* ── Constants ─────────────────────────────────────────────────────────────── */

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.modify",
];

const DEVICE_CODE_ENDPOINT = "https://oauth2.googleapis.com/device/code";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const MAX_POLL_ATTEMPTS = 60;

/* ── PKCE helpers ───────────────────────────────────────────────────────────── */

/** Generates a cryptographically random code verifier for PKCE. */
function generateCodeVerifier(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Buffer.from(array)
    .toString("base64url")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .substring(0, 43);
}

/** Computes the code challenge (S256) from the verifier. */
async function generateCodeChallenge(verifier: string): Promise<string> {
  const data = Buffer.from(verifier, "utf8");
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Buffer.from(hash).toString("base64url");
}

/* ── Public API ─────────────────────────────────────────────────────────────── */

/**
 * Returns a valid access token for the given Gmail account.
 *
 * @param accountId - Account ID from the allowlist (e.g. "gmail1").
 * @param signal - Optional AbortSignal for cancellation.
 */
export async function getGmailAccessToken(
  accountId: string,
  signal?: AbortSignal
): Promise<string> {
  // 1. Try in-memory cache
  let bundle = tokenCache.get("gmail", accountId);

  // 2. Try keytar on cache miss
  if (!bundle) {
    bundle = await tokenCache.load("gmail", accountId);
  }

  // 3. Refresh if expired / near expiry
  if (bundle) {
    if (!isTokenExpired(bundle)) return bundle.accessToken;
    if (bundle.refreshToken) {
      try {
        bundle = await refreshGmailToken(bundle.refreshToken, accountId);
        return bundle.accessToken;
      } catch (err) {
        console.warn(
          `[gmail-auth] Refresh failed for ${accountId}, falling back to device flow:`,
          (err as Error).message
        );
      }
    }
  }

  // 4. Full device-code + PKCE flow
  bundle = await deviceCodeFlow(accountId, signal);
  return bundle.accessToken;
}

/**
 * Revokes stored tokens for an account.
 */
export async function revokeGmailTokens(accountId: string): Promise<void> {
  const bundle = tokenCache.get("gmail", accountId);
  if (bundle?.refreshToken) {
    try {
      // Best-effort revocation at Google's endpoint
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(bundle.refreshToken)}`,
        { method: "POST" }
      );
    } catch {
      // Ignore revocation errors — still clear locally
    }
  }
  await tokenCache.delete("gmail", accountId);
}

/* ── Private helpers ────────────────────────────────────────────────────────── */

function getClientCredentials(): { clientId: string; clientSecret: string } {
  const clientId = process.env["GMAIL_CLIENT_ID"];
  const clientSecret = process.env["GMAIL_CLIENT_SECRET"];

  if (!clientId || !clientSecret) {
    throw new Error(
      "GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET environment variables are required. " +
        "See docs/oauth-setup.md for setup instructions."
    );
  }

  return { clientId, clientSecret };
}

async function deviceCodeFlow(
  accountId: string,
  signal?: AbortSignal
): Promise<TokenBundle> {
  const { clientId } = getClientCredentials();
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = await generateCodeChallenge(codeVerifier);

  // Request device code
  const dcRes = await fetch(DEVICE_CODE_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      scope: SCOPES.join(" "),
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    }),
    signal,
  });

  if (!dcRes.ok) {
    throw new Error(`[gmail-auth] Device code request failed: ${await dcRes.text()}`);
  }

  const dc = await dcRes.json() as {
    device_code: string;
    user_code: string;
    verification_url: string;
    expires_in: number;
    interval: number;
  };

  // Print instructions for the user
  console.log(
    `\n[gmail-auth] Authenticate ${accountId}:\n` +
      `  URL:  ${dc.verification_url}\n` +
      `  Code: ${dc.user_code}\n`
  );

  // Poll for token
  return await pollForToken(
    dc.device_code,
    dc.interval ?? 5,
    codeVerifier,
    accountId,
    signal
  );
}

async function pollForToken(
  deviceCode: string,
  intervalSecs: number,
  codeVerifier: string,
  accountId: string,
  signal?: AbortSignal
): Promise<TokenBundle> {
  const { clientId, clientSecret } = getClientCredentials();

  for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
    signal?.throwIfAborted();
    await new Promise((r) => setTimeout(r, intervalSecs * 1_000));

    const res = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        device_code: deviceCode,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        code_verifier: codeVerifier,
      }),
      signal,
    });

    const data = await res.json() as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
    };

    if (data.access_token) {
      const bundle: TokenBundle = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: Date.now() + (data.expires_in ?? 3600) * 1_000,
        scope: SCOPES.join(" "),
      };
      tokenCache.set("gmail", accountId, bundle);
      return bundle;
    }

    if (data.error === "slow_down") {
      intervalSecs += 5;
      continue;
    }

    if (data.error !== "authorization_pending") {
      throw new Error(`[gmail-auth] Poll error for ${accountId}: ${data.error}`);
    }
  }

  throw new Error(`[gmail-auth] Authentication timed out for ${accountId}`);
}

async function refreshGmailToken(
  refreshToken: string,
  accountId: string
): Promise<TokenBundle> {
  const { clientId, clientSecret } = getClientCredentials();

  const res = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    throw new Error(`[gmail-auth] Refresh failed: ${await res.text()}`);
  }

  const data = await res.json() as {
    access_token: string;
    expires_in?: number;
  };

  const bundle: TokenBundle = {
    accessToken: data.access_token,
    refreshToken, // Google does not always issue new refresh tokens
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1_000,
    scope: SCOPES.join(" "),
  };

  tokenCache.set("gmail", accountId, bundle);
  return bundle;
}

/**
 * Returns a googleapis OAuth2Client pre-loaded with the current access token.
 * Used by the Gmail API client.
 */
export async function getAuthenticatedGmailClient(
  accountId: string,
  signal?: AbortSignal
) {
  const { OAuth2 } = await getGoogleAuth();
  const { clientId, clientSecret } = getClientCredentials();
  const oauth2Client = new OAuth2(clientId, clientSecret);

  const accessToken = await getGmailAccessToken(accountId, signal);
  oauth2Client.setCredentials({ access_token: accessToken });
  return oauth2Client;
}
