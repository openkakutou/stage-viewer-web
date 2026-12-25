---
status: planned
---
# What an author still stops on

## Description
The two journeys of item 032 were done again on two stages opened for the first time: "my floor is not where the fighters stand" on UrbanZenJapan (two `.def` in the folder, 640 by 480), "a layer does not move as I want" on EXShadowPokemonGym (92 layers, 100 controllers). Both reach their end, the lines of the `.def` to change. What still stops on the way, the worst first.

## Acceptance Criteria
- [ ] From the picture to the layer: nothing on the stage says which layer a thing seen is. On EXShadowPokemonGym it is one of 73 layers named "Black", told apart by their `id` alone. Clicking the stage in the Layers section would choose the layer under the pointer
- [ ] In the Layers section nothing plays the stage: a velocity, a sine or a controller is read beside a still picture (the key P works there, and nothing says so)
- [ ] From the ground line on the Preview to its line of the `.def`: the value is written on the stage, the source is two clicks away, in Details
- [ ] The controllers are listed layer by layer; no screen lists those of the stage, nor says that a controller acts on no layer
- [ ] ../stage: the first line of each section and key (the viewer reads the raw text meanwhile)
- [ ] A 3D stage still holds the page for longer than 200 ms on a slow machine: three.js reading a 20 MB model, then each of its textures sent to the graphics card, 0.16 s of CPU time for the longest task, 0.9 s on a CPU slowed 4 times (a headless browser, with no graphics card)
- [ ] The 276 PCX sprites of a version 1 sheet are decoded by the module, one after the other: half of the time is in `sff`'s `DecodePCX`
- [ ] A PNG whose compressed data is short, its checksums right, may be drawn in part by a browser where the module refuses it (no real sheet has one)
