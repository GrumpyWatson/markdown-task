#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod calendar;
mod commands;
mod disk;
mod language;
#[cfg(target_os = "macos")]
mod mac;
mod menus;
mod open;
mod quit;
mod raycast;
mod state;
mod update;
mod windows;

use state::App;
use tauri::{Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{GlobalShortcutExt as _, ShortcutState};

/// The system starts the app with this at login.
const AT_LOGIN: &str = "--background";

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    app.manage(App::load(app.path().app_config_dir()?.join("config.json")));
    let config = app.state::<App>().config();
    let german = language::german();

    #[cfg(target_os = "macos")]
    {
        app.set_menu(menus::app_menu(&handle, german)?)?;
        take_selected_text(&handle);
        if let Some(Ok(window)) = app.get_webview_window("quick").map(|w| w.ns_window()) {
            // SAFETY: the small window lives as long as the app, and this is the main thread.
            unsafe { mac::panel::make(window) };
        }
    }
    menus::tray(&handle, german)?;
    if !config.shortcut().is_empty() {
        // Another program may have it already. The settings then offer a different one.
        let _ = app.global_shortcut().register(config.shortcut());
    }
    if let Ok(home) = app.path().home_dir() {
        let bundle = commands::raycast_bundle(&handle);
        std::thread::spawn(move || raycast::update(&bundle, &home));
    }
    let only_icon = std::env::args().any(|a| a == AT_LOGIN) && !config.login_window.unwrap_or(false);
    if only_icon { windows::in_dock(&handle, false) } else { windows::show_main(&handle) }
    Ok(())
}

/// Text that is selected in another program opens the small window.
#[cfg(target_os = "macos")]
fn take_selected_text(handle: &tauri::AppHandle) {
    use std::time::{Duration, Instant};
    let (handle, started) = (handle.clone(), Instant::now());
    mac::services::offer(move |text| {
        let handle = handle.clone();
        // The service may have started the app, and its windows need a moment then.
        let pause = Duration::from_millis(2500).saturating_sub(started.elapsed());
        std::thread::spawn(move || {
            std::thread::sleep(pause);
            let main = handle.clone();
            let _ = handle.run_on_main_thread(move || windows::open_with_text(&main, text));
        });
    });
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|handle, _, _| windows::show_main(handle)));
    let shortcut = tauri_plugin_global_shortcut::Builder::new().with_handler(|handle, _, event| {
        if event.state() == ShortcutState::Pressed {
            windows::toggle_small(handle, None);
        }
    });
    use commands::*;
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![AT_LOGIN])))
        .plugin(shortcut.build())
        .invoke_handler(tauri::generate_handler![
            folder, pick_folder, sample_folder, reveal_folder,
            list, read, write, create, remove, scan, names,
            preferences, language, set_language, set_mcp, set_shortcut, set_autostart, set_login_window,
            kept_settings, keep_settings, export_settings, import_settings,
            raycast_status, install_raycast, calendar_access, calendar_ask, calendars, events, calendar_settings, open_link, take_text,
            check_update, open_releases, notify, badge, show_main, hide_quick, quit, quit_hold, quit_now,
        ])
        .setup(setup)
        .on_menu_event(menus::chosen)
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                windows::hide(window);
            }
            WindowEvent::Focused(false) if window.label() == "quick" => windows::close_small(window.app_handle()),
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("the app could not start")
        .run(|_handle, _event| {
            // A click on the icon in the Dock.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                windows::show_main(_handle);
            }
        });
}
