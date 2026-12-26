#[cfg(target_os = "windows")]
use crate::cli::resolve_command;
use crate::cli::resolved_path;
use crate::collab::{self, AgentRole, Ask, Board, BoardAction, CollabAction, HandedOver, Mailbox, Note, AGENT_CLIS};
use crate::launch;
use crate::history::{self, Program, RunningTurns, TurnEvent};
use crate::osc::{detect_heuristic_prompt, extract_local_url, AgentStatus, OscEvent, OscScanner, StatusSource, StatusUpdate,
    OSC_7501_REPLY,
};
use crate::pty::drain_valid_utf8;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use uuid::Uuid;

const MAX_REPLAY_BYTES: usize = 64 * 1024;

/// How long a session that ended on its own stays in the saved list. When the computer shuts
/// down, sessions end moments before the daemon does; the delay keeps them resumable.
const FORGET_ENDED_AFTER: std::time::Duration = std::time::Duration::from_secs(5);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaemonEndpoint {
    pub pid: u32,
    pub port: u16,
    pub token: String,
    #[serde(default)]
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionMeta {
    pub session_id: String,
    pub project_id: String,
    pub title: String,
    pub cwd: String,
    pub command: Option<String>,
    pub worktree_path: Option<String>,
    pub worktree_branch: Option<String>,
    pub detected_url: Option<String>,
    pub status: Option<StatusUpdate>,
    /// Options that chose its model, used again when the session is resumed.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub model_args: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum DaemonRequest {
    Auth {
        token: String,
    },
    Ping,
    ListSessions,
    Spawn {
        session_id: String,
        project_id: String,
        title: String,
        cwd: String,
        command: Option<String>,
        /// Extra arguments for this start only (e.g. `--continue`), never saved with the session.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        args: Vec<String>,
        /// The part of `args` that chose the model, saved with the session.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        model_args: Vec<String>,
        worktree_path: Option<String>,
        worktree_branch: Option<String>,
        cols: u16,
        rows: u16,
        /// Agents of this project may work together.
        #[serde(default)]
        collab: bool,
        /// Collect how much of the subscription is used.
        #[serde(default)]
        usage: bool,
    },
    /// Sessions that were cut off when the previous daemon stopped (reboot, crash).
    ListInterrupted,
    /// Remove these from the interrupted list and return the ones that were still there,
    /// so two windows never resume the same session.
    TakeInterrupted {
        session_ids: Vec<String>,
    },
    Attach {
        session_id: String,
    },
    Write {
        session_id: String,
        data: String,
    },
    Resize {
        session_id: String,
        cols: u16,
        rows: u16,
    },
    Kill {
        session_id: String,
    },
    /// Projects whose agents may ask each other for work, and the language of those messages.
    SetCollab {
        project_ids: Vec<String>,
        korean: bool,
        #[serde(default)]
        roles: Vec<AgentRole>,
    },
    /// Type text into the program running in a terminal and press Enter. Refused when only the
    /// shell is there, which would run the text as a command.
    Submit {
        session_id: String,
        data: String,
    },
    /// Type the user's text into an agent, only when its input box is free.
    Prompt {
        session_id: String,
        text: String,
        /// The text tells it how to work with the other agents.
        #[serde(default)]
        guide: bool,
        /// Send it even though the terminal holds unsent text, which goes first.
        #[serde(default)]
        after_draft: bool,
    },
    /// `from` is the session the request comes from; `by_user` when it was made in the app.
    Collab {
        from: String,
        action: CollabAction,
        #[serde(default)]
        by_user: bool,
    },
    /// Requests between the tasks of a project and its shared notes, after an optional change.
    Board {
        project_id: String,
        #[serde(default)]
        action: Option<BoardAction>,
    },
    Shutdown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum DaemonResponse {
    Ok {
        #[serde(skip_serializing_if = "Option::is_none")]
        message: Option<String>,
    },
    Error {
        error: String,
    },
    Sessions {
        sessions: Vec<SessionMeta>,
    },
    Replay {
        session_id: String,
        data: String,
        meta: SessionMeta,
    },
    Output {
        session_id: String,
        data: String,
    },
    Status {
        session_id: String,
        update: StatusUpdate,
    },
    /// Another program runs in the session now: an agent started by hand, or none (the shell).
    Program {
        session_id: String,
        command: Option<String>,
    },
    Url {
        session_id: String,
        url: String,
    },
    Exit {
        session_id: String,
        code: Option<u32>,
    },
    /// A session that an agent started, for windows to show.
    Spawned {
        meta: SessionMeta,
    },
    /// A new entry in the task history of this session's folder.
    HistorySaved {
        session_id: String,
    },
    Collab {
        text: String,
    },
    Board {
        requests: Vec<HandedOver>,
        notes: Vec<Note>,
        /// Sessions that were told how to work with the others.
        #[serde(default)]
        guided: Vec<String>,
    },
    BoardChanged {
        project_id: String,
    },
}

pub(crate) struct ReplayBuffer {
    chunks: VecDeque<String>,
    total_bytes: usize,
}

impl ReplayBuffer {
    fn new() -> Self {
        Self {
            chunks: VecDeque::new(),
            total_bytes: 0,
        }
    }

    fn push(&mut self, chunk: &str) {
        if chunk.is_empty() {
            return;
        }
        self.total_bytes += chunk.len();
        self.chunks.push_back(chunk.to_string());
        while self.total_bytes > MAX_REPLAY_BYTES {
            if let Some(front) = self.chunks.pop_front() {
                self.total_bytes = self.total_bytes.saturating_sub(front.len());
            } else {
                break;
            }
        }
    }

    pub(crate) fn snapshot(&self) -> String {
        let mut out = String::with_capacity(self.total_bytes);
        for c in &self.chunks {
            out.push_str(c);
        }
        out
    }
}

pub(crate) struct LiveSession {
    pub(crate) meta: SessionMeta,
    master: Box<dyn MasterPty + Send>,
    pub(crate) writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    /// The shell a CLI is started from, or the CLI itself on Windows.
    #[cfg_attr(target_os = "windows", allow(dead_code))]
    first_pid: Option<u32>,
    /// Not started for a command, so an agent in it comes and goes while the shell stays.
    #[cfg(target_os = "windows")]
    opened_as_shell: bool,
    /// `meta.command`, for the thread that records turns.
    program: Program,
    /// The process group in front that was looked at last, and how often.
    looked_at: (u32, u8),
    pub(crate) replay: ReplayBuffer,
    pub(crate) mail: Mailbox,
    /// Tells this session apart from a later one with the same id.
    run: Arc<()>,
    /// Dropping the sender closes the record that is still open.
    turns: Sender<TurnEvent>,
    recorder: std::thread::JoinHandle<()>,
}

#[cfg(target_os = "windows")]
const ASK_CURSOR: &str = "\x1b[6n";

impl LiveSession {
    /// Whether nothing but the shell would read what is typed now, because no program was started
    /// in it or the last one has ended.
    #[cfg(unix)]
    pub(crate) fn at_shell(&self) -> bool {
        let front = self.master.process_group_leader().and_then(|p| u32::try_from(p).ok());
        front.is_some() && front == self.first_pid
    }

    /// A CLI runs without a shell here, and its session ends with it.
    #[cfg(not(unix))]
    pub(crate) fn at_shell(&self) -> bool {
        self.meta.command.is_none() && !self.meta.status.as_ref().is_some_and(|s| s.source == StatusSource::Osc)
    }

    fn type_in(&mut self, data: &str) -> Result<(), String> {
        self.writer.write_all(typed_bytes(data).as_bytes()).map_err(|e| e.to_string())?;
        self.writer.flush().map_err(|e| e.to_string())
    }

    /// End its program. Never call this with the state locked: closing a Windows console waits
    /// until its last output has been read, and the reader needs the state for that.
    /// Returns the thread that is still writing the last task record.
    fn end(mut self) -> std::thread::JoinHandle<()> {
        let _ = self.killer.kill();
        self.recorder
    }
}

#[derive(Default)]
pub(crate) struct DaemonState {
    pub(crate) sessions: HashMap<String, LiveSession>,
    subscribers: HashMap<u64, Sender<DaemonResponse>>,
    next_sub_id: u64,
    interrupted: Vec<SessionMeta>,
    running_turns: RunningTurns,
    pub(crate) collab: HashSet<String>,
    pub(crate) korean: bool,
    pub(crate) roles: Vec<AgentRole>,
    pub(crate) board: Board,
    usage: bool,
    /// Requests made by agents since the user last typed, by project.
    pub(crate) agent_requests: HashMap<String, u32>,
    /// Where the session list is saved; `None` keeps it in memory only (tests).
    store: Option<PathBuf>,
}

impl DaemonState {
    pub(crate) fn broadcast(&mut self, msg: DaemonResponse) {
        self.subscribers.retain(|_, tx| tx.send(msg.clone()).is_ok());
    }

    /// Say that another program runs in a session now. The icon, chat and history follow it, and
    /// so does what is started again after a restart.
    fn set_program(&mut self, session_id: &str, command: Option<&str>) {
        let Some(sess) = self.sessions.get_mut(session_id) else { return };
        if sess.meta.command.as_deref() == command {
            return;
        }
        sess.meta.command = command.map(str::to_string);
        crate::usage::forget_shown(Some(session_id));
        // They chose the model of the program before.
        sess.meta.model_args.clear();
        if let Ok(mut program) = sess.program.lock() {
            *program = sess.meta.command.clone();
        }
        let command = sess.meta.command.clone();
        self.broadcast(DaemonResponse::Program { session_id: session_id.to_string(), command });
        self.save();
    }

    /// Which process an agent started by hand is, to find its conversation.
    #[cfg(unix)]
    fn note_running(&self, session_id: &str) {
        let Some(sess) = self.sessions.get(session_id).filter(|s| s.meta.command.as_deref() == Some("claude")) else { return };
        if let Some(pid) = sess.master.process_group_leader().and_then(|p| u32::try_from(p).ok()) {
            crate::usage::note_running(session_id, &[pid]);
        }
    }

    fn remove(&mut self, session_id: &str) -> Option<LiveSession> {
        let mut gone = self.sessions.remove(session_id)?;
        collab::closed(self, &mut gone);
        Some(gone)
    }

    /// Take a session out if it is still the same run.
    fn remove_run(&mut self, session_id: &str, run: &Arc<()>) -> Option<LiveSession> {
        let same = self.sessions.get(session_id).is_some_and(|s| Arc::ptr_eq(&s.run, run));
        if same { self.remove(session_id) } else { None }
    }

    fn save(&self) {
        let Some(path) = &self.store else { return };
        let mut list = self.interrupted.clone();
        list.extend(self.sessions.values().map(|s| SessionMeta {
            detected_url: None,
            status: None,
            ..s.meta.clone()
        }));
        list.sort_by(|a, b| a.session_id.cmp(&b.session_id));
        if let Err(e) = write_private(path, &serde_json::to_string(&list).unwrap_or_default()) {
            eprintln!("reynr-daemon failed to save sessions: {e}");
        }
    }

    fn take_interrupted(&mut self, ids: &[String]) -> Vec<SessionMeta> {
        let (taken, kept) = std::mem::take(&mut self.interrupted)
            .into_iter()
            .partition(|m| ids.contains(&m.session_id));
        self.interrupted = kept;
        self.save();
        taken
    }
}

/// Sessions left by the previous daemon whose folder still exists.
fn load_interrupted(path: &Path) -> Vec<SessionMeta> {
    let list: Vec<SessionMeta> = fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    list.into_iter()
        .filter(|m| Path::new(&m.cwd).is_dir())
        .collect()
}

/// Replace a file readable only by this user, never leaving a half-written one.
pub(crate) fn write_private(path: &Path, body: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, "")?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600))?;
    }
    fs::write(&tmp, body)?;
    fs::rename(&tmp, path)
}

