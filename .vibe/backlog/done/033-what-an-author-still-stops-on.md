---
status: done
---
# What an author still stops on

## Description
The two journeys of item 032 were done again on two stages opened for the first time: "my floor is not where the fighters stand" on UrbanZenJapan (two `.def` in the folder, 640 by 480), "a layer does not move as I want" on EXShadowPokemonGym (92 layers, 100 controllers). Both reach their end, the lines of the `.def` to change. What still stops on the way, the worst first.

## Acceptance Criteria
- [x] From the picture to the layer: nothing on the stage says which layer a thing seen is. On EXShadowPokemonGym it is one of 73 layers named "Black", told apart by their `id` alone. Clicking the stage in the Layers section would choose the layer under the pointer
- [x] In the Layers section nothing plays the stage: a velocity, a sine or a controller is read beside a still picture (the key P works there, and nothing says so)
- [x] From the ground line on the Preview to its line of the `.def`: the value is written on the stage, the source is two clicks away, in Details
- [x] The controllers are listed layer by layer; no screen lists those of the stage, nor says that a controller acts on no layer

## Notes
What is left is not for this repository alone, or has no case:
- `../stage` has to give the lines, and its `DecodePCX` (in `sff`) to be faster; the viewer reads the raw text meanwhile. A second instance of the module to decode two sprites at once was turned down (decision `013`).
- The 3D stage: the time left is three.js sending the model's textures, in a browser with no graphics card. Not measured on a real one, so nothing was changed.
- The short PNG: no real sheet has one, so nothing to do.

The marks of the Preview against the running game: `docs/testing.md`, "The marks of a match against the running game". Two things differed and were corrected: where the camera rests at the start of a round, and `startx`.

### The journeys, on three stages opened for the first time
"Which layer makes this moving thing, and how do I slow it down?" (XX'CLEARING'XX, 28 layers; YankeeTourneyUSA) and "why does the floor stop before the edge of the screen when I zoom out?" (YankeeTourneyUSA, whose floor does not stop; XX'BAYSIDE'XX, whose lit floor does).
- [x] The worst: what flashes has no velocity, sine or controller, and its row said only that. The frame times of its animation are there, with their lines
- [x] Nothing said that a floor's picture is too short, nor by how much
- [x] The row of a layer chosen in the Preview was out of sight when the Layers section opened
- [x] The first click met a full-screen haze ("Hue"), not the thing seen through it

## Result (2026-12-25)
v0.21.0. The marks and the camera compared with the running Ikemen GO on eight stages: the fighters' places and the ground are equal (three stages were wrong by 4 to 24 px in height). What is left is item 034.
