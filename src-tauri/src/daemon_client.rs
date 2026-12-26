use crate::collab::{AgentRole, BoardAction, CollabAction, HandedOver, Note};
use crate::daemon::{
    read_endpoint, read_legacy_endpoint, DaemonEndpoint, DaemonRequest, DaemonResponse, SessionMeta};
use crate::pty::{PtyExitEvent, PtyOutputEvent, PtyProgramEvent, PtyStatusEvent, PtyUrlEvent};
use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::process::{Command, Stdio};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

#[derive(Debug, Clone, Serialize)]
pub struct AttachedSession {
    pub session_id: String,
    pub data: String,
    pub meta: SessionMeta,
}

struct ActiveConn {
    writer: TcpStream,
    reply_rx: Receiver<DaemonResponse>,
    /// Left running by another version of the app.
    outdated: bool,
}

#[derive(Default)]
pub struct DaemonClient {
    conn: Arc<Mutex<Option<ActiveConn>>>,
}

pub(crate) fn try_connect(ep: &DaemonEndpoint) -> Option<(TcpStream, BufReader<TcpStream>)> {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], ep.port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(500)).ok()?;
    let auth = serde_json::to_string(&DaemonRequest::Auth {
        token: ep.token.clone(),
    })
    .ok()?;
    stream.write_all(format!("{auth}\n").as_bytes()).ok()?;
    stream.flush().ok()?;

    let mut reader = BufReader::new(stream.try_clone().ok()?);
    let mut line = String::new();
    if reader.read_line(&mut line).ok()? == 0 {
        return None;
    }
    match serde_json::from_str::<DaemonResponse>(line.trim()).ok()? {
        DaemonResponse::Ok { .. } => Some((stream, reader)),
        _ => None,
    }
}

fn spawn_detached_daemon() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| format!("Failed to locate executable: {e}"))?;
    let mut cmd = Command::new(exe);
    cmd.arg("--daemon")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        const DETACHED_PROCESS: u32 = 0x00000008;
        cmd.creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS);
    }

    cmd.spawn()
        .map_err(|e| format!("Failed to spawn reynr --daemon: {e}"))?;
    Ok(())
}

fn establish_connection(app: AppHandle) -> Result<ActiveConn, String> {
    let current_ver = env!("CARGO_PKG_VERSION");

    // 1. Try existing daemon endpoints first. A daemon left by Kitdeck (the former app name) is
    // never "current": it is kept while it has sessions and replaced once idle.
    let existing = [(read_endpoint(), false), (read_legacy_endpoint(), true)];
    for (ep, is_legacy) in existing
        .into_iter()
        .filter_map(|(ep, is_legacy)| ep.map(|ep| (ep, is_legacy)))
    {
        if let Some((mut writer, mut reader)) = try_connect(&ep) {
            if !is_legacy && ep.version.as_deref() == Some(current_ver) {
                return Ok(start_reader_loop(app, writer, reader, false));
            }
            // Older daemon detected (e.g. after upgrading Reynr).
            // Only replace it automatically if it has 0 active sessions so running work is never lost.
            let list_req = serde_json::to_string(&DaemonRequest::ListSessions).unwrap_or_default();
            let is_idle = writer
                .write_all(format!("{list_req}\n").as_bytes())
                .and_then(|_| writer.flush())
                .ok()
                .and_then(|_| {
                    let mut line = String::new();
                    reader.read_line(&mut line).ok()?;
                    match serde_json::from_str::<DaemonResponse>(line.trim()).ok()? {
                        DaemonResponse::Sessions { sessions } => Some(sessions.is_empty()),
                        _ => None,
                    }
                })
                .unwrap_or(false);

            if is_idle {
                let stop_req = serde_json::to_string(&DaemonRequest::Shutdown).unwrap_or_default();
                let _ = writer.write_all(format!("{stop_req}\n").as_bytes());
                let _ = writer.flush();
                drop(writer);
                drop(reader);
                std::thread::sleep(Duration::from_millis(120));
            } else {
                return Ok(start_reader_loop(app, writer, reader, true));
            }
        }
    }

    // 2. Otherwise launch a detached `--daemon` process and wait briefly for it to bind.
    spawn_detached_daemon()?;
    let deadline = Instant::now() + Duration::from_secs(4);
    while Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(80));
        if let Some(ep) = read_endpoint() {
            if ep.version.as_deref() == Some(current_ver) {
                if let Some((writer, reader)) = try_connect(&ep) {
                    return Ok(start_reader_loop(app, writer, reader, false));
                }
            }
        }
    }

    Err("reynr:daemon-unreachable".to_string())
}

