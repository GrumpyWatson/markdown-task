//! File access for the interface. It reaches only the chosen folder, and there it writes only tasks and project backlogs.
use crate::state::{text, Res};
use serde::Serialize;
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};
use tempfile::NamedTempFile;

/// Folders of a brain that hold neither projects nor flows.
const NOT_SCANNED: [&str; 7] = ["tasks", "inbox", "archive", "type", "meetings", "wiki", "people"];
const DEPTH: u8 = 5;
/// This much of a note is enough for its frontmatter.
const HEAD: u64 = 600;

#[derive(Serialize)]
pub struct FileInfo {
    pub name: String,
    /// changes whenever the file does
    version: String,
    /// when the file was last written, in milliseconds since 1970
    changed: Option<u64>,
}

#[derive(Serialize)]
pub struct NoteHead {
    pub path: String,
    head: String,
}

pub struct Disk {
    root: PathBuf,
    /// The folder is a whole "brain", with the tasks in `tasks/`.
    pub brain: bool,
}

fn forbidden<T>() -> Res<T> {
    Err("forbidden".into())
}

/// The parts of a path below the folder. Nothing hidden and no way out of it.
pub fn parts(path: &str) -> Res<Vec<&str>> {
    let parts: Vec<&str> = path.split('/').collect();
    let odd = |p: &&str| p.is_empty() || p.starts_with('.') || p.contains(['\\', ':']);
    if parts.iter().any(odd) || !is_note(parts.last().unwrap_or(&"")) { forbidden() } else { Ok(parts) }
}

fn is_note(name: &str) -> bool {
    !name.starts_with('.') && name.to_lowercase().ends_with(".md")
}

fn is_link(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|m| m.is_symlink())
}

/// The file exists only in the cloud. Reading it would download it.
fn online_only(meta: &fs::Metadata) -> bool {
    #[cfg(target_os = "macos")]
    return std::os::macos::fs::MetadataExt::st_flags(meta) & 0x4000_0000 != 0;
    #[cfg(windows)]
    return std::os::windows::fs::MetadataExt::file_attributes(meta) & 0x0040_0000 != 0;
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = meta;
        false
    }
}

/// The value of a field at the top level of the frontmatter, without quotes and comment.
fn field<'a>(note: &'a str, name: &str) -> Option<&'a str> {
    let mut lines = note.trim_start_matches('\u{feff}').lines();
    if lines.next()?.trim_end() != "---" {
        return None;
    }
    lines.take_while(|l| l.trim_end() != "---").find_map(|line| {
        let value = line.strip_prefix(name)?.trim_start().strip_prefix(':')?;
        let value = value.split_once(" #").map_or(value, |(before, _)| before);
        Some(value.trim().trim_matches(['"', '\'']))
    })
}

/// A cancelled task or a hidden flow: the user has already deleted it in the app.
fn is_deleted(note: &str) -> bool {
    let is = |name, value: &str| field(note, name).is_some_and(|v| v.eq_ignore_ascii_case(value));
    is("status", "cancelled") || (is("type", "procedure") && is("hidden", "true"))
}

/// A finished file under a hidden name, which then only needs to be moved into place.
fn draft(goal: &Path, content: &str) -> Res<NamedTempFile> {
    let dir = goal.parent().ok_or("no folder")?;
    let mut file = tempfile::Builder::new().prefix(".").suffix(".tmp").tempfile_in(dir).map_err(text)?;
    file.write_all(content.as_bytes()).map_err(text)?;
    file.as_file().sync_all().map_err(text)?;
    Ok(file)
}

impl Disk {
    pub fn open(root: &Path) -> Self {
        Self { root: root.to_path_buf(), brain: root.join("tasks").is_dir() }
    }

    /// Tells folders with the same name apart without telling their path.
    pub fn id(&self) -> String {
        use std::hash::{DefaultHasher, Hash, Hasher};
        let mut hasher = DefaultHasher::new();
        self.root.hash(&mut hasher);
        format!("{:x}", hasher.finish())
    }

    pub fn label(&self) -> String {
        let name = self.root.file_name().unwrap_or_default().to_string_lossy();
        if self.brain { format!("{name}/tasks") } else { name.into_owned() }
    }

    fn full(&self, path: &str) -> Res<PathBuf> {
        Ok(parts(path)?.iter().fold(self.root.clone(), |full, part| full.join(part)))
    }

    fn is_task(&self, path: &str) -> bool {
        match path.strip_prefix("tasks/") {
            Some(name) => self.brain && !name.contains('/'),
            None => !self.brain && !path.contains('/'),
        }
    }