fn endpoint_file_in(dir_name: &str) -> PathBuf {
    #[cfg(target_os = "windows")]
    let base = std::env::var("USERPROFILE").ok();
    #[cfg(not(target_os = "windows"))]
    let base = std::env::var("HOME").ok();

    let home = base
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir());
    home.join(dir_name).join("daemon.json")
}

pub fn endpoint_file_path() -> PathBuf {
    endpoint_file_in(".reynr")
}

pub fn read_endpoint() -> Option<DaemonEndpoint> {
    let raw = fs::read_to_string(endpoint_file_path()).ok()?;
    serde_json::from_str(&raw).ok()
}

/// Endpoint of a daemon started by Kitdeck, this app's former name. It may still hold running agents.
pub fn read_legacy_endpoint() -> Option<DaemonEndpoint> {
    let raw = fs::read_to_string(endpoint_file_in(".kitdeck")).ok()?;
    serde_json::from_str(&raw).ok()
}

fn write_endpoint(ep: &DaemonEndpoint) -> Result<(), String> {
    let path = endpoint_file_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create ~/.reynr: {e}"))?;
    }
    let body = serde_json::to_string_pretty(ep).map_err(|e| e.to_string())?;
    fs::write(&path, body).map_err(|e| format!("Failed to write daemon.json: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }

    Ok(())
}

fn send_json_line(stream: &mut TcpStream, msg: &DaemonResponse) -> std::io::Result<()> {
    let line = serde_json::to_string(msg).unwrap_or_default();
    stream.write_all(line.as_bytes())?;
    stream.write_all(b"\n")?;
    stream.flush()
}

/// Program and options of a command line. Double quotes keep spaces together.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn split_command(command: &str) -> Vec<String> {
    if std::path::Path::new(command).is_file() {
        return vec![command.to_string()];
    }
    let mut words = Vec::new();
    let (mut word, mut quoted, mut started) = (String::new(), false, false);
    for c in command.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                started = true;
            }
            c if c.is_whitespace() && !quoted => {
                if std::mem::take(&mut started) {
                    words.push(std::mem::take(&mut word));
                }
            }
            c => {
                word.push(c);
                started = true;
            }
        }
    }
    if started {
        words.push(word);
    }
    words
}

/// Returns `(CommandBuilder, Option<String>)` where the optional string is an
/// initial command line to send into the interactive login shell once it starts.
fn build_session_command(command: Option<&str>, args: &[String]) -> (CommandBuilder, Option<String>) {
    let trimmed = command.map(str::trim).filter(|s| !s.is_empty());

    #[cfg(target_os = "windows")]
    {
        // There is no shell in between here, so a command with options is taken apart.
        let words = trimmed.map(split_command).unwrap_or_default();
        let program = words.first().map(|p| resolve_command(p)).unwrap_or_else(|| {
            std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
        });
        let mut cmd = CommandBuilder::new(program);
        cmd.args(words.iter().skip(1));
        cmd.args(args);
        (cmd, None)
    }

    #[cfg(not(target_os = "windows"))]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
        match trimmed {
            None => {
                let mut cmd = CommandBuilder::new(&shell);
                cmd.arg("-l");
                (cmd, None)
            }
            Some("/bin/sh") => (CommandBuilder::new("/bin/sh"), None),
            Some(raw) => {
                // Start the exact same interactive login shell as a normal terminal so
                // ~/.zprofile, ~/.zshrc, precmd/direnv hooks, aliases, and company token
                // loaders initialize identically to iTerm2, then send the CLI command.
                let mut cmd = CommandBuilder::new(&shell);
                cmd.arg("-l");
                let line = std::iter::once(raw).chain(args.iter().map(String::as_str));
                (cmd, Some(line.collect::<Vec<_>>().join(" ") + "\r"))
            }
        }
    }
}

/// One word for the shell line that starts a CLI, e.g. a model name like `opus[1m]`.
#[cfg(not(target_os = "windows"))]
fn shell_word(word: &str) -> String {
    let plain = |c: char| c.is_ascii_alphanumeric() || "-_=.,:/@+".contains(c);
    if !word.is_empty() && word.chars().all(plain) {
        word.to_string()
    } else {
        format!("'{}'", word.replace('\'', r"'\''"))
    }
}

/// An agent reported itself in a session that was opened as a plain shell.
fn started_by_hand(state: &mut DaemonState, session_id: &str, app: &str) {
    let plain = state.sessions.get(session_id).is_some_and(|s| s.meta.command.is_none());
    let Some(agent) = AGENT_CLIS.into_iter().find(|c| *c == app.strip_suffix("-code").unwrap_or(app)) else { return };
    #[cfg(unix)]
    let plain = plain && state.sessions.get(session_id).is_some_and(|s| !s.at_shell());
    if plain {
        state.set_program(session_id, Some(agent));
        #[cfg(unix)]
        state.note_running(session_id);
    }
}

