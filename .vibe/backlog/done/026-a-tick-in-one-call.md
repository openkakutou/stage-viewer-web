---
status: done
depends_on: []
---
# The preview draws a tick from one call

## Description
On EXShadowPokemonGym the preview still spends about 66 ms a tick in `resolveAnimationFrames` and `resolveBGBlends`, and plays at about 12 images a second on a loaded machine (item 025). stage v0.30.0 gives the layers to draw in one call (`setStageSprites`, `drawStage`), at 1 to 2 ms.

## Acceptance Criteria
- [x] The playing loop makes one module call a tick; the choice of the sprite, the frame and the blend leaves TypeScript
- [x] The two heaviest stages play at 60 ticks a second on a quiet machine, or what limits them is measured and named

## Result
One module call a tick. EXShadowPokemonGym plays at 59 images a second (10 before) and Otherworldly Forest at 22 (4 before), in headless Chromium without a GPU at a load average near 12. A tiled layer is one pattern fill; the pictures are unchanged. What limits the Forest is its perspective clouds, about 1,900 drawings an image, one per pixel row: coarser rows are faster and show steps in the sky. Not measured on a real screen with a GPU.
