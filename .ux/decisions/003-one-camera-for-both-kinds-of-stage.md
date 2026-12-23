---
id: 003
date: 2026-12-24
status: accepted
---

# One camera for 2D and 3D stages, the fighters' distance, and a fixed overview

**Context.** After decision 002 a 2D stage had a camera moved inside its bounds, and a 3D stage had its own, a sideways drag of the model alone: the 2D layers of a 3D stage stayed fixed on the screen, its layers could not be hidden, the overview of a 3D stage could be dragged without a limit while the overview of a 2D stage could not be moved, and the zoom of a match (the camera zooms out as the two fighters go apart) was a single value.

**Decision.**
- **One camera for both kinds** (`camera-controller.ts`): the position, the view and the fighters' distance live there, and a change draws both the model (`setCamera`) and the 2D layers (the module's `drawStage`) for the same `BGCamera`. Ikemen GO places them the same way: `stage.go:2212-2220` draws the model and then every BG layer with the same `pos` and `scl`. The 2D layers of a 3D stage are placed in the game's 320 by 240 view like those of a 2D stage; they used to sit in the localcoord window.
- **The model is a row of the Layers list**, first (the game draws it behind the 2D layers of its layer), with Hide and Show alone like any layer. Showing a 2D layer alone hides the model; showing the model alone hides every 2D layer. A hidden model is not drawn, its animation goes on.
- **The overview does not move, for either kind.** It is a fixed picture of everything the camera can reach: no drag, no arrow key, no distance slider. The kit's `wuik-viewport` is not used in this app (decision 002), so there is no pan or zoom of the picture either. A 3D stage's overview used to be draggable sideways without a limit; that went because it showed what the camera can never show and could not be reset by anything but Reset.
- **The fighters' distance is a control of the game window**, a slider from "Close" to "Far" shown only for a stage that zooms (`zoomin` or `zoomout` not 1, or `autozoom`). The camera of a match holds both fighters and `tension` on each side in the view, so the zoom is the view's width over (distance + 2 tension), held between `zoomout` and `zoomin`; an `autozoom` stage's `zoomout` is its `MinScale` with the height term (camera.go:172-196). The camera's bounds follow the zoom as in the game (sideways: camera.go:188-196 and 314-318; the top with `boundhighzoomdelta`: 711-718). All of it in `match-zoom.ts`, pure, tested on numbers worked out by hand and cited by line.
- **It opens at the round start**, as before: the zoom of the first update (`startzoom` held between `MinScale` and `zoomin`), the slider at the distance of the two fighters 70 pixels either side of the middle. Moving the slider replaces that zoom with the steady-state one; Reset puts the round start back.

**Rejected.**
- Moving the 3D overview with the drag "as it was": a camera that no match reaches, and a different rule for the two kinds.
- A zoom factor slider: it would let the picture show a zoom the game's camera cannot have; the distance gives exactly the zooms of a match, and its far end is the stage's `zoomout`.
- Playing the camera's own motion (zoom speed, `zoomindelay`, vertical follow): steady states only, noted as a shortcut in `match-zoom.ts`.

**Consequences.**
- `shortcut` in `match-zoom.ts`: the steady state only. The round start's distance (140) is the default `kfm` match's, not read from the stage.
- The camera's sideways range now depends on the zoom, so a 2D stage that zooms can reach 160 units (view pixels) beyond its `boundleft`/`boundright` at its highest zoom when it does not autozoom, as the game's `XBound` allows.
