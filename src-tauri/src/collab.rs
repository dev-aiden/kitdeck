//! Lets the agents of one project ask each other for work and read each other's answers.
//!
//! The daemon types a message into the other agent's own terminal, the same way the user would,
//! so permission prompts and sandboxes of every CLI keep working. Off until the user turns it on
//! for a project. Plain shells can never be written to.

use crate::daemon::{spawn_in_daemon, DaemonRequest, DaemonResponse, DaemonState, SessionMeta};
use crate::osc::{strip_ansi, AgentStatus, StatusSource};
use crate::replies::find_replies;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::io::{BufRead, Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const AGENT_CLIS: [&str; 3] = ["claude", "codex", "copilot"];
const MAX_MESSAGE_CHARS: usize = 8_000;
const MAX_REPLY_CHARS: usize = 6_000;
/// Requests agents may make before the user types something in that project again.
const MAX_AGENT_REQUESTS: u32 = 20;
const MAX_PROJECT_TASKS: usize = 8;
/// A CLI that just started may still be drawing its first screen.
const FIRST_SCREEN: Duration = Duration::from_secs(4);
/// The CLIs treat text and Enter that arrive together as one paste.
const ENTER_DELAY: Duration = Duration::from_millis(300);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "snake_case")]
pub enum CollabAction {
    List,
    /// The last answers of another task.
    Read { task: String, count: usize },
    Send { task: String, text: String },
    /// Start a new agent in the same folder.
    Start { cli: String, text: String },
}

struct Mail {
    /// Session that gets the answer once this is done.
    reply_to: Option<String>,
    text: String,
}

/// What is needed to know when an agent's input box is free.
pub struct Mailbox {
    inbox: VecDeque<Mail>,
    /// Characters the user typed and has not sent yet.
    draft: usize,
    had_turn: bool,
    /// Typed in, but the agent has not started on it yet.
    delivering: Option<Instant>,
    waiting_for_start: Vec<String>,
    waiting_for_end: Vec<String>,
    started: Instant,
}

impl Mailbox {
    pub fn new(reply_to: Option<String>) -> Self {
        Self {
            inbox: VecDeque::new(),
            draft: 0,
            had_turn: false,
            delivering: None,
            waiting_for_start: reply_to.into_iter().collect(),
            waiting_for_end: Vec::new(),
            started: Instant::now(),
        }
    }

    /// For an agent that starts with a request typed in once it is ready.
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    pub fn with_request(text: String, reply_to: Option<String>) -> Self {
        let mut mailbox = Self::new(None);
        mailbox.inbox.push_back(Mail { reply_to, text });
        mailbox
    }

    /// Follow what the user types. Returns true when they sent something.
    pub fn typed(&mut self, data: &str) -> bool {
        let text = match data.strip_prefix("\x1b[200~") {
            Some(pasted) => pasted,
            // Arrow keys, mouse and focus reports.
            None if data.starts_with('\x1b') => return false,
            None => data,
        };
        let mut sent = false;
        for c in text.chars() {
            match c {
                '\r' => {
                    self.draft = 0;
                    sent = true;
                }
                '\x03' | '\x15' => self.draft = 0,
                '\x7f' | '\x08' => self.draft = self.draft.saturating_sub(1),
                c if !c.is_control() => self.draft += 1,
                _ => {}
            }
        }
        sent
    }

    pub fn turn_began(&mut self) {
        self.had_turn = true;
        self.delivering = None;
        self.waiting_for_end.append(&mut self.waiting_for_start);
    }

    /// Sessions waiting for the answer of the turn that just ended.
    pub fn turn_ended(&mut self) -> Vec<String> {
        std::mem::take(&mut self.waiting_for_end)
    }

    /// Whether typing now would land in an empty input box. Never while the CLI asks something:
    /// Enter would answer the question.
    fn ready(&self, status: Option<(&AgentStatus, &StatusSource)>, screen: impl Fn() -> String) -> bool {
        if self.inbox.is_empty() || self.draft > 0 {
            return false;
        }
        if self.delivering.is_some_and(|t| t.elapsed() < Duration::from_secs(10)) {
            return false;
        }
        match status {
            Some((AgentStatus::Done | AgentStatus::Idle, StatusSource::Osc)) => {
                // Asking whether to trust the folder also counts as idle for the CLIs.
                self.had_turn
                    || (self.started.elapsed() > FIRST_SCREEN
                        && !strip_ansi(&screen()).to_lowercase().contains("trust"))
            }
            _ => false,
        }
    }
}

