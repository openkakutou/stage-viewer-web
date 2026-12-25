---
date: 2026-12-25
status: accepted
---
# The cvs2 stages without their texture transform
**Context:** the four Capcom vs SNK 2 stage files (`cvs2aomori.glb`, `cvs2london.glb`, `cvs2london2.glb`, one more) carry on every material one `KHR_texture_transform`: a rotation of 90 degrees, a scale of (1, -1), no offset. Ikemen GO applies it since 2025-01-12 (931a6f47), so the whole image falls out of 0..1 and the clamped samplers smear its border over the stage. The Product Owner decided on 2026-12-25 that these stages keep the look they had before, that of the Ikemen GO of August 2024 on which the Product Owner plays them. The evidence and the choice among four readings of the transform are in the game's decision 204 (`game/.vibe/decisions/204-the-cvs2-stages-without-their-texture-transform.md`), which this record only follows.

**Decision:** `stageTextureMatrix` (`src/viewer/model-material.ts`, called `ikemenTextureMatrix` before) returns the identity for a transform that is a rotation of pi/2, a scale of (1, -1) and an offset of 0, each within 1e-4, the same test as the game's `onlySwapsAxes`. Every other transform keeps Ikemen GO's arithmetic. The rule reads the numbers, never the stage's name. The unit tests have the cases of the game's test.

**Amends** decision 012 for these stages only: elsewhere the preview is still drawn as the game draws it.

**Consequences:** the `cvs2london-model` baseline was made again and looked at beside the picture of the stage in the collection: "OLIVE", "SINCE 1914" and the flags read, not mirrored. The 2D baselines and every other baseline are unchanged.

**When to reopen:** the game reopens decision 204.
