# Kitdeck

**A lightweight, friendly terminal workspace for running AI coding CLIs side by side — without opening an IDE.**

Kitdeck is a free, open-source desktop app (macOS · Windows) built with **Tauri v2**, **Rust**, **React**, and **xterm.js**. It runs your existing AI coding CLIs (Claude Code, Codex CLI, and your shell) across multiple projects at once, tracks which agents are working, done, or waiting on you, and gives you a simple Git safety net (changed files, quick diff, and one-click checkpoints).

Kitdeck never calls an AI API and never touches your CLI logins or tokens. It pairs naturally with **[Kitroom](https://github.com/dev-aiden/kitroom)** (configure agents, skills, rules, MCP, and permissions in Kitroom; run them every day in Kitdeck).

> **Status:** Early v0.1 scaffolding in progress. See the [Product Spec (한국어)](docs/ko/spec.md) and [Issues](https://github.com/dev-aiden/kitdeck/issues) for the roadmap.

## Planned v0.1 Features

- **Zero-friction launch** — auto-detects installed CLIs (`claude`, `codex`) and starts sessions with one click instead of memorizing terminal commands.
- **Multi-project parallel workspace** — keep multiple company or personal projects open in one window; agents and dev servers keep running while you switch projects.
- **Live agent status & OS notifications** — tracks `working / blocked / done / idle` via `OSC 7501` (with heuristic fallback) and alerts you when an agent is waiting for approval.
- **Simple 2-pane split & presets** — view an agent and a dev server (or two agents) side by side, or launch them together with one click.
- **Git safety panel** — real-time changed files list, clean diff preview, one-click Git checkpoints/rollback, and automatic `localhost:PORT` browser launch button.

## Tech Stack

- **Desktop runtime:** Tauri v2 (macOS & Windows)
- **Backend:** Rust (`portable-pty`, `which`, local `git` CLI)
- **Frontend:** React 19, TypeScript, Tailwind CSS v4, `@xterm/xterm`

## Development

Requires **Node.js 22+** and **Rust (stable)**.

```sh
npm install
npm run typecheck
npm run dev          # frontend only
npm run tauri:dev    # full desktop app
```

Run Rust unit tests:

```sh
cargo test --manifest-path src-tauri/Cargo.toml
```

## License

[MIT](LICENSE)
