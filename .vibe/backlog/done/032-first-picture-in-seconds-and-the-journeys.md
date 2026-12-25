---
status: done
---
# The first picture in seconds, said while it loads, and the author's two needs

## Description
"Church Beach" opened in the built page was still an empty white rectangle after 17 seconds, and nothing on it said that it was loading. The decoding goes to the browser, the whole stage module to a worker (decision `013`); the stage says what it waits for; and an author finds on the page why a floor is not where the fighters stand, or why a layer does not move as wanted.

## Acceptance Criteria
- [x] Sprites stored as PNG decoded by the browser with the module's own pixels, exactly, semi-transparent ones too (392 real sprites, `tests/visual/sprite-pixels.spec.ts`); the others by the module; those of the first picture first
- [x] The main-thread tasks that held the page are attributed and cut (decision `013`). No task above 200 ms of CPU time on the three 2D stages slowed 4 times
- [ ] The same for a 3D stage: not reached, 0.3 s and 0.9 s of CPU time slowed 4 times (item `033`)
- [x] A stage with a 3D model starts no second instance of the module
- [x] The wait is said on the stage, counted, the layers appearing as they come; the name and the layers are usable meanwhile; an unreadable sprite is named
- [x] Journey (a): the ground line, the fighters' places and the bounds drawn on the stage
- [x] Journey (b): a layer's delta, velocity, sines and id, and the controllers that act on it, each with "See the source"
- [ ] A median of 3 on a machine at rest: none was available

## Notes
Headless Chromium 1440 by 900, production builds, median of 3, in milliseconds from the folder given. `v0.19.0` and "this one, alternated with it" are runs taken in turn in one session; "this one, final code" was measured alone just after, on a machine less loaded, once the screen was cut into smaller tasks. "First picture" is the first layer seen, "picture whole" every layer of tick 0. The load is that of the machine (8 cores): an elapsed time is far above that of a machine at rest, and the CPU time of the longest task is what the page itself costs. The slowing is Chromium's own (`Emulation.setCPUThrottlingRate`): checked here, it slows the page's thread and not a worker, so the slowed figures flatter what moved to the worker. A headless browser draws a 3D stage without a graphics card: its figures say little of a real one.

CPU not slowed:

| Stage | Build | First picture | Picture whole | All sprites | Longest task, elapsed | Longest task, CPU time | Drag, longest frame | Load |
|---|---|---|---|---|---|---|---|---|
| JB Jungle (9 layers) | v0.19.0 | 5339 | 5339 | 5339 | 4012 | 1731 | 64 | 62 to 75 |
|  | this one, alternated with it | 1543 | 1905 | 1904 | 108 | 41 | 84 | 57 to 74 |
|  | this one, final code | 1390 | 1390 | 1390 | 0 | 35 | 50 | 38 to 40 |
| EXShadowPokemonGym (92 layers) | v0.19.0 | 6581 | 6598 | 6598 | 5010 | 2059 | 136 | 56 to 75 |
|  | this one, alternated with it | 2346 | 4063 | 4360 | 135 | 43 | 135 | 54 to 77 |
|  | this one, final code | 1620 | 3057 | 3653 | 63 | 34 | 70 | 37 to 41 |
| Church Beach (10.8 MB sheet) | v0.19.0 | 16348 | 16357 | 16352 | 15148 | 8084 | 85 | 51 to 76 |
|  | this one, alternated with it | 1427 | 2636 | 2636 | 98 | 34 | 74 | 49 to 72 |
|  | this one, final code | 1141 | 1820 | 1855 | 75 | 31 | 46 | 38 to 39 |
| Abyss Temple (3D model, no 2D layer) | v0.19.0 | 4334 | 4334 | 4334 | 667 | 106 | 351 | 47 to 73 |
|  | this one, alternated with it | 2349 | 2349 | 2349 | 680 | 52 | 1009 | 48 to 72 |
|  | this one, final code | 2224 | 2225 | 2225 | 591 | 63 | 310 | 35 to 55 |
| Gathering of Old Blood (3D model, no 2D layer) | v0.19.0 | 8252 | 8253 | 8253 | 1961 | 352 | 2303 | 46 to 72 |
|  | this one, alternated with it | 6779 | 6779 | 6779 | 1860 | 160 | 2354 | 44 to 79 |
|  | this one, final code | 8531 | 8531 | 8531 | 2538 | 157 | 1564 | 36 to 55 |

CPU slowed 4 times:

| Stage | Build | First picture | Picture whole | All sprites | Longest task, elapsed | Longest task, CPU time | Drag, longest frame | Load |
|---|---|---|---|---|---|---|---|---|
| JB Jungle (9 layers) | v0.19.0 | 15029 | 15040 | 15040 | 12132 | 5946 | 96 | 47 to 86 |
|  | this one, alternated with it | 3369 | 4307 | 4306 | 801 | 283 | 107 | 46 to 83 |
|  | this one, final code | 1629 | 1855 | 1855 | 243 | 183 | 44 | 45 to 49 |
| EXShadowPokemonGym (92 layers) | v0.19.0 | 18474 | 18514 | 18514 | 15786 | 8072 | 486 | 43 to 83 |
|  | this one, alternated with it | 5130 | 8009 | 8033 | 455 | 174 | 267 | 43 to 76 |
|  | this one, final code | 1880 | 3415 | 3641 | 184 | 180 | 139 | 43 to 51 |
| Church Beach (10.8 MB sheet) | v0.19.0 | 58624 | 58650 | 58650 | 55370 | 30211 | 421 | 43 to 74 |
|  | this one, alternated with it | 2392 | 3049 | 3049 | 312 | 158 | 204 | 51 to 64 |
|  | this one, final code | 1620 | 2326 | 2325 | 217 | 190 | 133 | 41 to 51 |
| Abyss Temple (3D model, no 2D layer) | v0.19.0 | 5443 | 5444 | 5444 | 754 | 532 | 369 | 51 to 63 |
|  | this one, alternated with it | 4436 | 4436 | 4436 | 654 | 320 | 481 | 47 to 64 |
|  | this one, final code | 3209 | 3209 | 3209 | 733 | 310 | 483 | 38 to 54 |
| Gathering of Old Blood (3D model, no 2D layer) | v0.19.0 | 15992 | 15992 | 15993 | 3271 | 1693 | 2084 | 47 to 66 |
|  | this one, alternated with it | 15611 | 15612 | 15612 | 2383 | 818 | 2230 | 43 to 67 |
|  | this one, final code | 12039 | 12039 | 12039 | 2030 | 942 | 2401 | 39 to 55 |

The journeys, on two stages opened for the first time. (a) UrbanZenJapan: choose one of its two `.def`, turn "Ground, fighters and bounds" on, see the line and its value 450, Details, "See the source" of the ground, line 108. Stops met and corrected: the source's window cut its lines at a third of their length; the ground line had no value on the stage; a bound out of sight was drawn nowhere. (b) EXShadowPokemonGym: Layers, a layer, its panel (delta 1.44, 2; two `visible` controllers at ticks 112 and 116), the source of the first, line 1417. Stop met and corrected: 73 layers had the same row, now told apart by their `id`. What is left is item `033`.

## Result (2026-12-25)
v0.20.0, with stage v0.40.0 (decision 013). First picture of Church Beach in 1.1 s instead of 16, tables below; 3D stages in a browser without a graphics card are still slow.