fn start_reader_loop(
    app: AppHandle,
    writer: TcpStream,
    mut reader: BufReader<TcpStream>,
    outdated: bool,
) -> ActiveConn {
    let (reply_tx, reply_rx): (Sender<DaemonResponse>, Receiver<DaemonResponse>) = mpsc::channel();

    std::thread::spawn(move || {
        let mut line = String::new();
        loop {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let Ok(msg) = serde_json::from_str::<DaemonResponse>(line.trim()) else {
                        continue;
                    };
                    match msg {
                        DaemonResponse::Output { session_id, data } => {
                            let _ = app.emit("pty-output", PtyOutputEvent { session_id, data });
                        }
                        DaemonResponse::Status { session_id, update } => {
                            let _ = app.emit("pty-status", PtyStatusEvent { session_id, update });
                        }
                        DaemonResponse::Url { session_id, url } => {
                            let _ = app.emit("pty-url", PtyUrlEvent { session_id, url });
                        }
                        DaemonResponse::Program { session_id, command } => {
                            let _ = app.emit("pty-program", PtyProgramEvent { session_id, command });
                        }
                        DaemonResponse::Exit { session_id, code } => {
                            let _ = app.emit("pty-exit", PtyExitEvent { session_id, code });
                        }
                        DaemonResponse::Spawned { meta } => {
                            let _ = app.emit("session-spawned", meta);
                        }
                        DaemonResponse::HistorySaved { session_id } => {
                            let _ = app.emit("history-saved", session_id);
                        }
                        DaemonResponse::BoardChanged { project_id } => {
                            let _ = app.emit("board-changed", project_id);
                        }
                        other => {
                            let _ = reply_tx.send(other);
                        }
                    }
                }
            }
        }
    });

    ActiveConn { writer, reply_rx, outdated }
}

impl DaemonClient {
    fn send_and_recv(
        &self,
        app: &AppHandle,
        req: &DaemonRequest,
        expect_reply: bool,
    ) -> Result<Option<DaemonResponse>, String> {
        let mut guard = self.conn.lock().map_err(|e| e.to_string())?;
        if guard.is_none() {
            *guard = Some(establish_connection(app.clone())?);
        }

        // Whatever has come by now answers nothing that is still waited for.
        if let Some(conn) = guard.as_ref() {
            while conn.reply_rx.try_recv().is_ok() {}
        }

        let payload = format!(
            "{}\n",
            serde_json::to_string(req).map_err(|e| e.to_string())?
        );

        let write_ok = if let Some(conn) = guard.as_mut() {
            conn.writer
                .write_all(payload.as_bytes())
                .and_then(|_| conn.writer.flush())
                .is_ok()
        } else {
            false
        };

        // Reconnect once transparently if the previous daemon socket dropped.
        if !write_ok {
            *guard = Some(establish_connection(app.clone())?);
            let conn = guard.as_mut().ok_or("Daemon connection unavailable")?;
            conn.writer
                .write_all(payload.as_bytes())
                .and_then(|_| conn.writer.flush())
                .map_err(|e| format!("Failed to write to daemon: {e}"))?;
        }

        if !expect_reply {
            return Ok(None);
        }

        let conn = guard.as_mut().ok_or("Daemon connection unavailable")?;
        reply_to(req, &conn.reply_rx, Duration::from_secs(5)).map(Some)
    }
}

/// The daemon answers in order, but not only what is waited for: one that came too late, or that a key
/// was typed into a task that is gone. Taken for the answer, it would shift all that follow by one.
fn reply_to(req: &DaemonRequest, replies: &Receiver<DaemonResponse>, patience: Duration) -> Result<DaemonResponse, String> {
    let end = Instant::now() + patience;
    loop {
        let left = end.saturating_duration_since(Instant::now());
        let reply = replies.recv_timeout(left).map_err(|_| "reynr:daemon-timeout".to_string())?;
        if answers(req, &reply) {
            return Ok(reply);
        }
    }
}

