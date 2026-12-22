//! Reads the conversation a CLI already saved on this computer, so its answers can be shown as
//! a formatted page. Read-only, and only when the user opens that page. Nothing is stored.
//!
//! The file formats are not documented by the CLIs, so anything unexpected is skipped.

use serde::Serialize;
use serde_json::Value;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// Only the end of a long conversation is read.
const MAX_TAIL_BYTES: u64 = 6 * 1024 * 1024;
const MAX_TURNS: usize = 20;
const MAX_CANDIDATES: usize = 12;
/// Codex keeps every folder's conversations together, so more files have to be looked at.
const MAX_CODEX_FILES: usize = 300;
const MATCH_WORDS: usize = 40;
/// Share of those words that has to be on screen. Links and tables are drawn differently.
const ON_SCREEN: f32 = 0.6;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct ReplyTurn {
    pub prompt: String,
    /// What the agent wrote after its last tool call: the answer without the running commentary.
    pub reply: String,
    pub at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Replies {
    /// Which conversation this is, to be passed back on the next read.
    pub id: String,
    pub turns: Vec<ReplyTurn>,
}

enum Entry {
    Prompt(String, Option<String>),
    Text(String),
    Tool,
}

fn str_at<'a>(v: &'a Value, pointer: &str) -> &'a str {
    v.pointer(pointer).and_then(Value::as_str).unwrap_or("")
}

/// Text the CLI adds to a message on its own starts with a tag such as `<system-reminder>`.
fn typed_text(text: &str) -> Option<&str> {
    let text = text.trim();
    (!text.is_empty() && !text.starts_with('<')).then_some(text)
}

