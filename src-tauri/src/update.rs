//! Asks GitHub for the newest release. This is the only time the app uses the network,
//! nothing about the user or the tasks is sent.
use serde::{Deserialize, Serialize};
use std::process::Command;

const API: &str = "https://api.github.com/repos/GrumpyWatson/markdown-task/releases/latest";
const PAGE: &str = "https://github.com/GrumpyWatson/markdown-task/releases";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
}

#[derive(Serialize)]
pub struct Update {
    pub current: String,
    /// set if a newer version exists
    pub newer: Option<String>,
}

fn numbers(version: &str) -> Option<[u64; 3]> {
    let plain = version.trim().trim_start_matches('v');
    let mut parts = plain.split('.').map(|p| p.parse::<u64>().ok());
    let out = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(out)
}

/// Versions that are not plain `1.2.3`, such as previews, are never offered.
fn newer(current: &str, tag: &str) -> Option<String> {
    let (old, new) = (numbers(current)?, numbers(tag)?);
    (new > old).then(|| new.map(|n| n.to_string()).join("."))
}

fn quiet(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window
    }
    command
}

/// The code of the answer stands on the last line. The exit code of curl is no help: for a missing page it differs between versions.
fn body_of(answer: &str) -> Result<&str, String> {
    match answer.rsplit_once('\n') {
        Some((body, "200")) => Ok(body),
        // GitHub answered, but there is no release that can be seen from outside.
        Some((_, "404")) => Err("none".into()),
        _ => Err("offline".into()),
    }
}

/// curl is part of macOS and Windows and knows the certificates of the system.
pub fn check(current: &str) -> Result<Update, String> {
    let out = quiet("curl")
        .args(["-sSL", "--proto", "=https", "--max-time", "15", "-H", "Accept: application/vnd.github+json", "-A", "markdown-task", "-w", "\n%{http_code}", API])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err("offline".into());
    }
    let answer = String::from_utf8_lossy(&out.stdout);
    let body = body_of(&answer)?;
    let release: Release = serde_json::from_str(body).map_err(|e| e.to_string())?;
    Ok(Update { current: current.into(), newer: newer(current, &release.tag_name) })
}

pub fn open_page() -> Result<(), String> {
    open(PAGE)
}

/// The caller has checked the address. No shell is involved, so nothing in it can become a command.
pub fn open(url: &str) -> Result<(), String> {
    let mut command = if cfg!(target_os = "macos") {
        quiet("open")
    } else if cfg!(windows) {
        let mut c = quiet("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    } else {
        quiet("xdg-open")
    };
    command.arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{body_of, newer};

    #[test]
    fn offers_only_newer_versions() {
        assert_eq!(newer("0.1.0", "v0.2.0").as_deref(), Some("0.2.0"));
        assert_eq!(newer("0.9.0", "0.10.0").as_deref(), Some("0.10.0"));
        for tag in ["v0.1.0", "v0.0.9", "v1.0.0-beta", "latest", "1.0", "1.0.0.0"] {
            assert_eq!(newer("0.1.0", tag), None, "{tag}");
        }
    }

    #[test]
    fn tells_a_missing_release_from_a_missing_network() {
        assert_eq!(body_of("{\n}\n200"), Ok("{\n}"));
        assert_eq!(body_of("{\"message\":\"Not Found\"}\n404"), Err("none".into()));
        for answer in ["", "\n000", "{}\n403", "<html>\n502"] {
            assert_eq!(body_of(answer), Err("offline".into()), "{answer}");
        }
    }
}
