# Development

## Build

You need Node.js 22 and Rust 1.94 or newer, on a Mac also the Xcode Command Line Tools, on Windows the Visual Studio Build Tools. `install.command` and `install-windows.bat` check this, run the tests, build and install.

```sh
npm install
npm test                        # core, hosts and view logic
npm run typecheck
npm run build                   # interface, test version and MCP server into dist/
npm run check                   # uses both interfaces in Chrome; CHROME sets another path
npm run app                     # the Mac app, with the Raycast extension inside
npx tauri dev
(cd src-tauri && cargo test)

npm run check:folder -- "<folder>"   # tries every change on a copy of a real folder and takes it back
node scripts/licenses.mjs            # after changing a dependency
node scripts/pictures.mjs            # the pictures of the README
```

`dist/Markdown Task Test.html` is the whole interface in one file, for Chrome or Edge.

## Builds on GitHub

`.github/workflows/mac.yml` builds the Mac app on every push and keeps it as a ZIP under **Actions**. Pushing a tag such as `v0.2.0` publishes it as a release, and the app offers that as an update. Where the app looks is set in `src-tauri/src/update.rs`.

macOS opens a downloaded app without a warning only if Apple has checked it. That needs a paid membership in the [Apple Developer Program](https://developer.apple.com/programs/) and these secrets under **Settings → Secrets and variables → Actions**:

| Secret | What it is |
|---|---|
| `APPLE_CERTIFICATE` | the certificate "Developer ID Application" with its private key as `.p12`, in Base64: `base64 -i certificate.p12 \| pbcopy` |
| `APPLE_CERTIFICATE_PASSWORD` | the password of the `.p12` |
| `APPLE_SIGNING_IDENTITY` | the name of the certificate, `Developer ID Application: Name (TEAMID)` |
| `APPLE_API_ISSUER` | the Issuer ID from App Store Connect → Users and Access → Integrations |
| `APPLE_API_KEY` | the Key ID from the same page |
| `APPLE_API_KEY_P8` | the content of the downloaded file `AuthKey_….p8` |

Without them the build is only for testing, and a release is refused.

## Where things are

| Folder | |
|---|---|
| `src/core` | Tasks, lossless editing, the store with undo and conflicts, quick entry, suggestions. It knows neither interface nor file system. |
| `src/node` | Files for Raycast and the MCP server |
| `src/mcp` | The MCP server, over stdio. `config.json` of the app sets what it may do. |
| `src/ui/desk` | The large window. `views.ts` decides which tasks a view shows and how they are laid out, `desk.ts` holds the state, `task-actions.ts` what can be done with a task. |
| `src/ui/parts` | Pieces that both windows or several views use |
| `src/ui/quick.tsx` | The small window |
| `src/ui/native.ts` | The only place that talks to the shell |
| `src-tauri/src` | The shell. `commands.rs` lists everything the interface can ask for, `disk.rs` limits what it can write, `windows.rs` places the small window. |
| `raycast` | The Raycast extension. The build copies `src/core` and `src/node` into it. |

Three rules hold everywhere:

1. **Files are edited line by line, never written anew.** `frontmatter.ts` changes one field and then reads the result. If anything else would differ, it throws `UnsafeEdit` and nothing is written.
2. **Every write looks at the file again.** The store compares the fields a decision was about with what the user saw, and raises `Conflict` if they differ.
3. **Limits are checked where files are written**, in `disk.rs` and `src/node/disk.ts`. The interface cannot go around them.

## Fields

A task is a note with `type: Task`. The order does not matter, and unknown fields stay.

| Field | Meaning |
|---|---|
| `title` | the only one that is required |
| `status` | `open`, `in-progress`, `waiting`, `done`, `cancelled` |
| `priority` | `low`, `normal`, `high` |
| `due` | the deadline |
| `scheduled` | the day to work on it; while waiting, the day to ask again |
| `labels` | mostly links to projects. Files that call this field `projects`, as TaskNotes does, keep that name |
| `contexts` | areas the user made up |
| `waitingFor`, `waitingSince` | who owes it, and since when |
| `remindAt` | local date and time of a reminder |
| `recurrence`, `complete_instances` | an RFC 5545 rule such as `FREQ=WEEKLY;BYDAY=FR`, and the dates that are done |
| `needsReview` | `true` while the task is in the inbox |
| `postponed`, `sortOrder` | how often it was moved, and its place in a day |
| `source` | where it comes from |
| `completedDate`, `dateCreated`, `dateModified` | written by the app |

Steps are checkboxes under `## Steps`, and an important one ends with ` !`. Notes are under `## Notes`.

A deleted task has `status: cancelled`. A flow from the app is a note with `type: Procedure` next to the tasks, and a deleted one has `hidden: true`.

Around a folder `tasks`, the app reads notes with `type: Project` or `type: Area` as labels and notes with `type: Procedure` as flows. Ideas go below `## Open` in `<Project> Backlog.md`.

## Text from other programs

- **Services on a Mac:** select text and choose **Services → New Task in Markdown Task**. System Settings → Keyboard → Keyboard Shortcuts → Services can give it a key.
- **Raycast:** **New Task** takes the selected text.
- **Everywhere:** paste it into the small window. The first line becomes the title, the whole text the note.