fn answers(req: &DaemonRequest, reply: &DaemonResponse) -> bool {
    use DaemonRequest as Q;
    use DaemonResponse as A;
    match (req, reply) {
        // Older daemons say this about a key for a task that was closed.
        (Q::Attach { session_id } | Q::Submit { session_id, .. } | Q::Prompt { session_id, .. }, A::Error { error }) => {
            error.strip_prefix("Session not found: ").is_none_or(|id| id == session_id)
        }
        (_, A::Error { error }) => !error.starts_with("Session not found: "),
        (Q::ListSessions | Q::ListInterrupted | Q::TakeInterrupted { .. }, _) => matches!(reply, A::Sessions { .. }),
        (Q::Attach { session_id: asked }, _) => matches!(reply, A::Replay { session_id, .. } if session_id == asked),
        (Q::Collab { .. }, _) => matches!(reply, A::Collab { .. }),
        (Q::Board { .. }, _) => matches!(reply, A::Board { .. }),
        _ => matches!(reply, A::Ok { .. }),
    }
}

#[cfg(test)]
mod reply_tests {
    use super::*;

    #[test]
    fn an_answer_nobody_waits_for_is_not_taken_for_the_next_one() {
        let (tx, rx) = mpsc::channel();
        let prompt = DaemonRequest::Prompt { session_id: "a".into(), text: "hi".into(), guide: false, after_draft: false };
        let short = Duration::from_millis(50);
        tx.send(DaemonResponse::Error { error: "Session not found: closed".into() }).unwrap();
        tx.send(DaemonResponse::Sessions { sessions: vec![] }).unwrap();
        tx.send(DaemonResponse::Ok { message: None }).unwrap();
        assert!(matches!(reply_to(&prompt, &rx, short), Ok(DaemonResponse::Ok { .. })));

        tx.send(DaemonResponse::Ok { message: None }).unwrap();
        tx.send(DaemonResponse::Sessions { sessions: vec![] }).unwrap();
        assert!(matches!(reply_to(&DaemonRequest::ListSessions, &rx, short), Ok(DaemonResponse::Sessions { .. })));

        // Its own errors are still told.
        tx.send(DaemonResponse::Error { error: "reynr:prompt-draft".into() }).unwrap();
        assert!(matches!(reply_to(&prompt, &rx, short), Ok(DaemonResponse::Error { .. })));
        tx.send(DaemonResponse::Error { error: "Session not found: a".into() }).unwrap();
        assert!(matches!(reply_to(&prompt, &rx, short), Ok(DaemonResponse::Error { .. })));
        assert_eq!(reply_to(&prompt, &rx, short).unwrap_err(), "reynr:daemon-timeout");
    }
}

