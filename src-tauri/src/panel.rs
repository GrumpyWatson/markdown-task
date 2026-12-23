//! macOS: turns the small window into a panel like the ones of Spotlight or the menu bar. It takes the keyboard
//! without bringing the app to the front, so the large window stays where it is.

use std::sync::atomic::{AtomicBool, Ordering};

use objc2::{define_class, ffi, runtime::AnyObject, ClassType, MainThreadMarker};
use objc2_app_kit::{NSPanel, NSResponder, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask};

static MADE: AtomicBool = AtomicBool::new(false);

define_class!(
    // SAFETY: NSPanel has no special rules for subclasses, and this one holds no data of its own.
    #[unsafe(super(NSPanel, NSWindow, NSResponder))]
    #[name = "MarkdownTaskPanel"]
    struct SmallPanel;

    impl SmallPanel {
        // A window without a title bar refuses the keyboard otherwise.
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key_window(&self) -> bool {
            true
        }

        #[unsafe(method(canBecomeMainWindow))]
        fn can_become_main_window(&self) -> bool {
            false
        }
    }
);

/// The window library only makes plain windows, so the class of the finished one is exchanged.
/// Leaves the window alone if that is not possible.
///
/// # Safety
/// `window` is a living NSWindow that exists until the app ends.
pub unsafe fn make(window: *mut std::ffi::c_void) {
    let object = window.cast::<AnyObject>();
    if MainThreadMarker::new().is_none() || object.is_null() {
        return;
    }
    let class = SmallPanel::class();
    if class.instance_size() > unsafe { &*object }.class().instance_size() {
        return;
    }
    unsafe { ffi::object_setClass(object, class) };
    let panel = unsafe { &*window.cast::<NSPanel>() };
    panel.setStyleMask(panel.styleMask() | NSWindowStyleMask::NonactivatingPanel);
    panel.setCollectionBehavior(panel.collectionBehavior() | NSWindowCollectionBehavior::FullScreenAuxiliary);
    panel.setHidesOnDeactivate(false);
    panel.setBecomesKeyOnlyIfNeeded(false);
    MADE.store(true, Ordering::Relaxed);
}

/// Returns false if the window is no panel, then it needs the focus in the usual way.
///
/// # Safety
/// As for `make`.
pub unsafe fn show(window: *mut std::ffi::c_void) -> bool {
    if window.is_null() || MainThreadMarker::new().is_none() || !MADE.load(Ordering::Relaxed) {
        return false;
    }
    let panel = unsafe { &*window.cast::<NSWindow>() };
    panel.orderFrontRegardless();
    panel.makeKeyWindow();
    true
}
