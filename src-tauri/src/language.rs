//! The language of the system, for the menus and for the first start.

pub fn german() -> bool {
    first().is_some_and(|l| l.starts_with("de"))
}

/// The web view does not reliably know it, and macOS tells programs only the languages they come with.
#[cfg(target_os = "macos")]
fn first() -> Option<String> {
    let out = std::process::Command::new("defaults").args(["read", "-g", "AppleLanguages"]).output().ok()?;
    String::from_utf8_lossy(&out.stdout).split('"').nth(1).map(Into::into)
}

#[cfg(not(target_os = "macos"))]
fn first() -> Option<String> {
    sys_locale::get_locale()
}