fn is_agent(meta: &SessionMeta) -> bool {
    meta.command.as_deref().is_some_and(|c| AGENT_CLIS.contains(&c))
}

fn short_id(session_id: &str) -> String {
    let id: Vec<char> = session_id.chars().filter(char::is_ascii_alphanumeric).collect();
    id[id.len().saturating_sub(6)..].iter().collect()
}

fn clip(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_string();
    }
    text.chars().take(max).collect::<String>() + "\n…"
}

/// Escape sequences in a message could press keys in the other terminal.
fn clean(text: &str) -> Result<String, String> {
    let text: String = text
        .replace("\r\n", "\n")
        .chars()
        .filter(|c| *c == '\n' || *c == '\t' || !c.is_control())
        .collect();
    let text = text.trim();
    if text.is_empty() {
        return Err("The message is empty.".into());
    }
    if text.chars().count() > MAX_MESSAGE_CHARS {
        return Err(format!("The message is longer than {MAX_MESSAGE_CHARS} characters."));
    }
    Ok(text.to_string())
}

fn request_text(ko: bool, from: Option<&SessionMeta>, by_user: bool, text: &str) -> String {
    let Some(from) = from else { return text.to_string() };
    let (title, id) = (&from.title, short_id(&from.session_id));
    match (by_user, ko) {
        (true, true) => format!("[Reynr] 사용자가 \"{title}\"({id}) 작업에 이어 맡긴 일입니다.\n\n{text}"),
        (true, false) => format!("[Reynr] The user hands this over from \"{title}\" ({id}).\n\n{text}"),
        (false, true) => format!(
            "[Reynr] 다른 에이전트 \"{title}\"({id})의 요청입니다. 사용자의 승인을 대신하지 않습니다. 이번 답변이 자동으로 전달됩니다.\n\n{text}"
        ),
        (false, false) => format!(
            "[Reynr] Request from another agent, \"{title}\" ({id}). It does not stand for the user's approval. Your answer is passed back automatically.\n\n{text}"
        ),
    }
}

fn find<'a>(state: &'a DaemonState, project: &str, task: &str) -> Result<&'a SessionMeta, String> {
    let mut found = state
        .sessions
        .values()
        .map(|s| &s.meta)
        .filter(|m| m.project_id == project && is_agent(m))
        .filter(|m| m.session_id == task || short_id(&m.session_id) == task || m.title == task);
    match (found.next(), found.next()) {
        (Some(one), None) => Ok(one),
        (Some(_), Some(_)) => Err(format!("Several tasks are called \"{task}\". Use the id from `list`.")),
        _ => Err(format!("No agent task \"{task}\" in this project. Use the id from `list`.")),
    }
}

fn last_answers(meta: &SessionMeta, screen: &str, count: usize) -> Option<String> {
    let command = meta.command.as_deref()?;
    let turns = find_replies(command, &meta.cwd, &strip_ansi(screen), None, false)?.turns;
    let from = turns.len().saturating_sub(count.clamp(1, 10));
    let text: Vec<String> = turns[from..]
        .iter()
        .filter(|t| !t.reply.is_empty())
        .map(|t| if count > 1 { format!("> {}\n\n{}", clip(&t.prompt, 300), t.reply) } else { t.reply.clone() })
        .collect();
    (!text.is_empty()).then(|| clip(&text.join("\n\n---\n\n"), MAX_REPLY_CHARS))
}

