//! Quitting waits a moment for the large window, which first saves what is still being typed.
use crate::windows;
use std::{
    sync::atomic::{AtomicU8, Ordering::Relaxed},
    thread::{sleep, spawn},
    time::Duration,
};
use tauri::{AppHandle, Emitter};

const NO: u8 = 0;
const ASKED: u8 = 1;
const SAVING: u8 = 2;
static STATE: AtomicU8 = AtomicU8::new(NO);

/// Ends the app at once if the user asks twice, and soon if the window does not answer.
pub fn ask(handle: &AppHandle) {
    if STATE.swap(ASKED, Relaxed) != NO {
        handle.exit(0);
        return;
    }
    let _ = handle.emit_to("main", "quitting", ());
    let handle = handle.clone();
    spawn(move || {
        sleep(Duration::from_millis(1500));
        if STATE.load(Relaxed) == ASKED {
            handle.exit(0);
        }
    });
}

/// The large window answers. With `stay`, something could not be saved and the user has to see it.
pub fn hold(handle: &AppHandle, stay: bool) {
    STATE.store(if stay { NO } else { SAVING }, Relaxed);
    if stay {
        windows::show_main(handle);
    }
}
