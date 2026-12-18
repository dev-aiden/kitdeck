use crate::cli::resolved_path;
use crate::osc::{detect_heuristic_prompt, extract_local_url, parse_osc_7501, StatusUpdate};
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

struct PtyHandle {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

#[derive(Default)]
pub struct PtyManager {
    sessions: Arc<Mutex<HashMap<String, PtyHandle>>>,
}

impl PtyManager {
    /// Terminate every active PTY child process cleanly (called on app exit).
    pub fn kill_all(&self) {
        if let Ok(mut guard) = self.sessions.lock() {
            for (_, mut handle) in guard.drain() {
                let _ = handle.killer.kill();
            }
        }
    }
}

impl Drop for PtyManager {
    fn drop(&mut self) {
        self.kill_all();
    }
}

#[derive(Clone, Serialize)]
pub struct PtyOutputEvent {
    pub session_id: String,
    pub data: String,
}

#[derive(Clone, Serialize)]
pub struct PtyStatusEvent {
    pub session_id: String,
    pub update: StatusUpdate,
}

#[derive(Clone, Serialize)]
pub struct PtyUrlEvent {
    pub session_id: String,
    pub url: String,
}

#[derive(Clone, Serialize)]
pub struct PtyExitEvent {
    pub session_id: String,
    pub code: Option<u32>,
}

fn default_shell() -> String {
    #[cfg(target_os = "windows")]
    {
        std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string())
    }
}

/// Decode complete UTF-8 sequences from `pending`, preserving any incomplete
/// trailing multi-byte sequence (e.g. a split 3-byte Hangul character) for the next read.
pub fn drain_valid_utf8(pending: &mut Vec<u8>) -> String {
    let mut out = String::new();
    loop {
        match std::str::from_utf8(pending) {
            Ok(valid) => {
                out.push_str(valid);
                pending.clear();
                break;
            }
            Err(err) => {
                let valid_up_to = err.valid_up_to();
                if valid_up_to > 0 {
                    // Safety: `valid_up_to` is guaranteed to be valid UTF-8.
                    out.push_str(std::str::from_utf8(&pending[..valid_up_to]).unwrap_or_default());
                }
                match err.error_len() {
                    Some(invalid_len) => {
                        out.push('\u{FFFD}');
                        pending.drain(..valid_up_to + invalid_len);
                    }
                    None => {
                        // Incomplete UTF-8 sequence at the end; keep for the next chunk.
                        if valid_up_to > 0 {
                            pending.drain(..valid_up_to);
                        }
                        break;
                    }
                }
            }
        }
    }
    out
}

#[tauri::command]
pub fn get_default_cwd() -> String {
    #[cfg(target_os = "windows")]
    let home = std::env::var("USERPROFILE").ok();
    #[cfg(not(target_os = "windows"))]
    let home = std::env::var("HOME").ok();

    home.or_else(|| {
        std::env::current_dir()
            .ok()
            .map(|p| p.to_string_lossy().into_owned())
    })
    .unwrap_or_else(|| ".".to_string())
}

