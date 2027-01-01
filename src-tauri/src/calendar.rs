//! The events of a day. Only the calendar of macOS can be read, see `mac/calendar.rs`.
use serde::Serialize;

#[derive(Serialize)]
pub struct Calendar {
    pub id: String,
    pub title: String,
    pub account: String,
}

#[derive(Serialize)]
pub struct Event {
    pub title: String,
    /// milliseconds since 1970, as JavaScript counts
    pub start: f64,
    pub end: f64,
    pub all_day: bool,
    pub place: String,
    /// where a link to an online meeting may be
    pub text: String,
}

#[cfg(target_os = "macos")]
pub use crate::mac::calendar::{access, ask, calendars, events};

#[cfg(not(target_os = "macos"))]
mod none {
    use super::{Calendar, Event};
    pub fn access() -> &'static str {
        "unavailable"
    }
    pub fn ask() -> &'static str {
        access()
    }
    pub fn calendars() -> Vec<Calendar> {
        vec![]
    }
    pub fn events(_from: f64, _to: f64, _off: &[String]) -> Vec<Event> {
        vec![]
    }
}
#[cfg(not(target_os = "macos"))]
pub use none::{access, ask, calendars, events};
