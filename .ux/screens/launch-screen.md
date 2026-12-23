---
slug: launch-screen
title: Launch screen
status: implemented
source: [src/shell/launch-screen.ts, src/input/stage-file-input-view.ts]
---

# Launch screen

## Purpose
Load the first stage of the session: a first-time user learns what the app does and picks a folder.

## Layout
Full frame, one column of 36rem at most, centred; the frame scrolls, never the page. The language switcher sits in the top-right corner. From top to bottom: the app name (`h1`) and one sentence on what it does; a `wuik-file-drop-zone directory` (prompt, "...or drag and drop" hint, the kit's own "Choose a folder" action); the status line; one line per section of the viewer, in the words of the section list.

## States
| State | Trigger | What the user sees | Primary action |
|---|---|---|---|
| Empty | First paint | Zone with prompt and action | Choose or drop a folder |
| Reading | Folder given | Zone disabled, status with a spinner: "Reading..." | Wait |
| Several `.def` files | Folder holding more than one | "Which file is the stage?", a `wuik-radio-group` of the paths and a "Load selected file" button, disabled until one is chosen | Choose a file |
| Error | No `.def`, sprite sheet not found or ambiguous, unreadable or unparsable file | Zone in its error look, the detail (naming the file) in the status line, ghost "Choose a different folder" | Choose another folder |
| Success | Stage read | The workspace replaces this screen | none |

## Content
In `src/i18n/en.json` and `fr.json`, keys `launchScreen.*` and `input.*`.

## Accessibility
The heading is the page's `h1`. The zone is the one tab stop. The status is a polite live region. "Choose a different folder" resets the zone and gives it the focus.
