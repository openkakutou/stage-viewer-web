---
status: done
---
# Play BGCtrl controller effects in the stage preview

## Description
Stages that rely on BGCtrl controllers currently look static or wrong. Once stage resolves controller state per tick, drive layer visibility, offsets and animations from it in the preview.

## Acceptance Criteria
- [x] A stage with BGCtrl controllers animates as in the reference engine
- [x] Playback can be paused and reset
- [x] Stages without controllers behave exactly as today

## Notes
Cross-repo: waits for stage#016 (Resolve controller-driven layer state) and a published stage WASM version.

## Done
2026-12-10: stage WASM pinned to v0.19.0; controller state resolved per tick in 60-tick windows and applied (visible/enabled, offsets incl. sinx/siny, anim switch with restart, enabled freezing the animation); Reset control; stages without controllers unchanged; real-browser check in tests/visual/bgctrl-playback.spec.ts.
