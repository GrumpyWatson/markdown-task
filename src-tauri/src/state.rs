//! What the app knows while it runs, and `config.json`, which Raycast and the MCP server read too.
use crate::disk::Disk;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
    time::Instant,
};

/// Errors go to the interface, which only needs their text.
pub type Res<T> = Result<T, String>;

pub fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

const SHORTCUT: &str = "Control+Alt+Space";

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<PathBuf>,
    /// what AI programs may do: off, read, suggest or write
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mcp: Option<String>,
    /// opens the small window from anywhere; an empty text means none
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shortcut: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    /// at login: show the large window and not only the icon in the menu bar
    #[serde(skip_serializing_if = "Option::is_none")]
    pub login_window: Option<bool>,
    /// fields of other versions survive
    #[serde(flatten)]
    pub other: Map<String, Value>,
}

impl Config {
    pub fn shortcut(&self) -> &str {
        self.shortcut.as_deref().unwrap_or(SHORTCUT)
    }
}

/// The small window: whether it is open, and which opening this is. An old closing must not hide a new opening.
#[derive(Clone, Copy)]
pub struct Small {
    pub open: bool,
    pub turn: u32,
    pub closed: Instant,
}

pub struct App {
    path: PathBuf,
    config: Mutex<Config>,
    small: Mutex<Small>,
    /// text from another program, until the small window takes it
    pub text: Mutex<Option<String>>,
}

impl App {
    pub fn load(path: PathBuf) -> Self {
        let config = fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        Self { path, config: Mutex::new(config), small: Mutex::new(Small { open: false, turn: 0, closed: Instant::now() }), text: Mutex::default() }
    }

    pub fn config(&self) -> Config {
        self.config.lock().unwrap().clone()
    }

    /// Changes the file first, so the app never believes something that is not saved.
    pub fn change(&self, edit: impl FnOnce(&mut Config)) -> Res<()> {
        let mut config = self.config.lock().unwrap();
        let mut next = config.clone();
        edit(&mut next);
        replace(&self.path, &serde_json::to_string_pretty(&next).map_err(text)?)?;
        *config = next;
        Ok(())
    }

    pub fn disk(&self) -> Res<Disk> {
        self.config().folder.map(|f| Disk::open(&f)).ok_or_else(|| "no folder".into())
    }

    /// The settings of the interface, next to `config.json`.
    pub fn settings_file(&self) -> PathBuf {
        self.path.with_file_name("settings.json")
    }

    pub fn small(&self) -> MutexGuard<'_, Small> {
        self.small.lock().unwrap()
    }
}

/// Writes a file completely or not at all.
pub fn replace(path: &Path, content: &str) -> Res<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(text)?;
    }
    let draft = path.with_extension("tmp");
    fs::write(&draft, content).map_err(text)?;
    fs::rename(&draft, path).map_err(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_what_it_does_not_know() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("new/config.json");
        let app = App::load(path.clone());
        assert_eq!(app.config().shortcut(), SHORTCUT);
        assert!(app.disk().is_err());
        replace(&path, r#"{ "folder": "/x", "keep": [1] }"#).unwrap();
        let app = App::load(path.clone());
        app.change(|c| c.shortcut = Some(String::new())).unwrap();
        assert_eq!(app.config().shortcut(), "");
        let saved: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(saved, serde_json::json!({ "folder": "/x", "shortcut": "", "keep": [1] }));
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
    }

    #[test]
    fn a_broken_file_is_like_none() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        fs::write(&path, "{ broken").unwrap();
        assert_eq!(App::load(path).config(), Config::default());
    }
}
