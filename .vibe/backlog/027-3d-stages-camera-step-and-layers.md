---
status: todo
---
# 3D stages get the camera, the step and the layers too

## Description
Left by item 018: on a 3D stage the camera cannot be moved, there is no Step button, and hiding a layer acts on the 2D layers only, not on the model. The zoom out of a match when the fighters go apart, and `autozoom`'s height term, are not modelled. cvs2london was not compared with the game. The layer rows and the Details section were not walked with the keyboard.
🔒 MUST: MUGEN 1.0/1.1 and Ikemen GO, verified against Ikemen GO (roadmap decision 038).

## Acceptance Criteria
- [ ] The camera of a 3D stage moves inside the stage's bounds, and its animation goes tick by tick
- [ ] cvs2london at tick 200 matches the game's frame
- [ ] Every control is reached and used with the keyboard alone
