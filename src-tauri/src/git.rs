use serde::Serialize;
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
pub struct ChangedFile {
    pub path: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GitStatusSummary {
    pub is_repo: bool,
    pub branch: Option<String>,
    pub files: Vec<ChangedFile>,
}

/// Read current Git branch and changed files using the user's local `git` CLI.
#[tauri::command]
pub fn git_status(project_dir: String) -> Result<GitStatusSummary, String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() {
        return Err(format!("Project directory does not exist: {project_dir}"));
    }

    let branch_out = Command::new("git")
        .args(["rev-parse", "--abbrev-ref", "HEAD"])
        .current_dir(dir)
        .output()
        .map_err(|e| format!("Failed to run git: {e}"))?;

    if !branch_out.status.success() {
        return Ok(GitStatusSummary {
            is_repo: false,
            branch: None,
            files: Vec::new(),
        });
    }

    let branch = String::from_utf8_lossy(&branch_out.stdout)
        .trim()
        .to_string();

    let status_out = Command::new("git")
        .args(["status", "--porcelain"])
        .current_dir(dir)
        .output()
        .map_err(|e| format!("Failed to run git status: {e}"))?;

    let mut files = Vec::new();
    if status_out.status.success() {
        let stdout = String::from_utf8_lossy(&status_out.stdout);
        for line in stdout.lines() {
            if line.len() < 4 {
                continue;
            }
            let code = line[..2].trim().to_string();
            let path = line[3..].trim().to_string();
            files.push(ChangedFile {
                path,
                status: if code.is_empty() { "M".to_string() } else { code },
            });
        }
    }

    Ok(GitStatusSummary {
        is_repo: true,
        branch: Some(branch),
        files,
    })
}
