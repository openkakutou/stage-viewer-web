---
status: todo
---
# The stage library 0.41, and what item 033 left

## Description
stage v0.41.0 reads a stage as Ikemen GO does (`positionlink`, `maskwindow`, `bgclearcolor`, `debugbg`, versions, byte order mark) and gives `sectionSources`, the lines of each section, which `def-source.ts` finds by reading the `.def` again. It refuses no text any more: `src/wasm/bridge.test.ts` and `src/input/stage-file-input.test.ts` expect an error for `[BGDef`. The rest is what item 033 left open.

## Acceptance Criteria
- [ ] stage v0.41.0 is taken; the preview shows linked layers, mask windows and the clear colour; `def-source.ts` reads nothing a second time
- [ ] ../stage: the first line of each section and key (the viewer reads the raw text meanwhile)
- [ ] A 3D stage still holds the page for longer than 200 ms on a slow machine: three.js reading a 20 MB model, then each of its textures sent to the graphics card, 0.16 s of CPU time for the longest task, 0.9 s on a CPU slowed 4 times (a headless browser, with no graphics card)
- [ ] The 276 PCX sprites of a version 1 sheet are decoded by the module, one after the other: half of the time is in `sff`'s `DecodePCX`
- [ ] A PNG whose compressed data is short, its checksums right, may be drawn in part by a browser where the module refuses it (no real sheet has one)
- [ ] A bird is two layers ("BirdBack" and "Bird"), its velocity written in each: the second click shows the other, nothing says they go together
- [ ] The slider of the fighters' distance and the camera are moved by hand to see a floor's end; no button goes there
- [ ] The outline is the box of the first copy of a layer, seldom what is seen of it
- [ ] Layers that go together (a bird in two layers) are said to; a button goes to where a floor ends
