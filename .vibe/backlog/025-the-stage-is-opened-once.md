---
status: in_progress
depends_on: []
---
# The preview opens the stage once in the module

## Description
The preview sends the whole stage to the module at every tick (item 024): 20 to 50 ms a call on the two heaviest stages, on a loaded machine, where a tick lasts 16.7 ms. stage v0.29.0 opens a stage once (`openStage`, `placeBGElementsOf`, `closeStage`; stage#046), at about 2 ms a call there. Its background controllers are also played tick by tick, so the calls that start from tick 0 cost more the later the tick.

## Acceptance Criteria
- [ ] Playing a stage sends it once, and the module's stage is freed when another one is loaded
- [ ] No call from tick 0 is left in the playing loop; the animation frames follow `animElapsed`
- [ ] The time of a tick is measured on Otherworldly Forest and EXShadowPokemonGym, before and after
