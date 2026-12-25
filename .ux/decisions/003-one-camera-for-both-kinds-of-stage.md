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
- **It opens at the round start**: the zoom of the two fighters at their round-start places, 70 view pixels either side of the middle, with the slider at that distance. `startzoom` plays no part (decision 002 held it between `MinScale` and `zoomin`; the real game does not, see below). Reset puts the round start back.

**Rejected.**
- Moving the 3D overview with the drag "as it was": a camera that no match reaches, and a different rule for the two kinds.
- A zoom factor slider: it would let the picture show a zoom the game's camera cannot have; the distance gives exactly the zooms of a match, and its far end is the stage's `zoomout`.
- Playing the camera's own motion (zoom speed, `zoomindelay`, vertical follow): steady states only, noted as a shortcut in `match-zoom.ts`.

**Checked against the real program.** Ikemen GO (the reference checkout's build, docker `ikemen-record`) played one scripted match of two Kung Fu Men on each stage: idle through the intro, apart, together, both into the left corner, both into the right corner, a jump. Its dump gives the camera (`Pos`, `Scale`) at every tick and a picture of the game view is taken every 20 ticks. The viewer was then set to that tick's camera (the distance slider for the zoom, a drag for the position, Step for the animation tick) and its picture registered on the game's (fighters and lifebar masked, the 960 by 720 view): the shift in pixels, whole picture, table below. The method is in `docs/testing.md`; the scripts lived in a scratch folder and are not kept in the repo, nor part of `npm test`.

| Stage (kind) | States compared | Largest shift, x / y |
|---|---|---|
| cvs2london (3D) | first picture (tick 20), round start, tick 200, zooming out, far (zoom 0.8), coming back, close, scrolling, left corner, right corner, a jump | 0.12 / 0.21 px |
| cvs2aomori (3D) | the same | 0.10 / 0.39 px |
| Otherworldly Forest (2D, zoomout 0.4) | round start, zooming, far (0.727), scrolling, right side, a jump (the camera moves up 15.8) | 0.15 / 0.48 px |
| Training (2D, zoomout 0.5) | round start, zooming, far (0.5), both corners, a jump | 0.13 / 0.07 px |
| Training with `autozoom`, `boundhigh -100`, `tension 400` (2D, edited copy) | round start, zooming, far (0.9057), the left and right sides, default opening | 0.25 / 0.06 px |
| cvs2london, camera held at its bounds while zooming | zoom 0.8 to 1 on the way to the left corner | 0.18 / 0.16 px |

What the real program showed, against what the viewer derives:
- The far zoom is `320 / (distance + 2 * tension)` held to `zoomout`: cvs2london 0.8 at 370 apart, Otherworldly Forest 0.727 = 320 / 440 (tension 0), Training 0.5.
- The camera's range at zoom 1: cvs2london -202.5 and +202.5 view pixels (= `cameraRange` -810 and 810 stage units), cvs2aomori -197.5 and +197.5 (-790, 790). At a zoom between: cvs2london at zoom 0.836 the camera stopped at -171.006 and at 0.952 at -194.388 view pixels; the bound formula (camera.go:188-196, 314-318) gives -684 and -777.7 stage units, that is -171.0 and -194.4.
- `autozoom`'s height term: the edited Training's lowest zoom is 0.9057 = 240 / 265 (boundH = -25), worked by hand from camera.go:174-187 before the run; the width term and `zoomout` 5/8 alone would give 0.625.
- `startzoom` plays no part: Training with `startzoom 0.55` (zoomin 0.8) is at 0.8 from the first tick, and the autozoom Training with `tension 400` opens at 0.9412 = 320 / (140 + 200), not at its `startzoom` 1. The viewer opened at 1 there and showed edge shifts of 22 px and 4 px vertically; fixed with a test first (`background-camera.test.ts`), 0.3 px after.
- The animation of cvs2london: Step N is the game's tick N. At tick 600 the picture error is 1.78 at +0 steps and 6.55 and 7.85 at -4 and +4 (a bus crossing the view moves about 1 px a tick). Pictures at tick 60, 200 (with the "FIGHT!" banner masked), 480, 600 and 1000 agree to 0.2 px.
- The game's first frame (tick 1) is black (a fade in); tick 20 is the first usable picture.

**Not verified against the real program** (no stage of the collection writes them, and the scripted fighters do not reach them): `boundhighzoomdelta` (the top of the camera's range has been since, see `docs/testing.md`); an `autozoom` stage's sideways range (the edited Training's fighters hit the stage walls first); the camera's motion between steady states.

**Consequences.**
- `shortcut` in `match-zoom.ts`: the steady state only. The round start's distance is the stage's own (`p1startx`, `p2startx`) and the camera opens where the game's settles since backlog item 033.
- The camera's sideways range now depends on the zoom, so a 2D stage that zooms can reach 160 units (view pixels) beyond its `boundleft`/`boundright` at its highest zoom when it does not autozoom, as the game's `XBound` allows.
