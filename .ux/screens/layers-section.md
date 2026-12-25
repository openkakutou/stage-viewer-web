---
slug: layers-section
title: Layers section
status: implemented
source: [src/viewer/layer-list.ts, src/viewer/layer-facts.ts, src/viewer/layer-reach.ts, src/viewer/layer-picking.ts, src/viewer/chosen-layer.ts, src/viewer/layer-visibility.ts]
---

# Layers section

## Purpose
Inspect the background layers, back to front, one at a time.

## Layout
The Preview's own stage beside the list (above it on a narrow screen), with everything under it: the line of the chosen layer, the timeline, Play, Step, Reset, the speed, the view, the distance, the marks. A narrow screen keeps the timeline, Play, Step, Reset and the speed. The list: one line per BG element: a `wuik-list-row` (name, type, layer number, position, its `id` when it has one, and a status when its sprite or animation cannot be resolved) and two ghost `wuik-button`s, "Hide" / "Show" and "Show alone" (`aria-pressed`). The list is at most 60rem wide so an action stays near its row.

## Interactions
| Element | Action | Result |
|---|---|---|
| Row | Click | The layer is selected: its box is outlined on the stage (when it is drawn), and under the row a panel says how it moves: with the camera (`delta`), by itself (`velocity`), to and fro (`sin.x`, `sin.y`), the frame times of its animation (with "See the frames of the animation"), its `id`, for a wide layer whether its picture covers the screen at both ends of the camera zoomed out, and the controllers that act on it (group, type, tick, values), each with "See the source" |
| Stage | Click | Chooses the layer seen there and scrolls the list to its row; again at the same place, the layer behind, then the front one again. Nothing there: no layer is chosen |
| See the source (a layer, a controller) | Click | A dialog with its lines of the `.def`, under the file's own line numbers |
| Hide / Show | Click | The layer leaves or comes back in the preview at once |
| Show alone | Click | Only this layer is drawn; click again to go back to what was hidden before |

A hidden layer's row is dimmed. For a 3D stage the actions act on the 2D layers only.
