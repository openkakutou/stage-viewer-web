---
id: 004
date: 2026-12-24
status: accepted
---

# A timeline under the stage

**Context.** Play, Pause, Step and Reset showed the stage tick by tick or live, but an author who wants the state at tick 3600 of a stage with 50 controller groups had to play a minute, and no one could go back except to tick 0. Backlog item 020 asked for a scrub to any tick.

**Decision.**
- **A slider, a readout and, folded, the controller groups**, between the stage and the row of buttons (`timeline-view.ts`; the values and keys in `timeline.ts`, pure).
- **Its range is the stage's loop**: the longest of the animations (the frames from `loopstart` on, none if a frame holds for ever), the controller groups' `looptime` and, for a 3D stage, the longest model animation that loops for ever. With nothing that loops it is a minute (3600 ticks) and the readout says "No loop". The model's loop is known once the model has loaded, so the range follows it.
- **The tick is the playback's own**: a jump sets it (2D: the playback state, one call of the module for the layers; 3D: the model's animation clocks stepped to the tick, the nodes moved once) and Play goes on from there. Past the range (a stage that plays on) the slider shows where in the loop the tick is, and the readout the real tick.
- **Keys on the slider**: the arrows a tick (the slider's own), Page Up and Page Down a second (60 ticks), Home the first tick, End the last. The pointer is the slider's drag. A burst of jumps is answered by one draw for the last (the camera's drag too): each draw is a call to the module.
- **Controller groups as lanes, folded.** One lane a group (its name, then a track with a mark at each tick one of its controllers acts), inside a native `<details>` closed by default, whose list scrolls (9 rem) and is a focus stop. Chosen over one mark per controller on a single line (100 controllers in EXShadowPokemonGym overlap, and the group they belong to is lost) and over marks that are buttons (100 more tab stops; the jump is the slider's). A lane's accessible name lists its ticks. Readable with 50 groups: the list shows six and scrolls.
- **The distance slider** says "Close" and "Far" at its ends and the distance in view pixels between, through the kit 0.26.0's `formatValue` (it was a number from 0 to 100 beside two captions); the timeline's slider hides the kit's readout, the line under it says more.

**Cost of a jump** (Chromium with software GL on a machine at a load of 20 to 30; the longest gap between two frames after the jump, and the script that ran in the jump):
- EXShadowPokemonGym (2D, 100 controllers, 50 groups): tick 3600 and back to 0, ten times: script 0.4 to 0.9 ms, the gap one frame (17 ms) after the first jump (67 ms, the first draw).
- cvs2london (3D, a model of about 2000 nodes): ten jumps between 0 and 3600: script 0.5 to 11.8 ms (the model's 3600 steps), one frame after the first (67 ms). One jump in the first series had a 267 ms gap with 2.6 ms of script: the software rasteriser drawing the model at a load of 30, as any frame of this stage does.
- So no state is kept and no work is cut in pieces: the module computes the tick in one call, and the model's clocks are stepped from 0 in a few milliseconds.

**Checked against the real program.** EXShadowPokemonGym (100 controllers) played in Ikemen GO, the fighters idle (same method as decision 003): the game's picture at ticks 600, 1200 and 1800 against the viewer's, reached by one jump of the timeline each with no playing: shift 0.25 / 0.09, 0.24 / 0.10 and 0.24 / 0.10 pixels (960 by 720 view). The light pillar the controllers brighten and dim (bright at 600, dim at 1800) is the same in both.

**Rejected.**
- Keeping the state of the last tick and stepping from it: the module takes a tick, and the model's steps from 0 are cheaper than the bookkeeping.
- A speed control in this run (item 020 lists it): not asked, and Step plus the timeline cover inspecting a tick.
- The kit's shortcut manager for global keys: the timeline's keys act on the slider only, so as not to take Page Up and Page Down from the page's own scroll.
