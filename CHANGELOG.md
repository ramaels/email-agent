# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-04-20

### Added
- PI extension with `email_read`, `email_reply`, `email_search`,
  `email_list_folders`, and `email_revoke_access` tools.
- Paperclip plugin with manifest and service worker mirroring PI tools.
- Microsoft Graph OAuth2 device flow with exponential-backoff polling
  and automatic token refresh.
- Gmail OAuth2 device flow with PKCE support.
- LRU token cache (max 10 entries) with debounced keytar persistence.
- Client-side token-bucket rate limiter respecting Graph/Gmail quotas.
- Output truncation utility (`truncateHead`) — 50 KB / 2 000 line limit.
- Shared package (`@pi-email-bridge/shared`) for cross-package types,
  auth utilities, and API clients.
- GitHub Actions CI pipeline: validate, test, build, security-scan,
  post-test-review.
- Comprehensive documentation: OAuth setup, multi-account config,
  troubleshooting.

[Unreleased]: https://github.com/ramaels/email-agent/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/ramaels/email-agent/releases/tag/v0.1.0
