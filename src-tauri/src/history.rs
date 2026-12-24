//! Task history: every instruction an agent works on is kept as one Git commit whose parent
//! holds the files from before it started and whose tree holds the files when it finished.
//! They live under `refs/reynr/turns/`, never touch the user's branches or index, and can be
//! undone one at a time.

use crate::git::{commit_tree, git_command, is_git_repo, nul_fields, run_git, snapshot_tree};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{SystemTime, UNIX_EPOCH};

pub const TURN_REF_PREFIX: &str = "refs/reynr/turns/";
/// What the files looked like when a task that is still running began.
const OPEN_REF_PREFIX: &str = "refs/reynr/open/";

/// Only automatic records are cleaned up; checkpoints the user saved never are.
const KEEP_TURNS: usize = 200;
const KEEP_MS: u64 = 30 * 24 * 60 * 60 * 1000;
const NAMES_SHOWN: usize = 3;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct TurnInfo {
    /// "turn" for an agent's work, "undo" for a record made by undoing another one.
    pub kind: String,
    pub title: String,
    pub command: Option<String>,
    /// Reynr task (session) that did the work. Empty in records of older versions.
    pub session: String,
    /// Top folder of the repository or worktree it ran in.
    pub root: String,
    pub started_ms: u64,
    pub ended_ms: u64,
    pub files: usize,
    pub names: Vec<String>,
    /// Other tasks that were working in the same folder, so their changes can't be told apart.
    pub together: Vec<String>,
    /// The app or computer stopped before the agent finished.
    pub interrupted: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct UndoResult {
    /// Files changed again since, which can't be undone automatically.
    pub conflicts: Vec<String>,
    pub undone: usize,
    /// Record that brings the undone changes back. None when nothing was changed.
    pub ref_name: Option<String>,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let out = run_git(dir, args)?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

pub fn repo_root(dir: &Path) -> Option<PathBuf> {
    if !is_git_repo(dir) {
        return None;
    }
    git(dir, &["rev-parse", "--show-toplevel"])
        .ok()
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
}

fn open_ref(id: &str) -> String {
    let id: String = id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '-' })
        .collect();
    format!("{OPEN_REF_PREFIX}s-{id}")
}

/// Remember the files as they are now. `finish` with the same id makes the record.
pub fn begin(root: &Path, id: &str, info: &TurnInfo) -> Result<(), String> {
    let tree = snapshot_tree(root)?;
    let body = serde_json::to_string(info).map_err(|e| e.to_string())?;
    let commit = commit_tree(root, &tree, &[], &format!("Reynr\n\n{body}"))?;
    git(root, &["update-ref", &open_ref(id), &commit]).map(|_| ())
}

/// Record what changed since `begin`. Returns None when nothing did.
pub fn finish(root: &Path, id: &str, mut info: TurnInfo) -> Result<Option<String>, String> {
    let open = open_ref(id);
    let base = git(root, &["rev-parse", "--verify", "-q", &open])?;
    let tree = snapshot_tree(root)?;
    let changed = diff_paths(root, &format!("{base}^{{tree}}"), &tree)?;
    if changed.is_empty() {
        git(root, &["update-ref", "-d", &open])?;
        return Ok(None);
    }
    info.ended_ms = now_ms();
    info.root = root.to_string_lossy().into_owned();
    info.files = changed.len();
    info.names = changed.iter().take(NAMES_SHOWN).map(|(_, p)| p.clone()).collect();
    let body = serde_json::to_string(&info).map_err(|e| e.to_string())?;
    let commit = commit_tree(root, &tree, &[&base], &format!("Reynr\n\n{body}"))?;
    let unique = uuid::Uuid::new_v4().simple().to_string();
    let name = format!("{TURN_REF_PREFIX}t-{}-{}", info.ended_ms, &unique[..6]);
    git(root, &["update-ref", &name, &commit])?;
    git(root, &["update-ref", "-d", &open])?;
    prune(root, info.ended_ms);
    Ok(Some(name))
}

/// Close records left open by a task that was cut off (reboot, crash).
pub fn finish_interrupted(dir: &Path, id: &str) {
    let Some(root) = repo_root(dir) else { return };
    let Ok(body) = git(&root, &["log", "-1", "--format=%b", &open_ref(id), "--"]) else { return };
    let mut info: TurnInfo = serde_json::from_str(body.trim()).unwrap_or_default();
    info.interrupted = true;
    let _ = finish(&root, id, info);
}

fn turn_time(ref_name: &str) -> u64 {
    ref_name
        .strip_prefix(TURN_REF_PREFIX)
        .and_then(|id| id.split('-').nth(1))
        .and_then(|ms| ms.parse().ok())
        .unwrap_or(0)
}