fn claude_entries(line: &Value) -> Vec<Entry> {
    let flag = |key: &str| line.get(key).and_then(Value::as_bool).unwrap_or(false);
    if flag("isSidechain") || flag("isMeta") || flag("isCompactSummary") {
        return Vec::new();
    }
    let content = &line["message"]["content"];
    match str_at(line, "/type") {
        "user" => {
            let texts: Vec<&str> = match content {
                Value::String(s) => typed_text(s).into_iter().collect(),
                Value::Array(blocks) => blocks
                    .iter()
                    .filter(|b| b["type"] == "text")
                    .filter_map(|b| typed_text(str_at(b, "/text")))
                    .collect(),
                _ => Vec::new(),
            };
            if texts.is_empty() || texts[0].starts_with("[Request interrupted") {
                return Vec::new();
            }
            let at = line["timestamp"].as_str().map(str::to_string);
            vec![Entry::Prompt(texts.join("\n\n"), at)]
        }
        "assistant" => content
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|b| match str_at(b, "/type") {
                "text" => Some(Entry::Text(str_at(b, "/text").to_string())),
                "tool_use" => Some(Entry::Tool),
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    }
}

fn codex_entries(line: &Value) -> Vec<Entry> {
    let payload = &line["payload"];
    if str_at(line, "/type") != "response_item" {
        return Vec::new();
    }
    let texts = |kind: &str| -> Vec<&str> {
        payload["content"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|b| b["type"] == kind)
            .map(|b| str_at(b, "/text"))
            .collect()
    };
    match (str_at(payload, "/type"), str_at(payload, "/role")) {
        ("message", "user") => {
            let typed: Vec<&str> = texts("input_text")
                .into_iter()
                .filter_map(typed_text)
                .filter(|t| !t.starts_with("# AGENTS.md instructions"))
                .collect();
            if typed.is_empty() {
                return Vec::new();
            }
            let at = line["timestamp"].as_str().map(str::to_string);
            vec![Entry::Prompt(typed.join("\n\n"), at)]
        }
        ("message", "assistant") => {
            texts("output_text").into_iter().map(|t| Entry::Text(t.to_string())).collect()
        }
        (kind, _) if kind.ends_with("_call") => vec![Entry::Tool],
        _ => Vec::new(),
    }
}

fn copilot_entries(line: &Value) -> Vec<Entry> {
    let data = &line["data"];
    // Subagents write to the same file.
    if data["parentToolCallId"].is_string() || line["agentId"].is_string() {
        return Vec::new();
    }
    match str_at(line, "/type") {
        "user.message" => typed_text(str_at(data, "/content"))
            .map(|t| Entry::Prompt(t.to_string(), line["timestamp"].as_str().map(str::to_string)))
            .into_iter()
            .collect(),
        "assistant.message" => {
            let mut entries = Vec::new();
            let text = str_at(data, "/content");
            if !text.trim().is_empty() {
                entries.push(Entry::Text(text.to_string()));
            }
            if data["toolRequests"].as_array().is_some_and(|t| !t.is_empty()) {
                entries.push(Entry::Tool);
            }
            entries
        }
        _ => Vec::new(),
    }
}

fn read_turns(path: &Path, parse: fn(&Value) -> Vec<Entry>) -> Vec<ReplyTurn> {
    let mut turns: Vec<ReplyTurn> = Vec::new();
    let mut tool_since_text = false;
    let Ok(mut file) = File::open(path) else { return turns };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let cut = len > MAX_TAIL_BYTES;
    if cut && file.seek(SeekFrom::Start(len - MAX_TAIL_BYTES)).is_err() {
        return turns;
    }
    let mut bytes = Vec::new();
    if file.take(MAX_TAIL_BYTES).read_to_end(&mut bytes).is_err() {
        return turns;
    }
    // The first line is incomplete after a cut, and the last one while it is being written.
    for line in bytes.split(|&b| b == b'\n').skip(usize::from(cut)) {
        let Ok(value) = serde_json::from_slice::<Value>(line) else { continue };
        for entry in parse(&value) {
            match entry {
                Entry::Prompt(prompt, at) => {
                    tool_since_text = false;
                    turns.push(ReplyTurn { prompt, reply: String::new(), at });
                }
                Entry::Tool => tool_since_text = true,
                Entry::Text(text) => {
                    let Some(turn) = turns.last_mut() else { continue };
                    if std::mem::take(&mut tool_since_text) {
                        turn.reply.clear();
                    }
                    if !turn.reply.is_empty() {
                        turn.reply.push_str("\n\n");
                    }
                    turn.reply.push_str(text.trim());
                }
            }
        }
    }
    turns.drain(..turns.len().saturating_sub(MAX_TURNS));
    turns
}

fn letters(text: &str) -> String {
    text.chars().filter(|c| c.is_alphanumeric()).collect()
}

/// How much of the end of a conversation is visible in the terminal, from 0 to 1. Only letters
/// are compared: the CLI wraps lines and draws Markdown in its own way.
fn on_screen(turns: &[ReplyTurn], screen: &str) -> f32 {
    let Some(last) = turns.last() else { return 0.0 };
    let words: Vec<String> = last
        .prompt
        .split_whitespace()
        .chain(last.reply.split_whitespace())
        .map(letters)
        .filter(|w| !w.is_empty())
        .collect();
    let tail = &words[words.len().saturating_sub(MATCH_WORDS)..];
    if tail.is_empty() {
        return 0.0;
    }
    tail.iter().filter(|w| screen.contains(w.as_str())).count() as f32 / tail.len() as f32
}

fn newest_first(mut files: Vec<PathBuf>) -> Vec<PathBuf> {
    files.sort_by_cached_key(|p| {
        std::cmp::Reverse(p.metadata().and_then(|m| m.modified()).unwrap_or(SystemTime::UNIX_EPOCH))
    });
    files
}

fn jsonl_in(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "jsonl"))
        .collect()
}

/// Claude Code keeps one folder per project, named after its path.
fn claude_files(root: &Path, cwd: &Path) -> Vec<PathBuf> {
    let name: String = cwd
        .to_string_lossy()
        .encode_utf16()
        .map(|u| match u8::try_from(u) {
            Ok(b) if b.is_ascii_alphanumeric() => b as char,
            _ => '-',
        })
        .collect();
    let mut files = jsonl_in(&root.join("projects").join(&name));
    files = newest_first(files);
    files.truncate(MAX_CANDIDATES);
    files
}

fn codex_files(root: &Path, cwd: &Path) -> Vec<PathBuf> {
    // sessions/2026/12/22/rollout-….jsonl
    let mut dirs = vec![root.join("sessions")];
    let mut files = Vec::new();
    while let Some(dir) = dirs.pop() {
        files.extend(jsonl_in(&dir));
        dirs.extend(
            fs::read_dir(&dir)
                .into_iter()
                .flatten()
                .flatten()
                .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
                .map(|e| e.path()),
        );
    }
    newest_first(files)
        .into_iter()
        .take(MAX_CODEX_FILES)
        .filter(|path| {
            first_line(path).is_some_and(|v| Path::new(str_at(&v, "/payload/cwd")) == cwd)
        })
        .take(MAX_CANDIDATES)
        .collect()
}