#[tauri::command]
pub async fn spawn_session(
    app: AppHandle,
    manager: State<'_, PtyManager>,
    session_id: String,
    cwd: String,
    command: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let sessions_arc = Arc::clone(&manager.sessions);
    tauri::async_runtime::spawn_blocking(move || {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(4),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Failed to open PTY: {e}"))?;

        let program = command
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(crate::cli::resolve_command)
            .unwrap_or_else(default_shell);

        let mut cmd = CommandBuilder::new(program);
        cmd.cwd(cwd);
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
            .map_err(|e| format!("Failed to spawn session process: {e}"))?;
        let killer = child.clone_killer();

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("Failed to clone PTY reader: {e}"))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("Failed to acquire PTY writer: {e}"))?;

        {
            let mut sessions = sessions_arc.lock().map_err(|e| e.to_string())?;
            if let Some(mut old) = sessions.insert(
                session_id.clone(),
                PtyHandle {
                    master: pair.master,
                    writer,
                    killer,
                },
            ) {
                let _ = old.killer.kill();
            }
        }

        let sessions_ref = Arc::clone(&sessions_arc);
        let (tx, rx) = std::sync::mpsc::channel::<String>();
        let emit_app = app.clone();
        let emit_session_id = session_id.clone();

        // Emitter thread: coalesces bursts of PTY output into ~16ms (or 32KB) batches
        // so heavy build logs never saturate Tauri IPC or freeze xterm.js.
        std::thread::spawn(move || {
            use std::sync::mpsc::RecvTimeoutError;
            use std::time::{Duration, Instant};

            const FLUSH_INTERVAL: Duration = Duration::from_millis(16);
            const MAX_BATCH_BYTES: usize = 32 * 1024;

            let mut batch = String::new();
            let mut last_flush = Instant::now();

            loop {
                let timeout = if batch.is_empty() {
                    Duration::from_secs(60)
                } else {
                    FLUSH_INTERVAL.saturating_sub(last_flush.elapsed())
                };

                match rx.recv_timeout(timeout) {
                    Ok(chunk) => {
                        batch.push_str(&chunk);
                        if batch.len() >= MAX_BATCH_BYTES || last_flush.elapsed() >= FLUSH_INTERVAL
                        {
                            let data = std::mem::take(&mut batch);
                            let _ = emit_app.emit(
                                "pty-output",
                                PtyOutputEvent {
                                    session_id: emit_session_id.clone(),
                                    data,
                                },
                            );
                            last_flush = Instant::now();
                        }
                    }
                    Err(RecvTimeoutError::Timeout) => {
                        if !batch.is_empty() {
                            let data = std::mem::take(&mut batch);
                            let _ = emit_app.emit(
                                "pty-output",
                                PtyOutputEvent {
                                    session_id: emit_session_id.clone(),
                                    data,
                                },
                            );
                            last_flush = Instant::now();
                        }
                    }
                    Err(RecvTimeoutError::Disconnected) => {
                        if !batch.is_empty() {
                            let _ = emit_app.emit(
                                "pty-output",
                                PtyOutputEvent {
                                    session_id: emit_session_id.clone(),
                                    data: batch,
                                },
                            );
                        }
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
                                let _ = app.emit(
                                    "pty-url",
                                    PtyUrlEvent {
                                        session_id: session_id.clone(),
                                        url,
                                    },
                                );
                            }
                        }
                        let osc_updates = parse_osc_7501(&chunk);
                        if !osc_updates.is_empty() {
                            saw_osc = true;
                            for update in osc_updates {
                                let _ = app.emit(
                                    "pty-status",
                                    PtyStatusEvent {
                                        session_id: session_id.clone(),
                                        update,
                                    },
                                );
                            }
                        } else if !saw_osc {
                            if let Some(update) = detect_heuristic_prompt(&chunk) {
                                let _ = app.emit(
                                    "pty-status",
                                    PtyStatusEvent {
                                        session_id: session_id.clone(),
                                        update,
                                    },
                                );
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
            if let Ok(mut guard) = sessions_ref.lock() {
                guard.remove(&session_id);
            }
            let _ = app.emit("pty-exit", PtyExitEvent { session_id, code });
        });

        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub fn write_session(
    manager: State<'_, PtyManager>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    let mut sessions = manager.sessions.lock().map_err(|e| e.to_string())?;
    let handle = sessions
        .get_mut(&session_id)
        .ok_or_else(|| format!("Session not found: {session_id}"))?;
    handle
        .writer
        .write_all(data.as_bytes())
        .map_err(|e| format!("Failed to write to PTY: {e}"))?;
    handle
        .writer
        .flush()
        .map_err(|e| format!("Failed to flush PTY: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn resize_session(
    manager: State<'_, PtyManager>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let sessions = manager.sessions.lock().map_err(|e| e.to_string())?;
    let handle = sessions
        .get(&session_id)
        .ok_or_else(|| format!("Session not found: {session_id}"))?;
    handle
        .master
        .resize(PtySize {
            rows: rows.max(4),
            cols: cols.max(20),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("Failed to resize PTY: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn kill_session(manager: State<'_, PtyManager>, session_id: String) -> Result<(), String> {
    let mut sessions = manager.sessions.lock().map_err(|e| e.to_string())?;
    if let Some(mut handle) = sessions.remove(&session_id) {
        let _ = handle.killer.kill();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_split_korean_utf8_across_chunks() {
        let hangul = "한글 테스트".as_bytes();
        let mut pending = Vec::new();
        // Split right in the middle of the first 3-byte Hangul character '한'
        pending.extend_from_slice(&hangul[..2]);
        assert_eq!(drain_valid_utf8(&mut pending), "");
        assert_eq!(pending.len(), 2);

        pending.extend_from_slice(&hangul[2..]);
        assert_eq!(drain_valid_utf8(&mut pending), "한글 테스트");
        assert!(pending.is_empty());
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn spawns_and_reads_from_native_pty() {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: 24,
                cols: 80,
                pixel_width: 0,
                pixel_height: 0,
            })
            .expect("openpty");

        let cmd = {
            let mut c = CommandBuilder::new("/bin/sh");
            c.args(["-c", "printf 'kitdeck-한글-ok\\n'"]);
            c
        };

        let mut child = pair.slave.spawn_command(cmd).expect("spawn");
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().expect("reader");
        let master = pair.master;

        let read_handle = std::thread::spawn(move || {
            let mut output = String::new();
            let mut buf = [0u8; 1024];
            let mut pending = Vec::new();
            while let Ok(n) = reader.read(&mut buf) {
                if n == 0 {
                    break;
                }
                pending.extend_from_slice(&buf[..n]);
                output.push_str(&drain_valid_utf8(&mut pending));
            }
            output
        });

        let status = child.wait().expect("wait");
        drop(master);
        let output = read_handle.join().expect("reader thread");
        assert!(status.success());
        assert!(output.contains("kitdeck-"));
        assert!(output.contains("-ok"));
    }
}
