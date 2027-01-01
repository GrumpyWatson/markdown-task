# Development

## Build and install

- **macOS:** double-click `install.command`. Needs the Xcode Command Line Tools, Node.js 22 and Rust 1.94 or newer.
- **Windows:** run `install-windows.bat`. Needs Node.js 22, Rust 1.94 or newer and the Visual Studio Build Tools.

Both scripts check the tools, run the tests, build and install.

The settings of the app offer to install the Raycast extension. `scripts/install-raycast.command` is the second way.

## Parts

- **Desktop app** (Tauri 2): main window, small window from the menu bar or a global shortcut
- **Raycast extension** in `raycast/`
- **MCP server** in `src/mcp`: local, over stdio, off by default; the level is set in the app
- **Browser test version**: one HTML file for Chrome or Edge

All of them share `src/core`: reading, lossless writing, scheduling, quick entry, suggestions, undo.

| Folder | What is in it |
|---|---|
| `src/core` | no interface, no file access of its own |
| `src/ui` | the interface; `native.ts` talks to the desktop shell |
| `src-tauri` | the desktop shell; `disk.rs` allows writing only tasks and project backlogs |
| `src/node` | file access for Raycast and the MCP server, with the same limits |

## Commands

```sh
npm install
npm test
npm run build                    # interface, test version and MCP server into dist/
npm run build:raycast            # the Raycast extension, which the app carries along
npx tauri dev

node scripts/check-ui.mjs        # drives the test version in Chrome
node scripts/check-views.mjs     # the month, the table and the clean mode
node scripts/check-setup.mjs     # walks through the first start
node scripts/check-quick.mjs     # opens the small window in all three looks
node scripts/check-keys.mjs      # own keys and the trash
node scripts/check-calendar.mjs  # the events of the day, allowed and refused
node scripts/check-app.mjs       # drives the desktop app on Linux through WebKit
npm run check:brain -- "<folder>"  # tries every change on a copy of your folder, prints only numbers

node scripts/pictures.mjs        # the pictures of the README
node scripts/licenses.mjs        # after changing a dependency
```

The scripts look for Chrome in `/usr/bin/google-chrome`; set `CHROME` to use another path.

## Fields

A task is a note with `type: Task`. The app reads any order and keeps every field it does not know.

| Field | Meaning |
|---|---|
| `title` | required |
| `status` | `open`, `in-progress`, `waiting`, `done`, `cancelled` |
| `priority` | `low`, `normal`, `high` |
| `due` | the deadline |
| `scheduled` | the day you want to work on it; while waiting, the day to follow up |
| `labels` | mostly links to projects or areas. Files that call this field `projects`, as TaskNotes does, keep it and work the same |
| `contexts` | your own areas in the app |
| `waitingFor`, `waitingSince` | who owes you this, and since when |
| `remindAt` | local date and time of a reminder |
| `recurrence`, `complete_instances` | an RFC 5545 rule such as `FREQ=WEEKLY;BYDAY=FR`, and the dates already finished |
| `needsReview` | `true` while the task is in the inbox |
| `postponed`, `sortOrder` | how often it was moved, and its place in the day |
| `source` | where it comes from |
| `completedDate`, `dateCreated`, `dateModified` | written by the app |

Steps are checkboxes under `## Steps`; an important one ends with ` !`. Notes are under `## Notes`.

Deleting sets `status: cancelled` and keeps the file. A flow made in the app is a note with `type: Procedure` in the same folder; a deleted one gets `hidden: true`.

If the folder has a subfolder `tasks`, the app also reads the names of notes with `type: Project` or `type: Area` as labels, offers notes with `type: Procedure` as flows, and can add ideas under `## Open` in `<Project> Backlog.md`. Everything outside `tasks` and these backlogs is only read.

## Text from other programs

- **Services (macOS):** select text and choose **Services → New Task in Markdown Task**. A shortcut can be set in System Settings → Keyboard → Keyboard Shortcuts → Services → Text.
- **Raycast:** **New Task** takes the selected text by itself.
- **Everywhere:** paste it into the small window. The first line becomes the task, the rest its note.