fn prune(root: &Path, now: u64) {
    let Ok(list) = git(root, &["for-each-ref", "--format=%(refname)", TURN_REF_PREFIX]) else {
        return;
    };
    let mut refs: Vec<&str> = list.lines().collect();
    refs.sort_by_key(|r| std::cmp::Reverse(turn_time(r)));
    for (i, name) in refs.iter().enumerate() {
        if i >= KEEP_TURNS || now.saturating_sub(turn_time(name)) > KEEP_MS {
            let _ = git(root, &["update-ref", "-d", name]);
        }
    }
}

/// `(status, path)` of every file that differs, relative to the top folder.
fn diff_paths(root: &Path, from: &str, to: &str) -> Result<Vec<(String, String)>, String> {
    let out = run_git(root, &["diff", "--name-status", "-z", "--no-renames", from, to])?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    let fields = nul_fields(&out.stdout);
    Ok(fields.chunks_exact(2).map(|p| (p[0].clone(), p[1].clone())).collect())
}

/// Take back only what one record changed. Later work stays. With `skip_conflicts` the files
/// that were changed again are left alone; otherwise nothing is touched when there are any.
pub fn undo(project_dir: &Path, ref_name: &str, skip_conflicts: bool) -> Result<UndoResult, String> {
    if !ref_name.starts_with(TURN_REF_PREFIX) || ref_name.contains("..") {
        return Err("Invalid history reference".to_string());
    }
    let root = repo_root(project_dir).ok_or("reynr:not-a-git-repo")?;
    let end = git(&root, &["rev-parse", "--verify", "-q", ref_name])
        .map_err(|_| "reynr:record-not-found".to_string())?;
    let info = read_info(&root, &end);

    // The files as they are now: the backup, and one side of the merge.
    let id = format!("undo-{}", uuid::Uuid::new_v4().simple());
    let undo_info = TurnInfo {
        kind: "undo".into(),
        title: info.title,
        command: info.command,
        started_ms: now_ms(),
        ..TurnInfo::default()
    };
    begin(&root, &id, &undo_info).map_err(|e| format!("reynr:undo-backup-failed: {e}"))?;
    let drop_backup = || {
        let _ = git(&root, &["update-ref", "-d", &open_ref(&id)]);
    };

    let plan = plan_undo(&root, &open_ref(&id), &end);
    let (merged, mut changes, conflicts) = match plan {
        Ok(p) => p,
        Err(e) => {
            drop_backup();
            return Err(e);
        }
    };
    if !conflicts.is_empty() && !skip_conflicts {
        drop_backup();
        return Ok(UndoResult { conflicts, undone: 0, ref_name: None });
    }
    let skip: HashSet<&String> = conflicts.iter().collect();
    changes.retain(|(_, path)| !skip.contains(path));

    let applied = apply(&root, &merged, &changes);
    // Record it even after an error: the record is how to get the previous files back.
    let recorded = finish(&root, &id, undo_info);
    applied?;
    Ok(UndoResult { conflicts, undone: changes.len(), ref_name: recorded? })
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TurnEvent {
    Begin,
    End,
}

struct Running {
    id: String,
    title: String,
    together: BTreeSet<String>,
}

/// Tasks an agent is working on right now, by repository folder.
#[derive(Clone, Default)]
pub struct RunningTurns(Arc<Mutex<HashMap<PathBuf, Vec<Running>>>>);

impl RunningTurns {
    fn enter(&self, root: &Path, id: &str, title: &str) {
        let Ok(mut map) = self.0.lock() else { return };
        let list = map.entry(root.to_path_buf()).or_default();
        let mut together = BTreeSet::new();
        for other in list.iter_mut() {
            other.together.insert(title.to_string());
            together.insert(other.title.clone());
        }
        list.push(Running { id: id.into(), title: title.into(), together });
    }

    /// Titles of the tasks that overlapped with this one.
    fn leave(&self, root: &Path, id: &str) -> Vec<String> {
        let Ok(mut map) = self.0.lock() else { return Vec::new() };
        let Some(list) = map.get_mut(root) else { return Vec::new() };
        let Some(at) = list.iter().position(|r| r.id == id) else { return Vec::new() };
        list.remove(at).together.into_iter().collect()
    }
}

/// The program a session runs now, shared because it changes while the session goes on.
pub type Program = Arc<Mutex<Option<String>>>;

/// Records one session's turns on its own thread, so a large repository never holds up typing.
/// Dropping the sender ends the open record and the thread.
pub fn record_session(
    id: String,
    title: String,
    command: Program,
    cwd: PathBuf,
    running: RunningTurns,
    on_saved: impl Fn() + Send + 'static,
) -> (Sender<TurnEvent>, JoinHandle<()>) {
    let (tx, rx) = mpsc::channel();
    let handle = std::thread::spawn(move || {
        let mut open: Option<(PathBuf, TurnInfo)> = None;
        let close = |open: &mut Option<(PathBuf, TurnInfo)>| {
            let Some((root, mut info)) = open.take() else { return };
            info.together = running.leave(&root, &id);
            match finish(&root, &id, info) {
                Ok(Some(_)) => on_saved(),
                Ok(None) => {}
                Err(e) => eprintln!("reynr-daemon failed to record a task: {e}"),
            }
        };
        while let Ok(event) = rx.recv() {
            if event == TurnEvent::End {
                close(&mut open);
            } else if open.is_none() {
                // Looked up every time: Git may have been turned on since the last turn.
                let Some(root) = repo_root(&cwd) else { continue };
                let info = TurnInfo {
                    kind: "turn".into(),
                    title: title.clone(),
                    command: command.lock().ok().and_then(|c| c.clone()),
                    session: id.clone(),
                    started_ms: now_ms(),
                    ..TurnInfo::default()
                };
                match begin(&root, &id, &info) {
                    Ok(()) => {
                        running.enter(&root, &id, &title);
                        open = Some((root, info));
                    }
                    Err(e) => eprintln!("reynr-daemon failed to record a task: {e}"),
                }
            }
        }
        close(&mut open);
    });
    (tx, handle)
}

type Plan = (String, Vec<(String, String)>, Vec<String>);

/// Three-way merge: from the end of the record, one side is now and the other its start.
fn plan_undo(root: &Path, now_ref: &str, end: &str) -> Result<Plan, String> {
    let tree = |rev: &str| git(root, &["rev-parse", "--verify", "-q", &format!("{rev}^{{tree}}")]);
    let now_tree = tree(now_ref)?;
    // Both sides get the end as their parent, which makes it the merge base.
    let now = commit_tree(root, &now_tree, &[end], "now")?;
    let start = commit_tree(root, &tree(&format!("{end}^"))?, &[end], "start")?;
    let out = run_git(
        root,
        &[
            "-c", "merge.renames=false", "merge-tree", "--write-tree", "--name-only",
            "--no-messages", "-z", &now, &start,
        ],
    )?;
    if !matches!(out.status.code(), Some(0 | 1)) || out.stdout.is_empty() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!("reynr:undo-needs-newer-git: {}", err.trim()));
    }
    let mut fields = nul_fields(&out.stdout).into_iter();
    let merged = fields.next().unwrap_or_default();
    let mut conflicts: Vec<String> = fields.filter(|p| !p.is_empty()).collect();
    let changes = diff_paths(root, &now_tree, &merged)?;
    // A file that Git ignores isn't in the backup, so it must not be written over.
    for (status, path) in &changes {
        if status == "A" && fs::symlink_metadata(root.join(path)).is_ok() {
            conflicts.push(path.clone());
        }
    }
    conflicts.sort();
    conflicts.dedup();
    Ok((merged, changes, conflicts))
}

