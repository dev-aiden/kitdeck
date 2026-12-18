use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

const CHECKPOINT_REF_PREFIX: &str = "refs/kitdeck/checkpoints/";
const MAX_DIFF_BYTES: usize = 120_000;
const MAX_UNTRACKED_COUNT_BYTES: u64 = 256_000;
const MAX_STATUS_FILES: usize = 300;

#[derive(Debug, Clone, Serialize)]
pub struct ChangedFile {
    pub path: String,
    pub status: String,
    pub additions: usize,
    pub deletions: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct GitStatusSummary {
    pub is_repo: bool,
    pub branch: Option<String>,
    pub files: Vec<ChangedFile>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GitCheckpoint {
    pub id: String,
    pub ref_name: String,
    pub label: String,
    pub created_at: i64,
    pub commit: String,
}

fn run_git(dir: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    Command::new("git")
        .args(args)
        .current_dir(dir)
        .output()
        .map_err(|e| format!("Failed to run git: {e}"))
}

fn is_git_repo(dir: &Path) -> bool {
    run_git(dir, &["rev-parse", "--is-inside-work-tree"])
        .map(|o| o.status.success() && String::from_utf8_lossy(&o.stdout).trim() == "true")
        .unwrap_or(false)
}

fn parse_numstat(dir: &Path) -> HashMap<String, (usize, usize)> {
    let mut map = HashMap::new();
    let output = run_git(dir, &["diff", "--numstat", "HEAD"])
        .ok()
        .filter(|o| o.status.success())
        .or_else(|| run_git(dir, &["diff", "--numstat"]).ok());

    if let Some(out) = output {
        if out.status.success() {
            for line in String::from_utf8_lossy(&out.stdout).lines() {
                let parts: Vec<&str> = line.split('\t').collect();
                if parts.len() >= 3 {
                    let add = parts[0].parse::<usize>().unwrap_or(0);
                    let del = parts[1].parse::<usize>().unwrap_or(0);
                    let path = parts[2].trim().to_string();
                    map.insert(path, (add, del));
                }
            }
        }
    }
    map
}

fn git_status_sync(project_dir: String) -> Result<GitStatusSummary, String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() {
        return Err(format!("Project directory does not exist: {project_dir}"));
    }

    if !is_git_repo(dir) {
        return Ok(GitStatusSummary {
            is_repo: false,
            branch: None,
            files: Vec::new(),
        });
    }

    let branch = run_git(dir, &["symbolic-ref", "--short", "HEAD"])
        .ok()
        .filter(|o| o.status.success())
        .or_else(|| run_git(dir, &["rev-parse", "--short", "HEAD"]).ok())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    let numstat = parse_numstat(dir);
    // Use default `-unormal` (not `-uall`) so large untracked directories do not stall git.
    let status_out = run_git(dir, &["status", "--porcelain"])?;

    let mut files = Vec::new();
    if status_out.status.success() {
        let stdout = String::from_utf8_lossy(&status_out.stdout);
        for line in stdout.lines().take(MAX_STATUS_FILES) {
            if line.len() < 4 {
                continue;
            }
            let raw_code = line[..2].trim();
            let raw_path = line[3..].trim();
            let path = raw_path
                .split(" -> ")
                .last()
                .unwrap_or(raw_path)
                .trim_matches('"')
                .to_string();

            let status = match raw_code {
                "??" => "A".to_string(),
                "" => "M".to_string(),
                other => other.chars().next().unwrap_or('M').to_string(),
            };

            let (mut additions, deletions) = numstat.get(&path).copied().unwrap_or((0, 0));
            if raw_code == "??" && additions == 0 {
                let full = dir.join(&path);
                if let Ok(meta) = fs::metadata(&full) {
                    if meta.is_file() && meta.len() <= MAX_UNTRACKED_COUNT_BYTES {
                        if let Ok(content) = fs::read_to_string(&full) {
                            additions = content.lines().count();
                        }
                    }
                }
            }

            files.push(ChangedFile {
                path,
                status,
                additions,
                deletions,
            });
        }
    }

    Ok(GitStatusSummary {
        is_repo: true,
        branch,
        files,
    })
}

fn git_file_diff_sync(project_dir: String, file_path: String) -> Result<String, String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() {
        return Err(format!("Project directory does not exist: {project_dir}"));
    }
    if file_path.contains("..") || Path::new(&file_path).is_absolute() {
        return Err("Invalid file path".to_string());
    }

    let diff_out = run_git(dir, &["diff", "HEAD", "--", &file_path])
        .ok()
        .filter(|o| o.status.success() && !o.stdout.is_empty())
        .or_else(|| {
            run_git(dir, &["diff", "--", &file_path])
                .ok()
                .filter(|o| o.status.success() && !o.stdout.is_empty())
        });

