---
status: in_progress
depends_on: []
---
# Blended layers are drawn blended

## Description
The preview draws every layer opaque. 21 of the 58 stage files of the `ikemen-quick-versus` collection have a blended layer (colour grading, fog, light), and a colour grading drawn opaque covers the whole stage (Otherworldly Forest, Church Beach; seen in the game on 2026-12-22, game#134). stage v0.26.0 gives the blend in effect (`resolveBGBlends`).
🔒 MUST: MUGEN 1.0/1.1 and Ikemen GO, verified against Ikemen GO (roadmap decision 038).

## Acceptance Criteria
- [ ] Each layer is blended with the mode and factors the module gives, an animated layer's frames included, and `mask` is followed
- [ ] Otherworldly Forest and Church Beach look as in Ikemen GO on side-by-side pictures