/// Copilot CLI keeps one folder per conversation, with the working folder in the first line.
fn copilot_files(root: &Path, cwd: &Path) -> Vec<PathBuf> {
    let files = fs::read_dir(root.join("session-state"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path().join("events.jsonl"))
        .filter(|p| p.is_file())
        .collect();
    newest_first(files)
        .into_iter()
        .take(MAX_CODEX_FILES)
        .filter(|path| {
            first_line(path).is_some_and(|v| Path::new(str_at(&v, "/data/context/cwd")) == cwd)
        })
        .take(MAX_CANDIDATES)
        .collect()
}

fn first_line(path: &Path) -> Option<Value> {
    let mut first = String::new();
    let file = File::open(path).ok()?;
    BufReader::new(file.take(1024 * 1024)).read_line(&mut first).ok()?;
    serde_json::from_str(&first).ok()
}

/// The CLI's own name for a conversation file.
fn conversation_id(path: &Path) -> Option<String> {
    let named = if path.file_name()? == "events.jsonl" { path.parent()? } else { path };
    Some(named.file_stem()?.to_string_lossy().into_owned())
}

/// The conversation shown in this terminal. Several can share a folder, so the one whose end is
/// on screen is used; `known` is what was found before, for when that text has scrolled away.
/// `quick` only reads that one again.
fn pick(
    files: Vec<PathBuf>,
    parse: fn(&Value) -> Vec<Entry>,
    screen: &str,
    known: Option<&str>,
    quick: bool,
) -> Option<Replies> {
    let screen = letters(screen);
    let load = |path: &Path| {
        let id = conversation_id(path)?;
        Some(Replies { id, turns: read_turns(path, parse) })
    };
    let known = files
        .iter()
        .find(|p| known.is_some() && conversation_id(p).as_deref() == known)
        .cloned();
    let fallback = known.as_deref().and_then(load);
    if fallback.as_ref().is_some_and(|r| quick || on_screen(&r.turns, &screen) >= ON_SCREEN) {
        return fallback;
    }
    let mut best: Option<(f32, Replies)> = None;
    for path in files.into_iter().filter(|p| Some(p) != known.as_ref()) {
        let Some(replies) = load(&path) else { continue };
        let score = on_screen(&replies.turns, &screen);
        if score >= ON_SCREEN && best.as_ref().is_none_or(|(s, _)| score > *s) {
            best = Some((score, replies));
        }
    }
    best.map(|(_, r)| r).or(fallback)
}

fn cli_home(var: &str, default: &str) -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os(var).filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(dir));
    }
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?;
    Some(PathBuf::from(home).join(default))
}

/// Answers of the conversation in a terminal, or None when it can't be told which one it is.
pub fn find_replies(
    command: &str,
    cwd: &str,
    screen: &str,
    known: Option<&str>,
    quick: bool,
) -> Option<Replies> {
    // macOS folders such as /tmp are links, and the CLIs record the real path.
    let given = PathBuf::from(cwd);
    #[cfg(not(windows))]
    let given = fs::canonicalize(&given).unwrap_or(given);
    let home = |var, default| cli_home(var, default);
    let (files, parse): (_, fn(&Value) -> Vec<Entry>) = match command {
        "claude" => (claude_files(&home("CLAUDE_CONFIG_DIR", ".claude")?, &given), claude_entries),
        "codex" => (codex_files(&home("CODEX_HOME", ".codex")?, &given), codex_entries),
        "copilot" => (copilot_files(&home("COPILOT_HOME", ".copilot")?, &given), copilot_entries),
        _ => return None,
    };
    pick(files, parse, screen, known, quick)
}

