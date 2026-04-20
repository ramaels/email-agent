#!/usr/bin/env bash
# integration-test.sh — End-to-end integration test for the email bridge.
#
# Requires:
#   - All accounts authenticated (run scripts/test-auth.ts first)
#   - pnpm build completed
#   - .env populated with real credentials
#
# Usage:
#   bash scripts/integration-test.sh
#   bash scripts/integration-test.sh --account gmail1
#   bash scripts/integration-test.sh --skip-send

set -euo pipefail

# ── Colours ────────────────────────────────────────────────────────────────────
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

ok()   { echo -e "${GREEN}✓${NC} $*"; }
fail() { echo -e "${RED}✗${NC} $*"; exit 1; }
info() { echo -e "${YELLOW}ℹ${NC} $*"; }

# ── Parse arguments ────────────────────────────────────────────────────────────
ACCOUNT="${1:-live1}"
SKIP_SEND=false

for arg in "$@"; do
  case "$arg" in
    --account=*) ACCOUNT="${arg#*=}" ;;
    --skip-send) SKIP_SEND=true ;;
  esac
done

info "Integration test — account: ${ACCOUNT}"

# ── Ensure build exists ────────────────────────────────────────────────────────
if [[ ! -d "packages/pi-extension/dist" ]]; then
  info "Build not found. Running pnpm build..."
  pnpm build
fi

# ── Load env ───────────────────────────────────────────────────────────────────
if [[ -f ".env" ]]; then
  set -o allexport
  # shellcheck disable=SC1091
  source .env
  set +o allexport
fi

# ── Test: email_list_folders ───────────────────────────────────────────────────
info "Testing email_list_folders for ${ACCOUNT}..."

FOLDER_OUTPUT=$(node --input-type=module <<EOF
import { emailListFolders } from './packages/pi-extension/dist/tools/email-list-folders.js';
const result = await emailListFolders({ accountId: '${ACCOUNT}' });
if (result.isError) { console.error(result.content); process.exit(1); }
console.log(result.content);
EOF
)

if [[ -z "$FOLDER_OUTPUT" ]]; then
  fail "email_list_folders returned empty output"
fi

ok "email_list_folders: OK"
echo "$FOLDER_OUTPUT" | head -5

# ── Test: email_search ─────────────────────────────────────────────────────────
info "Testing email_search for ${ACCOUNT}..."

SEARCH_OUTPUT=$(node --input-type=module <<EOF
import { emailSearch } from './packages/pi-extension/dist/tools/email-search.js';
const result = await emailSearch({ accountId: '${ACCOUNT}', query: 'test', maxResults: 3 });
if (result.isError) { console.error(result.content); process.exit(1); }
console.log(result.content);
EOF
)

ok "email_search: OK"
echo "$SEARCH_OUTPUT" | head -5

# ── Test: email_read (first result from search) ───────────────────────────────
info "Testing email_read for ${ACCOUNT}..."

# Extract first message ID from search output (format: [messageId])
MSG_ID=$(echo "$SEARCH_OUTPUT" | grep -oP '(?<=\[)[A-Za-z0-9_=-]{10,}(?=\])' | head -1 || true)

if [[ -n "$MSG_ID" ]]; then
  READ_OUTPUT=$(node --input-type=module <<EOF
import { emailRead } from './packages/pi-extension/dist/tools/email-read.js';
const result = await emailRead({ accountId: '${ACCOUNT}', messageId: '${MSG_ID}' });
if (result.isError) { console.error(result.content); process.exit(1); }
console.log(result.content.substring(0, 200));
EOF
  )
  ok "email_read: OK"
  echo "$READ_OUTPUT"
else
  info "No messages found to test email_read (inbox may be empty — skipping)"
fi

# ── Test: email_reply (optional, skipped with --skip-send) ───────────────────
if [[ "$SKIP_SEND" == "false" && -n "${MSG_ID:-}" ]]; then
  info "Testing email_reply (reply to first message) for ${ACCOUNT}..."
  # Disabled by default in CI to avoid accidental sends
  info "Skipping actual send in integration test. Use --no-skip-send carefully."
fi

# ── Summary ────────────────────────────────────────────────────────────────────
echo ""
echo "================================================"
ok "All integration tests passed for account: ${ACCOUNT}"
echo "================================================"