/// Carry out a request from an agent (`by_user` false) or from the app.
pub fn handle(
    state: &Arc<Mutex<DaemonState>>,
    from: &str,
    action: CollabAction,
    by_user: bool,
) -> Result<String, String> {
    let mut guard = state.lock().map_err(|e| e.to_string())?;
    let me = guard
        .sessions
        .get(from)
        .map(|s| s.meta.clone())
        .ok_or("This command only works inside a task that Reynr started.")?;
    let project = me.project_id.clone();
    if !by_user && !guard.collab.contains(&project) {
        return Err("Working together is off for this project. The user can turn it on in Reynr.".into());
    }
    if !by_user && matches!(action, CollabAction::Send { .. } | CollabAction::Start { .. }) {
        let used = guard.agent_requests.entry(project.clone()).or_default();
        if *used >= MAX_AGENT_REQUESTS {
            return Err("Too many requests without the user. Stop here and tell the user what is left.".into());
        }
        *used += 1;
    }
    let ko = guard.korean;

    match action {
        CollabAction::List => {
            let mut lines: Vec<String> = guard
                .sessions
                .values()
                .map(|s| &s.meta)
                .filter(|m| m.project_id == project && is_agent(m))
                .map(|m| {
                    let status = match m.status.as_ref().map(|s| &s.status) {
                        Some(AgentStatus::Working) => "working",
                        Some(AgentStatus::Blocked) => "waiting for the user",
                        Some(AgentStatus::Done) => "done",
                        _ => "idle",
                    };
                    let place = m.worktree_branch.as_deref().unwrap_or("project folder");
                    let you = if m.session_id == from { "  (you)" } else { "" };
                    format!("{}  {}  [{status}]  {place}{you}", short_id(&m.session_id), m.title)
                })
                .collect();
            lines.sort();
            Ok(lines.join("\n"))
        }
        CollabAction::Read { task, count } => {
            let meta = find(&guard, &project, &task)?.clone();
            let screen = guard.sessions[&meta.session_id].replay.snapshot();
            drop(guard);
            last_answers(&meta, &screen, count)
                .ok_or_else(|| "No finished answer found for that task yet.".to_string())
        }
        CollabAction::Send { task, text } => {
            let text = clean(&text)?;
            let to = find(&guard, &project, &task)?.clone();
            if to.session_id == from {
                return Err("That is this task itself.".into());
            }
            let mail = Mail {
                reply_to: Some(from.to_string()),
                text: request_text(ko, Some(&me), by_user, &text),
            };
            if let Some(sess) = guard.sessions.get_mut(&to.session_id) {
                sess.mail.inbox.push_back(mail);
            }
            Ok(format!(
                "Queued for \"{}\". It is typed in as soon as that agent is free, and the answer comes back here as a new message. Don't wait or poll; finish your turn.",
                to.title
            ))
        }
        CollabAction::Start { cli, text } => {
            let text = clean(&text)?;
            if !AGENT_CLIS.contains(&cli.as_str()) {
                return Err(format!("Unknown CLI \"{cli}\". Use one of: {}.", AGENT_CLIS.join(", ")));
            }
            let running = guard.sessions.values().filter(|s| s.meta.project_id == project).count();
            if running >= MAX_PROJECT_TASKS {
                return Err(format!("This project already has {running} tasks. Close some first."));
            }
            drop(guard);
            let name = match cli.as_str() {
                "claude" => "Claude Code",
                "codex" => "Codex CLI",
                _ => "Copilot CLI",
            };
            let meta = SessionMeta {
                session_id: format!("s-{}", uuid::Uuid::new_v4().simple()),
                title: format!("{name} ({})", if ko { "맡긴 일" } else { "handed over" }),
                command: Some(cli),
                detected_url: None,
                status: None,
                ..me.clone()
            };
            let prompt = request_text(ko, Some(&me), by_user, &text);
            spawn_in_daemon(Arc::clone(state), meta.clone(), &[], Some((prompt, from.to_string())), 120, 32)?;
            if let Ok(mut guard) = state.lock() {
                guard.broadcast(DaemonResponse::Spawned { meta: meta.clone() });
            }
            Ok(format!(
                "Started \"{}\" ({}). The answer comes back here as a new message. Don't wait or poll; finish your turn.",
                meta.title,
                short_id(&meta.session_id)
            ))
        }
    }
}

