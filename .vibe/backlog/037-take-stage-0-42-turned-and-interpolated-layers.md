---
status: todo
depends_on: []
---
# Take stage 0.42: layers that turn, grow and fade

## Description
Stage v0.42.0 draws a stage as Ikemen GO v1.0.0 does: its state at a tick is what is drawn at it, `Interpolate Blend`, `Scale`, `Angle` and `Offset` are applied, and an action's frame has a scale and an angle of its own. The page draws the placements itself: it must turn each copy by `placement.angle` about `pivotX`, `pivotY` when the angle is not 0, or a turning layer stays straight. A layer with a velocity shows one tick further than before, so the pixel snapshots may move.

🔒 MUST: MUGEN 1.0/1.1 and Ikemen GO, verified against Ikemen GO v1.0.0 (roadmap decisions 038 and 056).

## Acceptance Criteria
- [ ] The page uses stage v0.42.0
- [ ] Dark Sakura Hive fades and its circle turns, as in the game (looked at in a browser)
