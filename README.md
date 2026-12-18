# Kitdeck

**A lightweight, friendly terminal workspace for running AI coding CLIs side by side — without opening an IDE.**

Kitdeck is a free, open-source desktop app (macOS · Windows) built with **Tauri v2**, **Rust**, **React**, and **xterm.js**. It runs your existing AI coding CLIs (Claude Code, Codex CLI, and your shell) across multiple projects at once, tracks which agents are working, done, or waiting on you, and gives you a simple Git safety net (changed files, quick diff, and one-click checkpoints).

Kitdeck never calls an AI API and never touches your CLI logins or tokens. It pairs naturally with **[Kitroom](https://github.com/dev-aiden/kitroom)** (configure agents, skills, rules, MCP, and permissions in Kitroom; run them every day in Kitdeck).

## Features (v0.1)

- **Zero-friction launch** — auto-detects installed CLIs (`claude`, `codex`) using your macOS login-shell PATH or Windows `PATHEXT` and starts sessions with one click.
- **Multi-project parallel workspace** — keep multiple company or personal projects open in a clean 2-level sidebar (Project → Sessions); background agents and dev servers stay alive while you switch projects.
- **Live agent status & OS notifications** — tracks `working / blocked / done / idle` via `OSC 7501` with ANSI-stripped prompt heuristics, clickable in-app background toasts, and native OS notifications.
- **2-pane split & one-click presets** — view an agent and a dev server (or Claude Code + Codex CLI) side by side, swap panes, or launch them together in one click.
- **Git safety panel** — real-time changed files list (`+N -M`), inline diff preview, one-click non-destructive Git checkpoints (`refs/kitdeck/checkpoints/*` with automatic pre-restore backup), and `localhost:PORT` browser launch chip.
- **Local only** — no account, no server, no telemetry. The only optional network request is checking GitHub Releases for new versions (can be turned off in Settings).

## Install

Download the latest installer for your OS from **[Releases](https://github.com/dev-aiden/kitdeck/releases/latest)**:

| OS | Installer |
|---|---|
| macOS (Apple Silicon) | `Kitdeck_<version>_aarch64.dmg` |
| macOS (Intel) | `Kitdeck_<version>_x64.dmg` |
| Windows 10/11 (x64) | `Kitdeck_<version>_x64-setup.exe` / `.msi` |

> **Unsigned beta notice:** Early v0.1 builds are not code-signed yet.
> - **macOS**: If Gatekeeper says the app "is damaged", run `xattr -cr "/Applications/Kitdeck.app"` once in Terminal.
> - **Windows**: In SmartScreen, click **More info → Run anyway**.

## Privacy & Security

- No AI API calls and no API key field.
- CLI logins, tokens, and auth files are never read, copied, or sent.
- Strict WebView Content Security Policy (CSP) enabled.
- See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## Development

Requires **Node.js 22+** and **Rust (stable)**.

```sh
npm install
npm run typecheck
npm run build        # frontend typecheck + production bundle
npm run tauri:dev    # full desktop app in dev mode
npm run tauri:build  # build OS installer locally
```

Run Rust unit & integration tests:

```sh
cargo test --manifest-path src-tauri/Cargo.toml
```

See the full product spec in **[docs/ko/spec.md](docs/ko/spec.md)**.

## License

[MIT](LICENSE)
