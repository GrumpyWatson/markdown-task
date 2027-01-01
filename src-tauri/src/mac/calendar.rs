//! Reads the calendar of macOS, if the user has switched that on and allowed it.
//! Nothing is ever written to a calendar, and the app neither stores nor logs anything of it.
use crate::calendar::{Calendar, Event};
use block2::RcBlock;
use objc2::{rc::Retained, runtime::Bool, sel};
use objc2_event_kit::{EKAuthorizationStatus as Status, EKCalendar, EKEntityType, EKEvent, EKEventStatus, EKEventStore, EKParticipantStatus};
use objc2_foundation::{NSArray, NSDate, NSError, NSObjectProtocol};
use std::{sync::mpsc, time::Duration};

const EVENTS: EKEntityType = EKEntityType::Event;
/// A link to a meeting stands near the beginning of a note.
const NOTE: usize = 8000;

/// "granted", "ask" or "denied". A permission that only allows adding events does not help to read them.
pub fn access() -> &'static str {
    // SAFETY: reads the current state.
    match unsafe { EKEventStore::authorizationStatusForEntityType(EVENTS) } {
        Status::FullAccess => "granted",
        Status::NotDetermined => "ask",
        _ => "denied",
    }
}

/// Shows the question of macOS and waits for the answer, so this must not run on the main thread.
pub fn ask() -> &'static str {
    if access() == "ask" {
        let (send, answered) = mpsc::channel();
        let done = RcBlock::new(move |_: Bool, _: *mut NSError| {
            let _ = send.send(());
        });
        // SAFETY: the store keeps its own copy of the block, which does nothing but send a message.
        unsafe {
            let store = EKEventStore::new();
            if store.respondsToSelector(sel!(requestFullAccessToEventsWithCompletion:)) {
                store.requestFullAccessToEventsWithCompletion(RcBlock::as_ptr(&done));
            } else {
                // macOS 13
                #[allow(deprecated)]
                store.requestAccessToEntityType_completion(EVENTS, RcBlock::as_ptr(&done));
            }
            // The store has to live until then.
            let _ = answered.recv_timeout(Duration::from_secs(300));
        }
    }
    access()
}

/// A store that belongs to this thread, if the calendar may be read.
fn store() -> Option<Retained<EKEventStore>> {
    // SAFETY: a plain new object.
    (access() == "granted").then(|| unsafe { EKEventStore::new() })
}

pub fn calendars() -> Vec<Calendar> {
    let Some(store) = store() else { return vec![] };
    // SAFETY: plain reads.
    let read = |c: Retained<EKCalendar>| unsafe {
        Calendar { id: c.calendarIdentifier().to_string(), title: c.title().to_string(), account: c.source().map(|s| s.title().to_string()).unwrap_or_default() }
    };
    let mut all: Vec<_> = unsafe { store.calendarsForEntityType(EVENTS) }.iter().map(read).collect();
    all.sort_by(|a, b| (&a.account, &a.title).cmp(&(&b.account, &b.title)));
    all
}

/// Everything between two moments, without what was cancelled or declined and without the calendars in `off`.
pub fn events(from: f64, to: f64, off: &[String]) -> Vec<Event> {
    if from.is_nan() || to.is_nan() || from >= to {
        return vec![];
    }
    let Some(store) = store() else { return vec![] };
    // SAFETY: plain reads.
    unsafe {
        let wanted: Vec<_> = store.calendarsForEntityType(EVENTS).iter().filter(|c| !off.contains(&c.calendarIdentifier().to_string())).collect();
        // An empty list would mean every calendar.
        if wanted.is_empty() {
            return vec![];
        }
        let date = |ms: f64| NSDate::dateWithTimeIntervalSince1970(ms / 1000.0);
        let range = store.predicateForEventsWithStartDate_endDate_calendars(&date(from), &date(to), Some(&NSArray::from_retained_slice(&wanted)));
        store.eventsMatchingPredicate(&range).iter().filter(|e| takes_place(e)).map(|e| read(&e)).collect()
    }
}

/// # Safety
/// As for any read of an event: on the thread of its store.
unsafe fn takes_place(e: &EKEvent) -> bool {
    unsafe {
        let declined = || e.attendees().is_some_and(|all| all.iter().any(|p| p.isCurrentUser() && p.participantStatus() == EKParticipantStatus::Declined));
        e.status() != EKEventStatus::Canceled && !declined()
    }
}

/// # Safety
/// As for `takes_place`.
unsafe fn read(e: &EKEvent) -> Event {
    unsafe {
        let ms = |d: Retained<NSDate>| d.timeIntervalSince1970() * 1000.0;
        let place = e.location().map(|l| l.to_string()).unwrap_or_default();
        let address = e.URL().and_then(|u| u.absoluteString()).map(|u| u.to_string()).unwrap_or_default();
        let note: String = e.notes().map(|n| n.to_string().chars().take(NOTE).collect()).unwrap_or_default();
        Event { title: e.title().to_string(), start: ms(e.startDate()), end: ms(e.endDate()), all_day: e.isAllDay(), text: [&address[..], &place, &note].join("\n"), place }
    }
}
