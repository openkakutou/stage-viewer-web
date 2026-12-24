---
status: in_progress
---
# Timeline playback controls (play, pause, scrub)

## Description
Animated and parallax stages can only be seen live. Add play/pause/step and a tick scrubber so an author can inspect any moment of the stage's animation.

## Done
A timeline under the stage (`timeline.ts`, `timeline-view.ts`): a slider over the ticks of the stage's loop (the longest of its animations, controller groups and model; a minute when nothing loops), the tick and its time, the loop's length or "No loop", a jump by pointer or keys (arrows a tick, Page Up and Down a second, Home, End), Play from the tick jumped to, the controller groups folded as lanes with a mark at each tick a controller acts (50 groups scroll in a 9 rem list). Works for 2D stages (one call to the module for any tick) and for 3D ones (the model's animation clocks stepped to the tick). A jump to tick 3600 costs 1 to 16 ms of script and one frame on EXShadowPokemonGym (100 controllers, 50 groups) and cvs2london (measured in Chromium with software GL, `.ux/decisions/004`).

## Left
Speed controls; the kit's shortcut manager (the timeline has its own keys, on the slider only).

## Acceptance Criteria
- [ ] Play/pause, single step and speed controls: Play, Pause, Step and Reset exist; no speed control
- [x] Scrubbing to tick N shows the layer state for that tick (2D and 3D; `tests/visual/bgctrl-playback.spec.ts`, `tests/visual/model-camera.spec.ts`)
- [ ] Keyboard shortcuts via the shared ShortcutManager: the timeline's keys are the slider's own; no global shortcuts
