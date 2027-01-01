//! Everything the interface can ask for. What could do harm is checked here or below, never only in the interface.
use crate::{
    calendar,
    disk::{self, FileInfo, NoteHead},
    language::german,
    menus, open, quit as quitting, raycast,
    state::{replace, text as failed, App, Res},
    update, windows,
};
use serde::Serialize;
use std::{collections::BTreeMap, fs, path::PathBuf};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_dialog::DialogExt as _;
use tauri_plugin_global_shortcut::GlobalShortcutExt as _;
use tauri_plugin_notification::NotificationExt as _;

fn one_of(allowed: &[&str], value: String) -> Res<Option<String>> {
    if allowed.contains(&value.as_str()) { Ok(Some(value)) } else { Err(format!("unknown value: {value}")) }
}

// ---------- the folder ----------

#[derive(Serialize)]
pub struct FolderInfo {
    id: String,
    label: String,
    brain: bool,
}

#[tauri::command]
pub fn folder(app: State<App>) -> Option<FolderInfo> {
    app.disk().ok().map(|d| FolderInfo { id: d.id(), label: d.label(), brain: d.brain })
}

fn use_folder(handle: &AppHandle, app: State<App>, path: PathBuf) -> Res<Option<FolderInfo>> {
    app.change(|c| c.folder = Some(path))?;
    let _ = handle.emit_to("quick", "folder-changed", ());
    Ok(folder(app))
}

/// Only this dialog can choose a folder. The interface cannot name one.
#[tauri::command]
pub async fn pick_folder(handle: AppHandle, app: State<'_, App>) -> Res<Option<FolderInfo>> {
    match handle.dialog().file().blocking_pick_folder() {
        Some(picked) => use_folder(&handle, app, picked.into_path().map_err(failed)?),
        None => Ok(None),
    }
}

/// Puts invented tasks into a folder below the home folder and opens it. If it is there already, it is only opened.
#[tauri::command(async)]
pub fn sample_folder(handle: AppHandle, app: State<App>, files: BTreeMap<String, String>) -> Res<Option<FolderInfo>> {
    let root = handle.path().home_dir().map_err(failed)?.join(if german() { "Markdown Task Beispiele" } else { "Markdown Task Samples" });
    if !root.exists() {
        // All are checked before the first one is written.
        let files = files.iter().map(|(path, content)| Ok((disk::parts(path)?.iter().fold(root.clone(), |full, part| full.join(part)), content))).collect::<Res<Vec<_>>>()?;
        for (path, content) in files {
            fs::create_dir_all(path.parent().unwrap_or(&root)).map_err(failed)?;
            fs::write(path, content).map_err(failed)?;
        }
    }
    use_folder(&handle, app, root)
}

/// Shows the chosen folder in the Finder or the Explorer.
#[tauri::command]
pub fn reveal_folder(app: State<App>) -> Res<()> {
    open::folder(app.config().folder.ok_or("no folder")?)
}

// ---------- the files in it ----------

#[tauri::command(async)]
pub fn list(app: State<App>) -> Res<Vec<FileInfo>> {
    app.disk()?.list()
}

#[tauri::command(async)]
pub fn read(app: State<App>, path: String) -> Res<String> {
    app.disk()?.read(&path)
}

#[tauri::command(async)]
pub fn write(app: State<App>, path: String, text: String) -> Res<()> {
    app.disk()?.write(&path, &text)
}

#[tauri::command(async)]
pub fn create(app: State<App>, path: String, text: String) -> Res<()> {
    app.disk()?.create(&path, &text)
}

#[tauri::command(async)]
pub fn remove(app: State<App>, path: String) -> Res<()> {
    app.disk()?.remove(&path)
}

#[tauri::command(async)]
pub fn scan(app: State<App>) -> Res<Vec<NoteHead>> {
    Ok(app.disk()?.scan())
}

#[tauri::command(async)]
pub fn names(app: State<App>) -> Res<Vec<String>> {
    Ok(app.disk()?.names())
}

// ---------- preferences that belong to the system ----------

#[derive(Serialize)]
pub struct Preferences {
    mcp: String,
    /// where the MCP server is
    server: String,
    shortcut: String,
    autostart: bool,
    login_window: bool,
    version: String,
}

#[tauri::command]
pub fn preferences(handle: AppHandle, app: State<App>) -> Preferences {
    let config = app.config();
    let server = handle.path().resource_dir().unwrap_or_default().join("mcp-server.mjs").to_string_lossy().into_owned();
    Preferences {
        shortcut: config.shortcut().into(),
        mcp: config.mcp.unwrap_or_else(|| "off".into()),
        // Windows adds a prefix that other programs do not understand.
        server: server.strip_prefix(r"\\?\").map(Into::into).unwrap_or(server),
        autostart: handle.autolaunch().is_enabled().unwrap_or(false),
        login_window: config.login_window.unwrap_or(false),
        version: version(&handle),
    }
}

fn version(handle: &AppHandle) -> String {
    handle.package_info().version.to_string()
}

#[tauri::command]
pub fn language() -> &'static str {
    if german() { "de" } else { "en" }
}

/// Raycast speaks the language that was chosen in the app.
#[tauri::command]
pub fn set_language(app: State<App>, lang: String) -> Res<()> {
    let lang = one_of(&["de", "en"], lang)?;
    app.change(|c| c.lang = lang)
}

