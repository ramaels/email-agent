# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 0.1.x   | ✓         |

## Token & Credential Handling

- **Access tokens** are stored in-memory only and are never written to disk.
- **Refresh tokens** are stored exclusively via the OS keychain (`keytar`) using
  AES-256 encryption provided by the underlying OS credential store.
- **No secrets** are logged. Audit logs contain only operation name, duration,
  account ID, and HTTP status code.
- **`.env` files** must never be committed. `.env.example` contains only
  placeholder values and is safe to commit.

## Data Privacy

- Email body content is processed in-process and streamed to the AI agent only.
  No email content is written to disk or sent to third-party services.
- HTML email bodies are sanitised (script/style tags stripped) before being
  passed to the LLM to prevent prompt injection.

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities.

Instead, report them via one of these channels:

1. **GitHub Private Vulnerability Reporting** (preferred): Use the
   "Security" tab → "Report a vulnerability" in this repository.
2. **Email**: Send details to the repository owner with the subject line
   `[SECURITY] pi-paperclip-email-bridge`.

We aim to acknowledge reports within 48 hours and to provide a fix or
mitigation within 14 days.

## Dependency Hygiene

- `pnpm-lock.yaml` is committed and audited in CI via `pnpm audit` and
  Trivy for CVE scanning.
- Only production dependencies that are strictly necessary are included.
- `"sideEffects": false` is set in all packages to enable tree-shaking.