/// The agent a command line starts, also through an interpreter such as `node /path/copilot`.
#[cfg_attr(windows, allow(dead_code))]
fn agent_in(command_line: &str) -> Option<&'static str> {
    let name = |word: &str| {
        let file = word.rsplit(['/', '\\']).next().unwrap_or(word).trim_start_matches('-').to_lowercase();
        [".exe", ".cmd", ".js", ".mjs"].iter().find_map(|end| file.strip_suffix(end)).unwrap_or(&file).to_string()
    };
    let known = |word: &str| {
        let name = name(word);
        AGENT_CLIS.into_iter().find(|c| *c == name)
    };
    let mut words = command_line.split_whitespace();
    let first = words.next()?;
    known(first).or_else(|| {
        let runs_others = ["node", "bun", "deno", "sh", "bash", "zsh"].contains(&name(first).as_str());
        words.find(|w| !w.starts_with('-')).filter(|_| runs_others).and_then(known)
    })
}

const WATCH_EVERY: std::time::Duration = std::time::Duration::from_millis(500);

/// Notices agents that the user starts in a plain shell.
#[cfg(unix)]
fn watch_programs(state: &Mutex<DaemonState>) {
    /// A launcher may become the agent only after a moment.
    const LOOKS: u8 = 4;
    let front = |s: &LiveSession| s.master.process_group_leader().and_then(|p| u32::try_from(p).ok());
    let mut new = Vec::new();
    if let Ok(mut guard) = state.lock() {
        for (id, sess) in guard.sessions.iter_mut().filter(|(_, s)| s.meta.command.is_none()) {
            let Some(pid) = front(sess).filter(|p| Some(*p) != sess.first_pid) else {
                sess.looked_at = (0, 0);
                continue;
            };
            let looks = if sess.looked_at.0 == pid { sess.looked_at.1 } else { 0 };
            if looks < LOOKS {
                sess.looked_at = (pid, looks + 1);
                new.push((id.clone(), pid));
            }
        }
    }
    // Asked without the state locked, because it starts a program.
    for (id, pid) in new {
        let Ok(out) = std::process::Command::new("ps").args(["-ww", "-o", "args=", "-p", &pid.to_string()]).output() else {
            continue;
        };
        let Some(agent) = agent_in(&String::from_utf8_lossy(&out.stdout)) else { continue };
        if let Ok(mut guard) = state.lock() {
            if guard.sessions.get(&id).is_some_and(|s| s.meta.command.is_none() && front(s) == Some(pid)) {
                guard.set_program(&id, Some(agent));
                guard.note_running(&id);
            }
        }
    }
}

/// Notices agents that start and end in a plain shell. There is no foreground process to ask for
/// here, so the programs below the shell are looked through.
#[cfg(windows)]
fn watch_programs(state: &Mutex<DaemonState>) {
    let shells: Vec<(String, u32, bool)> = match state.lock() {
        Ok(guard) => guard
            .sessions
            .iter()
            .filter(|(_, s)| s.opened_as_shell)
            .filter_map(|(id, s)| Some((id.clone(), s.first_pid?, s.meta.command.is_some())))
            .collect(),
        Err(_) => return,
    };
    if shells.is_empty() {
        return;
    }
    let Some(running) = processes() else { return };
    for (id, shell, has_agent) in shells {
        let below = programs_below(&running, shell);
        let agent = below.iter().find_map(|(_, name)| agent_in(name));
        let Ok(mut guard) = state.lock() else { return };
        // Closed, or opened again, in the meantime.
        if guard.sessions.get(&id).is_none_or(|s| s.first_pid != Some(shell)) {
            continue;
        }
        match agent {
            Some(agent) if !has_agent => guard.set_program(&id, Some(agent)),
            None if has_agent && below.is_empty() => {
                let update = StatusUpdate { status: AgentStatus::Idle, message: None, source: StatusSource::Heuristic };
                if let Some(sess) = guard.sessions.get_mut(&id) {
                    let _ = sess.turns.send(TurnEvent::End);
                    sess.meta.status = Some(update.clone());
                }
                guard.broadcast(DaemonResponse::Status { session_id: id.clone(), update });
                guard.set_program(&id, None);
            }
            _ => {}
        }
        if agent == Some("claude") {
            let pids: Vec<u32> = below.iter().map(|(pid, _)| *pid).collect();
            crate::usage::note_running(&id, &pids);
        }
    }
}

/// Id, parent id and file name of every program that runs.
#[cfg(windows)]
fn processes() -> Option<Vec<(u32, u32, String)>> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    let mut list = Vec::new();
    // SAFETY: `entry` is a plain struct with its size set, and the handle is closed once.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snapshot, &mut entry);
        while more != 0 {
            let end = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
            list.push((entry.th32ProcessID, entry.th32ParentProcessID, name));
            more = Process32NextW(snapshot, &mut entry);
        }
        CloseHandle(snapshot);
    }
    Some(list)
}

/// Ids and file names of what a program started, and what those started.
#[cfg(any(windows, test))]
fn programs_below(running: &[(u32, u32, String)], top: u32) -> Vec<(u32, String)> {
    let mut found = Vec::new();
    let mut seen = HashSet::from([top]);
    let mut parents = vec![top];
    while let Some(parent) = parents.pop() {
        for (pid, _, name) in running.iter().filter(|(_, p, _)| *p == parent) {
            if seen.insert(*pid) {
                parents.push(*pid);
                // Belongs to the console itself.
                if !name.eq_ignore_ascii_case("conhost.exe") {
                    found.push((*pid, name.clone()));
                }
            }
        }
    }
    found
}

