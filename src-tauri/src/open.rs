//! Opens something in another program. No shell is involved, so nothing in an address can become a command.
use crate::state::{text, Res};
use std::{ffi::OsStr, process::Command};

/// Web pages, mail and a few programs. Notes can come from others, so nothing here may open a file or run something.
const SCHEMES: [&str; 14] = ["https", "http", "mailto", "message", "msteams", "slack", "obsidian", "notion", "raycast-notes", "things", "ms-outlook", "onenote", "zoommtg", "tel"];

/// A program that shows no console window on Windows.
pub fn quiet(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000);
    command
}

fn start(mut command: Command, what: impl AsRef<OsStr>) -> Res<()> {
    command.arg(what).spawn().map(|_| ()).map_err(text)
}

pub fn folder(path: impl AsRef<OsStr>) -> Res<()> {
    start(quiet(if cfg!(target_os = "macos") { "open" } else if cfg!(windows) { "explorer" } else { "xdg-open" }), path)
}

/// An address that is known to be harmless.
pub fn url(url: &str) -> Res<()> {
    if cfg!(windows) {
        let mut command = quiet("rundll32");
        command.arg("url.dll,FileProtocolHandler");
        return start(command, url);
    }
    start(quiet(if cfg!(target_os = "macos") { "open" } else { "xdg-open" }), url)
}

/// An address from a note.
pub fn link(address: &str) -> Res<()> {
    if is_harmless(address) { url(address) } else { Err("forbidden".into()) }
}

fn is_harmless(address: &str) -> bool {
    let Some((scheme, rest)) = address.split_once(':') else { return false };
    let odd = |c: char| c.is_control() || c.is_whitespace() || "\"'<>`".contains(c);
    address.len() < 4096 && !rest.is_empty() && !address.contains(odd) && SCHEMES.contains(&scheme.to_ascii_lowercase().as_str())
}

#[cfg(test)]
mod tests {
    use super::is_harmless;

    #[test]
    fn opens_only_harmless_addresses() {
        for yes in ["https://example.org/a?b=c&d=%20#e", "mailto:kim@example.org", "MSTEAMS:/l/chat"] {
            assert!(is_harmless(yes), "{yes}");
        }
        for no in ["file:///etc/passwd", "javascript:alert(1)", "-a Calculator", "/Applications", "https://a b", "https:", "smb://host", "https://a\"b", "x-apple.systempreferences:x", "vbscript:x", ""] {
            assert!(!is_harmless(no), "{no}");
        }
        assert!(!is_harmless(&format!("https://{}", "a".repeat(5000))));
    }
}
