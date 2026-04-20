# Multi-Account Configuration

This document describes the JSON schema and configuration options for routing
email operations across multiple accounts.

---

## Account Object Schema

Each account in the `ACCOUNTS` array (defined in
`packages/pi-extension/src/config/accounts.ts`) must conform to:

```typescript
interface AccountConfig {
  /** Unique slug. Used in tool parameters and token-cache keys. */
  id: string;             // e.g. "live1", "gmail2"
  /** Email provider. */
  provider: "outlook" | "gmail";
  /** Human-readable email address (display/log only). Never used for auth. */
  email: string;
}
```

---

## Default Configuration (5 accounts)

```typescript
const ACCOUNTS: AccountConfig[] = [
  { id: "live1",    provider: "outlook", email: "you@live.co.uk"   },
  { id: "hotmail1", provider: "outlook", email: "you@hotmail.com"  },
  { id: "gmail1",   provider: "gmail",   email: "you1@gmail.com"   },
  { id: "gmail2",   provider: "gmail",   email: "you2@gmail.com"   },
  { id: "gmail3",   provider: "gmail",   email: "you3@gmail.com"   },
];
```

---

## Environment Variable Overrides

Individual email addresses can be overridden without editing the source file:

```bash
LIVE1_EMAIL=myname@live.co.uk
HOTMAIL1_EMAIL=myname@hotmail.com
GMAIL1_EMAIL=work@gmail.com
GMAIL2_EMAIL=personal@gmail.com
GMAIL3_EMAIL=side-project@gmail.com
DEFAULT_ACCOUNT=gmail1
```

---

## Account ID Rules

Account IDs must:
- Be unique across all accounts.
- Contain only alphanumeric characters, hyphens, and underscores.
- Be stable — changing an ID after first authentication will orphan
  the stored keytar credentials (run `email_revoke_access` first).

---

## Token Cache Key Format

Tokens are stored in the OS keychain using keys of the form:

```
{provider}:{accountId}:tokens
```

Examples:
- `outlook:live1:tokens`
- `gmail:gmail3:tokens`

The keytar service name defaults to `pi-email-bridge` and can be overridden
via `KEYTAR_SERVICE` in `.env`.

---

## Adding More Accounts

1. Add an entry to `ACCOUNTS` in `packages/pi-extension/src/config/accounts.ts`.
2. Add the corresponding email env override to `.env`.
3. Re-run `pnpm build`.
4. Run `node scripts/test-auth.ts` to authenticate the new account.

> **Limit**: The in-memory LRU token cache holds a maximum of 10 entries.
> Accounts exceeding this limit will be loaded from keytar on demand. This
> limit can be increased in `packages/pi-extension/src/utils/token-cache.ts`.

---

## Paperclip Plugin Config Schema

The `packages/paperclip-plugin/manifest.json` config schema:

```json
{
  "accounts": [
    {
      "id": "live1",
      "provider": "outlook",
      "email": "you@live.co.uk"
    }
  ],
  "defaultAccount": "live1"
}
```

This config is supplied by the Paperclip runtime and can be injected at
install time via `paperclip plugin install --config config.json packages/paperclip-plugin`.
