---
slug: workspace-shell
title: Workspace shell
status: implemented
source: [src/shell/workspace-shell.ts, src/shell/sections.ts, src/style.css]
---

# Workspace shell

## Purpose
The frame for the rest of the session: names the stage, offers "Open another stage..." and the language, and switches between Preview, Layers, Details and Files without the page ever scrolling.

## Layout
`wuik-app-shell` at `100dvh`. Toolbar (one wrapping row): app name and version (the version, read from `package.json`, dropped under 640px), the stage's name (bold, ellipsis, full name as `title`; the `.def` file name when the stage names itself nothing), on the right "Open another stage..." (secondary `wuik-button`) and the language switcher. Below: a vertical `wuik-tabs` of four `wuik-tab-panel`s; under 640px the list is a strip above the content. Every section opens with a `wuik-section-header`. Hidden sections stay mounted: the camera, the playback and the layer selection survive a switch.

## Interactions
| Element | Action | Result |
|---|---|---|
| Section tab | Click, Enter, Space | Section shown, focus on its heading |
| Section tab | Arrow keys, Home, End | Section shown, focus stays on the list |
| "Open another stage..." | Click | `wuik-dialog` with the folder input, rendered fresh each time; a successful load closes it and starts over; anything else leaves the workspace untouched |
| Language switcher | Select | All texts retranslate in place, tab labels included |

## Accessibility
Toolbar has `role="banner"`. Tab labels are retranslated by rewriting the kit's rendered tab buttons' text (the kit has no relabel API).
