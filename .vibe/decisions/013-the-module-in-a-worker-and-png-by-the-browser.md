---
date: 2026-12-25
status: accepted
---
# The stage module runs in a worker, and the browser decodes the PNG sprites

**Problem.** Opening a stage froze the page: everything the `stage` module does (starting, reading the `.def`, listing the sheet, decoding every sprite in one call) ran in the page's thread, and nothing was drawn before the last sprite. On Church Beach (10.8 MB sheet) an unthrottled profile was almost all in the module's own PNG decoder, Go's `image/png` and `compress/flate` compiled to WebAssembly.

**Decision.**

1. *One worker, one instance of the module, nothing of it in the page.* `src/wasm/stage-module.ts` is the page's side: the bridge's functions with the same results, each a message to `src/wasm/module-worker.ts`, which runs `src/wasm/bridge.ts`. The worker is started by the launch screen, so the module is ready when a folder is chosen, and again if it died. A first form had a second instance for the sprites only; the page's own instance still held it for up to a second on a slow machine (reading a 43 KB `.def`), and a stage with a 3D model and two sprites paid for a second start. With one instance there is nothing to spare it.
2. *The browser decodes the sprites stored as PNG.* The module hands over the stored file (`sheetSpritePNG`, stage v0.40.0, its decision 021: the sheet's palette is written in an indexed one), and the worker makes an `ImageBitmap` of it. The other formats (PCX, RLE8, RLE5, LZ5) are decoded by the module and made bitmaps too, so the page never touches pixels.
3. *What is on screen first is decoded first.* The sheet's list comes first; the module then says what tick 0 draws, and the sprites are asked for in that order (`firstPictureFirst`): in sight, drawn out of sight, only in later frames.
4. *The picture is drawn as it comes, not once for each sprite.* A sprite nothing shows yet causes no draw; the others are drawn together, at the next frame, then no sooner than three times what the last draw cost (`draw-pacer.ts`). What is still to come is said in the middle of the stage until the picture is whole, then along its bottom edge.
5. *The screen is built in several tasks.* The frame of the workspace, then its sections, then the layer rows three at a time (`page-tasks.ts`); the lanes of the controller groups when they are unfolded; the textures of a 3D model sent to the graphics card one a task.

**The bitmap's options.** `premultiplyAlpha: "premultiply"` and `colorSpaceConversion: "none"`. Checked in Chromium on the 392 PNG sprites of the 49 real sheets (83 with semi-transparent pixels), drawn on a canvas over nothing and over a colour, against the module's pixels put with `putImageData`: no difference. `premultiplyAlpha: "none"` differs by one level on the semi-transparent ones drawn over a colour (82 of the 83). `tests/visual/sprite-pixels.spec.ts` keeps the check.

**The blends.** A sprite drawn as it is, or added, is the bitmap itself. The black and the opaque variants are made with the canvas's own operations; only `subadd`'s grey one reads the pixels back, at its first draw (no stage of the collection has one).

**What the long tasks were** (a CPU profile of each, slowed 4 times). Not the messages: (a) the module's `load`, then `openStage`, in the page; (b) the shell, the preview and the layer rows built in one task; (c) the variants of a sprite computed byte by byte; (d) for a 3D stage, `texSubImage2D` of the model's textures in its first draw, 77 % of a 4.9 s task, and the software renderer of a headless browser behind it.

**Rejected.** Asking the browser for the indexes of a PNG8 to apply the palette in the page: no API gives them. An `OffscreenCanvas` drawn by the worker: the whole preview (selection, marks, tests that read the canvas) would move with it, and the draws are no longer what holds the page.
