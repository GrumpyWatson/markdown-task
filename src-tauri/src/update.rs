//! Asks GitHub for the newest release. This is the only time the app uses the network, and it sends nothing about the user or the tasks.
use crate::{
    open,
    state::{text, Res},
};
use serde::{Deserialize, Serialize};

const LATEST: &str = "https://api.github.com/repos/GrumpyWatson/markdown-task/releases/latest";
const PAGE: &str = "https://github.com/GrumpyWatson/markdown-task/releases";

#[derive(Serialize)]
pub struct Update {
    current: String,
    /// only if there is a newer version
    newer: Option<String>,
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
}

/// `v1.2.3` as numbers. Anything else, such as a preview, is no version to offer.
fn numbers(version: &str) -> Option<[u64; 3]> {
    let parts: Option<Vec<u64>> = version.trim().trim_start_matches('v').split('.').map(|p| p.parse().ok()).collect();
    parts?.try_into().ok()
}

fn newer(current: &str, tag: &str) -> Option<String> {
    let new = numbers(tag)?;
    (new > numbers(current)?).then(|| new.map(|n| n.to_string()).join("."))
}

/// curl writes the code of the answer on a last line. Its exit code is no help: for a missing page it differs between versions.
fn body(answer: &str) -> Result<&str, &'static str> {
    match answer.rsplit_once('\n') {
        Some((body, "200")) => Ok(body),
        // GitHub answered, but has no release that everybody may see.
        Some((_, "404")) => Err("none"),
        _ => Err("offline"),
    }
}

/// macOS and Windows both come with curl, which knows the certificates of the system.
pub fn check(current: &str) -> Res<Update> {
    let out = open::quiet("curl")
        .args(["-sSL", "--proto", "=https", "--max-time", "15", "-A", "markdown-task"])
        .args(["-H", "Accept: application/vnd.github+json", "-w", "\n%{http_code}", LATEST])
        .output()
        .map_err(text)?;
    let answer = String::from_utf8_lossy(&out.stdout);
    let release: Release = serde_json::from_str(body(if out.status.success() { &answer } else { "" })?).map_err(text)?;
    Ok(Update { current: current.into(), newer: newer(current, &release.tag_name) })
}

pub fn open_page() -> Res<()> {
    open::url(PAGE)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offers_only_newer_versions() {
        assert_eq!(newer("0.1.0", "v0.2.0").as_deref(), Some("0.2.0"));
        assert_eq!(newer("0.9.0", "0.10.0").as_deref(), Some("0.10.0"));
        for tag in ["v0.1.0", "v0.0.9", "v1.0.0-beta", "latest", "1.0", "1.0.0.0", ""] {
            assert_eq!(newer("0.1.0", tag), None, "{tag}");
        }
    }

    #[test]
    fn tells_a_missing_release_from_a_missing_network() {
        assert_eq!(body("{\n}\n200"), Ok("{\n}"));
        assert_eq!(body("{\"message\":\"Not Found\"}\n404"), Err("none"));
        for answer in ["", "\n000", "{}\n403", "<html>\n502"] {
            assert_eq!(body(answer), Err("offline"), "{answer}");
        }
    }
}
