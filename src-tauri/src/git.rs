use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

const CHECKPOINT_REF_PREFIX: &str = "refs/reynr/checkpoints/";
/// Checkpoints made while the app was still called Kitdeck. Listed and restorable, never created.
const LEGACY_CHECKPOINT_REF_PREFIX: &str = "refs/kitdeck/checkpoints/";
const WORKTREE_BRANCH_PREFIX: &str = "reynr/";
/// Worktree branches made while the app was still called Kitdeck. Mergeable and removable, never created.
const LEGACY_WORKTREE_BRANCH_PREFIX: &str = "kitdeck/";

fn checkpoint_id(ref_name: &str) -> Option<&str> {
    ref_name
        .strip_prefix(CHECKPOINT_REF_PREFIX)
        .or_else(|| ref_name.strip_prefix(LEGACY_CHECKPOINT_REF_PREFIX))
}

fn is_app_branch(branch: &str) -> bool {
    branch.starts_with(WORKTREE_BRANCH_PREFIX) || branch.starts_with(LEGACY_WORKTREE_BRANCH_PREFIX)
}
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

    // Unique per call: checkpoints of two projects can start in the same millisecond.
    let tmp_index = std::env::temp_dir().join(format!("reynr-index-{}", uuid::Uuid::new_v4()));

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
    commit_cmd.env("GIT_AUTHOR_NAME", "Reynr Checkpoint");
    commit_cmd.env("GIT_AUTHOR_EMAIL", "checkpoint@reynr.local");
    commit_cmd.env("GIT_COMMITTER_NAME", "Reynr Checkpoint");
    commit_cmd.env("GIT_COMMITTER_EMAIL", "checkpoint@reynr.local");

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
            LEGACY_CHECKPOINT_REF_PREFIX,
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
        let id = checkpoint_id(&ref_name).unwrap_or(&ref_name).to_string();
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
    if checkpoint_id(&ref_name).is_none() || ref_name.contains("..") {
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

#[derive(Debug, Clone, Serialize)]
pub struct GitWorktreeInfo {
    pub path: String,
    pub branch: String,
    pub name: String,
    pub copied_env_files: Vec<String>,
}

fn copy_root_env_files(src_dir: &Path, dst_dir: &Path) -> Vec<String> {
    let mut copied = Vec::new();
    let Ok(entries) = fs::read_dir(src_dir) else {
        return copied;
    };
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let is_env = name == ".env" || name.starts_with(".env.");
        if !is_env {
            continue;
        }
        let lower = name.to_ascii_lowercase();
        if lower.ends_with(".example") || lower.ends_with(".sample") || lower.ends_with(".template")
        {
            continue;
        }
        let dst = dst_dir.join(&name);
        if dst.exists() {
            continue;
        }
        if fs::copy(entry.path(), &dst).is_ok() {
            copied.push(name);
        }
    }
    copied.sort();
    copied
}

fn sanitize_worktree_slug(raw: &str) -> String {
    let mut slug: String = raw
        .trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    while slug.contains("--") {
        slug = slug.replace("--", "-");
    }
    let slug = slug.trim_matches(['-', '_']).to_string();
    if slug.is_empty() {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() % 100_000)
            .unwrap_or(0);
        format!("task-{ts}")
    } else {
        slug.chars().take(32).collect()
    }
}

