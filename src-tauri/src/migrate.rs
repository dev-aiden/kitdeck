//! One-time copy of webview storage (projects, settings, prompts) from Kitdeck, this app's former name.
//! The webview keeps localStorage in a folder named after the bundle identifier, so renaming the
//! identifier would otherwise start every user from scratch. The old folder is only read.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const LEGACY_IDENTIFIER: &str = "dev.aiden.kitdeck";
const IDENTIFIER: &str = "dev.aiden.reynr";

/// The folder holding localStorage for `identifier`.
fn storage_dir(identifier: &str) -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var_os("HOME")?;
        Some(PathBuf::from(home).join("Library/WebKit").join(identifier))
    }
    #[cfg(target_os = "windows")]
    {
        let local = std::env::var_os("LOCALAPPDATA")?;
        Some(
            PathBuf::from(local)
                .join(identifier)
                .join("EBWebView")
                .join("Default")
                .join("Local Storage"),
        )
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let data = std::env::var_os("XDG_DATA_HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))?;
        Some(data.join(identifier).join("localstorage"))
    }
}

pub fn migrate_webview_storage() {
    let (Some(from), Some(to)) = (storage_dir(LEGACY_IDENTIFIER), storage_dir(IDENTIFIER)) else {
        return;
    };
    if let Err(e) = copy_once(&from, &to) {
        eprintln!("could not carry over Kitdeck settings: {e}");
    }
}

/// Copy `from` to `to` unless `to` already exists. Copies beside the target and renames, so a
/// failed copy never leaves a half-written folder in place.
fn copy_once(from: &Path, to: &Path) -> io::Result<bool> {
    if to.exists() || !from.is_dir() {
        return Ok(false);
    }
    let parent = to
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no parent folder"))?;
    fs::create_dir_all(parent)?;
    let staging = parent.join(format!(".reynr-migrate-{}", std::process::id()));
    let result = copy_dir(from, &staging).and_then(|_| fs::rename(&staging, to));
    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    result.map(|_| true)
}

fn copy_dir(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_old_storage_once_and_leaves_it_in_place() {
        let root = std::env::temp_dir().join(format!("reynr-migrate-test-{}", uuid::Uuid::new_v4()));
        let from = root.join("old");
        let to = root.join("new").join("storage");
        assert!(!copy_once(&from, &to).unwrap());

        fs::create_dir_all(from.join("nested")).unwrap();
        fs::write(from.join("nested/data.db"), "projects").unwrap();
        assert!(copy_once(&from, &to).unwrap());
        assert_eq!(fs::read_to_string(to.join("nested/data.db")).unwrap(), "projects");
        assert!(from.join("nested/data.db").exists());

        // A second start must not overwrite what the user changed since.
        fs::write(to.join("nested/data.db"), "newer").unwrap();
        assert!(!copy_once(&from, &to).unwrap());
        assert_eq!(fs::read_to_string(to.join("nested/data.db")).unwrap(), "newer");

        let _ = fs::remove_dir_all(&root);
    }
}
