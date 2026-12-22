---
status: in_progress
depends_on: []
---
# The preview draws a tick from one call

## Description
On EXShadowPokemonGym the preview still spends about 66 ms a tick in `resolveAnimationFrames` and `resolveBGBlends`, and plays at about 12 images a second on a loaded machine (item 025). stage v0.30.0 gives the layers to draw in one call (`setStageSprites`, `drawStage`), at 1 to 2 ms.

## Acceptance Criteria
- [ ] The playing loop makes one module call a tick; the choice of the sprite, the frame and the blend leaves TypeScript
- [ ] The two heaviest stages play at 60 ticks a second on a quiet machine, or what limits them is measured and named
