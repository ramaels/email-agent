# pi-paperclip-email-bridge

A production-ready monorepo enabling AI agents (PI & Paperclip) to **read,
reply, search, and manage emails** across 5 personal accounts:
1 @live.co.uk, 1 @hotmail.com, 3 @gmail.com — from WSL2.

## Quick Start

### Prerequisites

| Tool | Minimum version |
|------|----------------|
| Node.js | 18.18.0 |
| pnpm | 8.0.0 |
| WSL2 (Ubuntu 22.04+) | — |

```bash
# Enable corepack so pnpm is available
corepack enable

# Clone & install
git clone https://github.com/ramaels/email-agent.git
cd email-agent
pnpm install

# Configure credentials
cp .env.example .env
# Edit .env — see docs/oauth-setup.md for step-by-step instructions

# Build all packages
pnpm build

# Authenticate each account (triggers device-code flows in browser)
node scripts/test-auth.ts
```

## Account Configuration

Edit `packages/pi-extension/src/config/accounts.ts` (or use the JSON format
documented in [docs/multi-account-config.md](docs/multi-account-config.md)):

```ts
export const ACCOUNTS: AccountConfig[] = [
  { id: "live1",    provider: "outlook", email: "you@live.co.uk"   },
  { id: "hotmail1", provider: "outlook", email: "you@hotmail.com"  },
  { id: "gmail1",   provider: "gmail",   email: "you1@gmail.com"   },
  { id: "gmail2",   provider: "gmail",   email: "you2@gmail.com"   },
  { id: "gmail3",   provider: "gmail",   email: "you3@gmail.com"   },
];
```

## Available Tools

| Tool | Description |
|------|-------------|
| `email_read` | Read a specific email by message ID |
| `email_reply` | Reply to or forward a message |
| `email_search` | Full-text search with filters |
| `email_list_folders` | List mail folders / labels |
| `email_revoke_access` | Revoke stored tokens for an account |

## Using with PI

```bash
pi --extension packages/pi-extension/dist/index.js
```

## Using with Paperclip

```bash
paperclip plugin install packages/paperclip-plugin
```

## WSL2 Notes

- **Keytar**: requires `libsecret` — install with
  `sudo apt-get install libsecret-1-dev`.
- **Device flow browser**: WSL2 cannot auto-open a browser. Copy the URL
  printed to stdout and paste it in your Windows browser.
- **Node native modules**: run `pnpm rebuild` after any Node upgrade.

## Development

```bash
pnpm typecheck   # type-check all packages
pnpm lint        # ESLint across all packages
pnpm lint:fix    # auto-fix lint issues
pnpm test        # run test suites
pnpm build       # compile TypeScript
```

## Documentation

- [docs/oauth-setup.md](docs/oauth-setup.md) — Azure AD & Google Cloud Console setup
- [docs/multi-account-config.md](docs/multi-account-config.md) — multi-account JSON schema
- [docs/troubleshooting.md](docs/troubleshooting.md) — common issues & fixes

## Security

See [SECURITY.md](SECURITY.md) for token handling, data-privacy, and
vulnerability-reporting details.

## License

[MIT](LICENSE)
