//! The large window, and the small one that opens below the icon in the menu bar or in the middle of the screen.
#[cfg(target_os = "macos")]
use crate::mac::panel;
use crate::state::App;
use serde::Serialize;
use std::{
    thread::{sleep, spawn},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, LogicalPosition, Manager, Monitor, PhysicalPosition, WebviewWindow, Window};

/// Room around the card in the small window, for its shadow. The same as in `quick.css`.
const EDGE: f64 = 36.0;
/// The least distance between the card and the side of the screen.
const MARGIN: f64 = 8.0;
/// How long the card takes to disappear.
const FADE: Duration = Duration::from_millis(170);
/// A click on the icon first takes the focus, which closes the window. It must not open again at once.
const SAME_CLICK: Duration = Duration::from_millis(300);

const MAC: bool = cfg!(target_os = "macos");

// ---------- the large window ----------

pub fn show_main(handle: &AppHandle) {
    in_dock(handle, true);
    if let Some(w) = handle.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    close_small(handle);
}

/// While only the icon in the menu bar is left, the app needs no place in the Dock.
pub fn in_dock(handle: &AppHandle, visible: bool) {
    #[cfg(target_os = "macos")]
    let _ = handle.set_activation_policy(if visible { tauri::ActivationPolicy::Regular } else { tauri::ActivationPolicy::Accessory });
    #[cfg(not(target_os = "macos"))]
    let _ = (handle, visible);
}

/// Closing a window only hides it: the shortcut and the icon in the menu bar keep working.
pub fn hide(window: &Window) {
    fn now(window: &Window) {
        let _ = window.hide();
        if window.label() == "main" {
            in_dock(window.app_handle(), false);
        }
    }
    let full = |w: &Window| w.is_fullscreen().unwrap_or(false);
    if !full(window) {
        now(window);
        return;
    }
    // Hiding a full screen window leaves an empty screen behind, so it goes back to its normal size first.
    let _ = window.set_fullscreen(false);
    let window = window.clone();
    spawn(move || {
        let start = Instant::now();
        while full(&window) && start.elapsed() < Duration::from_secs(3) {
            sleep(Duration::from_millis(100));
        }
        sleep(Duration::from_millis(700));
        now(&window);
    });
}

// ---------- the place of the small window ----------

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    fn scaled(self, by: f64) -> Self {
        Self { x: self.x / by, y: self.y / by, width: self.width / by, height: self.height / by }
    }
    fn middle(self) -> (f64, f64) {
        (self.x + self.width / 2.0, self.y + self.height / 2.0)
    }
    fn holds(self, (x, y): (f64, f64)) -> bool {
        (self.x..self.x + self.width).contains(&x) && (self.y..self.y + self.height).contains(&y)
    }
}

#[derive(Debug, PartialEq)]
struct Place {
    x: f64,
    y: f64,
    /// middle of the icon, measured from the left side of the window
    at: Option<f64>,
    /// the icon is below the window, as in the taskbar of Windows
    up: bool,
}

/// Everything in the same unit. `area` is the part of the screen that windows may use, `edge` the empty room in the window.
fn place(area: Rect, (width, height): (f64, f64), edge: f64, icon: Option<Rect>) -> Place {
    let up = icon.is_some_and(|i| i.y > area.y + area.height / 2.0);
    let (x, y) = match icon {
        Some(i) if up => (i.middle().0 - width / 2.0, i.y - height),
        Some(i) => (i.middle().0 - width / 2.0, i.y + i.height),
        None => (area.x + (area.width - width) / 2.0, area.y + area.height / 6.0),
    };
    // On a screen that is too small, the left and the upper side count.
    let within = |value: f64, low: f64, high: f64| value.clamp(low, high.max(low));
    let x = within(x, area.x + MARGIN - edge, area.x + area.width - width - MARGIN + edge);
    let y = within(y, area.y, area.y + area.height - height);
    Place { x, y, at: icon.map(|i| i.middle().0 - x), up }
}

/// macOS places windows in points, and every screen reports pixels in its own scale. Windows uses pixels for everything.
fn unit(scale: f64) -> f64 {
    if MAC { scale } else { 1.0 }
}

/// The screen with the icon or, without one, with the mouse.
fn screen(handle: &AppHandle, icon: Option<Rect>) -> Option<Monitor> {
    let primary = handle.primary_monitor().ok().flatten();
    let mouse = handle.cursor_position().ok().map(|c| {
        let k = unit(primary.as_ref().map_or(1.0, Monitor::scale_factor));
        (c.x / k, c.y / k)
    });
    let here = |m: &Monitor| {
        let k = unit(m.scale_factor());
        let whole = Rect { x: m.position().x.into(), y: m.position().y.into(), width: m.size().width.into(), height: m.size().height.into() }.scaled(k);
        icon.map(|i| i.scaled(k).middle()).or(mouse).is_some_and(|point| whole.holds(point))
    };
    handle.available_monitors().unwrap_or_default().into_iter().find(here).or(primary)
}

/// Tells the page where its card grows from.
#[derive(Clone, Default, Serialize)]
struct Shown {
    at: Option<f64>,
    up: bool,
}

