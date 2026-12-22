---
status: done
depends_on: []
---
# The preview opens the stage once in the module

## Description
The preview sends the whole stage to the module at every tick (item 024): 20 to 50 ms a call on the two heaviest stages, on a loaded machine, where a tick lasts 16.7 ms. stage v0.29.0 opens a stage once (`openStage`, `placeBGElementsOf`, `closeStage`; stage#046), at about 2 ms a call there. Its background controllers are also played tick by tick, so the calls that start from tick 0 cost more the later the tick.

## Acceptance Criteria
- [x] Playing a stage sends it once, and the module's stage is freed when another one is loaded
- [x] No call from tick 0 is left in the playing loop; the animation frames follow `animElapsed`
- [x] The time of a tick is measured on Otherworldly Forest and EXShadowPokemonGym, before and after

## Result
The stage is opened once and freed on every path. A placement takes 1.5 ms (Otherworldly Forest, 18 before) and 1.6 ms (EXShadowPokemonGym, 43 before), medians in headless Chromium at a load average of 15 to 17. Two things remain for stage#047: `resolveAnimationFrames` and `resolveBGBlends` still receive the animations at every tick (about 66 ms a tick on EXShadowPokemonGym), and a stage with `anim` or `enabled` controllers still asks for their state from tick 0.