#[tauri::command]
pub fn set_mcp(app: State<App>, level: String) -> Res<()> {
    let level = one_of(&["off", "read", "suggest", "write"], level)?;
    app.change(|c| c.mcp = level)
}

/// An empty text switches the shortcut off. If another program has it, the old one stays.
#[tauri::command]
pub fn set_shortcut(handle: AppHandle, app: State<App>, keys: String) -> Res<()> {
    let shortcuts = handle.global_shortcut();
    let _ = shortcuts.unregister_all();
    if !keys.is_empty() {
        if let Err(e) = shortcuts.register(keys.as_str()) {
            let _ = shortcuts.register(app.config().shortcut());
            return Err(failed(e));
        }
    }
    app.change(|c| c.shortcut = Some(keys))
}

#[tauri::command]
pub fn set_autostart(handle: AppHandle, on: bool) -> Res<()> {
    let auto = handle.autolaunch();
    if on { auto.enable() } else { auto.disable() }.map_err(failed)
}

#[tauri::command]
pub fn set_login_window(app: State<App>, on: bool) -> Res<()> {
    app.change(|c| c.login_window = Some(on))
}

// ---------- the settings of the interface ----------

#[tauri::command]
pub fn kept_settings(app: State<App>) -> Option<String> {
    fs::read_to_string(app.settings_file()).ok()
}

#[tauri::command]
pub fn keep_settings(app: State<App>, text: String) -> Res<()> {
    replace(&app.settings_file(), &text)
}

/// The user chooses the place in a dialog. The interface cannot name one.
#[tauri::command]
pub async fn export_settings(handle: AppHandle, name: String, text: String) -> Res<bool> {
    let dialog = handle.dialog().file().set_file_name(format!("{name}.json")).add_filter("JSON", &["json"]);
    let Some(to) = dialog.blocking_save_file() else { return Ok(false) };
    fs::write(to.into_path().map_err(failed)?, text).map_err(failed)?;
    Ok(true)
}

/// Nothing if the user changes their mind, an empty text for what cannot be a settings file.
#[tauri::command]
pub async fn import_settings(handle: AppHandle) -> Res<Option<String>> {
    let Some(from) = handle.dialog().file().add_filter("JSON", &["json"]).blocking_pick_file() else { return Ok(None) };
    let path = from.into_path().map_err(failed)?;
    if path.metadata().map_err(failed)?.len() > 1_000_000 {
        return Ok(Some(String::new()));
    }
    Ok(Some(String::from_utf8(fs::read(path).map_err(failed)?).unwrap_or_default()))
}

// ---------- other programs ----------

pub fn raycast_bundle(handle: &AppHandle) -> PathBuf {
    handle.path().resource_dir().unwrap_or_default().join("raycast")
}

#[tauri::command(async)]
pub fn raycast_status(handle: AppHandle) -> Res<raycast::Status> {
    Ok(raycast::status(&handle.path().home_dir().map_err(failed)?))
}

#[tauri::command(async)]
pub fn install_raycast(handle: AppHandle) -> Res<()> {
    raycast::install(&raycast_bundle(&handle), &handle.path().home_dir().map_err(failed)?)
}

#[tauri::command(async)]
pub fn calendar_access() -> &'static str {
    calendar::access()
}

#[tauri::command(async)]
pub fn calendar_ask() -> &'static str {
    calendar::ask()
}

#[tauri::command(async)]
pub fn calendars() -> Vec<calendar::Calendar> {
    calendar::calendars()
}

#[tauri::command(async)]
pub fn events(from: f64, to: f64, off: Vec<String>) -> Vec<calendar::Event> {
    calendar::events(from, to, &off)
}

#[tauri::command]
pub fn calendar_settings() -> Res<()> {
    open::url("x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars")
}

#[tauri::command]
pub fn open_link(url: String) -> Res<()> {
    open::link(&url)
}

/// The text that another program handed over, once.
#[tauri::command]
pub fn take_text(app: State<App>) -> Option<String> {
    app.text.lock().unwrap().take()
}

// ---------- the app itself ----------

#[tauri::command(async)]
pub fn check_update(handle: AppHandle) -> Res<update::Update> {
    update::check(&version(&handle))
}

#[tauri::command]
pub fn open_releases() -> Res<()> {
    update::open_page()
}

#[tauri::command]
pub fn notify(handle: AppHandle, title: String, body: String) -> Res<()> {
    let note = handle.notification().builder().title(title).body(body);
    #[cfg(target_os = "macos")]
    let note = note.sound("Glass");
    note.show().map_err(failed)
}

#[tauri::command]
pub fn badge(handle: AppHandle, count: u32) {
    menus::badge(&handle, count);
}

#[tauri::command]
pub fn show_main(handle: AppHandle) {
    windows::show_main(&handle);
}

#[tauri::command]
pub fn hide_quick(handle: AppHandle) {
    windows::close_small(&handle);
}

#[tauri::command]
pub fn quit(handle: AppHandle) {
    quitting::ask(&handle);
}

#[tauri::command]
pub fn quit_hold(handle: AppHandle, stay: bool) {
    quitting::hold(&handle, stay);
}

#[tauri::command]
pub fn quit_now(handle: AppHandle) {
    handle.exit(0);
}
