#[cfg(target_os = "windows")]
use crate::cli::resolve_command;
use crate::cli::resolved_path;
use crate::osc::{detect_heuristic_prompt, extract_local_url, parse_osc_7501, StatusUpdate};
use crate::pty::drain_valid_utf8;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use uuid::Uuid;

const MAX_REPLAY_BYTES: usize = 64 * 1024;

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
        worktree_path: Option<String>,
        worktree_branch: Option<String>,
        cols: u16,
        rows: u16,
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
    Url {
        session_id: String,
        url: String,
    },
    Exit {
        session_id: String,
        code: Option<u32>,
    },
}

struct ReplayBuffer {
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

    fn snapshot(&self) -> String {
        let mut out = String::with_capacity(self.total_bytes);
        for c in &self.chunks {
            out.push_str(c);
        }
        out
    }
}

struct LiveSession {
    meta: SessionMeta,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    replay: ReplayBuffer,
}

#[derive(Default)]
struct DaemonState {
    sessions: HashMap<String, LiveSession>,
    subscribers: HashMap<u64, Sender<DaemonResponse>>,
    next_sub_id: u64,
}

impl DaemonState {
    fn broadcast(&mut self, msg: DaemonResponse) {
        self.subscribers.retain(|_, tx| tx.send(msg.clone()).is_ok());
    }

    fn kill_all(&mut self) {
        for (_, mut sess) in self.sessions.drain() {
            let _ = sess.killer.kill();
        }
    }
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

/// Returns `(CommandBuilder, Option<String>)` where the optional string is an
/// initial command line to send into the interactive login shell once it starts.
fn build_session_command(command: Option<&str>) -> (CommandBuilder, Option<String>) {
    let trimmed = command.map(str::trim).filter(|s| !s.is_empty());

    #[cfg(target_os = "windows")]
    {
        let program = trimmed.map(resolve_command).unwrap_or_else(|| {
            std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
        });
        (CommandBuilder::new(program), None)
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
                (cmd, Some(format!("{raw}\r")))
            }
        }
    }
}

fn spawn_in_daemon(
    state: Arc<Mutex<DaemonState>>,
    req: SessionMeta,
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

    let (mut cmd, initial_command) = build_session_command(req.command.as_deref());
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

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("Failed to clone PTY reader: {e}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("Failed to acquire PTY writer: {e}"))?;

    let session_id = req.session_id.clone();
    {
        let mut guard = state.lock().map_err(|e| e.to_string())?;
        if let Some(mut old) = guard.sessions.insert(
            session_id.clone(),
            LiveSession {
                meta: req,
                master: pair.master,
                writer,
                killer,
                replay: ReplayBuffer::new(),
            },
        ) {
            let _ = old.killer.kill();
        }
    }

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
        let mut last_url: Option<String> = None;

        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    pending.extend_from_slice(&buf[..n]);
                    let chunk = drain_valid_utf8(&mut pending);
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
                    let osc_updates = parse_osc_7501(&chunk);
                    if !osc_updates.is_empty() {
                        saw_osc = true;
                        if let Ok(mut guard) = state_ref.lock() {
                            for update in osc_updates {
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
        let code = child.wait().ok().map(|s| s.exit_code());
        if let Ok(mut guard) = state_ref.lock() {
            guard.sessions.remove(&session_id);
            guard.broadcast(DaemonResponse::Exit { session_id, code });
        }
    });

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
                    DaemonRequest::Spawn {
                        session_id,
                        project_id,
                        title,
                        cwd,
                        command,
                        worktree_path,
                        worktree_branch,
                        cols,
                        rows,
                    } => {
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
                        };
                        match spawn_in_daemon(Arc::clone(&state), meta, cols, rows) {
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
                        let res = state
                            .lock()
                            .map_err(|e| e.to_string())
                            .and_then(|mut g| {
                                let sess = g
                                    .sessions
                                    .get_mut(&session_id)
                                    .ok_or_else(|| format!("Session not found: {session_id}"))?;
                                sess.writer
                                    .write_all(data.as_bytes())
                                    .map_err(|e| e.to_string())?;
                                sess.writer.flush().map_err(|e| e.to_string())
                            });
                        if let Err(e) = res {
                            let _ = sub_tx.send(DaemonResponse::Error { error: e });
                        }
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
                        if let Ok(mut g) = state.lock() {
                            if let Some(mut sess) = g.sessions.remove(&session_id) {
                                let _ = sess.killer.kill();
                            }
                        }
                        let _ = sub_tx.send(DaemonResponse::Ok { message: None });
                    }
                    DaemonRequest::Shutdown => {
                        if let Ok(mut g) = state.lock() {
                            g.kill_all();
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
    if let Err(e) = write_endpoint(&endpoint) {
        eprintln!("reynr-daemon write_endpoint failed: {e}");
        return;
    }

    let state = Arc::new(Mutex::new(DaemonState::default()));
    let (shutdown_tx, shutdown_rx) = mpsc::channel::<()>();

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
                worktree_path: None,
                worktree_branch: None,
                cols: 80,
                rows: 24,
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
            let list = serde_json::to_string(&DaemonRequest::ListSessions).unwrap();
            s2.write_all(format!("{list}\n").as_bytes()).unwrap();
            let mut line = String::new();
            loop {
                line.clear();
                r2.read_line(&mut line).unwrap();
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

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn unix_cli_uses_interactive_shell_with_boot_command() {
        let (_cmd, boot) = build_session_command(Some("claude"));
        assert_eq!(boot.as_deref(), Some("claude\r"));

        let (_shell_cmd, no_boot) = build_session_command(None);
        assert!(no_boot.is_none());
    }
}
