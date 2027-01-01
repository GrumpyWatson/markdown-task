//! The menu of the icon in the menu bar and, on a Mac, the one at the top of the screen.
use crate::{quit, windows};
use tauri::{
    image::Image,
    menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Wry,
};

const TRAY: &str = "tray";

fn item(handle: &AppHandle, id: &str, name: &str, keys: Option<&str>) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(handle, id, name, true, keys)
}

/// Undo is our own, so that it also takes back changes to tasks.
#[cfg(target_os = "macos")]
pub fn app_menu(handle: &AppHandle, german: bool) -> tauri::Result<Menu<Wry>> {
    use tauri::menu::Submenu;
    use PredefinedMenuItem as P;
    let say = |de: &'static str, en: &'static str| if german { de } else { en };
    let line = P::separator(handle)?;
    let app = Submenu::with_items(handle, "Markdown Task", true, &[
        &P::about(handle, None, None)?,
        &item(handle, "update", say("Nach Updates suchen …", "Check for updates …"), None)?,
        &line,
        &item(handle, "settings", say("Einstellungen …", "Settings …"), Some("CmdOrCtrl+,"))?,
        &P::separator(handle)?,
        &P::hide(handle, None)?,
        &P::hide_others(handle, None)?,
        &P::show_all(handle, None)?,
        &P::separator(handle)?,
        &item(handle, "quit", say("Markdown Task beenden", "Quit Markdown Task"), Some("CmdOrCtrl+Q"))?,
    ])?;
    let edit = Submenu::with_items(handle, say("Bearbeiten", "Edit"), true, &[
        &item(handle, "undo", say("Rückgängig", "Undo"), Some("CmdOrCtrl+Z"))?,
        &P::separator(handle)?,
        &P::cut(handle, None)?,
        &P::copy(handle, None)?,
        &P::paste(handle, None)?,
        &P::select_all(handle, None)?,
    ])?;
    let window = Submenu::with_items(handle, say("Fenster", "Window"), true, &[&P::minimize(handle, None)?, &P::fullscreen(handle, None)?, &P::close_window(handle, None)?])?;
    Menu::with_items(handle, &[&app, &edit, &window])
}

/// The icon in the menu bar. A click opens the small window, a right click this menu.
pub fn tray(handle: &AppHandle, german: bool) -> tauri::Result<()> {
    let entry = |id, de, en| item(handle, id, if german { de } else { en }, None);
    let menu = Menu::with_items(handle, &[
        &entry("quick", "Neue Aufgabe", "New task")?,
        &entry("open", "Markdown Task öffnen", "Open Markdown Task")?,
        &PredefinedMenuItem::separator(handle)?,
        &entry("settings", "Einstellungen …", "Settings …")?,
        &entry("update", "Nach Updates suchen …", "Check for updates …")?,
        &PredefinedMenuItem::separator(handle)?,
        &entry("quit", "Markdown Task beenden", "Quit Markdown Task")?,
    ])?;
    TrayIconBuilder::with_id(TRAY)
        .icon_templated(Image::from_bytes(include_bytes!("../tray.png"))?)
        .tooltip("Markdown Task")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } = event else { return };
            let (at, size) = (rect.position.to_physical::<f64>(1.0), rect.size.to_physical::<f64>(1.0));
            windows::toggle_small(tray.app_handle(), Some(windows::Rect { x: at.x, y: at.y, width: size.width, height: size.height }));
        })
        .build(handle)?;
    Ok(())
}

/// How many reminders wait: a number beside the icon, elsewhere in its tooltip.
pub fn badge(handle: &AppHandle, count: u32) {
    let Some(tray) = handle.tray_by_id(TRAY) else { return };
    #[cfg(target_os = "macos")]
    let _ = tray.set_title((count > 0).then(|| count.to_string()));
    let _ = tray.set_tooltip(Some(if count > 0 { format!("Markdown Task ({count})") } else { "Markdown Task".into() }));
}

pub fn chosen(handle: &AppHandle, event: MenuEvent) {
    let in_main = |name: &str| {
        windows::show_main(handle);
        let _ = handle.emit_to("main", name, ());
    };
    match event.id().as_ref() {
        // Each window checks whether it is the one in front.
        "undo" => drop(handle.emit("undo", ())),
        "quick" => windows::toggle_small(handle, None),
        "open" => windows::show_main(handle),
        "settings" => in_main("open-settings"),
        "update" => in_main("check-update"),
        "quit" => quit::ask(handle),
        _ => {}
    }
}
