//! File access for the interface. Only the chosen folder can be reached,
//! and only tasks and project backlogs can be written.
use serde::Serialize;
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

const SKIP: [&str; 7] = ["tasks", "inbox", "archive", "type", "meetings", "wiki", "people"];

#[derive(Serialize)]
pub struct FileInfo {
    name: String,
    version: String,
    /// when the file was last written, in milliseconds
    changed: Option<u64>,
}

#[derive(Serialize)]
pub struct NoteHead {
    path: String,
    head: String,
}

pub struct Disk {
    root: PathBuf,
    pub brain: bool,
}

type Res<T> = Result<T, String>;

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn is_note(name: &str) -> bool {
    !name.starts_with('.') && name.to_lowercase().ends_with(".md")
}

/// Files that exist only in the cloud. Reading one would download it.
fn online_only(meta: &fs::Metadata) -> bool {
    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt;
        meta.st_flags() & 0x4000_0000 != 0
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x0040_0000 != 0
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = meta;
        false
    }
}

fn is_link(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
}

/// `status: cancelled`, or a hidden flow, in the frontmatter.
fn is_deleted(note: &str) -> bool {
    let mut lines = note.trim_start_matches('\u{feff}').lines();
    if lines.next().map(str::trim_end) != Some("---") {
        return false;
    }
    let head: Vec<&str> = lines.take_while(|l| l.trim_end() != "---").collect();
    let has = |key: &str, value: &str| {
        head.iter().any(|l| {
            let found = l.strip_prefix(key).and_then(|r| r.trim_start().strip_prefix(':')).map(|v| v.split(" #").next().unwrap_or("").trim().trim_matches(['"', '\'']));
            found.is_some_and(|v| v.eq_ignore_ascii_case(value))
        })
    };
    has("status", "cancelled") || (has("type", "procedure") && has("hidden", "true"))
}

impl Disk {
    pub fn open(root: &Path) -> Self {
        Self { root: root.to_path_buf(), brain: root.join("tasks").is_dir() }
    }

    pub fn id(&self) -> String {
        use std::hash::{Hash, Hasher};
        let mut hash = std::hash::DefaultHasher::new();
        self.root.hash(&mut hash);
        format!("{:x}", hash.finish())
    }

    pub fn label(&self) -> String {
        let name = self.root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if self.brain { format!("{name}/tasks") } else { name }
    }

    fn tasks(&self) -> PathBuf {
        if self.brain { self.root.join("tasks") } else { self.root.clone() }
    }

