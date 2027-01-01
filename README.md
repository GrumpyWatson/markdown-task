<div align="center">

<img src="assets/icon.png" width="112" alt="">

# Markdown Task

**Your tasks as plain Markdown files. One file per task, in a folder you own.**

[![Release](https://img.shields.io/github/v/release/jnbp/markdown-task?label=release&color=2251dc)](https://github.com/jnbp/markdown-task/releases/latest)
[![macOS 13.3+](https://img.shields.io/badge/macOS-13.3%2B%20·%20Apple%20silicon-1c1f28)](#install)
[![MIT licence](https://img.shields.io/badge/licence-MIT-2ea36b)](LICENSE)

[**Download**](https://github.com/jnbp/markdown-task/releases/latest) · [Install](#install) · [What the files look like](#what-the-files-look-like) · [Build it yourself](docs/DEVELOPMENT.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/main-dark.png">
  <img src="docs/main-light.png" alt="The main window: areas on the left, the tasks of today in the middle, the details of a task on the right">
</picture>

</div>

## Why

Most task apps keep your tasks in a database of their own. Here the files are the only source of truth. Read them in any editor, sync them with the cloud of your choice, let an AI work on them, and leave whenever you like.

- **No account, no telemetry.** The only network request asks GitHub for a newer version, and you can switch it off.
- **Careful with your files.** The app changes only what you change. Fields it does not know, comments and the order of things stay as they are. If a file was changed elsewhere in the meantime, you see both versions and decide.
- **Fast.** Everything works from the keyboard, and undo goes back many steps.

## A closer look

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/entry.png" alt="Quick entry: 'Call Kim about the offer by Friday 2pm #cust !' is turned into label, priority, reminder and deadline">
<h3>Just write it down</h3>
<code>by Friday</code>, <code>2pm</code>, <code>every Monday</code>, <code>#label</code>, <code>@person</code>, <code>!</code>. The app shows what it understood before you press Enter.
</td>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/small-dark.png">
  <img src="docs/small-light.png" alt="The small window below the menu bar icon with the tasks of today">
</picture>
<h3>One click away</h3>
The small window lives in the menu bar and opens with <kbd>⌃</kbd> <kbd>⌥</kbd> <kbd>Space</kbd>. Your other windows stay where they are.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/week.png" alt="The week with one column per day">
<h3>See the week</h3>
Drag tasks from day to day, or press <kbd>1</kbd> to <kbd>5</kbd>. A review of the week can be copied as text.
</td>
<td width="50%" valign="top">
<img src="docs/keys.png" alt="The list of commands, each with a key that can be changed">
<h3>Your keys</h3>
<kbd>?</kbd> lists every command. Click a key to change it, also for your own labels and areas.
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
Status, labels, deadline, steps and more. Choose, order and resize the columns, and sort by any of them.
</td>
</tr>
</table>

**And also**

| | |
|---|---|
| **Clean mode** | Settings → Appearance: no explanations, examples or key hints |
| **Waiting for** | Who owes you what, since when, and when to follow up |
| **Flows** | Steps you need again and again, ready to start |
| **Reminders** | At a time of your choice, as a notification |
| **Repeating tasks** | Finish one and it moves on to its next date |
| **Events of the day** | From the Mac calendar, read only, off by default |
| **Raycast** | New task, today, search, finish, waiting for. Installed from the settings with one click |
| **Your AI** | A local MCP server, off by default. You choose: read only, suggest, or full access |
| **Tidy** | Views you do not need can be switched off. Light and dark, English and German |

## Install

You need a Mac with Apple silicon and macOS 13.3 or newer.

1. Download the ZIP from the [latest release](https://github.com/jnbp/markdown-task/releases/latest) and unpack it.
2. Move **Markdown Task** into your **Applications** folder.
3. Open it. macOS refuses the first time, because the app is not notarised by Apple. That is expected, see below.
4. A short guide asks where your tasks are. An empty folder works, and there are samples to play with.

### macOS does not open the app

**First way:** open **System Settings → Privacy & Security**, scroll down to the message about Markdown Task and choose **Open Anyway**.

**If there is no such button, or it does not help,** open **Terminal**, paste this line and press Enter:

```sh
xattr -dr com.apple.quarantine "/Applications/Markdown Task.app"
```

Then open the app as usual. The command removes the mark that macOS puts on downloads, for this one app only. If you moved the app somewhere else, change the path.

> [!NOTE]
> **Windows and Intel Macs:** there is no download yet. The Windows version can be [built from source](docs/DEVELOPMENT.md), but it has not been tested on a real PC.

## What the files look like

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

Any folder of Markdown files will do. If it has a subfolder `tasks`, the app treats it as a set of linked notes that you or an AI look after. It then offers your projects as labels and your procedures as flows, and it can add ideas to a project's backlog. Everything else in there is only read.

Deleting a task keeps its file. Only the trash can remove it, by hand or after a number of days you choose, and it goes to the trash of your Mac.

More about [all the fields](docs/DEVELOPMENT.md#fields).

## Licence

[MIT](LICENSE). The app contains other open source software and the font Geist; [THIRD-PARTY.txt](THIRD-PARTY.txt) lists it all.

All tasks in the pictures are invented.
