//! Turns the small window into a panel like the one of Spotlight. It takes the keyboard without bringing the app
//! to the front, so the large window stays where it is.
use objc2::{define_class, ffi, runtime::AnyObject, ClassType, MainThreadMarker};
use objc2_app_kit::{NSPanel, NSResponder, NSWindow, NSWindowCollectionBehavior as Behaviour, NSWindowStyleMask as Style};
use std::{
    ffi::c_void,
    sync::atomic::{AtomicBool, Ordering::Relaxed},
};

static IS_PANEL: AtomicBool = AtomicBool::new(false);

define_class!(
    // SAFETY: NSPanel has no special rules for subclasses, and this one holds no data of its own.
    #[unsafe(super(NSPanel, NSWindow, NSResponder))]
    #[name = "MarkdownTaskPanel"]
    struct SmallPanel;

    impl SmallPanel {
        /// Without a title bar, a window refuses the keyboard otherwise.
        #[unsafe(method(canBecomeKeyWindow))]
        fn takes_keys(&self) -> bool {
            true
        }

        #[unsafe(method(canBecomeMainWindow))]
        fn is_main(&self) -> bool {
            false
        }
    }
);

/// The window library makes only plain windows, so the finished one gets another class. If that is not possible, it stays as it is.
///
/// # Safety
/// `window` is an NSWindow that lives as long as the app.
pub unsafe fn make(window: *mut c_void) {
    if window.is_null() || MainThreadMarker::new().is_none() {
        return;
    }
    let object = window.cast::<AnyObject>();
    // A class that needs more room than the window has would write over something else.
    if SmallPanel::class().instance_size() > unsafe { &*object }.class().instance_size() {
        return;
    }
    unsafe { ffi::object_setClass(object, SmallPanel::class()) };
    let panel = unsafe { &*window.cast::<NSPanel>() };
    panel.setStyleMask(panel.styleMask() | Style::NonactivatingPanel);
    panel.setCollectionBehavior(panel.collectionBehavior() | Behaviour::FullScreenAuxiliary);
    panel.setHidesOnDeactivate(false);
    panel.setBecomesKeyOnlyIfNeeded(false);
    IS_PANEL.store(true, Relaxed);
}

/// Shows the panel with the keyboard. Returns false if the window is none; it then needs the focus in the usual way.
///
/// # Safety
/// As for `make`.
pub unsafe fn show(window: *mut c_void) -> bool {
    if window.is_null() || MainThreadMarker::new().is_none() || !IS_PANEL.load(Relaxed) {
        return false;
    }
    let panel = unsafe { &*window.cast::<NSWindow>() };
    panel.orderFrontRegardless();
    panel.makeKeyWindow();
    true
}