fn apply(root: &Path, tree: &str, changes: &[(String, String)]) -> Result<(), String> {
    for (_, path) in changes.iter().filter(|(s, _)| s == "D") {
        let full = root.join(path);
        fs::remove_file(&full).map_err(|e| format!("reynr:file-delete-failed: {path}: {e}"))?;
        // Leave no empty folders behind; stops at the first one that still has something.
        let mut parent = full.parent();
        while let Some(dir) = parent.filter(|d| *d != root && fs::remove_dir(d).is_ok()) {
            parent = dir.parent();
        }
    }
    let written: Vec<&str> =
        changes.iter().filter(|(s, _)| s != "D").map(|(_, p)| p.as_str()).collect();
    if written.is_empty() {
        return Ok(());
    }
    let mut child = git_command(root)
        .args(["--literal-pathspecs", "restore", "--worktree"])
        .arg(format!("--source={tree}"))
        .args(["--pathspec-from-file=-", "--pathspec-file-nul"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to run git: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(written.join("\0").as_bytes()).map_err(|e| e.to_string())?;
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

pub fn read_info(root: &Path, commit: &str) -> TurnInfo {
    git(root, &["log", "-1", "--format=%b", commit, "--"])
        .ok()
        .and_then(|b| serde_json::from_str(b.trim()).ok())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn git_undo_turn(
    project_dir: String,
    ref_name: String,
    skip_conflicts: bool,
) -> Result<UndoResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        undo(Path::new(&project_dir), &ref_name, skip_conflicts)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("reynr-history-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        for args in [
            &["init", "-q"][..],
            &["config", "user.name", "t"],
            &["config", "user.email", "t@t"],
            &["config", "core.autocrlf", "false"],
        ] {
            git(&dir, args).unwrap();
        }
        fs::write(dir.join("a.txt"), "1\n2\n3\n4\n5\n6\n7\n8\n9\n").unwrap();
        fs::write(dir.join(".gitignore"), ".env\n").unwrap();
        git(&dir, &["add", "-A"]).unwrap();
        git(&dir, &["commit", "-qm", "i"]).unwrap();
        repo_root(&dir).unwrap()
    }

    fn turn(root: &Path, work: impl FnOnce()) -> Option<String> {
        let info = TurnInfo { kind: "turn".into(), title: "Claude".into(), ..Default::default() };
        begin(root, "s1", &info).unwrap();
        work();
        finish(root, "s1", info).unwrap()
    }

    fn read(root: &Path, name: &str) -> String {
        fs::read_to_string(root.join(name)).unwrap()
    }

    #[test]
    fn undoes_only_the_middle_of_three_turns_and_can_redo_it() {
        let root = repo();
        turn(&root, || fs::write(root.join("a.txt"), "ONE\n2\n3\n4\n5\n6\n7\n8\n9\n").unwrap());
        let middle = turn(&root, || {
            fs::write(root.join("a.txt"), "ONE\n2\n3\n4\nFIVE\n6\n7\n8\n9\n").unwrap();
            fs::create_dir_all(root.join("새 폴더")).unwrap();
            fs::write(root.join("새 폴더/만든 파일.txt"), "new\n").unwrap();
            fs::remove_file(root.join(".gitignore")).unwrap();
        })
        .unwrap();
        turn(&root, || {
            fs::write(root.join("a.txt"), "ONE\n2\n3\n4\nFIVE\n6\n7\n8\nNINE\n").unwrap()
        });
        // The user's own edit afterwards has to stay as well.
        fs::write(root.join("mine.txt"), "mine\n").unwrap();
        let info = read_info(&root, &middle);
        assert_eq!((info.files, info.kind.as_str()), (3, "turn"));

        let done = undo(&root, &middle, false).unwrap();
        assert!(done.conflicts.is_empty());
        assert_eq!(done.undone, 3);
        assert_eq!(read(&root, "a.txt"), "ONE\n2\n3\n4\n5\n6\n7\n8\nNINE\n");
        assert!(!root.join("새 폴더").exists());
        assert_eq!(read(&root, ".gitignore"), ".env\n");
        assert_eq!(read(&root, "mine.txt"), "mine\n");

        // Undoing the undo brings that work back and keeps what came after it.
        fs::write(root.join("mine.txt"), "mine 2\n").unwrap();
        undo(&root, &done.ref_name.unwrap(), false).unwrap();
        assert_eq!(read(&root, "a.txt"), "ONE\n2\n3\n4\nFIVE\n6\n7\n8\nNINE\n");
        assert_eq!(read(&root, "새 폴더/만든 파일.txt"), "new\n");
        assert_eq!(read(&root, "mine.txt"), "mine 2\n");
        // The user's index and branch were never touched.
        assert_eq!(git(&root, &["diff", "--cached", "--name-only"]).unwrap(), "");
        assert_eq!(git(&root, &["rev-list", "--count", "HEAD"]).unwrap(), "1");
        fs::remove_dir_all(root).unwrap();
    }

    /// Where the first run guide leads: a folder whose Git was just turned on, without a commit.
    #[test]
    fn undoes_a_turn_in_a_repository_without_commits() {
        let dir = std::env::temp_dir().join(format!("reynr-history-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("mine.txt"), "mine\n").unwrap();
        git(&dir, &["init", "-q"]).unwrap();
        let root = repo_root(&dir).unwrap();

        let made = turn(&root, || fs::write(root.join("reynr-hello.md"), "hello\n").unwrap()).unwrap();
        assert_eq!(read_info(&root, &made).files, 1);
        let done = undo(&root, &made, false).unwrap();
        assert_eq!((done.undone, done.conflicts.len()), (1, 0));
        assert!(!root.join("reynr-hello.md").exists());
        assert_eq!(read(&root, "mine.txt"), "mine\n");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn overlapping_edits_are_reported_and_left_alone() {
        let root = repo();
        let first = turn(&root, || {
            fs::write(root.join("a.txt"), "ONE\n2\n3\n4\n5\n6\n7\n8\n9\n").unwrap();
            fs::write(root.join("b.txt"), "b\n").unwrap();
        })
        .unwrap();
        turn(&root, || fs::write(root.join("a.txt"), "UNO\n2\n3\n4\n5\n6\n7\n8\n9\n").unwrap());

        let asked = undo(&root, &first, false).unwrap();
        assert_eq!(asked.conflicts, ["a.txt"]);
        assert!(asked.ref_name.is_none() && root.join("b.txt").exists());

        let rest = undo(&root, &first, true).unwrap();
        assert_eq!(rest.undone, 1);
        assert!(!root.join("b.txt").exists());
        assert!(read(&root, "a.txt").starts_with("UNO"));
        assert_eq!(git(&root, &["for-each-ref", OPEN_REF_PREFIX]).unwrap(), "");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn ignored_files_are_never_overwritten() {
        let root = repo();
        fs::write(root.join("notes.txt"), "old\n").unwrap();
        let removed = turn(&root, || fs::remove_file(root.join("notes.txt")).unwrap()).unwrap();
        fs::write(root.join(".git/info/exclude"), "notes.txt\n").unwrap();
        fs::write(root.join("notes.txt"), "secret\n").unwrap();
        assert_eq!(undo(&root, &removed, false).unwrap().conflicts, ["notes.txt"]);
        assert_eq!(read(&root, "notes.txt"), "secret\n");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn records_sessions_and_marks_the_ones_that_overlap() {
        let root = repo();
        let running = RunningTurns::default();
        let start = |id: &str| {
            record_session(id.into(), id.into(), Program::default(), root.clone(), running.clone(), || {})
        };
        let (a, a_done) = start("A");
        let (b, b_done) = start("B");
        let wait_for = |n: usize| {
            for _ in 0..200 {
                if running.0.lock().unwrap().values().map(Vec::len).sum::<usize>() == n {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            panic!("never had {n} open records");
        };
        a.send(TurnEvent::Begin).unwrap();
        wait_for(1);
        b.send(TurnEvent::Begin).unwrap();
        wait_for(2);
        fs::write(root.join("x.txt"), "x\n").unwrap();
        a.send(TurnEvent::End).unwrap();
        // A session that ends in the middle of its work is recorded as well.
        drop((a, b));
        a_done.join().unwrap();
        b_done.join().unwrap();
        let refs = git(&root, &["for-each-ref", "--format=%(refname)", TURN_REF_PREFIX]).unwrap();
        let mut seen: Vec<_> =
            refs.lines().map(|r| read_info(&root, r)).map(|i| (i.title, i.together)).collect();
        seen.sort();
        assert_eq!(seen, [("A".into(), vec!["B".into()]), ("B".into(), vec!["A".to_string()])]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn lists_tasks_of_the_same_second_newest_first() {
        let root = repo();
        for n in 0..4 {
            let info = TurnInfo { started_ms: now_ms(), ..TurnInfo::default() };
            begin(&root, "s", &info).unwrap();
            fs::write(root.join(format!("n{n}.txt")), "x\n").unwrap();
            finish(&root, "s", info).unwrap().unwrap();
        }
        let list = crate::git::git_list_checkpoints_sync(root.to_string_lossy().into()).unwrap();
        let names: Vec<_> = list.into_iter().map(|c| c.turn.unwrap().names[0].clone()).collect();
        assert_eq!(names, ["n3.txt", "n2.txt", "n1.txt", "n0.txt"]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn keeps_nothing_for_a_turn_without_changes_and_closes_interrupted_ones() {
        let root = repo();
        assert!(turn(&root, || {}).is_none());
        let info = TurnInfo { kind: "turn".into(), title: "Codex".into(), ..Default::default() };
        begin(&root, "cut", &info).unwrap();
        fs::write(root.join("half.txt"), "x\n").unwrap();
        finish_interrupted(&root, "cut");
        let refs = git(&root, &["for-each-ref", "--format=%(refname)", TURN_REF_PREFIX]).unwrap();
        let info = read_info(&root, &refs);
        assert!(info.interrupted && info.title == "Codex" && info.names == ["half.txt"]);

        // Old automatic records go; anything else stays.
        git(&root, &["update-ref", "refs/reynr/turns/t-1000-aaaaaa", "HEAD"]).unwrap();
        git(&root, &["update-ref", "refs/reynr/checkpoints/cp-1000", "HEAD"]).unwrap();
        prune(&root, now_ms());
        let left = git(&root, &["for-each-ref", "--format=%(refname)", "refs/reynr/"]).unwrap();
        assert!(!left.contains("t-1000-") && left.contains("cp-1000") && left.contains(&refs));
        fs::remove_dir_all(root).unwrap();
    }
}
