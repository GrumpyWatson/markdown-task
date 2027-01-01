//! "New Task in Markdown Task" in the Services menu: text that is selected in any program becomes a task.
//! macOS hands over the text, so the app needs no permission to read other windows.
use objc2::{define_class, msg_send, rc::Retained, runtime::AnyObject, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSApplication, NSPasteboard, NSPasteboardTypeString, NSUpdateDynamicServices};
use objc2_foundation::{NSObject, NSString};
use std::sync::OnceLock;

type Take = Box<dyn Fn(String) + Send + Sync>;
static TAKE: OnceLock<Take> = OnceLock::new();

define_class!(
    // SAFETY: NSObject has no rules for subclasses, and there is no Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "MarkdownTaskServices"]
    struct Services;

    impl Services {
        /// `NSMessage` in `Info.plist` names this method.
        #[unsafe(method(newTask:userData:error:))]
        fn new_task(&self, board: &NSPasteboard, _data: *mut AnyObject, _error: *mut *mut NSString) {
            // SAFETY: a constant of AppKit.
            let selected = board.stringForType(unsafe { NSPasteboardTypeString });
            if let (Some(selected), Some(take)) = (selected, TAKE.get()) {
                take(selected.to_string());
            }
        }
    }
);

/// Offers the service. `take` gets the selected text on the main thread, and this has to run there too.
pub fn offer(take: impl Fn(String) + Send + Sync + 'static) {
    let Some(main) = MainThreadMarker::new() else { return };
    if TAKE.set(Box::new(take)).is_err() {
        return;
    }
    // SAFETY: `init` of NSObject.
    let services: Retained<Services> = unsafe { msg_send![Services::alloc(main), init] };
    // SAFETY: the object answers the message that `Info.plist` names.
    unsafe { NSApplication::sharedApplication(main).setServicesProvider(Some(&services)) };
    // The application does not keep it alive.
    std::mem::forget(services);
    NSUpdateDynamicServices();
}