fn move_to_place(handle: &AppHandle, window: &WebviewWindow, icon: Option<Rect>) -> Shown {
    let Some(monitor) = screen(handle, icon) else { return Shown::default() };
    let scale = monitor.scale_factor();
    let k = unit(scale);
    // How many of our units are one point of the page.
    let point = if MAC { 1.0 } else { scale };
    let work = monitor.work_area();
    let area = Rect { x: work.position.x.into(), y: work.position.y.into(), width: work.size.width.into(), height: work.size.height.into() }.scaled(k);
    let size = window.outer_size().unwrap_or_default();
    let own = unit(window.scale_factor().unwrap_or(1.0));
    let to = place(area, (f64::from(size.width) / own, f64::from(size.height) / own), EDGE * point, icon.map(|i| i.scaled(k)));
    let _ = if MAC { window.set_position(LogicalPosition::new(to.x, to.y)) } else { window.set_position(PhysicalPosition::new(to.x as i32, to.y as i32)) };
    Shown { at: to.at.map(|at| at / point), up: to.up }
}

// ---------- the small window ----------

/// Opens the small window, or closes it if it is open. `icon` is the one that was clicked.
pub fn toggle_small(handle: &AppHandle, icon: Option<Rect>) {
    let Some(window) = handle.get_webview_window("quick") else { return };
    let app = handle.state::<App>();
    let now = *app.small();
    if now.open {
        close_small(handle);
        return;
    }
    if icon.is_some() && now.closed.elapsed() < SAME_CLICK {
        return;
    }
    let shown = move_to_place(handle, &window, icon);
    {
        let mut small = app.small();
        small.open = true;
        small.turn = small.turn.wrapping_add(1);
    }
    let _ = window.show();
    focus(&window);
    let _ = handle.emit_to("quick", "quick-shown", shown);
}

fn focus(window: &WebviewWindow) {
    // `set_focus` would bring the whole app to the front, and the large window with it.
    #[cfg(target_os = "macos")]
    if window.ns_window().is_ok_and(|w| {
        // SAFETY: the small window lives as long as the app, and windows are only opened on the main thread.
        unsafe { panel::show(w) }
    }) {
        return;
    }
    let _ = window.set_focus();
}

pub fn close_small(handle: &AppHandle) {
    let Some(window) = handle.get_webview_window("quick") else { return };
    let turn = {
        let app = handle.state::<App>();
        let mut small = app.small();
        if !small.open {
            return;
        }
        small.open = false;
        small.closed = Instant::now();
        small.turn
    };
    // The page fades out first. It is empty then, so the next opening starts without a flash.
    let _ = handle.emit_to("quick", "quick-closing", ());
    let handle = handle.clone();
    spawn(move || {
        sleep(FADE);
        let main = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            let small = *main.state::<App>().small();
            if !small.open && small.turn == turn {
                let _ = window.hide();
            }
        });
    });
}

/// Opens the small window with a text that is about to become a task.
#[cfg(target_os = "macos")]
pub fn open_with_text(handle: &AppHandle, text: String) {
    let app = handle.state::<App>();
    *app.text.lock().unwrap() = Some(text);
    let open = app.small().open;
    if !open {
        toggle_small(handle, None);
    }
    let _ = handle.emit_to("quick", "quick-text", ());
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Rect = Rect { x: 0.0, y: 25.0, width: 1400.0, height: 875.0 };
    const SIZE: (f64, f64) = (520.0, 660.0);
    const fn icon(x: f64, y: f64) -> Option<Rect> {
        Some(Rect { x, y, width: 24.0, height: 24.0 })
    }

    #[test]
    fn hangs_below_the_icon() {
        assert_eq!(place(SCREEN, SIZE, EDGE, icon(700.0, 0.0)), Place { x: 452.0, y: 25.0, at: Some(260.0), up: false });
    }

    #[test]
    fn stays_on_the_screen_and_still_points_at_the_icon() {
        let right = place(SCREEN, SIZE, EDGE, icon(1370.0, 0.0));
        // The card ends 8 points before the side, its shadow may go beyond.
        assert_eq!(right.x + SIZE.0 - EDGE, 1392.0);
        assert_eq!(right.at, Some(1382.0 - right.x));
        let left = place(SCREEN, SIZE, EDGE, icon(0.0, 0.0));
        assert_eq!(left.x + EDGE, 8.0);
    }

    #[test]
    fn opens_upwards_from_a_taskbar() {
        let to = place(SCREEN, SIZE, EDGE, icon(700.0, 900.0));
        assert_eq!((to.y, to.up), (240.0, true));
    }

    #[test]
    fn without_an_icon_it_is_in_the_upper_middle() {
        let to = place(SCREEN, SIZE, EDGE, None);
        assert_eq!((to.x, to.at, to.up), (440.0, None, false));
        assert!((to.y - (25.0 + 875.0 / 6.0)).abs() < 1e-9);
    }

    #[test]
    fn a_small_screen_shows_the_upper_left_side() {
        let tiny = Rect { x: 100.0, y: 50.0, width: 300.0, height: 200.0 };
        let to = place(tiny, SIZE, EDGE, None);
        assert_eq!((to.x, to.y), (100.0 + MARGIN - EDGE, 50.0));
    }
}
