use serde::Serialize;
use std::collections::HashSet;
use std::ffi::OsString;
use std::path::PathBuf;
#[cfg(not(target_os = "windows"))]
use std::process::Command;
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize)]
pub struct DetectedCli {
    pub id: &'static str,
    pub name: &'static str,
    pub command: &'static str,
    pub installed: bool,
    pub path: Option<String>,
}

static RESOLVED_PATH: OnceLock<OsString> = OnceLock::new();

/// Merge multiple PATH lists while preserving order and removing duplicates.
pub fn merge_path_entries(entries: Vec<PathBuf>) -> OsString {
    let mut seen = HashSet::new();
    let mut deduped = Vec::new();

    for path in entries {
        if path.as_os_str().is_empty() {
            continue;
        }
        #[cfg(target_os = "windows")]
        let key = path.to_string_lossy().to_ascii_lowercase();
        #[cfg(not(target_os = "windows"))]
        let key = path.to_string_lossy().into_owned();

        if seen.insert(key) {
            deduped.push(path);
        }
    }

    std::env::join_paths(deduped).unwrap_or_default()
}

#[cfg(not(target_os = "windows"))]
fn login_shell_path() -> Option<OsString> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let output = Command::new(&shell)
        .args(["-lc", "printf '%s' \"$PATH\""])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(OsString::from(text))
    }
}

#[cfg(not(target_os = "windows"))]
fn fallback_cli_dirs() -> Vec<PathBuf> {
    let mut dirs = vec![
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
    ];
    if let Ok(home) = std::env::var("HOME") {
        let h = PathBuf::from(home);
        dirs.push(h.join(".local/bin"));
        dirs.push(h.join(".npm-global/bin"));
        dirs.push(h.join(".volta/bin"));
        dirs.push(h.join(".cargo/bin"));
        dirs.push(h.join(".bun/bin"));
        dirs.push(h.join("Library/pnpm"));
        dirs.push(h.join(".local/share/pnpm"));
        // nvm 은 PATH 를 .zshrc(대화형 셸)에서만 넣어 로그인 셸 PATH 에 안 잡힌다.
        // 설치된 Node 버전별 bin 을 최신 버전부터 넣어 npm 전역 CLI(codex 등)를 찾는다.
        if let Ok(read_dir) = std::fs::read_dir(h.join(".nvm/versions/node")) {
            let mut versions: Vec<PathBuf> = read_dir
                .flatten()
                .map(|e| e.path().join("bin"))
                .filter(|p| p.is_dir())
                .collect();
            versions.sort();
            versions.reverse();
            dirs.extend(versions);
        }
    }
    dirs
}

#[cfg(target_os = "windows")]
fn fallback_cli_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(appdata) = std::env::var("APPDATA") {
        dirs.push(PathBuf::from(appdata).join("npm"));
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        dirs.push(PathBuf::from(&local).join("Programs"));
        dirs.push(PathBuf::from(local).join("Volta").join("bin"));
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let p = PathBuf::from(profile);
        dirs.push(p.join(".local").join("bin"));
        dirs.push(p.join(".cargo").join("bin"));
    }
    dirs
}

/// Resolve an enriched PATH suitable for both CLI detection and spawned PTY sessions.
/// On macOS/Linux GUI launches, queries the user's login shell so Homebrew/nvm/Volta tools are found.
/// On Windows, merges current PATH with standard npm/Volta/user bin folders.
pub fn resolved_path() -> &'static OsString {
    RESOLVED_PATH.get_or_init(|| {
        let mut entries: Vec<PathBuf> = Vec::new();

        #[cfg(not(target_os = "windows"))]
        if let Some(shell_path) = login_shell_path() {
            entries.extend(std::env::split_paths(&shell_path));
        }

        if let Some(current) = std::env::var_os("PATH") {
            entries.extend(std::env::split_paths(&current));
        }

        entries.extend(fallback_cli_dirs());
        merge_path_entries(entries)
    })
}

/// Resolve a command name (e.g. `claude`, `codex`) to its full executable path
/// using the enriched login-shell / Windows PATH.
pub fn resolve_command(command: &str) -> String {
    let path_env = resolved_path();
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    which::which_in(command, Some(path_env), &cwd)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| command.to_string())
}

/// Detect installed AI coding CLIs using the resolved login-shell / Windows PATH
/// on a background blocking thread so the UI thread never stalls.
#[tauri::command]
pub async fn detect_clis() -> Vec<DetectedCli> {
    tauri::async_runtime::spawn_blocking(|| {
        let path_env = resolved_path();
        let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));

        // Ensure Windows PATHEXT covers `.CMD` / `.BAT` (npm global shims like claude.cmd / codex.cmd).
        #[cfg(target_os = "windows")]
        if std::env::var_os("PATHEXT").is_none() {
            std::env::set_var("PATHEXT", ".COM;.EXE;.BAT;.CMD");
        }

        let candidates = [
            ("claude", "Claude Code", "claude"),
            ("codex", "Codex CLI", "codex"),
            ("copilot", "Copilot CLI", "copilot"),
        ];

        candidates
            .into_iter()
            .map(|(id, name, command)| {
                let found = which::which_in(command, Some(path_env), &cwd).ok();
                DetectedCli {
                    id,
                    name,
                    command,
                    installed: found.is_some(),
                    path: found.map(|p| p.to_string_lossy().into_owned()),
                }
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// Whether the install commands shown for the CLIs can run at all.
#[tauri::command]
pub async fn npm_available() -> bool {
    tauri::async_runtime::spawn_blocking(|| {
        let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        which::which_in("npm", Some(resolved_path()), &cwd).is_ok()
    })
    .await
    .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merges_and_deduplicates_path_entries_in_order() {
        let merged = merge_path_entries(vec![
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from("/usr/local/bin"),
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from(""),
            PathBuf::from("/usr/bin"),
        ]);
        let parts: Vec<PathBuf> = std::env::split_paths(&merged).collect();
        assert_eq!(
            parts,
            vec![
                PathBuf::from("/opt/homebrew/bin"),
                PathBuf::from("/usr/local/bin"),
                PathBuf::from("/usr/bin"),
            ]
        );
    }
}
