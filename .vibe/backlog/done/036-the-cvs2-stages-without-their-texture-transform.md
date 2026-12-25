---
status: done
---
# The cvs2 stages without their texture transform

## Description
The four Capcom vs SNK 2 stages carry a texture transform that Ikemen GO applies since January 2025 and that smears them. The game now draws them without it (its decision 204); the viewer still drew them smeared.

## Acceptance Criteria
- [x] `stageTextureMatrix` returns the identity for a rotation of pi/2, a scale of (1, -1) and an offset of 0 (each within 1e-4), every other transform unchanged, with the game's test cases
- [x] The baselines that show such a model were made again in the pinned container and looked at beside the picture of the stage in the collection: signs readable, not mirrored; no other baseline changed
- [x] A decision record, the changelog and the checks (lint, tsc, vitest, build, the whole visual suite) are done

## Result (2026-12-25)
v0.23.0, the same rule as the game's v0.74.0.