async fn request_sessions(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    req: DaemonRequest,
) -> Result<Vec<SessionMeta>, String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        match c.send_and_recv(&app, &req, true)? {
            Some(DaemonResponse::Sessions { sessions }) => Ok(sessions),
            Some(DaemonResponse::Error { error }) => Err(error),
            _ => Ok(Vec::new()),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn list_sessions(
    app: AppHandle,
    client: State<'_, DaemonClient>,
) -> Result<Vec<SessionMeta>, String> {
    request_sessions(app, client, DaemonRequest::ListSessions).await
}

#[tauri::command]
pub async fn list_interrupted_sessions(
    app: AppHandle,
    client: State<'_, DaemonClient>,
) -> Result<Vec<SessionMeta>, String> {
    request_sessions(app, client, DaemonRequest::ListInterrupted).await
}

#[tauri::command]
pub async fn take_interrupted_sessions(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    session_ids: Vec<String>,
) -> Result<Vec<SessionMeta>, String> {
    request_sessions(app, client, DaemonRequest::TakeInterrupted { session_ids }).await
}

#[tauri::command]
pub async fn spawn_session(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    session_id: String,
    project_id: Option<String>,
    title: Option<String>,
    cwd: String,
    command: Option<String>,
    args: Option<Vec<String>>,
    model_args: Option<Vec<String>>,
    worktree_path: Option<String>,
    worktree_branch: Option<String>,
    cols: u16,
    rows: u16,
    collab: Option<bool>,
    usage: Option<bool>,
) -> Result<(), String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        let req = DaemonRequest::Spawn {
            session_id,
            project_id: project_id.unwrap_or_default(),
            title: title.unwrap_or_else(|| "Terminal".to_string()),
            cwd,
            command,
            args: args.unwrap_or_default(),
            model_args: model_args.unwrap_or_default(),
            worktree_path,
            worktree_branch,
            cols,
            rows,
            collab: collab.unwrap_or(false),
            usage: usage.unwrap_or(false),
        };
        match c.send_and_recv(&app, &req, true)? {
            Some(DaemonResponse::Ok { .. }) => Ok(()),
            Some(DaemonResponse::Error { error }) => Err(error),
            _ => Err("Unexpected daemon response".to_string()),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn attach_session(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    session_id: String,
) -> Result<AttachedSession, String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        match c.send_and_recv(&app, &DaemonRequest::Attach { session_id }, true)? {
            Some(DaemonResponse::Replay {
                session_id,
                data,
                meta,
            }) => Ok(AttachedSession {
                session_id,
                data,
                meta,
            }),
            Some(DaemonResponse::Error { error }) => Err(error),
            _ => Err("Unexpected daemon response".to_string()),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn write_session(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        c.send_and_recv(&app, &DaemonRequest::Write { session_id, data }, false)?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn resize_session(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        c.send_and_recv(
            &app,
            &DaemonRequest::Resize {
                session_id,
                cols,
                rows,
            },
            false,
        )?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn kill_session(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    session_id: String,
) -> Result<(), String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        let _ = c.send_and_recv(&app, &DaemonRequest::Kill { session_id }, true);
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn shutdown_daemon(
    app: AppHandle,
    client: State<'_, DaemonClient>,
) -> Result<(), String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        c.send_and_recv(&app, &DaemonRequest::Shutdown, true)?;
        // Its last events must not reach sessions that are started again under the same id.
        if let Ok(mut guard) = c.conn.lock() {
            if let Some(conn) = guard.take() {
                let deadline = Instant::now() + Duration::from_secs(3);
                while let Some(left) = deadline.checked_duration_since(Instant::now()) {
                    if let Err(mpsc::RecvTimeoutError::Disconnected) = conn.reply_rx.recv_timeout(left) {
                        break;
                    }
                }
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

/// Whether the sessions run in a daemon that an older version of the app left running.
#[tauri::command]
pub async fn daemon_outdated(app: AppHandle, client: State<'_, DaemonClient>) -> Result<bool, String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = conn.lock().map_err(|e| e.to_string())?;
        if guard.is_none() {
            *guard = Some(establish_connection(app)?);
        }
        Ok(guard.as_ref().is_some_and(|c| c.outdated))
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn set_collab(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    project_ids: Vec<String>,
    korean: bool,
    roles: Vec<AgentRole>,
) -> Result<(), String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        match c.send_and_recv(&app, &DaemonRequest::SetCollab { project_ids, korean, roles }, true)? {
            Some(DaemonResponse::Error { error }) => Err(error),
            _ => Ok(()),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

/// Send text to the program in a terminal, but never to its shell.
#[tauri::command]
pub async fn submit_session(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        match c.send_and_recv(&app, &DaemonRequest::Submit { session_id, data }, true)? {
            Some(DaemonResponse::Ok { .. }) => Ok(()),
            Some(DaemonResponse::Error { error }) => Err(error),
            _ => Err("Unexpected daemon response".to_string()),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

/// Type a question from the answers page into its agent.
#[tauri::command]
pub async fn prompt_session(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    session_id: String,
    text: String,
    guide: bool,
    after_draft: bool,
) -> Result<(), String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        match c.send_and_recv(&app, &DaemonRequest::Prompt { session_id, text, guide, after_draft }, true)? {
            Some(DaemonResponse::Ok { .. }) => Ok(()),
            Some(DaemonResponse::Error { error }) => Err(error),
            _ => Err("Unexpected daemon response".to_string()),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

/// Hand work from one task to another agent, on behalf of the user.
#[tauri::command]
pub async fn collab_request(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    from: String,
    action: CollabAction,
) -> Result<String, String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        let request = DaemonRequest::Collab { from, action, by_user: true };
        match c.send_and_recv(&app, &request, true)? {
            Some(DaemonResponse::Collab { text }) => Ok(text),
            Some(DaemonResponse::Error { error }) => Err(error),
            _ => Err("Unexpected daemon response".to_string()),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[derive(serde::Serialize)]
pub struct TeamBoard {
    requests: Vec<HandedOver>,
    notes: Vec<Note>,
    guided: Vec<String>,
}

/// What the tasks of a project asked each other and their shared notes, after an optional change.
#[tauri::command]
pub async fn team_board(
    app: AppHandle,
    client: State<'_, DaemonClient>,
    project_id: String,
    action: Option<BoardAction>,
) -> Result<TeamBoard, String> {
    let conn = Arc::clone(&client.conn);
    tauri::async_runtime::spawn_blocking(move || {
        let c = DaemonClient { conn };
        match c.send_and_recv(&app, &DaemonRequest::Board { project_id, action }, true)? {
            Some(DaemonResponse::Board { requests, notes, guided }) => Ok(TeamBoard { requests, notes, guided }),
            Some(DaemonResponse::Error { error }) => Err(error),
            _ => Err("Unexpected daemon response".to_string()),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}
