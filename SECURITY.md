# Security Policy

## Security Principles

Kitdeck is a local-only desktop application:

- **No AI API calls**: Kitdeck never asks for API keys and never proxies AI traffic. Your official CLIs run directly on your machine using your existing subscriptions.
- **No credential access**: Kitdeck does not read, copy, or transmit CLI auth, login, or token files.
- **Minimal network surface**: The only optional outbound request is `GET https://api.github.com/repos/dev-aiden/kitdeck/releases/latest` to check for new releases (can be disabled in Settings).
- **Strict WebView CSP**: Remote scripts and arbitrary network connections are blocked by Tauri's Content Security Policy.

## Reporting a Vulnerability

If you discover a security issue in Kitdeck, please report it privately through GitHub Security Advisories on [`dev-aiden/kitdeck`](https://github.com/dev-aiden/kitdeck/security/advisories) rather than opening a public issue.

Please include:

1. Steps to reproduce the issue
2. Affected OS (macOS / Windows) and Kitdeck version
3. Potential impact
