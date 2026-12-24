---
slug: preview-section
title: Preview section
status: implemented
source: [src/viewer/background-preview.ts, src/viewer/viewport-fit.ts]
---

# Preview section

## Purpose
See the stage as a match shows it; the largest thing on screen.

## Layout
Section header (the heading and a "?" help hint holding the sentence, on one line), then the stage in the largest box of the stage's own shape that fits the room left (`container-type: size`, `--stack-ratio` set by the script), then the timeline (one row: a slider over the stage's ticks, the tick and the loop's length, and the toggle of the controller groups, whose lanes open over the lower part of the stage), then one row of controls: Play or Pause, Step, Reset, a labelled `wuik-select` "Speed" (¼×, ½×, 1×, 2×), a labelled `wuik-select` "View" (Game window by default, Overview) and, for a stage that zooms, a "Fighters' distance" slider from Close to Far (game window only). A 3D stage has the same row and shows its model behind the canvas, a badge on top; the camera, the tick, the zoom and the layers' Hide and Show alone act on the model and on the 2D layers together (decision 003).

## Interactions
| Element | Action | Result |
|---|---|---|
| Stage (2D or 3D, game window) | Drag | The camera moves against the drag, inside the camera bounds at the current zoom, sideways and up and down |
| Stage (focused) | Arrow keys | The camera moves 8 stage units, inside the bounds |
| Play / Pause | Click | Plays the stage's animations and controllers; never moves the camera |
| Step | Click | Shows the next tick (a 3D stage's model animations step once, 1/60 s); off while playing |
| Fighters' distance | Slide | The camera zooms as the game's does with the two fighters that far apart, Close (zoomin) to Far (zoomout); the camera stays inside the bounds of that zoom. Reset puts the round start back. Shown only in the game window of a stage that zooms |
| Timeline | Drag, or arrows, Page Up and Down, Home, End | Goes to that tick, forward or back: the layers (and a 3D stage's model) as they are at it; playing goes on from there. Arrows a tick, Page Up and Down a second, Home the first tick, End the last (decision 004) |
| Controller groups | Open | One lane a group, a mark at each tick a controller acts; the list opens over the lower part of the stage, scrolls and has the focus |
| Speed | Select | ¼×, ½×, 1× or 2× the clock of Play (decision 005) |
| Keys | P, `.`, `,`, R, `=`, `-` | Play or pause, step, back a tick, reset, zoom in, zoom out, from anywhere on the page but a text field or a list; rebound in the Shortcuts dialog |
| Reset | Click | Tick 0, the camera back at its start and the zoom of the round start |
| View | Select | Game window (the match's framing) or Overview (everything the camera can reach); nothing moves in the Overview, for either kind of stage: no drag, no key, no distance slider |

## States
| State | What the user sees |
|---|---|
| Sprites being decoded | A line with a spinner in the Layers section; the stage appears when done |
| No BG elements, no model | "No BG elements configured." |
| 3D model missing | The 3D layer's own error panel; the Files section names the file |

## Accessibility
The stage is a focus stop (`role="group"`, labelled with how to move it), a 3D stage too (the focus ring is inside the picture). The timeline is a labelled slider whose value is the tick; its folded group list is a `<details>` whose lane list is a focus stop, each lane named by its ticks. Every control is a kit control with a visible focus.
