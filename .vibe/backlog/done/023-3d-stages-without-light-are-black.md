---
status: done
depends_on: []
---
# 3D stages without a light are black

## Description
The preview shows Crimson Chapel and ggxrd-neonewyork as black shapes (scoping of game#135, 2026-12-22): it lights a model that has no light. Ikemen GO draws a model unlit when the stage has neither light nor environment (src/model.go:2338 @ 54d4148a), which is the case of the 32 3D stages of the `ikemen-quick-versus` collection; by its code the viewer should fail on 28 of them. It also plays no animation and does not place the model as the game's camera does. The formulas are in game/.vibe/backlog/135.
🔒 MUST: MUGEN 1.0/1.1 and Ikemen GO, verified against Ikemen GO (roadmap decision 038).

## Acceptance Criteria
- [x] A model without light nor environment is drawn unlit, with Ikemen GO's colours
- [x] The preview opens on what the game's camera shows, and plays the animations

## Result
A model with neither light nor environment is drawn unlit with Ikemen GO's shader and drawing order, through the game's camera, and its node animations play (decision 012). The 32 stages load and draw in 0.2 to 1.6 s. Within 8/255 of Ikemen GO's stills: Permafrost 89 %, Abyss Temple 82 %, ggxrd 82 %, London 75 %, Crimson Chapel 90 % (its zoom held at the reference's 0.8), and cvs2aomori 55 % (85 % within 16), not looked into. The preview opens at `startzoom`, where the game's zoom also depends on the fighters' distance.