pub(crate) fn spawn_in_daemon(
    state: Arc<Mutex<DaemonState>>,
    req: SessionMeta,
    args: &[String],
    // First instruction, and the session that gets the answer.
    request: Option<(String, Ask)>,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows: rows.max(4),
            cols: cols.max(20),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("Failed to open PTY: {e}"))?;

    let (prompt, ask) = request.unzip();
    let (collab, usage) = {
        let guard = state.lock().map_err(|e| e.to_string())?;
        (guard.collab.contains(&req.project_id), guard.usage)
    };
    let extras = launch::extras(req.command.as_deref(), collab, usage);
    #[cfg(not(target_os = "windows"))]
    let args = &args.iter().map(|a| shell_word(a)).collect::<Vec<_>>()[..];
    #[cfg_attr(target_os = "windows", allow(unused_mut))]
    let mut args = [&extras.args, args].concat();
    #[cfg(not(target_os = "windows"))]
    if prompt.is_some() {
        args.extend(prompt_args(req.command.as_deref()));
    }
    let (mut cmd, initial_command) = build_session_command(req.command.as_deref(), &args);
    #[cfg(not(target_os = "windows"))]
    if let Some(prompt) = &prompt {
        cmd.env("REYNR_PROMPT", prompt);
    }
    for (name, value) in &extras.env {
        cmd.env(name, value);
    }
    // Which task a `reynr task` command comes from.
    cmd.env("REYNR_TASK", &req.session_id);
    cmd.cwd(&req.cwd);
    cmd.env("PATH", resolved_path());
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    #[cfg(not(target_os = "windows"))]
    if std::env::var("LANG").is_err() {
        cmd.env("LANG", "en_US.UTF-8");
    }

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Failed to spawn session: {e}"))?;
    let killer = child.clone_killer();
    let first_pid = child.process_id();

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("Failed to clone PTY reader: {e}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("Failed to acquire PTY writer: {e}"))?;

    #[cfg(not(target_os = "windows"))]
    let mut mail = Mailbox::new(ask);
    // npm's .cmd launchers pass arguments through cmd.exe, which would run parts of the text as
    // commands. It is typed in instead, once the CLI is ready for it.
    #[cfg(target_os = "windows")]
    let mut mail = match prompt {
        Some(prompt) => Mailbox::with_request(prompt, ask),
        None => Mailbox::new(ask),
    };
    mail.guided = extras.guided;

    let session_id = req.session_id.clone();
    let run = Arc::new(());
    let replaced;
    {
        let mut guard = state.lock().map_err(|e| e.to_string())?;
        let (saved_state, saved_id) = (Arc::clone(&state), session_id.clone());
        #[cfg(target_os = "windows")]
        let opened_as_shell = req.command.is_none();
        let program: Program = Arc::new(Mutex::new(req.command.clone()));
        let (turns, recorder) = history::record_session(
            session_id.clone(),
            req.title.clone(),
            Arc::clone(&program),
            PathBuf::from(&req.cwd),
            guard.running_turns.clone(),
            move || {
                if let Ok(mut guard) = saved_state.lock() {
                    guard.broadcast(DaemonResponse::HistorySaved { session_id: saved_id.clone() });
                }
            },
        );
        replaced = guard.sessions.insert(
            session_id.clone(),
            LiveSession {
                meta: req,
                master: pair.master,
                writer,
                killer,
                first_pid,
                #[cfg(target_os = "windows")]
                opened_as_shell,
                program,
                looked_at: (0, 0),
                replay: ReplayBuffer::new(),
                mail,
                run: Arc::clone(&run),
                turns,
                recorder,
            },
        );
        guard.save();
    }
    if let Some(old) = replaced {
        old.end();
    }

    // A Windows console keeps its output open after the program has ended, so the reader below
    // would wait forever. Closing the console ends it.
    #[cfg(target_os = "windows")]
    let child = {
        let (code_tx, code_rx) = mpsc::channel::<u32>();
        let (state, session_id, run) = (Arc::clone(&state), session_id.clone(), Arc::clone(&run));
        std::thread::spawn(move || {
            let code = child.wait().map(|s| s.exit_code()).unwrap_or(1);
            let _ = code_tx.send(code);
            // Let the last output through first.
            std::thread::sleep(std::time::Duration::from_millis(250));
            let ended = state.lock().ok().and_then(|mut g| g.remove_run(&session_id, &run));
            drop(ended);
        });
        code_rx
    };

    if let Some(boot_cmd) = initial_command {
        let boot_state = Arc::clone(&state);
        let boot_sid = session_id.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(300));
            if let Ok(mut guard) = boot_state.lock() {
                if let Some(sess) = guard.sessions.get_mut(&boot_sid) {
                    let _ = sess.writer.write_all(boot_cmd.as_bytes());
                    let _ = sess.writer.flush();
                }
            }
        });
    }

    let state_ref = Arc::clone(&state);
    let (tx, rx) = mpsc::channel::<String>();
    let emit_state = Arc::clone(&state);
    let emit_sid = session_id.clone();

    // 16ms / 32KB output batching emitter
    std::thread::spawn(move || {
        use std::sync::mpsc::RecvTimeoutError;
        use std::time::{Duration, Instant};

        const FLUSH_INTERVAL: Duration = Duration::from_millis(16);
        const MAX_BATCH_BYTES: usize = 32 * 1024;

        let mut batch = String::new();
        let mut last_flush = Instant::now();

        let flush = |data: String| {
            if data.is_empty() {
                return;
            }
            if let Ok(mut guard) = emit_state.lock() {
                if let Some(sess) = guard.sessions.get_mut(&emit_sid) {
                    sess.replay.push(&data);
                }
                guard.broadcast(DaemonResponse::Output {
                    session_id: emit_sid.clone(),
                    data,
                });
            }
        };

        loop {
            let timeout = if batch.is_empty() {
                Duration::from_secs(60)
            } else {
                FLUSH_INTERVAL.saturating_sub(last_flush.elapsed())
            };
            match rx.recv_timeout(timeout) {
                Ok(chunk) => {
                    batch.push_str(&chunk);
                    if batch.len() >= MAX_BATCH_BYTES || last_flush.elapsed() >= FLUSH_INTERVAL {
                        flush(std::mem::take(&mut batch));
                        last_flush = Instant::now();
                    }
                }
                Err(RecvTimeoutError::Timeout) => {
                    if !batch.is_empty() {
                        flush(std::mem::take(&mut batch));
                        last_flush = Instant::now();
                    }
                }
                Err(RecvTimeoutError::Disconnected) => {
                    flush(batch);
                    break;
                }
            }
        }
    });

    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        let mut pending = Vec::with_capacity(4096);
        let mut saw_osc = false;
        let mut program_ran = false;
        let mut osc = OscScanner::default();
        let mut last_url: Option<String> = None;
        #[cfg(target_os = "windows")]
        let mut asked_cursor = false;
        #[cfg(target_os = "windows")]
        let mut greeting = TitleWatch::default();

        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    pending.extend_from_slice(&buf[..n]);
                    let chunk = drain_valid_utf8(&mut pending);
                    // A Windows console first asks where the cursor is and shows nothing until it
                    // gets an answer, which must not depend on a window being open.
                    #[cfg(target_os = "windows")]
                    let chunk = if !asked_cursor && chunk.contains(ASK_CURSOR) {
                        asked_cursor = true;
                        if let Ok(mut guard) = state_ref.lock() {
                            if let Some(sess) = guard.sessions.get_mut(&session_id) {
                                let _ = sess.writer.write_all(b"\x1b[1;1R");
                                let _ = sess.writer.flush();
                            }
                        }
                        chunk.replacen(ASK_CURSOR, "", 1)
                    } else {
                        chunk
                    };
                    if chunk.is_empty() {
                        continue;
                    }
                    if let Some(url) = extract_local_url(&chunk) {
                        if last_url.as_deref() != Some(url.as_str()) {
                            last_url = Some(url.clone());
                            if let Ok(mut guard) = state_ref.lock() {
                                if let Some(sess) = guard.sessions.get_mut(&session_id) {
                                    sess.meta.detected_url = Some(url.clone());
                                }
                                guard.broadcast(DaemonResponse::Url {
                                    session_id: session_id.clone(),
                                    url,
                                });
                            }
                        }
                    }
                    #[cfg(target_os = "windows")]
                    if greeting.saw(&chunk) && !saw_osc {
                        if let Ok(mut guard) = state_ref.lock() {
                            if let Some(sess) = guard.sessions.get_mut(&session_id) {
                                let _ = sess.writer.write_all(status_reply().as_bytes());
                                let _ = sess.writer.flush();
                            }
                        }
                    }
                    let osc_events = osc.feed(&chunk);
                    if let Some(app) = osc.app.take() {
                        if let Ok(mut guard) = state_ref.lock() {
                            started_by_hand(&mut guard, &session_id, &app);
                        }
                    }
                    if !osc_events.is_empty() {
                        if let Ok(mut guard) = state_ref.lock() {
                            for event in osc_events {
                                let update = match event {
                                    OscEvent::Query => {
                                        if let Some(sess) = guard.sessions.get_mut(&session_id) {
                                            let _ = sess.writer.write_all(status_reply().as_bytes());
                                            let _ = sess.writer.flush();
                                        }
                                        continue;
                                    }
                                    OscEvent::Status(update) => {
                                        saw_osc = true;
                                        match update.status {
                                            AgentStatus::Working => {
                                                turn_began(&mut guard, &session_id)
                                            }
                                            AgentStatus::Blocked => {}
                                            AgentStatus::Done | AgentStatus::Idle => {
                                                turn_ended(&mut guard, &state_ref, &session_id)
                                            }
                                        }
                                        update
                                    }
                                    OscEvent::Failed(update) => {
                                        saw_osc = true;
                                        turn_ended(&mut guard, &state_ref, &session_id);
                                        update
                                    }
                                    // Back to guessing for whatever runs next in this terminal.
                                    OscEvent::Clear => {
                                        saw_osc = false;
                                        turn_ended(&mut guard, &state_ref, &session_id);
                                        StatusUpdate {
                                            status: AgentStatus::Idle,
                                            message: None,
                                            source: StatusSource::Heuristic,
                                        }
                                    }
                                };
                                if let Some(sess) = guard.sessions.get_mut(&session_id) {
                                    sess.meta.status = Some(update.clone());
                                }
                                guard.broadcast(DaemonResponse::Status {
                                    session_id: session_id.clone(),
                                    update,
                                });
                            }
                        }
                    } else if !saw_osc {
                        if let Some(update) = detect_heuristic_prompt(&chunk) {
                            if let Ok(mut guard) = state_ref.lock() {
                                if let Some(sess) = guard.sessions.get_mut(&session_id) {
                                    sess.meta.status = Some(update.clone());
                                }
                                guard.broadcast(DaemonResponse::Status {
                                    session_id: session_id.clone(),
                                    update,
                                });
                            }
                        }
                    }
                    // A CLI that ended without taking its status back: the shell shows its prompt again.
                    if let Ok(mut guard) = state_ref.lock() {
                        let at_shell = guard
                            .sessions
                            .get(&session_id)
                            .is_some_and(|s| s.meta.command.is_some() && s.at_shell());
                        if !at_shell {
                            program_ran = true;
                        } else if std::mem::take(&mut program_ran) {
                            saw_osc = false;
                            turn_ended(&mut guard, &state_ref, &session_id);
                            let update = StatusUpdate {
                                status: AgentStatus::Idle,
                                message: None,
                                source: StatusSource::Heuristic,
                            };
                            if let Some(sess) = guard.sessions.get_mut(&session_id) {
                                sess.meta.status = Some(update.clone());
                            }
                            guard.broadcast(DaemonResponse::Status { session_id: session_id.clone(), update });
                            guard.set_program(&session_id, None);
                        }
                    }
                    let _ = tx.send(chunk);
                }
                Err(_) => break,
            }
        }
        if !pending.is_empty() {
            let tail = String::from_utf8_lossy(&pending).into_owned();
            let _ = tx.send(tail);
        }
        drop(tx);
        #[cfg(target_os = "windows")]
        let code = child.recv().ok();
        #[cfg(not(target_os = "windows"))]
        let code = child.wait().ok().map(|s| s.exit_code());
        if let Ok(mut guard) = state_ref.lock() {
            let ended = guard.remove_run(&session_id, &run);
            // A newer run with the same id goes on; nothing ended for the windows then.
            if !guard.sessions.contains_key(&session_id) {
                guard.broadcast(DaemonResponse::Exit { session_id, code });
            }
            drop(guard);
            drop(ended);
        }
        std::thread::sleep(FORGET_ENDED_AFTER);
        if let Ok(guard) = state_ref.lock() {
            guard.save();
        }
    });

    Ok(())
}

