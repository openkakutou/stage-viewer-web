---
status: in_progress
---
# 3D stages get the camera, the step and the layers too

## Description
Left by item 018: on a 3D stage the camera cannot be moved, there is no Step button, and hiding a layer acts on the 2D layers only, not on the model. The zoom out of a match when the fighters go apart, and `autozoom`'s height term, are not modelled. cvs2london was not compared with the game. The layer rows and the Details section were not walked with the keyboard.
🔒 MUST: MUGEN 1.0/1.1 and Ikemen GO, verified against Ikemen GO (roadmap decision 038).

## Done so far
Stage library v0.34.0; camera of a 3D stage (drag, arrows, bounds); Step on a 3D stage's animations.

## Left
Hiding and isolating the model with the 2D layers; the zoom out of a match when the fighters go apart and `autozoom`'s height term; the comparison of cvs2london with the game's frame at tick 200; the keyboard walk of the layer rows and Details; item 020's timeline.

## Acceptance Criteria
- [x] The camera of a 3D stage moves inside the stage's bounds (drag, arrow keys, up and down too), and its animation goes tick by tick (Step, with Play, Pause and Reset), checked on `cvs2london` and `cvs2aomori` in a real browser
- [ ] cvs2london at tick 200 matches the game's frame
- [ ] Every control is reached and used with the keyboard alone
