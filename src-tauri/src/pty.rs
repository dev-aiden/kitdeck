use crate::osc::StatusUpdate;
use serde::Serialize;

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
pub struct PtyProgramEvent {
    pub session_id: String,
    pub command: Option<String>,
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
pub fn is_directory(path: String) -> bool {
    std::path::Path::new(&path).is_dir()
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


#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(not(target_os = "windows"))]
    use portable_pty::{native_pty_system, CommandBuilder, PtySize};
    #[cfg(not(target_os = "windows"))]
    use std::io::Read;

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
            c.args(["-c", "printf 'reynr-한글-ok\\n'"]);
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
        assert!(output.contains("reynr-"));
        assert!(output.contains("-ok"));
    }
}
