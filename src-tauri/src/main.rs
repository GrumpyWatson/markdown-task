#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod disk;
mod raycast;
#[cfg(target_os = "macos")]
mod calendar;
#[cfg(target_os = "macos")]
mod panel;
#[cfg(target_os = "macos")]
mod services;
mod update;

use disk::{Disk, FileInfo, NoteHead};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU8, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalPosition, Manager, PhysicalPosition, State, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_dialog::DialogExt as _;
use tauri_plugin_global_shortcut::{GlobalShortcutExt as _, ShortcutState};
use tauri_plugin_notification::NotificationExt as _;

/// Room around the card in the small window, for its shadow. The same as in `style.css`.
const EDGE: f64 = 36.0;
/// How long the small window takes to disappear.
const FADE: Duration = Duration::from_millis(170);

const SHORTCUT: &str = "Control+Alt+Space";

/// Shared with Raycast and the MCP server, which only read it.
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Config {
    #[serde(skip_serializing_if = "Option::is_none")]
    folder: Option<PathBuf>,
    #[serde(skip_serializing_if = "Option::is_none")]
    mcp: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    shortcut: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    lang: Option<String>,
    /// at login: show the large window instead of only the menu bar icon
    #[serde(skip_serializing_if = "Option::is_none")]
    login_window: Option<bool>,
    #[serde(flatten)]
    other: serde_json::Map<String, serde_json::Value>,
}

struct App {
    config: Mutex<Config>,
    path: PathBuf,
    quick_closed: Mutex<Instant>,
    /// open or not, and a count that tells an old closing from a new opening
    quick: Mutex<(bool, u32)>,
    /// text from another program, until the small window takes it
    text: Mutex<Option<String>>,
}

type Res<T> = Result<T, String>;

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Writes a file completely or not at all.
fn whole(path: &Path, content: &str) -> Res<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(text)?;
    }
    let temp = path.with_extension("tmp");
    fs::write(&temp, content).map_err(text)?;
    fs::rename(&temp, path).map_err(text)
}

impl App {
    fn change(&self, f: impl FnOnce(&mut Config)) -> Res<()> {
        let mut config = self.config.lock().unwrap();
        let mut next = config.clone();
        f(&mut next);
        whole(&self.path, &serde_json::to_string_pretty(&next).map_err(text)?)?;
        *config = next;
        Ok(())
    }

    fn disk(&self) -> Res<Disk> {
        self.config.lock().unwrap().folder.as_deref().map(Disk::open).ok_or_else(|| "no folder".into())
    }
}

#[derive(Serialize)]
struct FolderInfo {
    /// tells folders apart that have the same name, without telling their path
    id: String,
    label: String,
    brain: bool,
}

#[tauri::command]
fn folder(app: State<App>) -> Option<FolderInfo> {
    app.disk().ok().map(|d| FolderInfo { id: d.id(), label: d.label(), brain: d.brain })
}

/// Only this dialog can choose a folder, the interface cannot name one.
#[tauri::command]
async fn pick_folder(handle: AppHandle, app: State<'_, App>) -> Res<Option<FolderInfo>> {
    let Some(picked) = handle.dialog().file().blocking_pick_folder() else { return Ok(None) };
    let path = picked.into_path().map_err(text)?;
    app.change(|c| c.folder = Some(path))?;
    let _ = handle.emit_to("quick", "folder-changed", ());
    Ok(folder(app))
}

/// Puts invented tasks into a new folder below the home folder and opens it. An existing one is only opened.
#[tauri::command(async)]
fn sample_folder(app: State<App>, handle: AppHandle, files: BTreeMap<String, String>) -> Res<Option<FolderInfo>> {
    let root = handle.path().home_dir().map_err(text)?.join(if german() { "Markdown Task Beispiele" } else { "Markdown Task Samples" });
    if !root.exists() {
        for (path, content) in &files {
            let parts: Vec<&str> = path.split('/').collect();
            if parts.iter().any(|p| p.is_empty() || p.starts_with('.') || p.contains(['\\', ':'])) || !path.ends_with(".md") {
                return Err("forbidden".into());
            }
            let full = parts.iter().fold(root.clone(), |full, p| full.join(p));
            fs::create_dir_all(full.parent().unwrap()).map_err(text)?;
            fs::write(full, content).map_err(text)?;
        }
    }
    app.change(|c| c.folder = Some(root))?;
    let _ = handle.emit_to("quick", "folder-changed", ());
    Ok(folder(app))
}

