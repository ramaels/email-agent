/**
 * test-auth.ts — Manual authentication test script.
 *
 * Runs device-code flows for all configured accounts in sequence.
 * Safe to run multiple times — skips accounts with valid cached tokens.
 *
 * Usage:
 *   node scripts/test-auth.ts
 *   # or with tsx:
 *   npx tsx scripts/test-auth.ts
 */

import { ACCOUNTS, ACCOUNT_MAP } from "../packages/pi-extension/src/config/accounts.js";
import { getOutlookAccessToken } from "../packages/pi-extension/src/outlook/auth.js";
import { getGmailAccessToken } from "../packages/pi-extension/src/gmail/auth.js";
import { tokenCache } from "../packages/pi-extension/src/utils/token-cache.js";
import { destroyHttpAgent } from "../packages/shared/src/index.js";

const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const RESET = "\x1b[0m";

function ok(msg: string) { console.log(`${GREEN}✓${RESET} ${msg}`); }
function fail(msg: string) { console.log(`${RED}✗${RESET} ${msg}`); }
function info(msg: string) { console.log(`${YELLOW}ℹ${RESET} ${msg}`); }

async function testAccount(accountId: string): Promise<boolean> {
  const account = ACCOUNT_MAP.get(accountId);
  if (!account) {
    fail(`Account not found: ${accountId}`);
    return false;
  }

  info(`Testing ${accountId} (${account.provider}: ${account.email}) ...`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 300_000); // 5 min timeout

  try {
    const token =
      account.provider === "outlook"
        ? await getOutlookAccessToken(accountId, controller.signal)
        : await getGmailAccessToken(accountId, controller.signal);

    if (!token || token.length < 10) {
      fail(`${accountId}: Received invalid token`);
      return false;
    }

    ok(`${accountId}: Authenticated successfully (token length: ${token.length})`);
    return true;
  } catch (err) {
    fail(`${accountId}: ${(err as Error).message}`);
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

async function main() {
  console.log("\n=== pi-paperclip-email-bridge: Authentication Test ===\n");
  console.log(`Testing ${ACCOUNTS.length} account(s):\n`);

  let passed = 0;
  let failed = 0;

  for (const account of ACCOUNTS) {
    const success = await testAccount(account.id);
    if (success) passed++;
    else failed++;
    console.log();
  }

  // Flush token cache to keytar
  await tokenCache.flush();
  await destroyHttpAgent();

  console.log("=".repeat(50));
  console.log(`Results: ${passed} passed, ${failed} failed\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

await main();
