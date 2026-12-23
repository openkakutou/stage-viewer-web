---
id: 001
date: 2026-12-23
status: accepted
---

# Structure of the viewer: launch screen, then a toolbar and four sections

**Context.** The first version put everything in one scrolling page: a native folder input ("Choose Files", untranslated), a status line, "Choose a different folder", a tall characteristics panel (name, author, eight numbers), then a list of layers beside the preview. Checked on six real stages (Training, EXShadowPokemonGym, Otherworldly Forest, MvC2 Airship, cvs2london, and a copy of Training without its sprite sheet), in dark and light, English and French, at 1440, 1024 and 390 wide, the problems were, worst first:
1. The stage opened as "Overview" (everything the camera can reach), not as a match shows it: Otherworldly Forest showed a strip of sky with a thin line of trees, where the game shows large trees and lanterns. The game's own framing was one click away, unlabelled as such.
2. The stage, the point of the app, started 650 pixels down the page, under a picker, two status lines and the characteristics.
3. The toolbar said "v0.1.0" while the app is 0.14.0: `src/version.ts` was a hand-kept copy.
4. Native controls: file input, radio buttons for the view, a bare button per layer.
5. Nothing said what the app does or how to start.
6. No way to move the camera, to see which layer is which, or to hide one.

**Options considered.**
- **A: launch screen, then toolbar + vertical section list (Preview, Layers, Details, Files), as `character-viewer-web` v0.20.0 and `lifebar-viewer-web` (chosen).** The preview gets a section to itself and all the remaining height.
- **B: one screen, the preview with a side column holding the layers.** 40 to 60 layers (EXShadowPokemonGym, Otherworldly Forest) compete with the stage for room, and the details and files have no home.
- **C: the preview full width with a floating layer panel.** Covers the part of the stage being checked.

**Decision.** Option A. The preview section holds the stage and one row of controls; the layer list is its own section, built by the same preview (it needs the decoded sprites and the playback tick) into a container the shell gives it. The stage's box is the largest one of its shape that fits the room (container query units), so it is the largest thing on screen at 1440, 1024 and 390 wide. A 2D stage opens in the game window, as a match frames it; Overview stays as the second choice of a labelled `wuik-select`.

Smaller decisions:
- The version is read from `package.json`, as `web-ui-kit` does, and a test pins it.
- The folder input is the kit's `wuik-file-drop-zone directory`; the app's own folder walking (picker and drag-and-drop) is removed, the kit does both.
- The two "no files" messages (picker and drop) became one, since the zone no longer tells which it was.

**Rejected.**
- A theme switch: not asked for; the app stays on the kit's default.
- A preview height fixed in pixels or a stage aspect ratio left to the browser: on a 900 pixel screen the stage ended 400 pixels high.

**Consequences.**
- The preview's controls (play, reset, view) are still the first version's; step B adds camera, step and layer actions.
