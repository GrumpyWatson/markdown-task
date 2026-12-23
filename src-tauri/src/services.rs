//! "New task in Markdown Task" in the Services menu of macOS: selected text from any program becomes a task.
//! macOS hands over the text itself, so the app needs no permission to read other windows.
use objc2::{define_class, msg_send, rc::Retained, runtime::AnyObject, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSApplication, NSPasteboard, NSPasteboardTypeString, NSUpdateDynamicServices};
use objc2_foundation::NSObject;
use std::sync::OnceLock;

static TAKE: OnceLock<Box<dyn Fn(String) + Send + Sync>> = OnceLock::new();

define_class!(
    // SAFETY: NSObject has no rules for subclasses, and there is no Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "MarkdownTaskServices"]
    struct Services;

    impl Services {
        /// The name is `NSMessage` in `Info.plist`.
        #[unsafe(method(newTask:userData:error:))]
        fn new_task(&self, board: &NSPasteboard, _data: *mut AnyObject, _error: *mut *mut AnyObject) {
            // SAFETY: a constant of AppKit.
            let text = board.stringForType(unsafe { NSPasteboardTypeString });
            if let (Some(text), Some(take)) = (text, TAKE.get()) {
                take(text.to_string());
            }
        }
    }
);

/// Has to run on the main thread. `take` gets the selected text.
pub fn offer(take: impl Fn(String) + Send + Sync + 'static) {
    let Some(main) = MainThreadMarker::new() else { return };
    if TAKE.set(Box::new(take)).is_err() {
        return;
    }
    // SAFETY: `init` of NSObject.
    let services: Retained<Services> = unsafe { msg_send![Services::alloc(main), init] };
    // SAFETY: the object answers the message that `Info.plist` names.
    unsafe { NSApplication::sharedApplication(main).setServicesProvider(Some(&services)) };
    // The application does not keep its provider alive.
    std::mem::forget(services);
    NSUpdateDynamicServices();
}