/// The Windows console holds a lone Esc back, because an escape sequence may follow, so the program
/// would only get it with the next key. As a key press (win32-input-mode) it arrives at once.
fn typed_bytes(data: &str) -> std::borrow::Cow<'_, str> {
    const ESC_PRESS: &str = "\x1b[27;1;27;1;0;1_\x1b[27;1;27;0;0;1_";
    if cfg!(target_os = "windows") && !data.is_empty() && data.chars().all(|c| c == '\x1b') {
        ESC_PRESS.repeat(data.len()).into()
    } else {
        data.into()
    }
}

#[cfg(not(target_os = "windows"))]
fn status_reply() -> String {
    OSC_7501_REPLY.to_string()
}

/// The Windows console swallows such a sequence when it arrives as text, but passes on the same
/// characters as key presses (win32-input-mode).
#[cfg(target_os = "windows")]
fn status_reply() -> String {
    OSC_7501_REPLY.chars().map(|c| format!("\x1b[0;0;{};1;0;1_", c as u32)).collect()
}

/// Notices Claude Code opening, also when it was started by hand in a shell.
///
/// Right after its question about the status Claude Code asks for the terminal's type, and gives up
/// on the first when the second is answered. The Windows console answers that one by itself, before
/// our reply can arrive. Claude Code does accept the reply ahead of its question, so it is sent as
/// soon as the title appears.
#[cfg(any(target_os = "windows", test))]
#[derive(Default)]
struct TitleWatch {
    tail: String,
}

#[cfg(any(target_os = "windows", test))]
impl TitleWatch {
    fn saw(&mut self, chunk: &str) -> bool {
        const TITLE: &str = "\x1b]0;Claude Code\x07";
        self.tail.push_str(chunk);
        let found = self.tail.contains(TITLE);
        let mut keep = if found { self.tail.len() } else { self.tail.len().saturating_sub(TITLE.len() - 1) };
        while !self.tail.is_char_boundary(keep) {
            keep += 1;
        }
        self.tail.drain(..keep);
        found
    }
}

/// Lets Ctrl+C stop programs in the terminals. Whether it does is inherited from whoever started
/// Reynr, and some launchers turn it off.
#[cfg(target_os = "windows")]
fn allow_ctrl_c() {
    #[link(name = "kernel32")]
    extern "system" {
        fn SetConsoleCtrlHandler(handler: *const std::ffi::c_void, add: i32) -> i32;
    }
    // SAFETY: a null handler with FALSE only restores the default handling for this process.
    unsafe {
        SetConsoleCtrlHandler(std::ptr::null(), 0);
    }
}

/// Arguments that start a CLI with its first instruction. The text travels in an environment
/// variable, so nothing in it can be run by the shell.
#[cfg(not(target_os = "windows"))]
fn prompt_args(command: Option<&str>) -> Vec<String> {
    let text = "\"$REYNR_PROMPT\"".to_string();
    match command {
        Some("copilot") => vec!["-i".to_string(), text],
        // Without it omp runs a one-word instruction such as "commit" as its own command.
        Some("omp") => vec!["--".to_string(), text],
        _ => vec![text],
    }
}

fn turn_began(state: &mut DaemonState, session_id: &str) {
    if let Some(sess) = state.sessions.get_mut(session_id) {
        sess.mail.turn_began();
        let _ = sess.turns.send(TurnEvent::Begin);
    }
    collab::began(state, session_id);
}

fn turn_ended(state: &mut DaemonState, shared: &Arc<Mutex<DaemonState>>, session_id: &str) {
    let Some(sess) = state.sessions.get_mut(session_id) else { return };
    let _ = sess.turns.send(TurnEvent::End);
    let waiting = sess.mail.turn_ended();
    if !waiting.is_empty() {
        collab::report_back(Arc::clone(shared), session_id.to_string(), waiting);
    }
}

/// Enter goes separately because CLIs treat text that arrives together with it as a paste and
/// leave the prompt unsent.
fn submit(state: &Mutex<DaemonState>, session_id: &str, data: &str) -> Result<(), String> {
    for (part, wait) in [(data, 0), ("\r", 150)] {
        std::thread::sleep(std::time::Duration::from_millis(wait));
        let mut guard = state.lock().map_err(|e| e.to_string())?;
        let sess = guard
            .sessions
            .get_mut(session_id)
            .ok_or_else(|| format!("Session not found: {session_id}"))?;
        if sess.at_shell() {
            return Err("reynr:prompt-shell".into());
        }
        let blocked = sess.meta.status.as_ref().is_some_and(|s| s.status == AgentStatus::Blocked);
        let by_user = sess.mail.typed(part, blocked);
        sess.type_in(part)?;
        let project = sess.meta.project_id.clone();
        if by_user {
            guard.agent_requests.remove(&project);
        }
    }
    Ok(())
}

