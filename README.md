<div align="center">

<img src="assets/icon.png" width="112" alt="">

# Markdown Task

**Your tasks as plain Markdown files. One file for each task, in a folder that belongs to you.**

macOS 13.3 or newer · Apple silicon · [MIT licence](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/main-dark.png">
  <img src="docs/main-light.png" alt="The main window: areas on the left, the tasks of today in the middle, the details of one task on the right">
</picture>

</div>

## What it is

There is no database. The app shows the files of a folder, and every other program can read and change them too: an editor, a cloud, an AI.

- **It is careful.** A change touches the lines it means and nothing else. Unknown fields, comments and the order stay. If someone else has changed the same field in the meantime, you see both versions and decide.
- **It is private.** No account and no telemetry. The only request to the network asks GitHub for a newer version, and you can switch it off.
- **It is fast.** Everything has a key, and undo goes back many steps.

## What it does

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/entry.png" alt="'Call Kim about the offer by Friday 2pm #cust !' becomes a label, a priority, a reminder and a deadline">
<h3>Tasks in one sentence</h3>
<code>by Friday</code>, <code>2pm</code>, <code>every Monday</code>, <code>#label</code>, <code>@person</code>, <code>!</code>. You see what was understood before you press Enter.
</td>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/small-dark.png">
  <img src="docs/small-light.png" alt="The small window with the tasks of today">
</picture>
<h3>A small window for in between</h3>
It opens from the menu bar or with <kbd>⌃</kbd> <kbd>⌥</kbd> <kbd>Space</kbd>, and your other windows stay where they are.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/week.png" alt="The week with a column for each day">
<h3>The week at a glance</h3>
Drag a task to another day or press <kbd>1</kbd> to <kbd>5</kbd>. At the end, the review lists what was done.
</td>
<td width="50%" valign="top">
<img src="docs/keys.png" alt="All commands with their keys">
<h3>Keys of your own</h3>
<kbd>?</kbd> shows every command. Click a key to change it.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/month.png" alt="The month as a calendar, with the tasks on their days">
<h3>The whole month</h3>
Drag tasks between days and weeks. Click the number of a day to add a task there.
</td>
<td width="50%" valign="top">
<img src="docs/table.png" alt="All tasks as a table, with the list of columns open">
<h3>A table with your columns</h3>
Status, labels, deadline, steps and more. Choose, order and widen the columns, and sort by any of them.
</td>
</tr>
</table>

| | |
|---|---|
| **Waiting for** | who owes you something, since when, and when to ask again |
| **Flows** | steps you need again and again |
| **Reminders and repeating tasks** | as a notification, and on to the next date |
| **Events of the day** | from the calendar of your Mac, only read, off at first |
| **Raycast** | five commands, installed from the settings |
| **Your AI** | a local MCP server, off at first. It may read, suggest, or do everything, as you choose |
| **Your own order** | drag the entries of the sidebar to where you want them |
| **Trash** | drag a task onto it, click the bin in its row or press <kbd>⌘</kbd> <kbd>⌫</kbd>. It can be brought back |
| **Your own labels** | made in the sidebar or in a task, each with its colour |
| **Clean mode** | Settings → Appearance switches to a calmer look: fewer frames and buttons, no explanations or key hints |
| **Room for the tasks** | <kbd>⌘</kbd> <kbd>B</kbd> folds the sidebar in to its signs, <kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>B</kbd> the details. Drag their edges to change the width |
| **Only what you need** | every area can be switched off or renamed. Light and dark, English and German |

## Install

[Build it yourself](docs/DEVELOPMENT.md): double-click `install.command` and wait a few minutes. An app that was built on the same Mac opens without a warning.

macOS refuses to open an app that was built elsewhere, because it is not notarised by Apple. Open **System Settings → Privacy & Security** and choose **Open Anyway**. If that does not help, this removes the mark of a download from this one app:

```sh
xattr -dr com.apple.quarantine "/Applications/Markdown Task.app"
```

The code also builds on Windows, but nobody has tested it there.

## The files

```markdown
---
type: Task
title: "Agree the offer for phase 2"
status: open
priority: high
scheduled: 2027-01-12
due: 2027-01-15
labels:
  - "[[Customer Portal]]"
---

## Steps

- [x] Get the figures
- [ ] Send the draft to the team

## Notes
The customer needs it before the steering meeting.
```

Any folder will do. If it has a folder `tasks`, the app takes the rest as the notes around them: projects become labels, procedures become flows, and ideas go into the backlog of a project. It only reads everything else there.

Deleting a task keeps its file. Only the trash of the app lets it go, by hand or after some days, and then it is in the trash of your Mac.

[All fields](docs/DEVELOPMENT.md#fields)

## Licence

[MIT](LICENSE). [THIRD-PARTY.txt](THIRD-PARTY.txt) lists the other open source software in the app and the font Geist. The tasks in the pictures are invented.
