---
id: 002
date: 2026-12-23
status: accepted
---

# The camera, the playback buttons and the layer actions

**Context.** The preview let the kit's `wuik-viewport` zoom and pan the picture freely, and "Play" moved the camera by itself, 2 view pixels a tick, whatever the stage said. Neither is what a match does: the game's camera stays inside the stage's `boundleft`/`boundright`/`boundhigh`/`boundlow`, and no camera moves without fighters. There was no way to look at a layer on its own.

**Decision.**
- **The stage is a canvas in a focusable box, not a `wuik-viewport`.** A pan-and-zoom viewport and a camera moved by dragging both claim the drag; the free zoom is exactly what the product owner did not want ("inside the stage's own bounds, not the free zoom of the overview"). So `viewport-fit.ts`, which the recipe copies from `character-viewer-web`, is not used here. Overview keeps showing everything the camera can reach, as a fixed picture.
- **The camera is a position in stage units from the camera's start**, held to the bounds (`camera-state.ts`, pure). A drag moves it against the pointer, scaled from screen pixels to stage units (y also by the zoom, as the module's own overview camera scales it); an arrow key moves it by 8 stage units when the stage has the focus; Reset puts it back with the tick at 0. Only a 2D stage in the game window has a camera to move: the overview shows everything, and a 3D stage's model has a camera of its own (no control is shown for it).
- **Play no longer moves the camera.** The playback state holds only the tick. "Step" moves to the next whole tick and is off while playing.
- **A layer has two actions in the Layers list: Hide / Show, and Show alone** (`layer-visibility.ts`, pure). Show alone wins over Hide; pressing it again goes back to what was hidden. A selected layer is outlined when it is drawn.
- **The game window opens at the zoom a match settles at**, not at `startzoom` (refined by decision 003, which drops the `MinScale` hold too): Ikemen GO holds the scale between `MinScale` and `zoomin` from the first update (camera.go:288-296, 187-194). Training (startzoom 1, zoomin 0.8) plays at 0.8, and a preview at 1 showed a third less of the stage than the game. Checked by putting the preview at the same tick as a game frame with the fighters at rest (docs/command-line.md `-frames`/`-capture`, no AI) on Training, EXShadowPokemonGym, Otherworldly Forest and MvC2 Airship.
- **The canvas is no longer drawn with `image-rendering: pixelated`.** The game filters its picture when it scales it; pixelated jaggies on every floor were not "as the game shows it".

**Rejected.**
- Keeping the viewport and moving the camera with a modifier key: two ways to move one picture, and the zoom still free.
- A "Reset camera" beside "Reset": one button that puts everything back is what Reset already means for playback.
- Following the fighters (the game's camera zooms out when they go apart): needs a fighter model; the preview takes them near the middle.

**Consequences.**
- `shortcut` in `settledZoom` (since replaced by `match-zoom.ts`, decision 003): an `autozoom` stage's height term of `MinScale` is left out, and fighters far apart are not modelled.