fn handle_client(
    stream: TcpStream,
    token: Arc<String>,
    state: Arc<Mutex<DaemonState>>,
    shutdown_tx: Sender<()>,
) {
    let Ok(mut write_stream) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(stream);
    let mut line = String::new();

    // First frame must be Auth with matching token.
    if reader.read_line(&mut line).unwrap_or(0) == 0 {
        return;
    }
    match serde_json::from_str::<DaemonRequest>(line.trim()) {
        Ok(DaemonRequest::Auth { token: given }) if given == *token => {
            if send_json_line(&mut write_stream, &DaemonResponse::Ok { message: None }).is_err() {
                return;
            }
        }
        _ => {
            let _ = send_json_line(
                &mut write_stream,
                &DaemonResponse::Error {
                    error: "unauthorized".to_string(),
                },
            );
            return;
        }
    }

    // Register subscriber channel for async broadcasts
    let (sub_tx, sub_rx) = mpsc::channel::<DaemonResponse>();
    let sub_id = {
        let Ok(mut guard) = state.lock() else {
            return;
        };
        guard.next_sub_id += 1;
        let id = guard.next_sub_id;
        guard.subscribers.insert(id, sub_tx.clone());
        id
    };

    let mut out_stream = write_stream;
    std::thread::spawn(move || {
        while let Ok(msg) = sub_rx.recv() {
            if send_json_line(&mut out_stream, &msg).is_err() {
                break;
            }
        }
    });

    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let req = match serde_json::from_str::<DaemonRequest>(line.trim()) {
                    Ok(r) => r,
                    Err(e) => {
                        let _ = sub_tx.send(DaemonResponse::Error {
                            error: format!("invalid request: {e}"),
                        });
                        continue;
                    }
                };

                match req {
                    DaemonRequest::Auth { .. } | DaemonRequest::Ping => {
                        let _ = sub_tx.send(DaemonResponse::Ok {
                            message: Some("pong".to_string()),
                        });
                    }
                    DaemonRequest::ListSessions => {
                        let sessions = state
                            .lock()
                            .map(|g| g.sessions.values().map(|s| s.meta.clone()).collect())
                            .unwrap_or_default();
                        let _ = sub_tx.send(DaemonResponse::Sessions { sessions });
                    }
                    DaemonRequest::ListInterrupted => {
                        let sessions = state
                            .lock()
                            .map(|g| g.interrupted.clone())
                            .unwrap_or_default();
                        let _ = sub_tx.send(DaemonResponse::Sessions { sessions });
                    }
                    DaemonRequest::TakeInterrupted { session_ids } => {
                        let sessions = state
                            .lock()
                            .map(|mut g| g.take_interrupted(&session_ids))
                            .unwrap_or_default();
                        let _ = sub_tx.send(DaemonResponse::Sessions { sessions });
                    }
                    DaemonRequest::Spawn {
                        session_id,
                        project_id,
                        title,
                        cwd,
                        command,
                        args,
                        model_args,
                        worktree_path,
                        worktree_branch,
                        cols,
                        rows,
                        collab,
                        usage,
                    } => {
                        if let Ok(mut g) = state.lock() {
                            g.usage = usage;
                            if collab {
                                g.collab.insert(project_id.clone());
                            }
                        }
                        let meta = SessionMeta {
                            session_id,
                            project_id,
                            title,
                            cwd,
                            command,
                            worktree_path,
                            worktree_branch,
                            detected_url: None,
                            status: None,
                            model_args,
                        };
                        match spawn_in_daemon(Arc::clone(&state), meta, &args, None, cols, rows) {
                            Ok(()) => {
                                let _ = sub_tx.send(DaemonResponse::Ok { message: None });
                            }
                            Err(e) => {
                                let _ = sub_tx.send(DaemonResponse::Error { error: e });
                            }
                        }
                    }
                    DaemonRequest::Attach { session_id } => {
                        let reply = state
                            .lock()
                            .ok()
                            .and_then(|g| {
                                g.sessions.get(&session_id).map(|s| DaemonResponse::Replay {
                                    session_id: session_id.clone(),
                                    data: s.replay.snapshot(),
                                    meta: s.meta.clone(),
                                })
                            })
                            .unwrap_or_else(|| DaemonResponse::Error {
                                error: format!("Session not found: {session_id}"),
                            });
                        let _ = sub_tx.send(reply);
                    }
                    DaemonRequest::Write { session_id, data } => {
                        // Nobody waits for an answer. One would be taken for that of the next request.
                        let _ = state
                            .lock()
                            .map_err(|e| e.to_string())
                            .and_then(|mut g| {
                                let sess = g
                                    .sessions
                                    .get_mut(&session_id)
                                    .ok_or_else(|| format!("Session not found: {session_id}"))?;
                                let blocked = sess.meta.status.as_ref().is_some_and(|s| s.status == AgentStatus::Blocked);
                                if sess.mail.typed(&data, blocked) {
                                    let project = sess.meta.project_id.clone();
                                    g.agent_requests.remove(&project);
                                }
                                g.sessions.get_mut(&session_id).ok_or("gone")?.type_in(&data)
                            });
                    }
                    DaemonRequest::Resize {
                        session_id,
                        cols,
                        rows,
                    } => {
                        if let Ok(g) = state.lock() {
                            if let Some(sess) = g.sessions.get(&session_id) {
                                let _ = sess.master.resize(PtySize {
                                    rows: rows.max(4),
                                    cols: cols.max(20),
                                    pixel_width: 0,
                                    pixel_height: 0,
                                });
                            }
                        }
                    }
                    DaemonRequest::Kill { session_id } => {
                        let closed = state.lock().ok().and_then(|mut g| {
                            let sess = g.remove(&session_id);
                            if sess.is_some() {
                                g.save();
                                crate::usage::forget_shown(Some(&session_id));
                            }
                            sess
                        });
                        if let Some(sess) = closed {
                            sess.end();
                        }
                        let _ = sub_tx.send(DaemonResponse::Ok { message: None });
                    }
                    DaemonRequest::Submit { session_id, data } => {
                        let _ = sub_tx.send(match submit(&state, &session_id, &data) {
                            Ok(()) => DaemonResponse::Ok { message: None },
                            Err(error) => DaemonResponse::Error { error },
                        });
                    }
                    DaemonRequest::Prompt { session_id, text, guide, after_draft } => {
                        let result = state
                            .lock()
                            .map_err(|e| e.to_string())
                            .and_then(|mut g| collab::prompt(&mut g, &session_id, &text, guide, after_draft));
                        let _ = sub_tx.send(match result {
                            Ok(()) => DaemonResponse::Ok { message: None },
                            Err(error) => DaemonResponse::Error { error },
                        });
                    }
                    DaemonRequest::SetCollab { project_ids, korean, roles } => {
                        if let Ok(mut g) = state.lock() {
                            g.roles = roles;
                            g.collab = project_ids.into_iter().collect();
                            g.korean = korean;
                        }
                        let _ = sub_tx.send(DaemonResponse::Ok { message: None });
                    }
                    DaemonRequest::Collab { from, action, by_user } => {
                        let _ = sub_tx.send(match collab::handle(&state, &from, action, by_user) {
                            Ok(text) => DaemonResponse::Collab { text },
                            Err(error) => DaemonResponse::Error { error },
                        });
                    }
                    DaemonRequest::Board { project_id, action } => {
                        let result = state
                            .lock()
                            .map_err(|e| e.to_string())
                            .and_then(|mut g| {
                                let (requests, notes) = collab::board(&mut g, &project_id, action)?;
                                let here = g.sessions.values().filter(|s| s.meta.project_id == project_id);
                                let guided = here.filter(|s| s.mail.guided).map(|s| s.meta.session_id.clone()).collect();
                                Ok((requests, notes, guided))
                            });
                        let _ = sub_tx.send(match result {
                            Ok((requests, notes, guided)) => DaemonResponse::Board { requests, notes, guided },
                            Err(error) => DaemonResponse::Error { error },
                        });
                    }
                    DaemonRequest::Shutdown => {
                        let mut ended = Vec::new();
                        if let Ok(mut g) = state.lock() {
                            ended = g.sessions.drain().map(|(_, s)| s).collect::<Vec<_>>();
                            g.save();
                        }
                        let recorders: Vec<_> = ended.into_iter().map(LiveSession::end).collect();
                        // What the agents were in the middle of is recorded before leaving.
                        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(4);
                        while recorders.iter().any(|r| !r.is_finished())
                            && std::time::Instant::now() < deadline
                        {
                            std::thread::sleep(std::time::Duration::from_millis(20));
                        }
                        let _ = sub_tx.send(DaemonResponse::Ok {
                            message: Some("shutting_down".to_string()),
                        });
                        let _ = shutdown_tx.send(());
                        break;
                    }
                }
            }
        }
    }

    if let Ok(mut guard) = state.lock() {
        guard.subscribers.remove(&sub_id);
    }
}

