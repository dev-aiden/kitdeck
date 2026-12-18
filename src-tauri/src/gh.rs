use crate::cli::{resolve_command, resolved_path};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::{Command, Output};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GhPrInfo {
    pub number: u64,
    pub title: String,
    pub url: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GhPrStatus {
    pub installed: bool,
    pub authenticated: bool,
    pub pr: Option<GhPrInfo>,
}

fn run_gh(dir: &Path, args: &[&str]) -> Result<Output, String> {
    let bin = resolve_command("gh");
    Command::new(bin)
        .args(args)
        .current_dir(dir)
        .env("PATH", resolved_path())
        .output()
        .map_err(|e| format!("Failed to run gh CLI: {e}"))
}

fn gh_pr_status_sync(project_dir: String) -> Result<GhPrStatus, String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() {
        return Ok(GhPrStatus {
            installed: false,
            authenticated: false,
            pr: None,
        });
    }

    let ver = match run_gh(dir, &["--version"]) {
        Ok(o) if o.status.success() => true,
        _ => false,
    };
    if !ver {
        return Ok(GhPrStatus {
            installed: false,
            authenticated: false,
            pr: None,
        });
    }

    let auth_ok = run_gh(dir, &["auth", "status"])
        .map(|o| o.status.success())
        .unwrap_or(false);
    if !auth_ok {
        return Ok(GhPrStatus {
            installed: true,
            authenticated: false,
            pr: None,
        });
    }

    let pr = run_gh(dir, &["pr", "view", "--json", "number,title,url,state"])
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| serde_json::from_slice::<GhPrInfo>(&o.stdout).ok());

    Ok(GhPrStatus {
        installed: true,
        authenticated: true,
        pr,
    })
}

fn gh_create_pr_sync(
    project_dir: String,
    title: Option<String>,
    body: Option<String>,
) -> Result<String, String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() {
        return Err("프로젝트 폴더를 찾을 수 없습니다.".to_string());
    }

    let mut args: Vec<String> = vec!["pr".into(), "create".into()];
    let trimmed_title = title.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let trimmed_body = body.as_deref().map(str::trim).filter(|s| !s.is_empty());

    if let Some(t) = trimmed_title {
        args.push("--title".into());
        args.push(t.to_string());
        args.push("--body".into());
        args.push(trimmed_body.unwrap_or("").to_string());
    } else {
        args.push("--fill".into());
    }

    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let out = run_gh(dir, &arg_refs)?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "PR 생성에 실패했습니다. 원격 브랜치 푸시 상태를 확인해 주세요.".to_string()
        } else {
            stderr
        });
    }

    let url = String::from_utf8_lossy(&out.stdout)
        .lines()
        .last()
        .unwrap_or("")
        .trim()
        .to_string();
    Ok(url)
}

#[derive(Debug, Deserialize)]
struct GhAuthor {
    login: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GhComment {
    author: Option<GhAuthor>,
    body: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GhReview {
    author: Option<GhAuthor>,
    state: Option<String>,
    body: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GhPrCommentsPayload {
    number: u64,
    title: String,
    #[serde(default)]
    comments: Vec<GhComment>,
    #[serde(default)]
    reviews: Vec<GhReview>,
}

pub fn format_pr_comments_prompt(raw_json: &str) -> Result<String, String> {
    let payload: GhPrCommentsPayload =
        serde_json::from_str(raw_json).map_err(|e| format!("PR 응답 파싱 실패: {e}"))?;

    let mut notes = Vec::new();
    for review in &payload.reviews {
        let body = review.body.as_deref().unwrap_or("").trim();
        if body.is_empty() {
            continue;
        }
        let who = review
            .author
            .as_ref()
            .and_then(|a| a.login.as_deref())
            .unwrap_or("reviewer");
        let state = review.state.as_deref().unwrap_or("REVIEW");
        notes.push(format!("[{state} @{who}] {body}"));
    }
    for comment in &payload.comments {
        let body = comment.body.as_deref().unwrap_or("").trim();
        if body.is_empty() {
            continue;
        }
        let who = comment
            .author
            .as_ref()
            .and_then(|a| a.login.as_deref())
            .unwrap_or("user");
        notes.push(format!("[@{who}] {body}"));
    }

    if notes.is_empty() {
        return Err("현재 PR에 아직 리뷰 코멘트가 없습니다.".to_string());
    }

    // Keep the prompt concise (last 6 comments) so terminal paste stays crisp.
    let recent: Vec<String> = notes.into_iter().rev().take(6).rev().collect();
    let joined = recent.join(" / ").replace('\n', " ");
    Ok(format!(
        "PR #{} ({})의 다음 리뷰 코멘트를 확인하고 코드를 수정해줘: {}",
        payload.number, payload.title, joined
    ))
}

fn gh_fetch_pr_comments_sync(project_dir: String) -> Result<String, String> {
    let dir = Path::new(&project_dir);
    if !dir.is_dir() {
        return Err("프로젝트 폴더를 찾을 수 없습니다.".to_string());
    }
    let out = run_gh(
        dir,
        &["pr", "view", "--json", "number,title,comments,reviews"],
    )?;
    if !out.status.success() {
        return Err("현재 브랜치에 연결된 GitHub PR을 찾을 수 없습니다.".to_string());
    }
    let raw = String::from_utf8_lossy(&out.stdout);
    format_pr_comments_prompt(&raw)
}

#[tauri::command]
pub async fn gh_pr_status(project_dir: String) -> Result<GhPrStatus, String> {
    tauri::async_runtime::spawn_blocking(move || gh_pr_status_sync(project_dir))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn gh_create_pr(
    project_dir: String,
    title: Option<String>,
    body: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || gh_create_pr_sync(project_dir, title, body))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn gh_fetch_pr_comments(project_dir: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || gh_fetch_pr_comments_sync(project_dir))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_pr_review_and_comments_into_agent_prompt() {
        let json = r#"{
            "number": 42,
            "title": "Add login flow",
            "reviews": [
                {"author": {"login": "alice"}, "state": "CHANGES_REQUESTED", "body": "Handle empty password"}
            ],
            "comments": [
                {"author": {"login": "bob"}, "body": "Also add a unit test"}
            ]
        }"#;
        let prompt = format_pr_comments_prompt(json).expect("prompt");
        assert!(prompt.contains("PR #42"));
        assert!(prompt.contains("Handle empty password"));
        assert!(prompt.contains("Also add a unit test"));
    }
}
