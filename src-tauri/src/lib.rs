use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, WebviewUrl, WebviewWindowBuilder};

mod cli;
mod daemon;
mod daemon_client;
mod files;
mod gh;
mod git;
mod osc;
mod pty;

/// Entry point for the headless local daemon (`kitdeck --daemon`).
pub fn run_daemon() {
    daemon::run_daemon();
}

/// Open a new Kitdeck window focused on a specific project (for dual-monitor workflows).
#[tauri::command]
async fn open_project_window(
    app: AppHandle,
    project_id: String,
    project_name: String,
) -> Result<(), String> {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let label = format!("proj-{ts}");
    let url = WebviewUrl::App(PathBuf::from(format!("index.html?project={project_id}")));

    WebviewWindowBuilder::new(&app, label, url)
        .title(format!("Kitdeck — {project_name}"))
        .inner_size(1280.0, 820.0)
        .min_inner_size(900.0, 580.0)
        .resizable(true)
        .build()
        .map_err(|e| format!("Failed to open project window: {e}"))?;

    Ok(())
}

/// Launch the sister app Kitroom (optionally focused on `project_dir` via `--project`).
/// Returns `"opened"` if launched, or `"not_installed"` if Kitroom was not found on this machine.
#[tauri::command]
async fn open_in_kitroom(project_dir: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "macos")]
        {
            let mut candidates = vec![PathBuf::from("/Applications/Kitroom.app")];
            if let Ok(home) = std::env::var("HOME") {
                candidates.push(PathBuf::from(home).join("Applications/Kitroom.app"));
            }
            let Some(app_path) = candidates.into_iter().find(|p| p.exists()) else {
                return Ok("not_installed".to_string());
            };
            let mut cmd = Command::new("open");
            cmd.arg("-a").arg(app_path);
            if let Some(dir) = project_dir.as_deref().filter(|s| !s.is_empty()) {
                cmd.args(["--args", "--project", dir]);
            }
            cmd.spawn()
                .map_err(|e| format!("Failed to launch Kitroom: {e}"))?;
            Ok("opened".to_string())
        }

        #[cfg(target_os = "windows")]
        {
            let mut candidates = Vec::new();
            if let Ok(local) = std::env::var("LOCALAPPDATA") {
                candidates.push(PathBuf::from(local).join("Programs\\Kitroom\\Kitroom.exe"));
            }
            if let Ok(pf) = std::env::var("ProgramFiles") {
                candidates.push(PathBuf::from(pf).join("Kitroom\\Kitroom.exe"));
            }
            let exe = candidates
                .into_iter()
                .find(|p| p.is_file())
                .or_else(|| which::which("kitroom").ok());
            let Some(exe_path) = exe else {
                return Ok("not_installed".to_string());
            };
            let mut cmd = Command::new(exe_path);
            if let Some(dir) = project_dir.as_deref().filter(|s| !s.is_empty()) {
                cmd.args(["--project", dir]);
            }
            cmd.spawn()
                .map_err(|e| format!("Failed to launch Kitroom: {e}"))?;
            Ok("opened".to_string())
        }

        #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
        {
            let Ok(exe_path) = which::which("kitroom") else {
                return Ok("not_installed".to_string());
            };
            let mut cmd = Command::new(exe_path);
            if let Some(dir) = project_dir.as_deref().filter(|s| !s.is_empty()) {
                cmd.args(["--project", dir]);
            }
            cmd.spawn()
                .map_err(|e| format!("Failed to launch Kitroom: {e}"))?;
            Ok("opened".to_string())
        }
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(daemon_client::DaemonClient::default())
        .invoke_handler(tauri::generate_handler![
            open_project_window,
            open_in_kitroom,
            cli::detect_clis,
            git::git_status,
            git::git_file_diff,
            git::git_init_repo,
            git::git_create_checkpoint,
            git::git_list_checkpoints,
            git::git_restore_checkpoint,
            git::git_create_worktree,
            git::git_merge_worktree,
            git::git_remove_worktree,
            git::git_commit_and_push,
            gh::gh_pr_status,
            gh::gh_create_pr,
            gh::gh_fetch_pr_comments,
            files::list_project_files,
            files::read_project_file,
            files::search_project_text,
            pty::get_default_cwd,
            daemon_client::list_sessions,
            daemon_client::spawn_session,
            daemon_client::attach_session,
            daemon_client::write_session,
            daemon_client::resize_session,
            daemon_client::kill_session,
            daemon_client::shutdown_daemon,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kitdeck");
}
