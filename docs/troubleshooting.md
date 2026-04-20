# Troubleshooting

## Installation Issues

### `keytar` fails to build (`node-pre-gyp` error)

```bash
# Install libsecret (required on WSL2 / Ubuntu)
sudo apt-get update
sudo apt-get install -y libsecret-1-dev

# Rebuild native modules
pnpm rebuild
```

### `corepack` / `pnpm` not found

```bash
npm install -g corepack
corepack enable
corepack prepare pnpm@latest --activate
```

---

## Authentication Issues

### "OUTLOOK_CLIENT_ID environment variable is required"

Ensure `.env` exists and contains a valid `OUTLOOK_CLIENT_ID`. Copy from
`.env.example` and fill in the value per `docs/oauth-setup.md`.

### "GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET environment variables are required"

Same as above — check `.env` for `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET`.

### Device code flow never opens a browser (WSL2)

WSL2 does not have a browser. Copy the URL printed in the terminal and open
it manually in your Windows browser. Enter the device code shown.

### "MFA or conditional access required"

Microsoft has triggered an interactive sign-in requirement. Run
`email_revoke_access` for the account and re-authenticate. If MFA is
consistently required, ensure your Azure AD app is registered for
**personal accounts only** (`consumers` tenant).

### Tokens expire immediately / refresh fails

Check your system clock. OAuth token expiry is time-based. On WSL2:

```bash
sudo hwclock --hctosys
```

---

## API Errors

### `Graph API 429: Too Many Requests`

The rate limiter uses a conservative 4 req/s bucket per account. If you hit
429s, lower `RATE_LIMIT_RPS` in `.env` (e.g. `RATE_LIMIT_RPS=2`).

### `Graph API 403: Insufficient privileges`

The Azure AD app is missing a required Graph permission. Return to Azure Portal
→ App registrations → API permissions and add the missing scope.

### Gmail `quotaExceeded`

You've hit the Gmail API daily quota (1 billion units/day for free). This is
unlikely for personal use. Wait 24 hours or request a quota increase in Google
Cloud Console.

---

## Output Truncation

If tool responses are cut off with `[TRUNCATED: ... removed]`, you can
increase limits in `.env`:

```
MAX_OUTPUT_BYTES=102400   # 100 KB
MAX_OUTPUT_LINES=4000
```

---

## Debugging

Enable verbose logging:

```bash
DEBUG=pi-email-bridge:* node scripts/test-auth.ts
```

To inspect the keytar service name:

```bash
node -e "import('keytar').then(k => k.findCredentials('pi-email-bridge').then(console.log))"
```

---

## Reporting Bugs

Open an issue on [GitHub](https://github.com/ramaels/email-agent/issues) with:
- Node.js version (`node --version`)
- pnpm version (`pnpm --version`)
- OS / WSL2 version (`uname -a`)
- Sanitised error output (no tokens or personal data)