/// Start the headless local Reynr daemon bound to `127.0.0.1:0` and record `~/.reynr/daemon.json`.
pub fn run_daemon() {
    #[cfg(target_os = "windows")]
    allow_ctrl_c();
    let listener = match TcpListener::bind("127.0.0.1:0") {
        Ok(l) => l,
        Err(e) => {
            eprintln!("reynr-daemon bind failed: {e}");
            return;
        }
    };
    let port = match listener.local_addr() {
        Ok(addr) => addr.port(),
        Err(e) => {
            eprintln!("reynr-daemon local_addr failed: {e}");
            return;
        }
    };
    let token = Arc::new(Uuid::new_v4().to_string());
    let endpoint = DaemonEndpoint {
        pid: std::process::id(),
        port,
        token: (*token).clone(),
        version: Some(env!("CARGO_PKG_VERSION").to_string()),
    };
    crate::usage::forget_shown(None);
    if let Err(e) = write_endpoint(&endpoint) {
        eprintln!("reynr-daemon write_endpoint failed: {e}");
        return;
    }

    let store = endpoint_file_path().with_file_name("sessions.json");
    if let Err(e) = collab::install_command(endpoint_file_path().with_file_name("bin")) {
        eprintln!("reynr-daemon could not install the reynr command: {e}");
    }
    let interrupted = load_interrupted(&store);
    let cut_off = interrupted.clone();
    std::thread::spawn(move || {
        for meta in cut_off {
            history::finish_interrupted(Path::new(&meta.cwd), &meta.session_id);
        }
    });
    let state = Arc::new(Mutex::new(DaemonState {
        interrupted,
        board: Board::load(store.with_file_name("notes.json")),
        store: Some(store),
        ..DaemonState::default()
    }));
    let (shutdown_tx, shutdown_rx) = mpsc::channel::<()>();

    let mail_state = Arc::clone(&state);
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(400));
        collab::deliver(&mail_state);
    });

    let watch_state = Arc::clone(&state);
    std::thread::spawn(move || loop {
        std::thread::sleep(WATCH_EVERY);
        watch_programs(&watch_state);
    });

    let accept_state = Arc::clone(&state);
    let accept_token = Arc::clone(&token);
    std::thread::spawn(move || {
        for incoming in listener.incoming() {
            match incoming {
                Ok(stream) => {
                    let t = Arc::clone(&accept_token);
                    let s = Arc::clone(&accept_state);
                    let stx = shutdown_tx.clone();
                    std::thread::spawn(move || handle_client(stream, t, s, stx));
                }
                Err(_) => break,
            }
        }
    });

    // Block until Shutdown is requested
    let _ = shutdown_rx.recv();
    let _ = fs::remove_file(endpoint_file_path());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn options_reach_the_cli_as_they_are() {
        assert_eq!(shell_word("--model"), "--model");
        assert_eq!(shell_word("opus[1m]"), "'opus[1m]'");
        assert_eq!(shell_word("a'; rm x"), r"'a'\''; rm x'");
    }

    #[test]
    fn knows_an_agent_by_its_command_line() {
        for (line, agent) in [
            ("claude", Some("claude")),
            ("/opt/homebrew/bin/codex --model m", Some("codex")),
            ("node --no-warnings /usr/local/bin/copilot", Some("copilot")),
            (r"C:\Users\me\.local\bin\omp.exe", Some("omp")),
            ("/bin/zsh ./claude", Some("claude")),
            ("vim claude", None),
            ("node server.js", None),
            ("-zsh", None),
            ("", None),
        ] {
            assert_eq!(agent_in(line), agent, "{line}");
        }
    }

    #[test]
    fn looks_through_everything_a_shell_started() {
        let list = [(1, 0, "cmd.exe"), (2, 1, "node.exe"), (3, 2, "codex.exe"), (4, 1, "conhost.exe"), (5, 9, "omp.exe"), (0, 0, "Idle")]
            .map(|(pid, parent, name)| (pid, parent, name.to_string()));
        let names: Vec<String> = programs_below(&list, 1).into_iter().map(|(_, name)| name).collect();
        assert_eq!(names, ["node.exe", "codex.exe"]);
        assert!(programs_below(&list, 3).is_empty());
    }

    /// `claude` typed into a plain terminal, ended, and typed again.
    #[cfg(unix)]
    #[test]
    fn follows_the_agent_that_runs_in_a_plain_shell() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("reynr-live-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let fake = dir.join("claude");
        fs::write(&fake, "#!/bin/sh\necho READY\nread line\n").unwrap();
        fs::set_permissions(&fake, fs::Permissions::from_mode(0o755)).unwrap();
        let state = Arc::new(Mutex::new(DaemonState::default()));
        let (tx, rx) = mpsc::channel();
        state.lock().unwrap().subscribers.insert(1, tx);
        let watched = Arc::clone(&state);
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_millis(100));
            watch_programs(&watched);
        });
        let meta = SessionMeta {
            session_id: "s".into(),
            project_id: "p".into(),
            title: "Shell".into(),
            cwd: dir.to_string_lossy().into_owned(),
            command: None,
            worktree_path: None,
            worktree_branch: None,
            detected_url: None,
            status: None,
            model_args: Vec::new(),
        };
        spawn_in_daemon(Arc::clone(&state), meta, &[], None, 80, 24).unwrap();
        let type_in = |text: &str| state.lock().unwrap().sessions.get_mut("s").unwrap().type_in(text).unwrap();
        let next = || loop {
            match rx.recv_timeout(std::time::Duration::from_secs(20)).expect("the program is noticed") {
                DaemonResponse::Program { command, .. } => return command,
                _ => continue,
            }
        };
        std::thread::sleep(std::time::Duration::from_millis(800));
        for _ in 0..2 {
            type_in("./claude\r");
            assert_eq!(next().as_deref(), Some("claude"));
            type_in("\r");
            assert_eq!(next(), None);
        }
        let ended = state.lock().unwrap().remove("s").unwrap();
        let _ = ended.end().join();
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn replay_buffer_trims_oldest_chunks_to_cap() {
        let mut buf = ReplayBuffer::new();
        let big = "a".repeat(40_000);
        buf.push(&big);
        buf.push(&big);
        assert!(buf.snapshot().len() <= MAX_REPLAY_BYTES);
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn daemon_keeps_session_alive_across_client_reconnect() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().unwrap().port();
        let token = Arc::new("test-secret-token".to_string());
        let state = Arc::new(Mutex::new(DaemonState::default()));
        let (shutdown_tx, _shutdown_rx) = mpsc::channel::<()>();

        let s_clone = Arc::clone(&state);
        let t_clone = Arc::clone(&token);
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let s = Arc::clone(&s_clone);
                let t = Arc::clone(&t_clone);
                let stx = shutdown_tx.clone();
                std::thread::spawn(move || handle_client(stream, t, s, stx));
            }
        });

        let connect = || {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
            let auth = serde_json::to_string(&DaemonRequest::Auth {
                token: "test-secret-token".into(),
            })
            .unwrap();
            stream.write_all(format!("{auth}\n").as_bytes()).unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut resp = String::new();
            reader.read_line(&mut resp).unwrap();
            assert!(resp.contains("\"ok\""));
            (stream, reader)
        };

        // Client 1 spawns a long-lived shell and disconnects
        {
            let (mut s1, mut r1) = connect();
            let spawn = serde_json::to_string(&DaemonRequest::Spawn {
                session_id: "persist-1".into(),
                project_id: "p1".into(),
                title: "Shell".into(),
                cwd: std::env::temp_dir().to_string_lossy().into_owned(),
                command: Some("/bin/sh".into()),
                args: Vec::new(),
                model_args: Vec::new(),
                worktree_path: None,
                worktree_branch: None,
                cols: 80,
                rows: 24,
                collab: false,
                usage: false,
            })
            .unwrap();
            s1.write_all(format!("{spawn}\n").as_bytes()).unwrap();
            let mut resp = String::new();
            r1.read_line(&mut resp).unwrap();
            assert!(resp.contains("\"ok\""));

            let write = serde_json::to_string(&DaemonRequest::Write {
                session_id: "persist-1".into(),
                data: "echo daemon-alive-check\n".into(),
            })
            .unwrap();
            s1.write_all(format!("{write}\n").as_bytes()).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(250));
            // Drop Client 1
        }

        // Client 2 reconnects and verifies session is still alive + replay contains output
        {
            let (mut s2, mut r2) = connect();
            // A key for a task that is gone gets no answer.
            let stray = serde_json::to_string(&DaemonRequest::Write { session_id: "gone".into(), data: "x".into() }).unwrap();
            s2.write_all(format!("{stray}\n").as_bytes()).unwrap();
            let list = serde_json::to_string(&DaemonRequest::ListSessions).unwrap();
            s2.write_all(format!("{list}\n").as_bytes()).unwrap();
            let mut line = String::new();
            loop {
                line.clear();
                r2.read_line(&mut line).unwrap();
                assert!(!line.contains("not found: gone"), "{line}");
                if line.contains("\"sessions\"") {
                    assert!(line.contains("persist-1"));
                    break;
                }
            }

            let attach = serde_json::to_string(&DaemonRequest::Attach {
                session_id: "persist-1".into(),
            })
            .unwrap();
            s2.write_all(format!("{attach}\n").as_bytes()).unwrap();
            loop {
                line.clear();
                r2.read_line(&mut line).unwrap();
                if line.contains("\"replay\"") {
                    assert!(line.contains("daemon-alive-check"));
                    break;
                }
            }

            let kill = serde_json::to_string(&DaemonRequest::Kill {
                session_id: "persist-1".into(),
            })
            .unwrap();
            s2.write_all(format!("{kill}\n").as_bytes()).unwrap();
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_prompt_is_not_typed_into_the_shell_once_the_program_has_ended() {
        let state = Arc::new(Mutex::new(DaemonState::default()));
        let meta = SessionMeta {
            session_id: "s".into(),
            project_id: "p".into(),
            title: "cat".into(),
            cwd: std::env::temp_dir().to_string_lossy().into_owned(),
            command: Some("cat".into()),
            model_args: Vec::new(),
            worktree_path: None,
            worktree_branch: None,
            detected_url: None,
            status: None,
        };
        spawn_in_daemon(Arc::clone(&state), meta, &[], None, 80, 24).unwrap();
        let wait_for = |what: &str, ok: &dyn Fn(&mut LiveSession) -> bool| {
            for _ in 0..200 {
                if ok(state.lock().unwrap().sessions.get_mut("s").unwrap()) {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            panic!("{what}: {:?}", state.lock().unwrap().sessions["s"].replay.snapshot());
        };
        // `cat` repeats what it was sent, after the terminal's own echo.
        wait_for("cat never answered", &|s| {
            s.replay.snapshot().matches("hello-cat").count() >= 2 || {
                if s.replay.snapshot().contains("cat") && !s.at_shell() && !s.replay.snapshot().contains("hello-cat") {
                    s.type_in("hello-cat\r").unwrap();
                }
                false
            }
        });
        submit(&state, "s", "for-the-program").unwrap();
        wait_for("not sent", &|s| s.replay.snapshot().matches("for-the-program").count() >= 2);

        state.lock().unwrap().sessions.get_mut("s").unwrap().type_in("\x04").unwrap();
        wait_for("still not idle", &|s| {
            s.at_shell() && s.meta.status.as_ref().is_some_and(|u| u.status == AgentStatus::Idle)
        });
        assert_eq!(submit(&state, "s", "echo for-the-shell").unwrap_err(), "reynr:prompt-shell");
        std::thread::sleep(std::time::Duration::from_millis(300));
        let gone = state.lock().unwrap().remove("s").unwrap();
        assert!(!gone.replay.snapshot().contains("for-the-shell"));
        gone.end();
    }

    #[test]
    fn claude_code_is_noticed_once_even_when_its_title_arrives_in_pieces() {
        let mut watch = TitleWatch::default();
        assert!(!watch.saw("한글 \x1b]0;Claude"));
        assert!(watch.saw(" Code\x07\x1b[?1049h"));
        assert!(!watch.saw("한글 Claude Code"));
        assert!(watch.saw("\x1b]0;Claude Code\x07"));
    }

    /// What a CLI does in a real Windows console: npm-style launcher in a folder with a space,
    /// status signals, typed-in first request, its end, and closing one that is still running.
    #[cfg(target_os = "windows")]
    #[test]
    fn windows_console_runs_a_cli_from_start_to_end() {
        use std::time::{Duration, Instant};

        let dir = std::env::temp_dir().join(format!("reynr test {}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let script = r"
const got = [];
process.stdin.setRawMode(true);
process.stdin.on('data', (d) => {
  got.push(d);
  const all = Buffer.concat(got).toString('utf8');
  if (all.includes('\r')) {
    require('fs').writeFileSync('got.txt', all);
    process.stdout.write('\x1b]7501;state=done:app=codex\x07BYE');
    if (process.argv[2] === 'stay') setInterval(() => process.stdout.write('tick '), 5);
    else setTimeout(() => process.exit(3), 300);
  }
});
process.stdout.write('\x1b]7501;?\x1b\\HELLO \ud55c\uae00\x1b]7501;state=idle:app=codex\x07');
";
        fs::write(dir.join("cli.js"), script).unwrap();
        fs::write(dir.join("fake cli.cmd"), "@node \"%~dp0cli.js\" %*\r\n").unwrap();

        let request = "a & echo x > hacked.txt \"q\" %PATH%\n둘째 줄";
        let wait = |what: &str, done: &mut dyn FnMut() -> bool| {
            let start = Instant::now();
            while !done() {
                assert!(start.elapsed() < Duration::from_secs(40), "timed out: {what}");
                std::thread::sleep(Duration::from_millis(50));
            }
        };

        for stay in [false, true] {
            let _ = fs::remove_file(dir.join("got.txt"));
            let state = Arc::new(Mutex::new(DaemonState::default()));
            let (tx, events) = mpsc::channel();
            state.lock().unwrap().subscribers.insert(1, tx);
            let mail_state = Arc::clone(&state);
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_millis(400));
                collab::deliver(&mail_state);
            });
            let meta = SessionMeta {
                session_id: "w".into(),
                project_id: "p".into(),
                title: "Fake".into(),
                cwd: dir.to_string_lossy().into_owned(),
                command: Some(format!("\"{}\"", dir.join("fake cli.cmd").display())),
                worktree_path: None,
                worktree_branch: None,
                detected_url: None,
                status: None,
            model_args: Vec::new(),
            };
            let args: Vec<String> = if stay { vec!["stay".into()] } else { Vec::new() };
            spawn_in_daemon(Arc::clone(&state), meta, &args, Some((request.into(), Ask { reply_to: "x".into(), request: 1 })), 100, 30).unwrap();

            let (mut output, mut statuses, mut exit) = (String::new(), Vec::new(), None);
            let mut drain = |until: &str| loop {
                match events.recv_timeout(Duration::from_secs(40)) {
                    Ok(DaemonResponse::Output { data, .. }) => output.push_str(&data),
                    Ok(DaemonResponse::Status { update, .. }) => statuses.push(format!("{:?}/{:?}", update.status, update.source)),
                    Ok(DaemonResponse::Exit { code, .. }) => exit = Some(code),
                    Ok(_) => {}
                    Err(e) => panic!("waiting for {until}: {e}; output {output:?}, statuses {statuses:?}"),
                }
                if (until == "exit" && exit.is_some()) || (until != "exit" && output.contains(until)) {
                    break;
                }
            };

            if stay {
                drain("tick");
                // Closing it while it is still writing must not lock the others up.
                let closed = state.lock().unwrap().sessions.remove("w").unwrap();
                let closing = std::thread::spawn(move || drop(closed.end()));
                wait("close", &mut || closing.is_finished());
                assert!(state.try_lock().is_ok() || state.lock().is_ok());
                drain("exit");
            } else {
                drain("exit");
                assert_eq!(exit, Some(Some(3)));
                assert!(state.lock().unwrap().sessions.is_empty());
            }
            assert!(output.contains("HELLO 한글"), "{output:?}");
            assert!(!output.contains(ASK_CURSOR));
            assert!(statuses.iter().any(|s| s == "Idle/Osc"), "{statuses:?}");
            assert!(statuses.iter().any(|s| s == "Done/Osc"), "{statuses:?}");
            let got = fs::read_to_string(dir.join("got.txt")).unwrap();
            println!("typed in: {got:?}");
            assert!(got.contains(OSC_7501_REPLY), "no answer to the status question: {got:?}");
            assert!(got.contains("a & echo x > hacked.txt \"q\" %PATH%"), "{got:?}");
            assert!(got.contains("둘째 줄"), "{got:?}");
            assert!(!dir.join("hacked.txt").exists());
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn interrupted_sessions_survive_a_daemon_restart_and_are_taken_once() {
        let dir = std::env::temp_dir().join(format!("reynr-store-{}", Uuid::new_v4()));
        let store = dir.join("sessions.json");
        let meta = |id: &str, cwd: &Path| SessionMeta {
            session_id: id.into(),
            project_id: "p1".into(),
            title: "Claude Code".into(),
            cwd: cwd.to_string_lossy().into_owned(),
            command: Some("claude".into()),
            worktree_path: None,
            worktree_branch: None,
            detected_url: None,
            status: None,
            model_args: Vec::new(),
        };
        let before = DaemonState {
            interrupted: vec![meta("a", &dir), meta("b", &dir), meta("gone", &dir.join("x"))],
            store: Some(store.clone()),
            ..DaemonState::default()
        };
        before.save();

        let mut after = DaemonState {
            interrupted: load_interrupted(&store),
            store: Some(store.clone()),
            ..DaemonState::default()
        };
        assert_eq!(after.interrupted.len(), 2, "a deleted folder is skipped");
        assert_eq!(after.take_interrupted(&["a".into()]).len(), 1);
        assert!(after.take_interrupted(&["a".into()]).is_empty());
        let left = load_interrupted(&store);
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].session_id, "b");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&store).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn takes_a_command_line_apart() {
        assert_eq!(split_command("gemini"), ["gemini"]);
        assert_eq!(split_command("  aider --model  \"a b\" \"\""), ["aider", "--model", "a b", ""]);
        assert_eq!(split_command(r#""C:\My Tools\x.cmd" -v"#), [r"C:\My Tools\x.cmd", "-v"]);
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn unix_cli_uses_interactive_shell_with_boot_command() {
        let (_cmd, boot) = build_session_command(Some("claude"), &[]);
        assert_eq!(boot.as_deref(), Some("claude\r"));

        let (_cmd, resumed) = build_session_command(Some("claude"), &["--continue".into()]);
        assert_eq!(resumed.as_deref(), Some("claude --continue\r"));

        // The instruction itself never reaches the shell's command line.
        assert_eq!(prompt_args(Some("omp")), ["--", "\"$REYNR_PROMPT\""]);
        let args = prompt_args(Some("copilot"));
        let (_cmd, asked) = build_session_command(Some("copilot"), &args);
        assert_eq!(asked.as_deref(), Some("copilot -i \"$REYNR_PROMPT\"\r"));

        let (_shell_cmd, no_boot) = build_session_command(None, &[]);
        assert!(no_boot.is_none());
    }
}