/// Pass the answer of a finished turn to the sessions that asked for it.
pub fn report_back(state: Arc<Mutex<DaemonState>>, done: String, waiting: Vec<String>) {
    std::thread::spawn(move || {
        // The CLI writes its answer to disk around the time it reports being done.
        std::thread::sleep(Duration::from_millis(1200));
        let Some((meta, screen)) = state.lock().ok().and_then(|g| {
            g.sessions.get(&done).map(|s| (s.meta.clone(), s.replay.snapshot()))
        }) else {
            return;
        };
        let answer = last_answers(&meta, &screen, 1);
        let Ok(mut guard) = state.lock() else { return };
        let (title, id) = (&meta.title, short_id(&meta.session_id));
        let text = match (answer, guard.korean) {
            (Some(a), true) => format!("[Reynr] \"{title}\"({id})의 답변입니다.\n\n{a}"),
            (Some(a), false) => format!("[Reynr] Answer from \"{title}\" ({id}).\n\n{a}"),
            (None, true) => format!("[Reynr] \"{title}\"({id}) 작업이 끝났습니다. 답변은 읽지 못했습니다."),
            (None, false) => format!("[Reynr] \"{title}\" ({id}) finished. Its answer could not be read."),
        };
        let text = clean(&text).unwrap_or(text);
        for id in waiting {
            if let Some(sess) = guard.sessions.get_mut(&id) {
                sess.mail.inbox.push_back(Mail { reply_to: None, text: text.clone() });
            }
        }
    });
}

/// Type waiting messages into every agent that is free. Called a few times a second.
pub fn deliver(state: &Arc<Mutex<DaemonState>>) {
    let Ok(mut guard) = state.lock() else { return };
    for (id, sess) in guard.sessions.iter_mut() {
        let status = sess.meta.status.as_ref().map(|s| (&s.status, &s.source));
        if !sess.mail.ready(status, || sess.replay.snapshot()) {
            continue;
        }
        let mails: Vec<Mail> = sess.mail.inbox.drain(..).collect();
        let text = mails.iter().map(|m| m.text.as_str()).collect::<Vec<_>>().join("\n\n");
        let _ = sess.writer.write_all(format!("\x1b[200~{text}\x1b[201~").as_bytes());
        let _ = sess.writer.flush();
        sess.mail.delivering = Some(Instant::now());
        sess.mail.waiting_for_start.extend(mails.into_iter().filter_map(|m| m.reply_to));
        let (state, id) = (Arc::clone(state), id.clone());
        std::thread::spawn(move || {
            std::thread::sleep(ENTER_DELAY);
            if let Ok(mut guard) = state.lock() {
                if let Some(sess) = guard.sessions.get_mut(&id) {
                    // The CLI may have asked something in the meantime.
                    if !matches!(sess.meta.status.as_ref().map(|s| &s.status), Some(AgentStatus::Blocked)) {
                        let _ = sess.writer.write_all(b"\r");
                        let _ = sess.writer.flush();
                    }
                }
            }
        });
    }
}

// --- The command agents run: `~/.reynr/bin/reynr task …` ---

const USAGE: &str = "Work with the other agents of this project in Reynr.

  reynr task list                    Agents in this project and what they are doing
  reynr task read <id> [count]       Last answers of another agent
  reynr task send <id> <message>     Ask another agent; its answer comes back to you as a message
  reynr task start <cli> <message>   Start a new agent (claude, codex or copilot) with this request

Use - as the message to read it from standard input.";

fn parse(args: &[String]) -> Result<CollabAction, String> {
    let message = |rest: &[String]| -> Result<String, String> {
        let text = rest.join(" ");
        if text != "-" {
            return Ok(text);
        }
        let mut text = String::new();
        std::io::stdin().read_to_string(&mut text).map_err(|e| e.to_string())?;
        Ok(text)
    };
    match args {
        [cmd] if cmd == "list" => Ok(CollabAction::List),
        [cmd, task, rest @ ..] if cmd == "read" => Ok(CollabAction::Read {
            task: task.clone(),
            count: rest.first().and_then(|n| n.parse().ok()).unwrap_or(1),
        }),
        [cmd, task, rest @ ..] if cmd == "send" && !rest.is_empty() => {
            Ok(CollabAction::Send { task: task.clone(), text: message(rest)? })
        }
        [cmd, cli, rest @ ..] if cmd == "start" && !rest.is_empty() => {
            Ok(CollabAction::Start { cli: cli.clone(), text: message(rest)? })
        }
        _ => Err(USAGE.into()),
    }
}