#[tauri::command]
pub async fn read_replies(
    command: String,
    cwd: String,
    screen: String,
    known: Option<String>,
    quick: bool,
) -> Result<Option<Replies>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        find_replies(&command, &cwd, &screen, known.as_deref(), quick)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn write(path: &Path, lines: &[Value]) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let text: Vec<String> = lines.iter().map(Value::to_string).collect();
        fs::write(path, text.join("\n") + "\n{\"type\":\"assis").unwrap();
    }

    fn claude_user(content: Value) -> Value {
        json!({"type":"user","timestamp":"2026-12-22T00:00:00Z","message":{"role":"user","content":content}})
    }

    fn claude_says(blocks: Value) -> Value {
        json!({"type":"assistant","message":{"role":"assistant","content":blocks}})
    }

    #[test]
    fn finds_the_claude_conversation_on_screen() {
        let root = std::env::temp_dir().join(format!("reynr-replies-{}", uuid::Uuid::new_v4()));
        let cwd = Path::new("/work/앱_a.b");
        // Same folder name as Claude Code 2.1.355 made for a path like this.
        let dir = root.join("projects/-work---a-b");
        write(
            &dir.join("one.jsonl"),
            &[
                claude_user(json!("쿠폰 순서를 고쳐줘")),
                claude_says(json!([{"type":"text","text":"먼저 확인하겠습니다."}])),
                claude_says(json!([{"type":"tool_use","name":"Bash"}])),
                claude_user(json!([{"type":"tool_result","content":"ok"}])),
                claude_user(json!([{"type":"text","text":"<system-reminder>x</system-reminder>"}])),
                json!({"type":"assistant","isSidechain":true,"message":{"content":[{"type":"text","text":"sub"}]}}),
                claude_says(json!([{"type":"text","text":"**결론:** `coupon.ts` 순서를 바꿨습니다."}])),
            ],
        );
        write(
            &dir.join("two.jsonl"),
            &[
                claude_user(json!("explain the build")),
                claude_says(json!([{"type":"text","text":"It runs vite."}])),
            ],
        );

        let find = |screen: &str, known| {
            pick(claude_files(&root, cwd), claude_entries, screen, known, false)
        };
        let found = find("> 쿠폰 순서를\n  고쳐줘\n● 결론: coupon.ts 순서를 바\n  꿨습니다.", None).unwrap();
        assert_eq!(found.id, "one");
        assert_eq!(found.turns.len(), 1);
        assert_eq!(found.turns[0].prompt, "쿠폰 순서를 고쳐줘");
        assert_eq!(found.turns[0].reply, "**결론:** `coupon.ts` 순서를 바꿨습니다.");
        assert_eq!(find("explain the build It runs vite", Some("one")).unwrap().id, "two");
        // Never guesses: another conversation of the same folder would be wrong.
        assert!(find("$ npm run dev", None).is_none());
        assert_eq!(find("$ npm run dev", Some("one")).unwrap().id, "one");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn reads_codex_conversations_of_the_folder_only() {
        let root = std::env::temp_dir().join(format!("reynr-replies-{}", uuid::Uuid::new_v4()));
        let message = |role: &str, kind: &str, text: &str| {
            json!({"type":"response_item","payload":{"type":"message","role":role,"content":[{"type":kind,"text":text}]}})
        };
        for (name, cwd) in [("a", "/work/app"), ("b", "/work/other")] {
            write(
                &root.join(format!("sessions/2026/12/22/rollout-{name}.jsonl")),
                &[
                    json!({"type":"session_meta","payload":{"cwd":cwd}}),
                    message("developer", "input_text", "rules"),
                    message("user", "input_text", "<environment_context>x</environment_context>"),
                    message("user", "input_text", "테스트 추가해줘"),
                    message("assistant", "output_text", "파일을 봅니다."),
                    json!({"type":"response_item","payload":{"type":"function_call","name":"shell"}}),
                    message("assistant", "output_text", "테스트를 추가했습니다."),
                ],
            );
        }
        let files = codex_files(&root, Path::new("/work/app"));
        assert_eq!(files.len(), 1);
        let found = pick(files, codex_entries, "테스트 추가해줘 테스트를 추가했습니다.", None, false).unwrap();
        assert_eq!(found.id, "rollout-a");
        assert_eq!(found.turns.len(), 1);
        assert_eq!(found.turns[0].reply, "테스트를 추가했습니다.");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn reads_copilot_conversations_of_the_folder_only() {
        let root = std::env::temp_dir().join(format!("reynr-replies-{}", uuid::Uuid::new_v4()));
        for (name, cwd) in [("a1", "/work/app"), ("b2", "/work/other")] {
            write(
                &root.join(format!("session-state/{name}/events.jsonl")),
                &[
                    json!({"type":"session.start","data":{"context":{"cwd":cwd}}}),
                    json!({"type":"user.message","timestamp":"t","data":{"content":"파일을 만들어줘"}}),
                    json!({"type":"assistant.message","data":{"content":"만들겠습니다.","toolRequests":[{"name":"bash"}]}}),
                    json!({"type":"assistant.message","data":{"content":"파일을 만들었습니다.","toolRequests":[]}}),
                ],
            );
        }
        let files = copilot_files(&root, Path::new("/work/app"));
        assert_eq!(files.len(), 1);
        let screen = "파일을 만들어줘 파일을 만들었습니다.";
        let found = pick(files, copilot_entries, screen, None, false).unwrap();
        assert_eq!(found.id, "a1");
        assert_eq!(found.turns.len(), 1);
        assert_eq!(found.turns[0].reply, "파일을 만들었습니다.");
        let _ = fs::remove_dir_all(&root);
    }
}
