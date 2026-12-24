---
status: done
---
# The keyboard, the small screen and web-ui-kit 0.28

## Description
The Layers list took 35 presses of Tab for eleven layers and its buttons all had the same name; at 390 px the toolbar took three rows. Take web-ui-kit 0.28 and stage v0.35.0, and walk every section by keyboard and in the accessibility tree.

## Acceptance Criteria
- [x] The Layers list is walked with the arrows, and its buttons name their layer
- [x] At 390 px the toolbar takes two rows at most
- [x] The accessibility tree of every section is kept as a test

## Result (2026-12-24)
v0.18.0: eleven layers are crossed in 5 presses of Tab instead of 35, and each button names its layer; two rows of toolbar at 390 px; the accessibility tree of the first screen, the toolbar, the four sections and the two dialogs is a test. No real screen reader was used. Left: the Layers section does not show the stage beside the list.