/// Shows the chosen folder in Finder or Explorer.
#[tauri::command]
fn reveal_folder(app: State<App>) -> Res<()> {
    let folder = app.config.lock().unwrap().folder.clone().ok_or("no folder")?;
    let program = if cfg!(target_os = "macos") { "open" } else if cfg!(windows) { "explorer" } else { "xdg-open" };
    std::process::Command::new(program).arg(folder).spawn().map(|_| ()).map_err(text)
}

#[tauri::command(async)]
fn list(app: State<App>) -> Res<Vec<FileInfo>> {
    app.disk()?.list()
}
#[tauri::command(async)]
fn read(app: State<App>, path: String) -> Res<String> {
    app.disk()?.read(&path)
}
#[tauri::command(async)]
fn write(app: State<App>, path: String, text: String) -> Res<()> {
    app.disk()?.write(&path, &text)
}
#[tauri::command(async)]
fn create(app: State<App>, path: String, text: String) -> Res<()> {
    app.disk()?.create(&path, &text)
}
#[tauri::command(async)]
fn remove(app: State<App>, path: String) -> Res<()> {
    app.disk()?.remove(&path)
}
#[tauri::command(async)]
fn scan(app: State<App>) -> Res<Vec<NoteHead>> {
    Ok(app.disk()?.scan())
}
#[tauri::command(async)]
fn names(app: State<App>) -> Res<Vec<String>> {
    Ok(app.disk()?.names())
}

#[derive(Serialize)]
struct Preferences {
    mcp: String,
    server: String,
    shortcut: String,
    autostart: bool,
    login_window: bool,
    version: String,
}

#[tauri::command]
fn preferences(handle: AppHandle, app: State<App>) -> Preferences {
    let config = app.config.lock().unwrap();
    let server = handle.path().resource_dir().unwrap_or_default().join("mcp-server.mjs").to_string_lossy().into_owned();
    Preferences {
        mcp: config.mcp.clone().unwrap_or_else(|| "off".into()),
        // Windows adds a prefix that other programs do not understand.
        server: server.strip_prefix(r"\\?\").map(Into::into).unwrap_or(server),
        shortcut: config.shortcut.clone().unwrap_or_else(|| SHORTCUT.into()),
        autostart: handle.autolaunch().is_enabled().unwrap_or(false),
        login_window: config.login_window.unwrap_or(false),
        version: handle.package_info().version.to_string(),
    }
}

/// The web view does not reliably know the language of the system.
#[tauri::command]
fn language() -> &'static str {
    if german() { "de" } else { "en" }
}

fn raycast_bundle(handle: &AppHandle) -> PathBuf {
    handle.path().resource_dir().unwrap_or_default().join("raycast")
}

#[tauri::command(async)]
fn raycast_status(handle: AppHandle) -> Res<raycast::Status> {
    Ok(raycast::status(&handle.path().home_dir().map_err(text)?))
}

#[tauri::command(async)]
fn install_raycast(handle: AppHandle) -> Res<()> {
    raycast::install(&raycast_bundle(&handle), &handle.path().home_dir().map_err(text)?)
}

#[tauri::command(async)]
fn check_update(handle: AppHandle) -> Res<update::Update> {
    update::check(&handle.package_info().version.to_string())
}

#[tauri::command]
fn open_releases() -> Res<()> {
    update::open_page()
}

#[tauri::command]
fn set_mcp(app: State<App>, level: String) -> Res<()> {
    if !["off", "read", "suggest", "write"].contains(&level.as_str()) {
        return Err("unknown level".into());
    }
    app.change(|c| c.mcp = Some(level))
}

/// Raycast speaks the language chosen in the app.
#[tauri::command]
fn set_language(app: State<App>, lang: String) -> Res<()> {
    if !["de", "en"].contains(&lang.as_str()) {
        return Err("unknown language".into());
    }
    app.change(|c| c.lang = Some(lang))
}