fn ask_daemon(args: &[String]) -> Result<String, String> {
    let action = parse(args)?;
    let from = std::env::var("REYNR_TASK")
        .map_err(|_| "This command only works inside a task that Reynr started.".to_string())?;
    let (mut writer, mut reader) = crate::daemon::read_endpoint()
        .and_then(|ep| crate::daemon_client::try_connect(&ep))
        .ok_or("Could not reach Reynr. A sandbox may be blocking local connections.")?;
    let request = serde_json::to_string(&DaemonRequest::Collab { from, action, by_user: false })
        .map_err(|e| e.to_string())?;
    writer.write_all(format!("{request}\n").as_bytes()).map_err(|e| e.to_string())?;
    let mut line = String::new();
    loop {
        line.clear();
        if reader.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
            return Err("Reynr closed the connection.".into());
        }
        // Terminal output of every session arrives on the same connection.
        match serde_json::from_str(line.trim()) {
            Ok(DaemonResponse::Collab { text }) => return Ok(text),
            Ok(DaemonResponse::Error { error }) => return Err(error),
            _ => {}
        }
    }
}

pub fn run_task_command(args: &[String]) -> i32 {
    match ask_daemon(args) {
        Ok(text) => {
            println!("{text}");
            0
        }
        Err(e) => {
            eprintln!("{e}");
            1
        }
    }
}

/// Put `reynr` in `~/.reynr/bin`, so agents have one short command wherever the app is installed.
pub fn install_command(bin: PathBuf) -> std::io::Result<()> {
    let exe = std::env::current_exe()?;
    std::fs::create_dir_all(&bin)?;
    #[cfg(unix)]
    {
        let link = bin.join("reynr");
        if std::fs::read_link(&link).is_ok_and(|to| to == exe) {
            return Ok(());
        }
        let tmp = bin.join(format!("reynr-{}", std::process::id()));
        std::os::unix::fs::symlink(&exe, &tmp)?;
        std::fs::rename(tmp, link)
    }
    #[cfg(windows)]
    {
        std::fs::write(bin.join("reynr.cmd"), format!("@\"{}\" %*\r\n", exe.display()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_the_users_unsent_text() {
        let mut m = Mailbox::new(None);
        assert!(!m.typed("한글ab"));
        assert_eq!(m.draft, 4);
        m.typed("\x7f\x7f");
        m.typed("\x1b[A");
        assert_eq!(m.draft, 2);
        assert!(m.typed("\r"));
        assert_eq!(m.draft, 0);
        m.typed("\x1b[200~pasted\x1b[201~");
        assert!(m.draft > 0);
        m.typed("\x15");
        assert_eq!(m.draft, 0);
    }

    #[test]
    fn never_types_into_a_question_or_over_the_users_text() {
        let mut m = Mailbox::new(None);
        let osc = StatusSource::Osc;
        let blank = String::new;
        m.inbox.push_back(Mail { reply_to: None, text: "hi".into() });
        assert!(!m.ready(Some((&AgentStatus::Idle, &osc)), blank), "still starting");
        m.started = Instant::now() - Duration::from_secs(10);
        assert!(m.ready(Some((&AgentStatus::Idle, &osc)), blank));
        let asks = || "Do you \x1b[1mtrust\x1b[0m the files".to_string();
        assert!(!m.ready(Some((&AgentStatus::Idle, &osc)), asks));
        m.turn_began();
        assert!(m.ready(Some((&AgentStatus::Done, &osc)), asks));
        assert!(!m.ready(Some((&AgentStatus::Working, &osc)), blank));
        assert!(!m.ready(Some((&AgentStatus::Blocked, &osc)), blank));
        assert!(!m.ready(Some((&AgentStatus::Done, &StatusSource::Heuristic)), blank));
        m.typed("draft");
        assert!(!m.ready(Some((&AgentStatus::Done, &osc)), blank));
    }

    #[test]
    fn answers_go_back_only_after_the_requested_turn() {
        let mut m = Mailbox::new(Some("asker".into()));
        assert!(m.turn_ended().is_empty());
        m.turn_began();
        assert_eq!(m.turn_ended(), ["asker"]);
        assert!(m.turn_ended().is_empty());
    }

    #[test]
    fn messages_cannot_press_keys() {
        assert_eq!(clean(" a\x1b[201~\r\nb\r\x03 ").unwrap(), "a[201~\nb");
        assert!(clean("\x1b").is_err());
    }
}
