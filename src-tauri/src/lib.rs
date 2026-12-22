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
mod migrate;
mod osc;
mod pty;

/// Entry point for the headless local daemon (`reynr --daemon`).
pub fn run_daemon() {
    daemon::run_daemon();
}

/// Open a new Reynr window focused on a specific project (for dual-monitor workflows).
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
        .title(format!("Reynr — {project_name}"))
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

/// 미리보기 전에 로컬 개발 서버 포트가 열려 있는지 확인한다 (localhost 전용, 0.8초 제한).
#[tauri::command]
async fn probe_local_port(port: u16) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        use std::net::{SocketAddr, TcpStream};
        use std::time::Duration;
        let addrs: [SocketAddr; 2] = [
            SocketAddr::from(([127, 0, 0, 1], port)),
            SocketAddr::from(([0, 0, 0, 0, 0, 0, 0, 1], port)),
        ];
        addrs
            .iter()
            .any(|addr| TcpStream::connect_timeout(addr, Duration::from_millis(800)).is_ok())
    })
    .await
    .unwrap_or(false)
}

/// macOS 기본 메뉴의 "Close Window"(⌘W)는 창 하나뿐인 Reynr 에서는 앱을 끄는 것과 같다.
/// 터미널 앱처럼 ⌘W 는 현재 탭(세션)만 닫고, 창 닫기는 ⇧⌘W 로 옮긴 메뉴를 직접 만든다.
#[cfg(target_os = "macos")]
fn build_macos_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};

    let app_menu = Submenu::with_items(
        app,
        "Reynr",
        true,
        &[
            &PredefinedMenuItem::about(app, None, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &MenuItem::with_id(app, MENU_CLOSE_TAB, "Close Tab", true, Some("CmdOrCtrl+W"))?,
            &MenuItem::with_id(
                app,
                MENU_CLOSE_WINDOW,
                "Close Window",
                true,
                Some("CmdOrCtrl+Shift+W"),
            )?,
        ],
    )?;
    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view_menu = Submenu::with_items(
        app,
        "View",
        true,
        &[&PredefinedMenuItem::fullscreen(app, None)?],
    )?;
    let window_menu = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
        ],
    )?;
    Menu::with_items(
        app,
        &[&app_menu, &file_menu, &edit_menu, &view_menu, &window_menu],
    )
}

#[cfg(target_os = "macos")]
const MENU_CLOSE_TAB: &str = "close-tab";
#[cfg(target_os = "macos")]
const MENU_CLOSE_WINDOW: &str = "close-window";

#[cfg(target_os = "macos")]
fn handle_menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    use tauri::{Emitter, Manager};

    let Some(window) = app
        .webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false))
    else {
        return;
    };
    match event.id().as_ref() {
        MENU_CLOSE_TAB => {
            let _ = app.emit_to(window.label(), "menu-close-tab", ());
        }
        MENU_CLOSE_WINDOW => {
            let _ = window.close();
        }
        _ => {}
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Must run before the webview opens its storage.
    migrate::migrate_webview_storage();

    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(build_macos_menu)
        .on_menu_event(handle_menu_event);

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(daemon_client::DaemonClient::default())
        .invoke_handler(tauri::generate_handler![
            open_project_window,
            open_in_kitroom,
            probe_local_port,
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
            files::search_project_files,
            files::write_project_file,
            pty::get_default_cwd,
            daemon_client::list_sessions,
            daemon_client::list_interrupted_sessions,
            daemon_client::take_interrupted_sessions,
            daemon_client::spawn_session,
            daemon_client::attach_session,
            daemon_client::write_session,
            daemon_client::resize_session,
            daemon_client::kill_session,
            daemon_client::shutdown_daemon,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Reynr");
}