/// An empty text switches the shortcut off. A taken one is refused and the old one stays.
#[tauri::command]
fn set_shortcut(handle: AppHandle, app: State<App>, keys: String) -> Res<()> {
    let old = app.config.lock().unwrap().shortcut.clone().unwrap_or_else(|| SHORTCUT.into());
    let shortcuts = handle.global_shortcut();
    let _ = shortcuts.unregister_all();
    if !keys.is_empty() {
        if let Err(e) = shortcuts.register(keys.as_str()) {
            let _ = shortcuts.register(old.as_str());
            return Err(text(e));
        }
    }
    app.change(|c| c.shortcut = Some(keys))
}

#[tauri::command]
fn set_autostart(handle: AppHandle, on: bool) -> Res<()> {
    let auto = handle.autolaunch();
    if on { auto.enable() } else { auto.disable() }.map_err(text)
}

#[tauri::command]
fn set_login_window(app: State<App>, on: bool) -> Res<()> {
    app.change(|c| c.login_window = Some(on))
}

/// The settings of the interface, in a file of their own next to `config.json`.
#[tauri::command]
fn kept_settings(app: State<App>) -> Option<String> {
    fs::read_to_string(app.path.with_file_name("settings.json")).ok()
}

#[tauri::command]
fn keep_settings(app: State<App>, text: String) -> Res<()> {
    whole(&app.path.with_file_name("settings.json"), &text)
}

/// The user chooses the place in a dialog, the interface cannot name one.
#[tauri::command]
async fn export_settings(handle: AppHandle, name: String, text: String) -> Res<bool> {
    let Some(to) = handle.dialog().file().set_file_name(format!("{name}.json")).add_filter("JSON", &["json"]).blocking_save_file() else { return Ok(false) };
    fs::write(to.into_path().map_err(self::text)?, text).map_err(self::text)?;
    Ok(true)
}

#[tauri::command]
async fn import_settings(handle: AppHandle) -> Res<Option<String>> {
    let Some(from) = handle.dialog().file().add_filter("JSON", &["json"]).blocking_pick_file() else { return Ok(None) };
    let path = from.into_path().map_err(text)?;
    if fs::metadata(&path).map_err(text)?.len() > 1_000_000 {
        return Ok(Some(String::new()));
    }
    // Something that is not text is not a settings file either.
    Ok(Some(String::from_utf8(fs::read(path).map_err(text)?).unwrap_or_default()))
}

/// Shows how many reminders wait: a number beside the menu bar icon, elsewhere in its tooltip.
#[tauri::command]
fn badge(handle: AppHandle, count: u32) {
    if let Some(tray) = handle.tray_by_id("tray") {
        #[cfg(target_os = "macos")]
        let _ = tray.set_title((count > 0).then(|| count.to_string()));
        let _ = tray.set_tooltip(Some(if count > 0 { format!("Markdown Task ({count})") } else { "Markdown Task".into() }));
    }
}

/// "unavailable" where there is no calendar the app could read.
#[tauri::command(async)]
fn calendar_access() -> &'static str {
    #[cfg(target_os = "macos")]
    return calendar::access();
    #[cfg(not(target_os = "macos"))]
    "unavailable"
}

#[tauri::command(async)]
fn calendar_ask() -> &'static str {
    #[cfg(target_os = "macos")]
    return calendar::ask();
    #[cfg(not(target_os = "macos"))]
    "unavailable"
}

#[cfg(target_os = "macos")]
#[tauri::command(async)]
fn calendars() -> Vec<calendar::Calendar> {
    calendar::calendars()
}

#[cfg(target_os = "macos")]
#[tauri::command(async)]
fn events(from: f64, to: f64, off: Vec<String>) -> Vec<calendar::Event> {
    calendar::events(from, to, &off)
}

#[cfg(not(target_os = "macos"))]
#[tauri::command(async)]
fn calendars() -> Vec<()> {
    vec![]
}

#[cfg(not(target_os = "macos"))]
#[tauri::command(async)]
fn events() -> Vec<()> {
    vec![]
}