fn git_create_worktree_sync(
    project_dir: String,
    task_name: Option<String>,
    copy_env: bool,
) -> Result<GitWorktreeInfo, String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() || !is_git_repo(dir) {
        return Err("Git 저장소에서만 독립 작업 공간(Worktree)을 만들 수 있습니다.".to_string());
    }
    // Worktree requires at least one commit (HEAD).
    if !run_git(dir, &["rev-parse", "--verify", "HEAD"])
        .map(|o| o.status.success())
        .unwrap_or(false)
    {
        return Err("최초 커밋이 있어야 독립 작업 공간을 만들 수 있습니다.".to_string());
    }

    let base_slug = sanitize_worktree_slug(task_name.as_deref().unwrap_or(""));
    let suffix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() % 10_000)
        .unwrap_or(0);
    let slug = format!("{base_slug}-{suffix}");
    let branch = format!("{WORKTREE_BRANCH_PREFIX}{slug}");

    let repo_name = dir
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "repo".to_string());
    let parent = dir.parent().unwrap_or(dir);
    let wt_root = parent.join(".reynr-worktrees").join(&repo_name);
    fs::create_dir_all(&wt_root).map_err(|e| format!("Failed to create worktree dir: {e}"))?;
    let wt_path = wt_root.join(&slug);
    let wt_path_str = wt_path.to_string_lossy().into_owned();

    let out = run_git(dir, &["worktree", "add", "-b", &branch, &wt_path_str, "HEAD"])?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }

    let copied_env_files = if copy_env {
        copy_root_env_files(dir, &wt_path)
    } else {
        Vec::new()
    };

    Ok(GitWorktreeInfo {
        path: wt_path_str,
        branch,
        name: base_slug,
        copied_env_files,
    })
}

fn git_merge_worktree_sync(
    project_dir: String,
    worktree_path: String,
    branch_name: String,
) -> Result<String, String> {
    let dir = Path::new(&project_dir);
    let wt_dir = Path::new(&worktree_path);
    if !dir.is_dir() || !wt_dir.is_dir() {
        return Err("작업 공간 폴더를 찾을 수 없습니다.".to_string());
    }
    if !is_app_branch(&branch_name) {
        return Err("Reynr가 만든 브랜치만 병합할 수 있습니다.".to_string());
    }

    // 1. Auto-backup the main repository before merging.
    let _ = create_checkpoint_internal(dir, &format!("병합 전 자동 백업 ({branch_name})"));

    // 2. If the worktree has uncommitted changes, commit them on the worktree branch first.
    let wt_status = run_git(wt_dir, &["status", "--porcelain"])?;
    if wt_status.status.success() && !String::from_utf8_lossy(&wt_status.stdout).trim().is_empty() {
        let add_out = run_git(wt_dir, &["add", "-A"])?;
        if !add_out.status.success() {
            return Err(String::from_utf8_lossy(&add_out.stderr).trim().to_string());
        }
        let commit_out = Command::new("git")
            .args(["commit", "-m", &format!("Reynr worktree: {branch_name}")])
            .current_dir(wt_dir)
            .env("GIT_AUTHOR_NAME", "Reynr")
            .env("GIT_AUTHOR_EMAIL", "worktree@reynr.local")
            .env("GIT_COMMITTER_NAME", "Reynr")
            .env("GIT_COMMITTER_EMAIL", "worktree@reynr.local")
            .output()
            .map_err(|e| format!("Failed to commit worktree changes: {e}"))?;
        if !commit_out.status.success() {
            return Err(String::from_utf8_lossy(&commit_out.stderr).trim().to_string());
        }
    }

    // 3. Merge into main repository's current branch.
    let merge_out = Command::new("git")
        .args([
            "merge",
            "--no-ff",
            &branch_name,
            "-m",
            &format!("Merge {branch_name}"),
        ])
        .current_dir(dir)
        .env("GIT_AUTHOR_NAME", "Reynr")
        .env("GIT_AUTHOR_EMAIL", "worktree@reynr.local")
        .env("GIT_COMMITTER_NAME", "Reynr")
        .env("GIT_COMMITTER_EMAIL", "worktree@reynr.local")
        .output()
        .map_err(|e| format!("Failed to run git merge: {e}"))?;

    if !merge_out.status.success() {
        let _ = run_git(dir, &["merge", "--abort"]);
        return Err(
            "병합 충돌이 발생해 안전하게 취소했습니다. 메인 폴더 변경사항을 정리한 뒤 다시 시도해 주세요."
                .to_string(),
        );
    }

    Ok(format!("{branch_name} 병합 완료"))
}

