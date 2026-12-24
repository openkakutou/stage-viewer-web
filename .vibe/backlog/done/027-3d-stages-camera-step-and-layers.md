---
status: done
---
# 3D stages get the camera, the step and the layers too

## Description
Left by item 018: on a 3D stage the camera cannot be moved, there is no Step button, and hiding a layer acts on the 2D layers only, not on the model. The zoom out of a match when the fighters go apart, and `autozoom`'s height term, are not modelled. cvs2london was not compared with the game. The layer rows and the Details section were not walked with the keyboard.
🔒 MUST: MUGEN 1.0/1.1 and Ikemen GO, verified against Ikemen GO (roadmap decision 038).

## Done so far
Stage library v0.34.0; camera of a 3D stage (drag, arrows, bounds), one camera for the model and the 2D layers; Step on a 3D stage's animations; the model as a row of the Layers list (hide, show alone); the zoom of a match by the fighters' distance for both kinds, with `autozoom`'s height term and the zoom-dependent bounds (camera.go, cited by line, tested on hand-worked numbers); the overview fixed for both kinds (`.ux/decisions/003`); a Playwright spec of keys, Step, zoom and layers on cvs2london; the layer rows and Details walked with the keyboard.

## Left
Nothing open for this item; the timeline is item 020. Not modelled, by design (`match-zoom.ts`): the camera's motion between steady states (zoom speeds, zoomindelay, vertical follow). Not checked against the game (see `.ux/decisions/003`): `boundhighzoomdelta` and the top of the camera's range, an autozoom stage's sideways range.

## Acceptance Criteria
- [x] The camera of a 3D stage moves inside the stage's bounds (drag, arrow keys, up and down too), and its animation goes tick by tick (Step, with Play, Pause and Reset), checked on `cvs2london` and `cvs2aomori` in a real browser
- [x] cvs2london at tick 200 matches the game's frame: 0.11 px across, 0.11 down (the "FIGHT!" banner and the fighters masked); and the camera, zoom, range and animation of four stages at ten states each within half a pixel (`.ux/decisions/003`, "Checked against the real program")
- [x] Every control is reached and used with the keyboard alone (`tests/visual/model-camera.spec.ts`)

## Result (2026-12-24)
v0.16.0, .ux decisions 002 to 004: layers and Step for 3D stages, the match's zoom by the fighters' distance, one camera for both kinds of stage, compared with Ikemen GO on four stages (under half a pixel; one bug found and fixed: the opening zoom), and the timeline of item 020. Not compared: boundhighzoomdelta, the top of the camera's range, an autozoom stage's sideways range, the camera's motion between steady states.
