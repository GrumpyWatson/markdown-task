//! Puts the extension that comes with the app into Raycast, in the way `ray develop` does.
//! Raycast does not document this way, so the source folder also has `scripts/install-raycast.command`.
use crate::state::{text, Res};
use serde::Serialize;
use std::{
    fs, io,
    path::{Path, PathBuf},
    process::Command,
    thread::sleep,
    time::Duration,
};

const NAME: &str = "markdown-task";

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    /// Raycast is missing, or this is no Mac
    Unavailable,
    Ready,
    Installed,
}

fn place(home: &Path) -> PathBuf {
    home.join(".config/raycast/extensions").join(NAME)
}
fn manifest(folder: &Path) -> PathBuf {
    folder.join("package.json")
}

pub fn status(home: &Path) -> Status {
    let there = || Command::new("open").args(["-Ra", "Raycast"]).output().is_ok_and(|o| o.status.success());
    if !cfg!(target_os = "macos") || !there() {
        Status::Unavailable
    } else if manifest(&place(home)).exists() {
        Status::Installed
    } else {
        Status::Ready
    }
}

pub fn install(bundle: &Path, home: &Path) -> Res<()> {
    if !manifest(bundle).exists() {
        return Err("the extension is missing in this build".into());
    }
    let to = place(home);
    copy(bundle, &to).map_err(text)?;
    announce(&to)
}

/// Brings an installed extension to the version of the app, after an update of the app.
pub fn update(bundle: &Path, home: &Path) {
    let to = place(home);
    if !cfg!(target_os = "macos") || !manifest(&to).exists() || same(bundle, &to) {
        return;
    }
    let same_commands = same(&manifest(bundle), &manifest(&to));
    if copy(bundle, &to).is_ok() && !same_commands {
        let _ = announce(&to);
    }
}

fn copy(from: &Path, to: &Path) -> io::Result<()> {
    if !from.is_dir() {
        return fs::copy(from, to).map(|_| ());
    }
    fs::create_dir_all(to)?;
    fs::read_dir(from)?.try_for_each(|entry| {
        let entry = entry?;
        copy(&entry.path(), &to.join(entry.file_name()))
    })
}

/// Whether everything in `from` is the same in `to`. More may be there.
fn same(from: &Path, to: &Path) -> bool {
    match fs::read_dir(from) {
        Ok(entries) => entries.flatten().all(|e| same(&e.path(), &to.join(e.file_name()))),
        Err(_) => fs::read(from).ok() == fs::read(to).ok(),
    }
}

fn encode(path: &Path) -> String {
    let byte = |b: u8| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { char::from(b).to_string() } else { format!("%{b:02X}") };
    path.to_string_lossy().bytes().map(byte).collect()
}

/// Tells Raycast, without bringing it to the front, that an extension has just been built.
fn announce(folder: &Path) -> Res<()> {
    for signal in ["start", "build-start", "build-success", "stop"] {
        let url = format!("raycast://cli/{NAME}/{signal}?cwd={}&info=", encode(folder));
        let out = Command::new("open").args(["-g", "-b", "com.raycast.macos", &url]).output().map_err(text)?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().into());
        }
        sleep(Duration::from_secs(2));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_and_notices_changes() {
        let dir = tempfile::tempdir().unwrap();
        let (from, to) = (dir.path().join("from"), place(&dir.path().join("home")));
        fs::create_dir_all(from.join("assets")).unwrap();
        fs::write(from.join("package.json"), "{}").unwrap();
        fs::write(from.join("assets/icon.png"), "a").unwrap();
        assert!(!same(&from, &to));
        copy(&from, &to).unwrap();
        assert!(same(&from, &to) && manifest(&to).exists());
        fs::write(to.join("more.txt"), "x").unwrap();
        assert!(same(&from, &to));
        fs::write(from.join("assets/icon.png"), "b").unwrap();
        assert!(!same(&from, &to));
    }

    #[test]
    fn a_path_fits_into_an_address() {
        assert_eq!(encode(Path::new("/a b/ü")), "%2Fa%20b%2F%C3%BC");
    }
}