    if let Some(out) = diff_out {
        let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
        if text.len() > MAX_DIFF_BYTES {
            let boundary = text.floor_char_boundary(MAX_DIFF_BYTES);
            text.truncate(boundary);
            text.push_str("\n… (diff truncated)");
        }
        return Ok(text);
    }

    let full = dir.join(&file_path);
    if full.is_file() {
        let bytes = fs::read(&full).map_err(|e| format!("Failed to read file: {e}"))?;
        if bytes.iter().take(4096).any(|&b| b == 0) {
            return Ok("(바이너리 파일은 미리보기를 지원하지 않습니다.)".to_string());
        }
        let slice = if bytes.len() > MAX_DIFF_BYTES {
            &bytes[..MAX_DIFF_BYTES]
        } else {
            &bytes
        };
        let content = String::from_utf8_lossy(slice);
        let mut rendered = format!("--- /dev/null\n+++ b/{file_path}\n");
        for line in content.lines() {
            rendered.push('+');
            rendered.push_str(line);
            rendered.push('\n');
        }
        if bytes.len() > MAX_DIFF_BYTES {
            rendered.push_str("… (file preview truncated)\n");
        }
        return Ok(rendered);
    }

    Ok("(표시할 변경 내용이 없습니다.)".to_string())
}

fn git_init_repo_sync(project_dir: String) -> Result<(), String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() {
        return Err(format!("Project directory does not exist: {project_dir}"));
    }
    let out = run_git(dir, &["init"])?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(())
}

fn create_checkpoint_internal(dir: &Path, label: &str) -> Result<GitCheckpoint, String> {
    if !is_git_repo(dir) {
        return Err("Git 저장소가 아닙니다.".to_string());
    }

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    let id = format!("cp-{ts}");
    let ref_name = format!("{CHECKPOINT_REF_PREFIX}{id}");

    let tmp_index = std::env::temp_dir().join(format!(
        "kitdeck-index-{}-{ts}",
        std::process::id()
    ));

    let add_out = Command::new("git")
        .args(["add", "-A"])
        .current_dir(dir)
        .env("GIT_INDEX_FILE", &tmp_index)
        .output()
        .map_err(|e| format!("Failed to stage checkpoint: {e}"))?;

    if !add_out.status.success() {
        let _ = fs::remove_file(&tmp_index);
        return Err(String::from_utf8_lossy(&add_out.stderr).trim().to_string());
    }

    let tree_out = Command::new("git")
        .args(["write-tree"])
        .current_dir(dir)
        .env("GIT_INDEX_FILE", &tmp_index)
        .output()
        .map_err(|e| format!("Failed to write checkpoint tree: {e}"))?;
    let _ = fs::remove_file(&tmp_index);

    if !tree_out.status.success() {
        return Err(String::from_utf8_lossy(&tree_out.stderr).trim().to_string());
    }
    let tree_hash = String::from_utf8_lossy(&tree_out.stdout).trim().to_string();

    let head_hash = run_git(dir, &["rev-parse", "--verify", "HEAD"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    let clean_label = if label.trim().is_empty() {
        "작업 체크포인트"
    } else {
        label.trim()
    };

    let mut commit_cmd = Command::new("git");
    commit_cmd.current_dir(dir);
    commit_cmd.args(["commit-tree", &tree_hash]);
    if let Some(parent) = &head_hash {
        commit_cmd.args(["-p", parent]);
    }
    commit_cmd.args(["-m", clean_label]);
    commit_cmd.env("GIT_AUTHOR_NAME", "Kitdeck Checkpoint");
    commit_cmd.env("GIT_AUTHOR_EMAIL", "checkpoint@kitdeck.local");
    commit_cmd.env("GIT_COMMITTER_NAME", "Kitdeck Checkpoint");
    commit_cmd.env("GIT_COMMITTER_EMAIL", "checkpoint@kitdeck.local");

    let commit_out = commit_cmd
        .output()
        .map_err(|e| format!("Failed to create checkpoint commit: {e}"))?;
    if !commit_out.status.success() {
        return Err(String::from_utf8_lossy(&commit_out.stderr).trim().to_string());
    }
    let commit_hash = String::from_utf8_lossy(&commit_out.stdout)
        .trim()
        .to_string();

    let ref_out = run_git(dir, &["update-ref", &ref_name, &commit_hash])?;
    if !ref_out.status.success() {
        return Err(String::from_utf8_lossy(&ref_out.stderr).trim().to_string());
    }

    let created_at = (ts / 1000) as i64;
    Ok(GitCheckpoint {
        id,
        ref_name,
        label: clean_label.to_string(),
        created_at,
        commit: commit_hash.chars().take(7).collect(),
    })
}

fn git_list_checkpoints_sync(project_dir: String) -> Result<Vec<GitCheckpoint>, String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() || !is_git_repo(dir) {
        return Ok(Vec::new());
    }

    let out = run_git(
        dir,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname)\t%(objectname:short)\t%(committerdate:unix)\t%(subject)",
            CHECKPOINT_REF_PREFIX,
        ],
    )?;

    if !out.status.success() {
        return Ok(Vec::new());
    }

    let mut items = Vec::new();
    for line in String::from_utf8_lossy(&out.stdout).lines() {
        let parts: Vec<&str> = line.splitn(4, '\t').collect();
        if parts.len() < 4 {
            continue;
        }
        let ref_name = parts[0].to_string();
        let id = ref_name
            .strip_prefix(CHECKPOINT_REF_PREFIX)
            .unwrap_or(&ref_name)
            .to_string();
        let commit = parts[1].to_string();
        let created_at = parts[2].parse::<i64>().unwrap_or(0);
        let label = parts[3].to_string();
        items.push(GitCheckpoint {
            id,
            ref_name,
            label,
            created_at,
            commit,
        });
    }

    Ok(items)
}

