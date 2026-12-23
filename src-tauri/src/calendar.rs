//! Reads the events of a day from the calendar of macOS, if the user has switched that on and allowed it.
//! Nothing is ever written to a calendar, and nothing of it is stored or logged by the app.
use block2::RcBlock;
use objc2::{runtime::Bool, sel};
use objc2_event_kit::{EKAuthorizationStatus, EKEntityType, EKEvent, EKEventStatus, EKEventStore, EKParticipantStatus};
use objc2_foundation::{NSArray, NSDate, NSError, NSObjectProtocol};
use serde::Serialize;
use std::{sync::mpsc, time::Duration};

#[derive(Serialize)]
pub struct Calendar {
    id: String,
    title: String,
    account: String,
}

#[derive(Serialize)]
pub struct Event {
    title: String,
    /// milliseconds since 1970, as JavaScript counts
    start: f64,
    end: f64,
    all_day: bool,
    place: String,
    /// where a link to an online meeting may be
    text: String,
}

/// "granted", "ask" or "denied". Permission to add events only is not enough to read them.
pub fn access() -> &'static str {
    // SAFETY: only reads the current state.
    match unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Event) } {
        EKAuthorizationStatus::FullAccess => "granted",
        EKAuthorizationStatus::NotDetermined => "ask",
        _ => "denied",
    }
}

/// Shows the question of macOS and waits for the answer. Must not run on the main thread.
pub fn ask() -> &'static str {
    if access() != "ask" {
        return access();
    }
    let (send, answer) = mpsc::channel::<()>();
    let done = RcBlock::new(move |_granted: Bool, _error: *mut NSError| {
        let _ = send.send(());
    });
    // SAFETY: the block lives until the answer is there, and it only sends a message.
    unsafe {
        let store = EKEventStore::new();
        if store.respondsToSelector(sel!(requestFullAccessToEventsWithCompletion:)) {
            store.requestFullAccessToEventsWithCompletion(RcBlock::as_ptr(&done));
        } else {
            // macOS 13
            #[allow(deprecated)]
            store.requestAccessToEntityType_completion(EKEntityType::Event, RcBlock::as_ptr(&done));
        }
        let _ = answer.recv_timeout(Duration::from_secs(300));
    }
    access()
}

pub fn calendars() -> Vec<Calendar> {
    if access() != "granted" {
        return vec![];
    }
    // SAFETY: plain reads of a store that belongs to this thread.
    unsafe {
        let store = EKEventStore::new();
        let mut all: Vec<_> = store
            .calendarsForEntityType(EKEntityType::Event)
            .iter()
            .map(|c| Calendar { id: c.calendarIdentifier().to_string(), title: c.title().to_string(), account: c.source().map(|s| s.title().to_string()).unwrap_or_default() })
            .collect();
        all.sort_by(|a, b| (&a.account, &a.title).cmp(&(&b.account, &b.title)));
        all
    }
}

fn declined(e: &EKEvent) -> bool {
    // SAFETY: plain reads.
    unsafe { e.attendees().is_some_and(|all| all.iter().any(|p| p.isCurrentUser() && p.participantStatus() == EKParticipantStatus::Declined)) }
}

/// Everything between two moments, without cancelled and declined events and without the calendars in `off`.
pub fn events(from: f64, to: f64, off: &[String]) -> Vec<Event> {
    if access() != "granted" || !(from < to) {
        return vec![];
    }
    // SAFETY: plain reads of a store that belongs to this thread.
    unsafe {
        let store = EKEventStore::new();
        let wanted: Vec<_> = store.calendarsForEntityType(EKEntityType::Event).iter().filter(|c| !off.contains(&c.calendarIdentifier().to_string())).collect();
        // Without this, an empty list would mean every calendar.
        if wanted.is_empty() {
            return vec![];
        }
        let (start, end) = (NSDate::dateWithTimeIntervalSince1970(from / 1000.0), NSDate::dateWithTimeIntervalSince1970(to / 1000.0));
        let range = store.predicateForEventsWithStartDate_endDate_calendars(&start, &end, Some(&NSArray::from_retained_slice(&wanted)));
        store
            .eventsMatchingPredicate(&range)
            .iter()
            .filter(|e| e.status() != EKEventStatus::Canceled && !declined(e))
            .map(|e| Event {
                title: e.title().to_string(),
                start: e.startDate().timeIntervalSince1970() * 1000.0,
                end: e.endDate().timeIntervalSince1970() * 1000.0,
                all_day: e.isAllDay(),
                place: e.location().map(|l| l.to_string()).unwrap_or_default(),
                text: [e.URL().and_then(|u| u.absoluteString()).map(|u| u.to_string()), e.location().map(|l| l.to_string()), e.notes().map(|n| n.to_string().chars().take(8000).collect())].into_iter().flatten().collect::<Vec<String>>().join("\n"),
            })
            .collect()
    }
}
