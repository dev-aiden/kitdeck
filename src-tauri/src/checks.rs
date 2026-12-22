//! Runs the check (test) command the user set for a project and reports how it ended.

use crate::cli::resolved_path;
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::Instant;

/// The end of the output is where failures are summed up.
const KEEP_OUTPUT_BYTES: u64 = 48 * 1024;

/// Process running in each folder.
static RUNNING: Mutex<Option<HashMap<String, u32>>> = Mutex::new(None);

#[derive(Debug, Clone, Serialize)]
pub struct CheckResult {
    pub ok: bool,
    pub code: Option<i32>,
    /// The user stopped it, so it says nothing about the code.
    pub stopped: bool,
    pub output: String,
    pub ms: u64,
}

#[cfg(not(target_os = "windows"))]
fn shell_command(command: &str) -> Command {
    use std::os::unix::process::CommandExt;
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string());
    let mut cmd = Command::new(shell);
    // Its own group, so that stopping it also stops what it started.
    cmd.args(["-lc", command]).process_group(0);
    cmd
}

#[cfg(target_os = "windows")]
fn shell_command(command: &str) -> Command {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let mut cmd = Command::new("cmd.exe");
    cmd.raw_arg(format!("/D /S /C \"{command}\"")).creation_flags(CREATE_NO_WINDOW);
    cmd
}

fn kill_tree(pid: u32) {
    #[cfg(not(target_os = "windows"))]
    let _ = Command::new("kill").args(["-TERM", "--", &format!("-{pid}")]).output();
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(0x08000000)
            .output();
    }
}

fn tail(path: &Path) -> String {
    let read = || -> std::io::Result<Vec<u8>> {
        let mut file = File::open(path)?;
        let len = file.metadata()?.len();
        file.seek(SeekFrom::Start(len.saturating_sub(KEEP_OUTPUT_BYTES)))?;
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        Ok(bytes)
    };
    String::from_utf8_lossy(&read().unwrap_or_default()).into_owned()
}

fn run_check_sync(project_dir: &str, command: &str) -> Result<CheckResult, String> {
    let dir = Path::new(project_dir);
    if !dir.is_dir() {
        return Err("reynr:project-not-found".to_string());
    }
    if command.trim().is_empty() {
        return Err("reynr:check-command-empty".to_string());
    }
    let log = std::env::temp_dir().join(format!("reynr-check-{}", uuid::Uuid::new_v4()));
    let started = Instant::now();
    let mut child = {
        let mut running = RUNNING.lock().map_err(|e| e.to_string())?;
        let running = running.get_or_insert_with(HashMap::new);
        if running.contains_key(project_dir) {
            return Err("reynr:check-already-running".to_string());
        }
        let out = File::create(&log).map_err(|e| e.to_string())?;
        let err = out.try_clone().map_err(|e| e.to_string())?;
        let child = shell_command(command.trim())
            .current_dir(dir)
            .env("PATH", resolved_path())
            .stdin(Stdio::null())
            .stdout(out)
            .stderr(err)
            .spawn()
            .map_err(|e| format!("reynr:check-start-failed: {e}"))?;
        running.insert(project_dir.to_string(), child.id());
        child
    };
    let status = child.wait();
    let stopped = RUNNING
        .lock()
        .ok()
        .and_then(|mut r| r.as_mut().and_then(|r| r.remove(project_dir)))
        .is_none();
    let output = tail(&log);
    let _ = fs::remove_file(&log);
    let status = status.map_err(|e| e.to_string())?;
    Ok(CheckResult {
        ok: status.success() && !stopped,
        code: status.code(),
        stopped,
        output,
        ms: started.elapsed().as_millis() as u64,
    })
}

#[tauri::command]
pub async fn run_check(project_dir: String, command: String) -> Result<CheckResult, String> {
    tauri::async_runtime::spawn_blocking(move || run_check_sync(&project_dir, &command))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn stop_check(project_dir: String) {
    let pid = RUNNING.lock().ok().and_then(|mut r| r.as_mut().and_then(|r| r.remove(&project_dir)));
    if let Some(pid) = pid {
        let _ = tauri::async_runtime::spawn_blocking(move || kill_tree(pid)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> String {
        let dir = std::env::temp_dir().join(format!("reynr-check-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir.to_string_lossy().into_owned()
    }

    #[test]
    fn reports_success_failure_and_output() {
        let dir = folder();
        let passed = run_check_sync(&dir, "echo \"all good\"").unwrap();
        assert!(passed.ok && passed.output.contains("all good"), "{passed:?}");
        let failed = run_check_sync(&dir, "echo broken 1>&2 && exit 3").unwrap();
        assert!(!failed.ok && !failed.stopped && failed.output.contains("broken"), "{failed:?}");
        assert_eq!(failed.code, Some(3));
        assert!(run_check_sync(&dir, "  ").is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn stops_with_everything_it_started() {
        let dir = folder();
        let waiting = if cfg!(windows) { "ping -n 60 127.0.0.1" } else { "sleep 60; echo late" };
        let run = {
            let dir = dir.clone();
            std::thread::spawn(move || run_check_sync(&dir, waiting).unwrap())
        };
        let started = Instant::now();
        while !RUNNING.lock().unwrap().as_ref().is_some_and(|r| r.contains_key(&dir)) {
            assert!(started.elapsed().as_secs() < 10);
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert!(run_check_sync(&dir, "echo twice").is_err());
        tauri::async_runtime::block_on(stop_check(dir.clone()));
        let result = run.join().unwrap();
        assert!(result.stopped && !result.ok);
        assert!(started.elapsed().as_secs() < 30);
        let _ = fs::remove_dir_all(dir);
    }
}
