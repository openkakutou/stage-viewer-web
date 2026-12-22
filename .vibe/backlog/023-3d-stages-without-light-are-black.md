---
status: todo
depends_on: []
---
# 3D stages without a light are black

## Description
The preview shows Crimson Chapel and ggxrd-neonewyork as black shapes (scoping of game#135, 2026-12-22): it lights a model that has no light. Ikemen GO draws a model unlit when the stage has neither light nor environment (src/model.go:2338 @ 54d4148a), which is the case of the 32 3D stages of the `ikemen-quick-versus` collection; by its code the viewer should fail on 28 of them. It also plays no animation and does not place the model as the game's camera does. The formulas are in game/.vibe/backlog/135.
🔒 MUST: MUGEN 1.0/1.1 and Ikemen GO, verified against Ikemen GO (roadmap decision 038).

## Acceptance Criteria
- [ ] A model without light nor environment is drawn unlit, with Ikemen GO's colours
- [ ] The preview opens on what the game's camera shows, and plays the animations
