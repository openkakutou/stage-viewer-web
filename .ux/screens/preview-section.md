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
Section header, then the stage in the largest box of the stage's own shape that fits the room left (`container-type: size`, `--stack-ratio` set by the script), then one row of controls: Play or Pause, Step, Reset, and a labelled `wuik-select` "View" (Game window by default, Overview). A 3D stage shows its model behind the canvas and a badge saying the 2D layers stay screen-fixed; it has the same row: Play or Pause, Step, Reset and View. Only the model moves with the camera and the tick; the 2D layers stay screen-fixed.

## Interactions
| Element | Action | Result |
|---|---|---|
| Stage (2D or 3D, game window) | Drag | The camera moves against the drag, inside the camera bounds, sideways and up and down |
| Stage (focused) | Arrow keys | The camera moves 8 stage units, inside the bounds |
| Play / Pause | Click | Plays the stage's animations and controllers; never moves the camera |
| Step | Click | Shows the next tick (a 3D stage's model animations step once, 1/60 s); off while playing |
| Reset | Click | Tick 0 and the camera back at its start |
| View | Select | Game window (the match's framing) or Overview (everything the camera can reach); the camera stays inside the bounds in the game window only (a 3D stage's overview can still be dragged sideways, as before) |

## States
| State | What the user sees |
|---|---|
| Sprites being decoded | A line with a spinner in the Layers section; the stage appears when done |
| No BG elements, no model | "No BG elements configured." |
| 3D model missing | The 3D layer's own error panel; the Files section names the file |

## Accessibility
The stage is a focus stop (`role="group"`, labelled with how to move it), a 3D stage too (the focus ring is inside the picture). Every control is a kit control with a visible focus.