    fn writable(&self, path: &str) -> Res<PathBuf> {
        let full = self.full(path)?;
        if self.is_task(path) || (self.brain && path.ends_with(" Backlog.md")) { Ok(full) } else { forbidden() }
    }

    pub fn list(&self) -> Res<Vec<FileInfo>> {
        let dir = if self.brain { self.root.join("tasks") } else { self.root.clone() };
        let info = |entry: fs::DirEntry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_note(&name) || entry.file_type().is_ok_and(|t| t.is_dir()) {
                return None;
            }
            let meta = entry.metadata().ok();
            let time = meta.as_ref().and_then(|m| m.modified().ok()?.duration_since(UNIX_EPOCH).ok());
            let version = meta.map_or_else(|| "?".into(), |m| format!("{}/{}/{}", time.unwrap_or_default().as_nanos(), m.len(), online_only(&m)));
            Some(FileInfo { name, version, changed: time.map(|t| t.as_millis() as u64) })
        };
        Ok(fs::read_dir(dir).map_err(text)?.flatten().filter_map(info).collect())
    }

    /// Fails for anything that is not UTF-8, so that such a file is never rewritten.
    pub fn read(&self, path: &str) -> Res<String> {
        let full = self.full(path)?;
        if online_only(&full.metadata().map_err(text)?) {
            return Err("online-only".into());
        }
        fs::read_to_string(full).map_err(text)
    }

    /// There is never half a file: the new one is finished before it takes the place of the old one.
    pub fn write(&self, path: &str, content: &str) -> Res<()> {
        let full = self.writable(path)?;
        // This would turn a link into a copy, and what it points to may be outside of the folder.
        if is_link(&full) {
            return forbidden();
        }
        let permissions = full.metadata().map_err(text)?.permissions();
        let file = draft(&full, content)?;
        fs::set_permissions(file.path(), permissions).map_err(text)?;
        file.persist(full).map_err(text)?;
        Ok(())
    }

    /// Fails if there is such a file already.
    pub fn create(&self, path: &str, content: &str) -> Res<()> {
        let full = self.writable(path)?;
        let file = draft(&full, content)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(file.path(), fs::Permissions::from_mode(0o644)).map_err(text)?;
        }
        file.persist_noclobber(full).map_err(text)?;
        Ok(())
    }

    /// Moves a file into the trash of the system. It must have been deleted in the app before, whatever the interface asks for.
    pub fn remove(&self, path: &str) -> Res<()> {
        let full = self.full(path)?;
        if !self.is_task(path) || is_link(&full) || !is_deleted(&self.read(path)?) {
            return forbidden();
        }
        #[allow(unused_mut)]
        let mut trash = trash::TrashContext::default();
        #[cfg(target_os = "macos")]
        {
            // The usual way asks the Finder, which needs a permission of its own.
            use trash::macos::{DeleteMethod, TrashContextExtMacos};
            trash.set_delete_method(DeleteMethod::NsFileManager);
        }
        trash.delete(full).map_err(text)
    }

    /// Calls `visit` for every note below `dir`, with its path as the interface writes it.
    fn walk(dir: &Path, above: &str, depth: u8, skip: &[&str], visit: &mut dyn FnMut(String, &Path)) {
        for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(kind) = entry.file_type() else { continue };
            let path = format!("{above}{name}");
            if kind.is_dir() {
                if depth < DEPTH && !name.starts_with('.') && !skip.contains(&name.as_str()) {
                    Self::walk(&entry.path(), &format!("{path}/"), depth + 1, skip, visit);
                }
            } else if is_note(&name) {
                visit(path, &entry.path());
            }
        }
    }

    /// The beginning of every note that may be a project or a flow.
    pub fn scan(&self) -> Vec<NoteHead> {
        let mut out = vec![];
        Self::walk(&self.root, "", 0, &NOT_SCANNED, &mut |path, full| {
            if full.metadata().map_or(true, |m| online_only(&m)) {
                return;
            }
            let mut head = vec![];
            // What cannot be read counts as empty.
            let _ = fs::File::open(full).and_then(|f| f.take(HEAD).read_to_end(&mut head));
            out.push(NoteHead { path, head: String::from_utf8_lossy(&head).into_owned() });
        });
        out
    }

    /// The names of all notes, to tell whether a link leads anywhere.
    pub fn names(&self) -> Vec<String> {
        let mut out = vec![];
        Self::walk(&self.root, "", 0, &[], &mut |path, _| out.extend(path.rsplit('/').next().map(Into::into)));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (path, content) in files {
            let full = dir.path().join(path);
            fs::create_dir_all(full.parent().unwrap()).unwrap();
            fs::write(full, content).unwrap();
        }
        dir
    }

    #[test]
    fn writes_tasks_and_backlogs_only() {
        let dir = folder(&[("tasks/a.md", "old"), ("projects/P.md", "old"), ("projects/P Backlog.md", "old")]);
        let disk = Disk::open(dir.path());
        assert!(disk.brain && disk.label().ends_with("/tasks"));
        for path in ["tasks/a.md", "projects/P Backlog.md"] {
            disk.write(path, "new").unwrap();
            assert_eq!(disk.read(path).unwrap(), "new");
        }
        for path in ["projects/P.md", "a.md", "tasks/deep/a.md", "tasks/../projects/P.md", "/etc/a.md", "../a.md", "tasks/a.txt", "tasks/.a.md", "tasks\\a.md", "C:/a.md", "tasks/", ""] {
            assert!(disk.write(path, "x").is_err(), "{path}");
            assert!(disk.create(path, "x").is_err(), "{path}");
        }
        assert_eq!(disk.read("projects/P.md").unwrap(), "old");
    }

    #[test]
    fn creates_without_replacing_and_leaves_nothing_behind() {
        let dir = folder(&[("tasks/a.md", "old")]);
        let disk = Disk::open(dir.path());
        assert!(disk.create("tasks/a.md", "x").is_err());
        disk.create("tasks/b.md", "b").unwrap();
        assert_eq!(disk.read("tasks/a.md").unwrap(), "old");
        assert_eq!(disk.list().unwrap().len(), 2);
        assert_eq!(fs::read_dir(dir.path().join("tasks")).unwrap().count(), 2);
    }

    #[test]
    fn a_plain_folder_holds_the_tasks_itself() {
        let dir = folder(&[("a.md", "x"), ("sub/b.md", "x"), ("c.txt", "x")]);
        let disk = Disk::open(dir.path());
        assert!(!disk.brain);
        assert_eq!(disk.list().unwrap().iter().map(|f| &f.name[..]).collect::<Vec<_>>(), ["a.md"]);
        disk.write("a.md", "y").unwrap();
        assert!(disk.write("sub/b.md", "y").is_err());
    }

    #[test]
    fn finds_notes_outside_of_the_tasks() {
        let dir = folder(&[("tasks/a.md", ""), ("projects/deep/P.md", "---\ntype: Project\n---"), (".obsidian/x.md", ""), ("wiki/w.md", "")]);
        let disk = Disk::open(dir.path());
        assert_eq!(disk.scan().iter().map(|n| &n.path[..]).collect::<Vec<_>>(), ["projects/deep/P.md"]);
        let mut names = disk.names();
        names.sort();
        assert_eq!(names, ["P.md", "a.md", "w.md"]);
    }

    #[cfg(unix)]
    #[test]
    fn never_writes_through_a_link() {
        let dir = folder(&[("tasks/a.md", "x"), ("outside.md", "---\nstatus: cancelled\n---\n")]);
        std::os::unix::fs::symlink(dir.path().join("outside.md"), dir.path().join("tasks/link.md")).unwrap();
        let disk = Disk::open(dir.path());
        assert!(disk.write("tasks/link.md", "y").is_err());
        assert!(disk.remove("tasks/link.md").is_err());
        assert!(is_link(&dir.path().join("tasks/link.md")));
    }

    #[test]
    fn knows_what_was_deleted_in_the_app() {
        for yes in ["---\nstatus: cancelled\n---\n", "\u{feff}---\r\nstatus: \"Cancelled\" # gone\r\n---\r\n", "---\ntype: Procedure\nhidden: true\n---\n"] {
            assert!(is_deleted(yes), "{yes}");
        }
        for no in ["", "status: cancelled", "---\nstatus: done\n---\nstatus: cancelled\n", "---\nstatus: open\nhidden: true\n---\n", "---\nx:\n  status: cancelled\n---\n", "---\ntype: Procedure\n---\n", "---\nstatuses: cancelled\n---\n"] {
            assert!(!is_deleted(no), "{no}");
        }
    }

    #[test]
    fn removes_nothing_else() {
        let gone = "---\nstatus: cancelled\n---\n";
        let dir = folder(&[("tasks/a.md", "---\nstatus: open\n---\n"), ("tasks/b.md", "---\nstatus: done\n---\n"), ("projects/P.md", gone), ("projects/P Backlog.md", gone)]);
        let disk = Disk::open(dir.path());
        for path in ["tasks/a.md", "tasks/b.md", "projects/P.md", "projects/P Backlog.md", "tasks/../projects/P.md", "tasks/none.md", "tasks"] {
            assert!(disk.remove(path).is_err(), "{path}");
        }
        assert_eq!(disk.names().len(), 4);
    }
}
