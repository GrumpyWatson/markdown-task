//! Puts the bundled extension into Raycast, the same way `ray develop` does.
//! Raycast does not document this, so the source folder keeps a second way.
use serde::Serialize;
use std::{
    fs, io,
    path::{Path, PathBuf},
    process::Command,
    thread::sleep,
    time::Duration,
};

const NAME: &str = "markdown-task";

#[derive(Serialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    /// Raycast itself is missing, or this is not a Mac
    Unavailable,
    Ready,
    Installed,
}

fn target(home: &Path) -> PathBuf {
    home.join(".config/raycast/extensions").join(NAME)
}

pub fn status(home: &Path) -> Status {
    if !cfg!(target_os = "macos") || !Command::new("open").args(["-Ra", "Raycast"]).output().is_ok_and(|o| o.status.success()) {
        Status::Unavailable
    } else if target(home).join("package.json").exists() {
        Status::Installed
    } else {
        Status::Ready
    }
}

fn copy(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let goal = to.join(entry.file_name());
        if entry.file_type()?.is_dir() { copy(&entry.path(), &goal)? } else { fs::copy(entry.path(), goal).map(|_| ())? }
    }
    Ok(())
}

/// True if a bundled file is missing or different in Raycast.
fn differs(from: &Path, to: &Path) -> bool {
    let Ok(entries) = fs::read_dir(from) else { return false };
    entries.flatten().any(|e| {
        let other = to.join(e.file_name());
        if e.path().is_dir() { differs(&e.path(), &other) } else { fs::read(e.path()).ok() != fs::read(other).ok() }
    })
}

fn encode(path: &Path) -> String {
    path.to_string_lossy().bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Tells Raycast in the background that there is a freshly built extension.
fn announce(folder: &Path) -> Result<(), String> {
    for signal in ["start", "build-start", "build-success", "stop"] {
        let url = format!("raycast://cli/{NAME}/{signal}?cwd={}&info=", encode(folder));
        let out = Command::new("open").args(["-g", "-b", "com.raycast.macos", &url]).output().map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        sleep(Duration::from_secs(2));
    }
    Ok(())
}

pub fn install(bundle: &Path, home: &Path) -> Result<(), String> {
    if !bundle.join("package.json").exists() {
        return Err("the extension is missing in this build".into());
    }
    let to = target(home);
    copy(bundle, &to).map_err(|e| e.to_string())?;
    announce(&to)
}

/// After an update of the app: brings an installed extension to the same version.
pub fn update(bundle: &Path, home: &Path) {
    let to = target(home);
    if !cfg!(target_os = "macos") || !to.join("package.json").exists() || !differs(bundle, &to) {
        return;
    }
    let new_commands = fs::read(bundle.join("package.json")).ok() != fs::read(to.join("package.json")).ok();
    if copy(bundle, &to).is_ok() && new_commands {
        let _ = announce(&to);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_and_notices_changes() {
        let dir = tempfile::tempdir().unwrap();
        let (from, home) = (dir.path().join("from"), dir.path().join("home"));
        fs::create_dir_all(from.join("assets")).unwrap();
        fs::write(from.join("package.json"), "{}").unwrap();
        fs::write(from.join("assets/icon.png"), "a").unwrap();
        let to = target(&home);
        assert!(differs(&from, &to));
        copy(&from, &to).unwrap();
        assert!(!differs(&from, &to));
        fs::write(from.join("assets/icon.png"), "b").unwrap();
        assert!(differs(&from, &to));
        assert_eq!(encode(Path::new("/a b/ü")), "%2Fa%20b%2F%C3%BC");
    }
}