fn git_restore_checkpoint_sync(
    project_dir: String,
    ref_name: String,
) -> Result<GitCheckpoint, String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() {
        return Err(format!("Project directory does not exist: {project_dir}"));
    }
    if !ref_name.starts_with(CHECKPOINT_REF_PREFIX) || ref_name.contains("..") {
        return Err("Invalid checkpoint reference".to_string());
    }

    let verify = run_git(dir, &["rev-parse", "--verify", &ref_name])?;
    if !verify.status.success() {
        return Err("체크포인트를 찾을 수 없습니다.".to_string());
    }

    let backup = create_checkpoint_internal(dir, "복구 전 자동 백업")?;

    let read_out = run_git(dir, &["read-tree", "--reset", "-u", &ref_name])?;
    if !read_out.status.success() {
        return Err(String::from_utf8_lossy(&read_out.stderr).trim().to_string());
    }

    let _ = run_git(dir, &["clean", "-fd"]);

    if run_git(dir, &["rev-parse", "--verify", "HEAD"])
        .map(|o| o.status.success())
        .unwrap_or(false)
    {
        let _ = run_git(dir, &["reset", "--mixed", "HEAD"]);
    }

    Ok(backup)
}

// --- Async Tauri commands (all run off the main UI thread via spawn_blocking) ---

#[tauri::command]
pub async fn git_status(project_dir: String) -> Result<GitStatusSummary, String> {
    tauri::async_runtime::spawn_blocking(move || git_status_sync(project_dir))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_file_diff(project_dir: String, file_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || git_file_diff_sync(project_dir, file_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_init_repo(project_dir: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || git_init_repo_sync(project_dir))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_create_checkpoint(
    project_dir: String,
    label: Option<String>,
) -> Result<GitCheckpoint, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = Path::new(&project_dir);
        if !dir.is_dir() {
            return Err(format!("Project directory does not exist: {project_dir}"));
        }
        create_checkpoint_internal(dir, label.as_deref().unwrap_or("작업 체크포인트"))
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_list_checkpoints(project_dir: String) -> Result<Vec<GitCheckpoint>, String> {
    tauri::async_runtime::spawn_blocking(move || git_list_checkpoints_sync(project_dir))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_restore_checkpoint(
    project_dir: String,
    ref_name: String,
) -> Result<GitCheckpoint, String> {
    tauri::async_runtime::spawn_blocking(move || git_restore_checkpoint_sync(project_dir, ref_name))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_and_restores_checkpoint_without_touching_head() {
        let tmp = std::env::temp_dir().join(format!(
            "kitdeck-git-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&tmp).unwrap();
        let dir_str = tmp.to_string_lossy().into_owned();

        git_init_repo_sync(dir_str.clone()).expect("git init");
        fs::write(tmp.join("app.txt"), "v1\n").unwrap();

        let cp1 = create_checkpoint_internal(&tmp, "초기 상태").expect("create checkpoint");
        assert_eq!(cp1.label, "초기 상태");

        fs::write(tmp.join("app.txt"), "v2 broken\n").unwrap();
        fs::write(tmp.join("extra.txt"), "unwanted\n").unwrap();

        let status = git_status_sync(dir_str.clone()).expect("status");
        assert!(status.is_repo);
        assert_eq!(status.files.len(), 2);

        let diff = git_file_diff_sync(dir_str.clone(), "app.txt".into()).expect("diff");
        assert!(diff.contains("+v2 broken"));

        let backup =
            git_restore_checkpoint_sync(dir_str.clone(), cp1.ref_name.clone()).expect("restore");
        assert_eq!(backup.label, "복구 전 자동 백업");

        assert_eq!(fs::read_to_string(tmp.join("app.txt")).unwrap().trim(), "v1");
        assert!(!tmp.join("extra.txt").exists());

        let list = git_list_checkpoints_sync(dir_str).expect("list checkpoints");
        assert!(list.len() >= 2);

        let _ = fs::remove_dir_all(&tmp);
    }
}