    fn allowed<'a>(&self, path: &'a str) -> Res<(PathBuf, Vec<&'a str>)> {
        let parts: Vec<&str> = path.split('/').collect();
        let bad = |p: &&str| p.is_empty() || p.starts_with('.') || p.contains(['\\', ':']);
        if parts.iter().any(bad) || !is_note(parts[parts.len() - 1]) {
            return Err("forbidden".into());
        }
        Ok((parts.iter().fold(self.root.clone(), |full, p| full.join(p)), parts))
    }

    fn writable(&self, path: &str) -> Res<PathBuf> {
        let (full, parts) = self.allowed(path)?;
        let task = if self.brain { parts.len() == 2 && parts[0] == "tasks" } else { parts.len() == 1 };
        if task || (self.brain && path.ends_with(" Backlog.md")) { Ok(full) } else { Err("forbidden".into()) }
    }

    pub fn list(&self) -> Res<Vec<FileInfo>> {
        let mut out = Vec::new();
        for entry in fs::read_dir(self.tasks()).map_err(text)?.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_note(&name) || entry.file_type().is_ok_and(|t| t.is_dir()) {
                continue;
            }
            let meta = entry.metadata().ok();
            let time = meta.as_ref().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(UNIX_EPOCH).ok());
            let version = meta.map_or("?".into(), |m| format!("{}/{}/{}", time.map_or(0, |d| d.as_nanos()), m.len(), online_only(&m)));
            out.push(FileInfo { name, version, changed: time.map(|d| d.as_millis() as u64) });
        }
        Ok(out)
    }

    pub fn read(&self, path: &str) -> Res<String> {
        let (full, _) = self.allowed(path)?;
        if online_only(&fs::metadata(&full).map_err(text)?) {
            return Err("online-only".into());
        }
        // Fails for anything that is not UTF-8, so such a file is never rewritten.
        fs::read_to_string(full).map_err(text)
    }

    /// Writes next to the file and swaps, so there is never half a file.
    pub fn write(&self, path: &str, content: &str) -> Res<()> {
        let full = self.writable(path)?;
        // Swapping the file would turn a link into a copy, and what it points to may be outside of the folder.
        if is_link(&full) {
            return Err("forbidden".into());
        }
        let permissions = fs::metadata(&full).map_err(text)?.permissions();
        let mut temp = tempfile::Builder::new().prefix(".").suffix(".tmp").tempfile_in(full.parent().unwrap()).map_err(text)?;
        temp.write_all(content.as_bytes()).map_err(text)?;
        temp.as_file().sync_all().map_err(text)?;
        fs::set_permissions(temp.path(), permissions).map_err(text)?;
        temp.persist(full).map(|_| ()).map_err(text)
    }

    pub fn create(&self, path: &str, content: &str) -> Res<()> {
        let full = self.writable(path)?;
        let mut temp = tempfile::Builder::new().prefix(".").suffix(".tmp").tempfile_in(full.parent().unwrap()).map_err(text)?;
        temp.write_all(content.as_bytes()).map_err(text)?;
        temp.as_file().sync_all().map_err(text)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(temp.path(), fs::Permissions::from_mode(0o644)).map_err(text)?;
        }
        temp.persist_noclobber(full).map(|_| ()).map_err(text)
    }

    /// Moves a deleted task or flow into the trash of the system. Nothing else can be removed, whatever the interface asks for.
    pub fn remove(&self, path: &str) -> Res<()> {
        let full = self.writable(path)?;
        if (self.brain && !path.starts_with("tasks/")) || is_link(&full) || !is_deleted(&self.read(path)?) {
            return Err("forbidden".into());
        }
        #[allow(unused_mut)]
        let mut trash = trash::TrashContext::default();
        #[cfg(target_os = "macos")]
        {
            use trash::macos::{DeleteMethod, TrashContextExtMacos};
            // The other way asks the Finder, which needs a permission of its own.
            trash.set_delete_method(DeleteMethod::NsFileManager);
        }
        trash.delete(full).map_err(text)
    }

    fn walk(&self, dir: &Path, rel: &str, depth: u8, skip: &[&str], visit: &mut dyn FnMut(String, &Path)) {
        let Ok(entries) = fs::read_dir(dir) else { return };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(kind) = entry.file_type() else { continue };
            if name.starts_with('.') {
                continue;
            }
            let path = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
            if kind.is_dir() {
                if depth < 5 && !skip.contains(&name.as_str()) {
                    self.walk(&entry.path(), &path, depth + 1, skip, visit);
                }
            } else if is_note(&name) {
                visit(path, &entry.path());
            }
        }
    }

    pub fn scan(&self) -> Vec<NoteHead> {
        let mut out = Vec::new();
        self.walk(&self.root, "", 0, &SKIP, &mut |path, full| {
            if fs::metadata(full).map_or(true, |m| online_only(&m)) {
                return;
            }
            let mut head = Vec::new();
            if let Ok(file) = fs::File::open(full) {
                let _ = file.take(600).read_to_end(&mut head);
            }
            out.push(NoteHead { path, head: String::from_utf8_lossy(&head).into_owned() });
        });
        out
    }

    pub fn names(&self) -> Vec<String> {
        let mut out = Vec::new();
        self.walk(&self.root, "", 0, &[], &mut |path, _| out.push(path.rsplit('/').next().unwrap_or_default().to_string()));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_only_tasks_and_backlogs() {
        let dir = tempfile::tempdir().unwrap();
        for d in ["tasks", "projects"] {
            fs::create_dir(dir.path().join(d)).unwrap();
        }
        for f in ["tasks/a.md", "projects/P.md", "projects/P Backlog.md"] {
            fs::write(dir.path().join(f), "old").unwrap();
        }
        let disk = Disk::open(dir.path());
        assert!(disk.brain);
        disk.write("tasks/a.md", "new").unwrap();
        disk.write("projects/P Backlog.md", "new").unwrap();
        assert_eq!(disk.read("tasks/a.md").unwrap(), "new");
        for p in ["projects/P.md", "tasks/../projects/P.md", "/etc/a.md", "../a.md", "tasks/a.txt", "tasks/.a.md", "tasks\\a.md", "C:/a.md"] {
            assert!(disk.write(p, "x").is_err(), "{p}");
        }
        assert!(disk.create("tasks/a.md", "x").is_err());
        disk.create("tasks/b.md", "b").unwrap();
        assert_eq!(disk.list().unwrap().len(), 2);
        assert_eq!(disk.scan().len(), 2);
        assert_eq!(disk.names().len(), 4);
        assert_eq!(fs::read_dir(dir.path().join("tasks")).unwrap().count(), 2);
    }

    #[test]
    fn removes_only_what_was_deleted_before() {
        for yes in ["---\nstatus: cancelled\n---\n", "\u{feff}---\r\nstatus: \"cancelled\" # gone\r\n---\r\n", "---\ntype: Procedure\nhidden: true\n---\n"] {
            assert!(is_deleted(yes), "{yes}");
        }
        for no in ["", "status: cancelled", "---\nstatus: done\n---\nstatus: cancelled\n", "---\nstatus: open\nhidden: true\n---\n", "---\nx:\n  status: cancelled\n---\n", "---\ntype: Procedure\n---\n"] {
            assert!(!is_deleted(no), "{no}");
        }
        let dir = tempfile::tempdir().unwrap();
        for d in ["tasks", "projects"] {
            fs::create_dir(dir.path().join(d)).unwrap();
        }
        let gone = "---\nstatus: cancelled\n---\n";
        for (f, text) in [("tasks/a.md", "---\nstatus: open\n---\n"), ("tasks/b.md", "---\nstatus: done\n---\n"), ("projects/P.md", gone), ("projects/P Backlog.md", gone)] {
            fs::write(dir.path().join(f), text).unwrap();
        }
        let disk = Disk::open(dir.path());
        for f in ["tasks/a.md", "tasks/b.md", "projects/P.md", "projects/P Backlog.md", "tasks/../projects/P.md", "tasks/none.md", "tasks"] {
            assert!(disk.remove(f).is_err(), "{f}");
        }
        assert_eq!(disk.scan().len() + disk.list().unwrap().len(), 4);
    }
}
