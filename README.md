<img src="docs/images/icon.png" alt="" width="96" align="left">

# Reynr

**A lightweight, friendly terminal workspace for running AI coding CLIs side by side — without opening an IDE.**

**[reynr.dev](https://reynr.dev)** · [Docs](https://reynr.dev/docs/)

Reynr is a free, open-source desktop app (**macOS · Windows**) built with **Tauri v2**, **Rust**, **React**, and **xterm.js**. It runs your existing AI coding CLIs (**Claude Code**, **Codex CLI**, **Copilot CLI**, and your shell) across multiple projects at once, keeps sessions alive in a local background daemon even when you close the window, and wraps everything with an approachable Git safety net and in-app `localhost` preview.

Reynr never calls an AI API and never touches your CLI logins or tokens. It pairs naturally with **[Kitroom](https://github.com/dev-aiden/kitroom)** (configure agents, skills, rules, MCP, and permissions in Kitroom; run them every day in Reynr).

## Key Features

- **Persistent local background daemon (`reynr --daemon`)** — close or restart Reynr anytime without interrupting running agents or dev servers; reattaches automatically with recent terminal output replay (64KB ring buffer) over a loopback-only, `0600` token-authenticated local socket.
- **Resume after a reboot** — sessions cut off by a restart are listed in the sidebar; one click reopens them in the same folder, and the CLI continues their previous conversation. Only the session list is saved (`~/.reynr/sessions.json`), never terminal output.
- **Zero-friction multi-project workspace** — auto-detects installed CLIs (`claude`, `codex`, `copilot`) via macOS login-shell `PATH` or Windows `PATHEXT`, manages multiple projects in a 2-level sidebar (Project → Sessions), and opens dedicated dual-monitor windows per project.
- **In-app `localhost` mini preview** — preview detected dev servers (`localhost:PORT` / `127.0.0.1:PORT`) right beside your agent with mobile/desktop viewport toggle and refresh controls (strictly loopback-only CSP).
- **Command Palette (`⌘K` / `Ctrl+K`) & global shortcuts** — switch projects/sessions, launch new tasks (`⌘N`), toggle 2-pane split (`⌘\`), jump to the agent that has waited longest (`⌘⇧U`), open mini preview (`⌘⇧P`), or save Git checkpoints from the keyboard.
- **Task history** — what each agent turn changed is recorded automatically, even with the window closed. Compare it, or undo just that task and keep everything done since. Needs a Git repository.
- **Hand over between agents** — send work, with the last answer attached, from one agent to another; the answer comes back on its own. Letting agents do this themselves is off until you allow it for a project.
- **Continue on another device** — turns on the remote access built into Claude Code or Copilot CLI. It goes through Anthropic or GitHub; Reynr opens no port.
- **Git safety panel + Diff feedback & cross-review** — real-time changed files (`+N -M`), side-by-side before/after comparison with per-block and per-file revert, click line numbers to collect comments and send them to the active agent together, one-click cross-review with another CLI (findings ranked P0–P3 with a merge verdict), and non-destructive Git checkpoints (`refs/reynr/checkpoints/*` with automatic pre-restore backup).
- **Isolated Git Worktree + `.env` auto-copy** — spin up isolated parallel branches for each agent with automatic root `.env*` copying (so dev servers start immediately) and one-click merge/cleanup.
- **1-click Quick Prompts & per-project custom presets** — send common instructions (run tests, fix build, summarize changes, draft commit message) in one click, or save favorite per-project 1/2-pane launch combos.
- **Local `gh` CLI PR helpers** — create a PR or pull PR review comments straight into your active agent using your existing logged-in `gh` CLI (never reads GitHub tokens).
- **Answers view** — switch an agent terminal to a clean, readable page of its answers (headings, tables, highlighted code with copy). Ask your next question right there: it is typed into the terminal for you. Reynr only reads the conversation the CLI already saved on your computer, and keeps no copy.
- **File tabs** — open, search and edit project files next to the terminals; tabs you stopped using close themselves, and saving never silently overwrites an agent's edit
- **Live agent status, done-file badges & OS notifications** — tracks `working / blocked / done / idle` via the `OSC 7501` program status protocol (reported by the CLIs themselves), with prompt heuristics for older versions, shows changed-file count badges when an agent finishes, and sends clickable in-app toasts & native OS notifications.
- **Bilingual UI (한국어 / English) & seven colour themes** — each in dark and light, switchable live in Settings.

## Install

Download the latest installer for your OS from **[Releases](https://github.com/reynrhq/reynr/releases/latest)**:

| OS | Installer |
|---|---|
| macOS (Apple Silicon) | `Reynr_<version>_aarch64.dmg` |
| macOS (Intel) | `Reynr_<version>_x64.dmg` |
| Windows 10/11 (x64) | `Reynr_<version>_x64-setup.exe` / `.msi` |

### macOS Homebrew Cask (recommended)

```sh
brew tap reynrhq/reynr https://github.com/reynrhq/reynr.git
brew trust reynrhq/reynr
brew install --cask reynr
xattr -cr /Applications/Reynr.app
```

> **Unsigned beta notice:** Early beta builds are not code-signed yet.
> - **macOS**: Run `xattr -cr /Applications/Reynr.app` once in Terminal after installing (whether via Homebrew or `.dmg`).
> - **Windows**: In SmartScreen, click **More info → Run anyway**.

## Privacy & Security

- **Local only**: no account, no cloud relay, no telemetry. The only optional network request is checking GitHub Releases for new versions (can be disabled in Settings).
- **No AI API calls**: Reynr never asks for API keys and never reads, copies, or transmits your CLI credentials or tokens.
- **Strict WebView CSP**: external frames and remote scripts are blocked; `frame-src` is strictly limited to `localhost` / `127.0.0.1` for the local preview panel.
- See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## Development

Requires **Node.js 22+** and **Rust (stable)**.

```sh
npm install
npm run typecheck
npm test             # frontend Vitest unit tests
npm run build        # frontend typecheck + code-split production bundle
npm run tauri:dev    # full desktop app in dev mode
npm run tauri:build  # build OS installer locally
```

Run Rust unit & integration tests:

```sh
cargo test --manifest-path src-tauri/Cargo.toml
```

Project direction and rules (Korean): **[AGENTS.md](AGENTS.md)** (start here, for people and AI agents), [product](docs/ko/product.md), [roadmap](docs/ko/roadmap.md), [design](docs/ko/design.md), [operations](docs/ko/operations.md).

## License

[MIT](LICENSE)
