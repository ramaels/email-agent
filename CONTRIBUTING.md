# Contributing to pi-paperclip-email-bridge

Thank you for considering a contribution!

## Development Setup

```bash
# Prerequisites: Node >=18.18, pnpm >=8
corepack enable
pnpm install
cp .env.example .env  # fill in credentials
pnpm build
pnpm test
```

## Branch Strategy

- `main` — production-ready code, protected branch
- `feat/<short-name>` — feature branches
- `fix/<short-name>` — bug-fix branches

Open a pull request against `main`. CI must pass before merge.

## Code Style

- Strict TypeScript (`"strict": true`).
- ESLint + Prettier enforced (run `pnpm lint:fix` before committing).
- No hardcoded secrets. Use `process.env` + `.env.example`.
- All public functions must have JSDoc type annotations.

## Commit Messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(pi-extension): add email_reply tool
fix(gmail-auth): handle token refresh race condition
chore: update dependencies
```

## Pull Request Checklist

- [ ] Tests added or updated
- [ ] `pnpm typecheck` passes
- [ ] `pnpm lint` passes
- [ ] No secrets in diff
- [ ] `docs/` updated if behaviour changed
- [ ] `CHANGELOG.md` entry added

## Reporting Issues

Open a GitHub Issue using the relevant template. For **security** issues, see
[SECURITY.md](./SECURITY.md).
