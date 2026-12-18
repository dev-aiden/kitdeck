use tauri::Manager;

mod cli;
mod git;
mod osc;
mod pty;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(pty::PtyManager::default())
        .invoke_handler(tauri::generate_handler![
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
            pty::get_default_cwd,
            pty::spawn_session,
            pty::write_session,
            pty::resize_session,
            pty::kill_session,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Kitdeck");

    app.run(|app_handle, event| {
        if matches!(event, tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }) {
            let manager = app_handle.state::<pty::PtyManager>();
            manager.kill_all();
        }
    });
}
