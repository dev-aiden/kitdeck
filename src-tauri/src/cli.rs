use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct DetectedCli {
    pub id: &'static str,
    pub name: &'static str,
    pub command: &'static str,
    pub installed: bool,
    pub path: Option<String>,
}

/// Detect installed AI coding CLIs on PATH without invoking them or reading auth files.
#[tauri::command]
pub fn detect_clis() -> Vec<DetectedCli> {
    let candidates = [
        ("claude", "Claude Code", "claude"),
        ("codex", "Codex CLI", "codex"),
    ];

    candidates
        .into_iter()
        .map(|(id, name, command)| {
            let found = which::which(command).ok();
            DetectedCli {
                id,
                name,
                command,
                installed: found.is_some(),
                path: found.map(|p| p.to_string_lossy().into_owned()),
            }
        })
        .collect()
}