fn git_remove_worktree_sync(
    project_dir: String,
    worktree_path: String,
    branch_name: String,
) -> Result<(), String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() {
        return Err("프로젝트 폴더를 찾을 수 없습니다.".to_string());
    }
    let _ = run_git(dir, &["worktree", "remove", "--force", &worktree_path]);
    if is_app_branch(&branch_name) {
        let _ = run_git(dir, &["branch", "-D", &branch_name]);
    }
    Ok(())
}

#[tauri::command]
pub async fn git_create_worktree(
    project_dir: String,
    task_name: Option<String>,
    copy_env: Option<bool>,
) -> Result<GitWorktreeInfo, String> {
    let should_copy_env = copy_env.unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || {
        git_create_worktree_sync(project_dir, task_name, should_copy_env)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_merge_worktree(
    project_dir: String,
    worktree_path: String,
    branch_name: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        git_merge_worktree_sync(project_dir, worktree_path, branch_name)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn git_remove_worktree(
    project_dir: String,
    worktree_path: String,
    branch_name: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        git_remove_worktree_sync(project_dir, worktree_path, branch_name)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

fn git_commit_and_push_sync(
    project_dir: String,
    message: String,
    push: bool,
) -> Result<String, String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() || !is_git_repo(dir) {
        return Err("Git 저장소가 아닙니다.".to_string());
    }
    let trimmed = message.trim();
    if trimmed.is_empty() {
        return Err("커밋 메시지를 입력해 주세요.".to_string());
    }

    let add_out = run_git(dir, &["add", "-A"])?;
    if !add_out.status.success() {
        return Err(String::from_utf8_lossy(&add_out.stderr).trim().to_string());
    }

    let commit_out = run_git(dir, &["commit", "-m", trimmed])?;
    if !commit_out.status.success() {
        let stderr = String::from_utf8_lossy(&commit_out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&commit_out.stdout).trim().to_string();
        return Err(if !stderr.is_empty() { stderr } else { stdout });
    }

    let short_sha = run_git(dir, &["rev-parse", "--short", "HEAD"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();

    if push {
        let push_out = run_git(dir, &["push"])?;
        if !push_out.status.success() {
            // Retry with -u origin HEAD for newly created branches without upstream.
            let retry_out = run_git(dir, &["push", "-u", "origin", "HEAD"])?;
            if !retry_out.status.success() {
                let err = String::from_utf8_lossy(&retry_out.stderr).trim().to_string();
                return Err(format!("커밋({short_sha})은 완료되었으나 푸시에 실패했습니다: {err}"));
            }
        }
        return Ok(format!("커밋 및 푸시 완료 ({short_sha})"));
    }

    Ok(format!("커밋 완료 ({short_sha})"))
}

#[tauri::command]
pub async fn git_commit_and_push(
    project_dir: String,
    message: String,
    push: bool,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        git_commit_and_push_sync(project_dir, message, push)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_and_restores_checkpoint_without_touching_head() {
        let tmp = std::env::temp_dir().join(format!(
            "reynr-git-test-{}",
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

    #[test]
    fn checkpoints_of_many_projects_can_run_at_once() {
        let root = std::env::temp_dir().join(format!("reynr-parallel-test-{}", uuid::Uuid::new_v4()));
        let start = std::sync::Barrier::new(8);
        std::thread::scope(|scope| {
            for n in 0..8 {
                let (dir, start) = (root.join(format!("p{n}")), &start);
                scope.spawn(move || {
                    fs::create_dir_all(&dir).unwrap();
                    git_init_repo_sync(dir.to_string_lossy().into_owned()).expect("git init");
                    fs::write(dir.join(format!("only-{n}.txt")), "x\n").unwrap();
                    start.wait();
                    let cp = create_checkpoint_internal(&dir, "동시 저장").expect("checkpoint");
                    let out = run_git(&dir, &["ls-tree", "--name-only", &cp.ref_name]).unwrap();
                    let files = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    assert_eq!(files, format!("only-{n}.txt"));
                });
            }
        });
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn keeps_checkpoints_and_branches_made_by_kitdeck_usable() {
        let tmp = std::env::temp_dir().join(format!(
            "reynr-legacy-git-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&tmp).unwrap();
        let dir_str = tmp.to_string_lossy().into_owned();
        git_init_repo_sync(dir_str.clone()).expect("git init");
        fs::write(tmp.join("app.txt"), "old\n").unwrap();

        let cp = create_checkpoint_internal(&tmp, "예전 체크포인트").expect("create checkpoint");
        assert!(cp.ref_name.starts_with("refs/reynr/checkpoints/"));
        let legacy_ref = format!("refs/kitdeck/checkpoints/{}", cp.id);
        run_git(&tmp, &["update-ref", &legacy_ref, &cp.ref_name]).unwrap();
        run_git(&tmp, &["update-ref", "-d", &cp.ref_name]).unwrap();

        let list = git_list_checkpoints_sync(dir_str.clone()).expect("list");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].ref_name, legacy_ref);
        assert_eq!(list[0].id, cp.id);

        fs::write(tmp.join("app.txt"), "new\n").unwrap();
        git_restore_checkpoint_sync(dir_str.clone(), legacy_ref).expect("restore legacy");
        assert_eq!(fs::read_to_string(tmp.join("app.txt")).unwrap().trim(), "old");
        assert!(git_restore_checkpoint_sync(dir_str, "refs/heads/main".into()).is_err());

        assert!(is_app_branch("kitdeck/login-ui-1"));
        assert!(is_app_branch("reynr/login-ui-1"));
        assert!(!is_app_branch("main"));

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn creates_merges_and_removes_worktree_safely() {
        let root = std::env::temp_dir().join(format!(
            "reynr-wt-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let repo = root.join("demo-app");
        fs::create_dir_all(&repo).unwrap();
        let repo_str = repo.to_string_lossy().into_owned();

        git_init_repo_sync(repo_str.clone()).expect("init");
        fs::write(repo.join(".gitignore"), ".env.local\n").unwrap();
        fs::write(repo.join("base.txt"), "hello\n").unwrap();
        run_git(&repo, &["add", "-A"]).unwrap();
        Command::new("git")
            .args(["commit", "-m", "initial"])
            .current_dir(&repo)
            .env("GIT_AUTHOR_NAME", "Test")
            .env("GIT_AUTHOR_EMAIL", "test@reynr.local")
            .env("GIT_COMMITTER_NAME", "Test")
            .env("GIT_COMMITTER_EMAIL", "test@reynr.local")
            .output()
            .unwrap();

        fs::write(repo.join(".env.local"), "API_PORT=5173\n").unwrap();
        fs::write(repo.join(".env.example"), "API_PORT=3000\n").unwrap();

        let wt = git_create_worktree_sync(repo_str.clone(), Some("login ui".into()), true)
            .expect("create worktree");
        assert!(wt.branch.starts_with("reynr/login-ui-"));
        assert!(Path::new(&wt.path).is_dir());
        assert_eq!(wt.copied_env_files, vec![".env.local".to_string()]);
        assert_eq!(
            fs::read_to_string(Path::new(&wt.path).join(".env.local"))
                .unwrap()
                .trim(),
            "API_PORT=5173"
        );
        assert!(!Path::new(&wt.path).join(".env.example").exists());

        fs::write(Path::new(&wt.path).join("login.txt"), "done\n").unwrap();
        assert!(!repo.join("login.txt").exists());

        git_merge_worktree_sync(repo_str.clone(), wt.path.clone(), wt.branch.clone())
            .expect("merge worktree");
        assert_eq!(
            fs::read_to_string(repo.join("login.txt")).unwrap().trim(),
            "done"
        );

        git_remove_worktree_sync(repo_str, wt.path.clone(), wt.branch).expect("remove worktree");
        assert!(!Path::new(&wt.path).exists());

        let _ = fs::remove_dir_all(&root);
    }
}