#[tauri::command]
fn calendar_settings() -> Res<()> {
    update::open("x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars")
}

#[tauri::command]
fn take_text(app: State<App>) -> Option<String> {
    app.text.lock().unwrap().take()
}

/// Web pages, mail and a few programs. Notes can come from others, so nothing here may open a file or run something.
const SCHEMES: [&str; 14] = ["https", "http", "mailto", "message", "msteams", "slack", "obsidian", "notion", "raycast-notes", "things", "ms-outlook", "onenote", "zoommtg", "tel"];

fn safe_link(url: &str) -> bool {
    url.len() < 4096
        && url.split_once(':').is_some_and(|(scheme, rest)| !rest.is_empty() && SCHEMES.contains(&scheme.to_ascii_lowercase().as_str()))
        && !url.chars().any(|c| c.is_control() || c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>' | '`'))
}

#[tauri::command]
fn open_link(url: String) -> Res<()> {
    if !safe_link(&url) {
        return Err("forbidden".into());
    }
    update::open(&url)
}

#[tauri::command]
fn quit(handle: AppHandle) {
    leave(&handle);
}

#[tauri::command]
fn quit_now(handle: AppHandle) {
    handle.exit(0);
}

/// 0: nobody wants to quit, 1: the large window was asked, 2: it is saving.
static QUITTING: AtomicU8 = AtomicU8::new(0);

/// The large window answers here. With `stay`, something could not be saved and the user has to see it.
#[tauri::command]
fn quit_hold(handle: AppHandle, stay: bool) {
    QUITTING.store(if stay { 0 } else { 2 }, Ordering::Relaxed);
    if stay {
        show_main(handle);
    }
}

/// The large window first saves what is still being typed. If it does not answer, or if the user asks twice, the app ends anyway.
fn leave(handle: &AppHandle) {
    if QUITTING.swap(1, Ordering::Relaxed) != 0 {
        handle.exit(0);
        return;
    }
    let _ = handle.emit_to("main", "quitting", ());
    let handle = handle.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(1500));
        if QUITTING.load(Ordering::Relaxed) == 1 {
            handle.exit(0);
        }
    });
}

#[tauri::command]
fn notify(handle: AppHandle, title: String, body: String) -> Res<()> {
    let note = handle.notification().builder().title(title).body(body);
    #[cfg(target_os = "macos")]
    let note = note.sound("Glass");
    note.show().map_err(text)
}

#[tauri::command]
fn show_main(handle: AppHandle) {
    in_dock(&handle, true);
    if let Some(w) = handle.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    close_quick(&handle);
}

/// While only the menu bar icon is left, the app does not need a place in the Dock.
fn in_dock(handle: &AppHandle, visible: bool) {
    #[cfg(target_os = "macos")]
    let _ = handle.set_activation_policy(if visible { tauri::ActivationPolicy::Regular } else { tauri::ActivationPolicy::Accessory });
    #[cfg(not(target_os = "macos"))]
    let _ = (handle, visible);
}

fn hide_main(window: &tauri::Window) {
    let _ = window.hide();
    if window.label() == "main" {
        in_dock(window.app_handle(), false);
    }
}

#[tauri::command]
fn hide_quick(handle: AppHandle) {
    close_quick(&handle);
}

fn close_quick(handle: &AppHandle) {
    let Some(w) = handle.get_webview_window("quick") else { return };
    let app = handle.state::<App>();
    let turn = {
        let mut quick = app.quick.lock().unwrap();
        if !quick.0 {
            return;
        }
        quick.0 = false;
        quick.1
    };
    *app.quick_closed.lock().unwrap() = Instant::now();
    // The page fades out first. It is empty then, so the next opening starts without a flash.
    let _ = handle.emit_to("quick", "quick-closing", ());
    let handle = handle.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FADE);
        let main = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if *main.state::<App>().quick.lock().unwrap() != (false, turn) {
                return;
            }
            let _ = w.hide();
        });
    });
}

/// Tells the page where the card grows from.
#[derive(Clone, Serialize)]
struct Shown {
    /// middle of the icon, measured from the left edge of the window
    at: Option<f64>,
    /// the icon is below the window, as in the Windows taskbar
    up: bool,
}

/// Where the menu bar icon is, in pixels.
#[derive(Clone, Copy)]
struct Icon {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// Opens the small window with a text that is about to become a task.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn quick_text(handle: &AppHandle, text: String) {
    *handle.state::<App>().text.lock().unwrap() = Some(text);
    if !handle.state::<App>().quick.lock().unwrap().0 {
        toggle_quick(handle, None);
    }
    let _ = handle.emit_to("quick", "quick-text", ());
}

/// Opens the small window below the menu bar icon, or in the upper middle of the screen.
fn toggle_quick(handle: &AppHandle, icon: Option<Icon>) {
    let Some(w) = handle.get_webview_window("quick") else { return };
    if handle.state::<App>().quick.lock().unwrap().0 {
        close_quick(handle);
        return;
    }
    // Clicking the icon first takes the focus, which has just closed the window.
    if icon.is_some() && handle.state::<App>().quick_closed.lock().unwrap().elapsed() < Duration::from_millis(300) {
        return;
    }
    // macOS places windows in points. Every screen reports pixels in its own scale, so each value is converted first.
    let mac = cfg!(target_os = "macos");
    let unit = |scale: f64| if mac { scale } else { 1.0 };
    let primary = handle.primary_monitor().ok().flatten();
    let primary_scale = primary.as_ref().map_or(1.0, |m| m.scale_factor());
    let cursor = handle.cursor_position().ok();
    let inside = |m: &tauri::Monitor, x: f64, y: f64| {
        let k = unit(m.scale_factor());
        let (px, py) = (m.position().x as f64 / k, m.position().y as f64 / k);
        x >= px && x < px + m.size().width as f64 / k && y >= py && y < py + m.size().height as f64 / k
    };
    let monitor = handle.available_monitors().unwrap_or_default().into_iter().find(|m| match (icon, cursor) {
        (Some(r), _) => {
            let k = unit(m.scale_factor());
            inside(m, (r.x + r.width / 2.0) / k, (r.y + r.height / 2.0) / k)
        }
        (None, Some(c)) => inside(m, c.x / unit(primary_scale), c.y / unit(primary_scale)),
        _ => false,
    });
    let mut shown = Shown { at: None, up: false };
    if let Some(m) = monitor.or(primary) {
        let k = unit(m.scale_factor());
        let area = m.work_area();
        let (left, top) = (area.position.x as f64 / k, area.position.y as f64 / k);
        let (wide, high) = (area.size.width as f64 / k, area.size.height as f64 / k);
        let size = w.outer_size().unwrap_or_default();
        let own = unit(w.scale_factor().unwrap_or(1.0));
        let (width, height) = (size.width as f64 / own, size.height as f64 / own);
        // The card is smaller than the window; sizes on Windows are pixels, the edge is not.
        let edge = EDGE * if mac { 1.0 } else { m.scale_factor() };
        shown.up = icon.is_some_and(|r| r.y / k > top + high / 2.0);
        let middle = icon.map(|r| (r.x + r.width / 2.0) / k);
        let (x, y) = match icon {
            Some(r) => (middle.unwrap_or(0.0) - width / 2.0, if shown.up { r.y / k - height } else { (r.y + r.height) / k }),
            None => (left + (wide - width) / 2.0, top + high / 6.0),
        };
        let x = x.clamp(left + 8.0 - edge, (left + wide - width - 8.0 + edge).max(left + 8.0 - edge));
        let y = y.clamp(top, (top + high - height).max(top));
        shown.at = middle.map(|c| (c - x) / if mac { 1.0 } else { m.scale_factor() });
        let _ = if mac { w.set_position(LogicalPosition::new(x, y)) } else { w.set_position(PhysicalPosition::new(x as i32, y as i32)) };
    }
    {
        let state = handle.state::<App>();
        let mut quick = state.quick.lock().unwrap();
        *quick = (true, quick.1.wrapping_add(1));
    }
    let _ = w.show();
    // `set_focus` would bring the whole app to the front, and the large window with it.
    #[cfg(target_os = "macos")]
    if let Ok(window) = w.ns_window() {
        // SAFETY: the small window lives as long as the app, and this runs on the main thread.
        if !unsafe { panel::show(window) } {
            let _ = w.set_focus();
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = w.set_focus();
    let _ = handle.emit_to("quick", "quick-shown", shown);
}

/// The usual Mac menu. Undo is our own, so it also takes back changes to tasks.
#[cfg(target_os = "macos")]
fn app_menu(handle: &AppHandle, german: bool) -> tauri::Result<Menu<tauri::Wry>> {
    use tauri::menu::Submenu;
    use PredefinedMenuItem as P;
    let undo = MenuItem::with_id(handle, "undo", if german { "Rückgängig" } else { "Undo" }, true, Some("CmdOrCtrl+Z"))?;
    let settings = MenuItem::with_id(handle, "settings", if german { "Einstellungen …" } else { "Settings …" }, true, Some("CmdOrCtrl+,"))?;
    let update = MenuItem::with_id(handle, "update", if german { "Nach Updates suchen …" } else { "Check for updates …" }, true, None::<&str>)?;
    let quit = MenuItem::with_id(handle, "quit", if german { "Markdown Task beenden" } else { "Quit Markdown Task" }, true, Some("CmdOrCtrl+Q"))?;
    let line = || P::separator(handle);
    Menu::with_items(handle, &[
        &Submenu::with_items(handle, "Markdown Task", true, &[&P::about(handle, None, None)?, &update, &line()?, &settings, &line()?, &P::hide(handle, None)?, &P::hide_others(handle, None)?, &P::show_all(handle, None)?, &line()?, &quit])?,
        &Submenu::with_items(handle, if german { "Bearbeiten" } else { "Edit" }, true, &[&undo, &line()?, &P::cut(handle, None)?, &P::copy(handle, None)?, &P::paste(handle, None)?, &P::select_all(handle, None)?])?,
        &Submenu::with_items(handle, if german { "Fenster" } else { "Window" }, true, &[&P::minimize(handle, None)?, &P::fullscreen(handle, None)?, &P::close_window(handle, None)?])?,
    ])
}

fn german() -> bool {
    #[cfg(target_os = "macos")]
    if let Ok(out) = std::process::Command::new("defaults").args(["read", "-g", "AppleLanguages"]).output() {
        return String::from_utf8_lossy(&out.stdout).split('"').nth(1).is_some_and(|l| l.starts_with("de"));
    }
    #[cfg(not(target_os = "macos"))]
    if let Some(language) = sys_locale::get_locale() {
        return language.starts_with("de");
    }
    false
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|handle, _, _| show_main(handle.clone())));
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--background"])))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|handle, _, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_quick(handle, None);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            folder, pick_folder, sample_folder, reveal_folder, list, read, write, create, remove, scan, names, preferences, language, raycast_status, install_raycast, check_update, open_releases, set_language, set_mcp, set_shortcut, set_autostart, set_login_window, quit, quit_now, quit_hold, calendar_access, calendar_ask, calendars, events, calendar_settings, take_text, open_link, badge, kept_settings, keep_settings, export_settings, import_settings, notify, show_main, hide_quick
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let path = app.path().app_config_dir()?.join("config.json");
            let config: Config = fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
            let keys = config.shortcut.clone().unwrap_or_else(|| SHORTCUT.into());
            let small = std::env::args().any(|a| a == "--background") && !config.login_window.unwrap_or(false);
            app.manage(App { config: Mutex::new(config), path, quick_closed: Mutex::new(Instant::now()), quick: Mutex::new((false, 0)), text: Mutex::new(None) });
            #[cfg(target_os = "macos")]
            {
                let to = handle.clone();
                let started = Instant::now();
                services::offer(move |text| {
                    let to = to.clone();
                    // The service may have started the app; its windows need a moment then.
                    let pause = Duration::from_millis(2500).saturating_sub(started.elapsed());
                    std::thread::spawn(move || {
                        std::thread::sleep(pause);
                        let main = to.clone();
                        let _ = to.run_on_main_thread(move || quick_text(&main, text));
                    });
                });
            }
            if !keys.is_empty() {
                // Another program may already use it; the settings then offer a different one.
                let _ = app.global_shortcut().register(keys.as_str());
            }
            if let Ok(home) = app.path().home_dir() {
                let bundle = raycast_bundle(&handle);
                std::thread::spawn(move || raycast::update(&bundle, &home));
            }
            let german = german();
            #[cfg(target_os = "macos")]
            app.set_menu(app_menu(&handle, german)?)?;
            let entry = |id: &str, de: &str, en: &str| MenuItem::with_id(&handle, id, if german { de } else { en }, true, None::<&str>);
            let menu = Menu::with_items(&handle, &[
                &entry("quick", "Neue Aufgabe", "New task")?,
                &entry("open", "Markdown Task öffnen", "Open Markdown Task")?,
                &PredefinedMenuItem::separator(&handle)?,
                &entry("settings", "Einstellungen …", "Settings …")?,
                &entry("update", "Nach Updates suchen …", "Check for updates …")?,
                &PredefinedMenuItem::separator(&handle)?,
                &entry("quit", "Markdown Task beenden", "Quit Markdown Task")?,
            ])?;
            #[cfg(target_os = "macos")]
            if let Some(Ok(window)) = handle.get_webview_window("quick").map(|w| w.ns_window()) {
                // SAFETY: as above, `setup` runs on the main thread.
                unsafe { panel::make(window) };
            }
            TrayIconBuilder::with_id("tray")
                .icon_templated(tauri::image::Image::from_bytes(include_bytes!("../tray.png"))?)
                .tooltip("Markdown Task")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } = event {
                        let (p, s) = (rect.position.to_physical::<f64>(1.0), rect.size.to_physical::<f64>(1.0));
                        toggle_quick(tray.app_handle(), Some(Icon { x: p.x, y: p.y, width: s.width, height: s.height }));
                    }
                })
                .build(app)?;
            // Started at login: only the menu bar icon, unless the user wants the window.
            if small {
                in_dock(&handle, false);
            } else {
                show_main(handle);
            }
            Ok(())
        })
        .on_menu_event(|handle, event| match event.id().as_ref() {
            "undo" => {
                let _ = handle.emit("undo", ());
            }
            "quick" => toggle_quick(handle, None),
            "open" => show_main(handle.clone()),
            "settings" | "update" => {
                show_main(handle.clone());
                let _ = handle.emit_to("main", if event.id().as_ref() == "update" { "check-update" } else { "open-settings" }, ());
            }
            "quit" => leave(handle),
            _ => {}
        })
        .on_window_event(|window, event| match event {
            // Closing only hides: the shortcut and the menu bar icon keep working.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                if window.is_fullscreen().unwrap_or(false) {
                    // Hiding a full screen window leaves an empty screen behind, so it goes back first.
                    let _ = window.set_fullscreen(false);
                    let window = window.clone();
                    std::thread::spawn(move || {
                        for _ in 0..30 {
                            std::thread::sleep(Duration::from_millis(100));
                            if !window.is_fullscreen().unwrap_or(false) {
                                break;
                            }
                        }
                        std::thread::sleep(Duration::from_millis(700));
                        hide_main(&window);
                    });
                } else {
                    hide_main(window);
                }
            }
            WindowEvent::Focused(false) if window.label() == "quick" => close_quick(window.app_handle()),
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("the app could not start");
    app.run(|_handle, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            show_main(_handle.clone());
        }
    });
}

#[cfg(test)]
mod tests {
    use super::safe_link;

    #[test]
    fn opens_only_harmless_addresses() {
        for url in ["https://example.org/a?b=c&d=%20#e", "mailto:kim@example.org", "MSTEAMS:/l/chat"] {
            assert!(safe_link(url), "{url}");
        }
        for url in ["file:///etc/passwd", "javascript:alert(1)", "-a Calculator", "/Applications", "https://a b", "https:", "smb://host", "https://a\"b", "x-apple.systempreferences:x", "vbscript:x"] {
            assert!(!safe_link(url), "{url}");
        }
    }
}
