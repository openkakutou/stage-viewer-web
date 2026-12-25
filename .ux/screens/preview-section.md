---
slug: preview-section
title: Preview section
status: implemented
source: [src/viewer/background-preview.ts, src/viewer/stage-loading.ts, src/viewer/unreadable-notice.ts, src/viewer/match-marks.ts, src/viewer/match-marks-view.ts, src/viewer/chosen-layer.ts, src/viewer/ground-origin.ts]
---

# Preview section

## Purpose
See the stage as a match shows it; the largest thing on screen.

## Layout
Section header (the heading and a "?" help hint holding the sentence, on one line), then the stage in the largest box of the stage's own shape that fits the room left (`container-type: size`, `--stack-ratio` set by the script), then on one row (two on a narrow screen) the line of the chosen layer, whose height never changes, and the timeline (a slider over the stage's ticks, the tick and the loop's length, and the toggle of the controller groups, whose lanes open over the lower part of the stage), then one row of controls: Play or Pause, Step, Reset, a labelled `wuik-select` "Speed" (¼×, ½×, 1×, 2×), a labelled `wuik-select` "View" (Game window by default, Overview) and, for a stage that zooms, a "Fighters' distance" slider from Close to Far (game window only), then the switch "Ground, fighters and bounds", off by default. A 3D stage has the same row and shows its model behind the canvas, a badge on top; the camera, the tick, the zoom and the layers' Hide and Show alone act on the model and on the 2D layers together (decision 003).

## Interactions
| Element | Action | Result |
|---|---|---|
| Stage (2D or 3D, game window) | Drag | The camera moves against the drag, inside the camera bounds at the current zoom, sideways and up and down |
| Stage (either view) | Click (under 4 pixels of move) | Chooses the layer seen there: outlined, and named in the line under the stage with its place among the layers there; again, the one behind. "Show in Layers" opens the Layers section on its row |
| Stage (focused) | Arrow keys | The camera moves 8 stage units, inside the bounds |
| Play / Pause | Click | Plays the stage's animations and controllers; never moves the camera |
| Step | Click | Shows the next tick (a 3D stage's model animations step once, 1/60 s); off while playing |
| Fighters' distance | Slide | The camera zooms as the game's does with the two fighters that far apart, Close (zoomin) to Far (zoomout); the camera stays inside the bounds of that zoom. Reset puts the round start back. Shown only in the game window of a stage that zooms |
| Timeline | Drag, or arrows, Page Up and Down, Home, End | Goes to that tick, forward or back: the layers (and a 3D stage's model) as they are at it; playing goes on from there. Arrows a tick, Page Up and Down a second, Home the first tick, End the last (decision 004) |
| Controller groups | Open | One lane a group, a mark at each tick a controller acts; the list opens over the lower part of the stage, scrolls and has the focus |
| Ground, fighters and bounds | Switch | Draws over the stage the ground line with its `zoffset`, a stand-in where each fighter is (their start places, or the distance slider's), the fighters' bounds (an arrow and the value at the edge they are past) and, dashed, all the camera can show. They follow the camera, in both views, for a 2D and a 3D stage |
| See the source of: Ground, Fighters, Camera | Click (while the marks are shown) | The lines of the `.def` they are read from. The ground's are `zoffset`, `zoffsetlink` or the model's `offset`, as its name on the stage says |
| Speed | Select | ¼×, ½×, 1× or 2× the clock of Play (decision 005) |
| Keys | P, `.`, `,`, R, `=`, `-` | Play or pause, step, back a tick, reset, zoom in, zoom out, from anywhere on the page but a text field or a list; rebound in the Shortcuts dialog |
| Reset | Click | Tick 0, the camera back at its start and the zoom of the round start |
| View | Select | Game window (the match's framing) or Overview (everything the camera can reach); nothing moves in the Overview, for either kind of stage: no drag, no key, no distance slider |

## States
| State | What the user sees |
|---|---|
| Pictures still to come | At once: the stage's name, the controls, the layers, and in the middle of the stage a card, "Reading the sprite sheet…", then "Loading the pictures…", "5 of 13 pictures" and a bar. The layers appear behind it as they come. Once the picture is whole the card becomes a strip along the bottom edge, for the pictures of later frames, and goes with the last |
| A picture cannot be read | A line under the stage names it with the reason ("0,12 (…)"), its layer's row says so, and its place on the stage is a dashed box |
| The sprite sheet cannot be read | A line under the stage says why |
| No BG elements, no model | "No BG elements configured." |
| 3D model missing | The 3D layer's own error panel; the Files section names the file |

## Accessibility
The waiting card is a `role="status"`: its sentence is read out, the count is the bar's value and is not announced at every picture. The unreadable pictures are an alert. The marks are one image with a sentence for a name. The line of the chosen layer is a `role="status"`; the keyboard chooses a layer in the Layers list.

The stage is a focus stop (`role="group"`, labelled with how to move it), a 3D stage too (the focus ring is inside the picture). The timeline is a labelled slider whose value is the tick; its folded group list is a `<details>` whose lane list is a focus stop, each lane named by its ticks. Every control is a kit control with a visible focus.
