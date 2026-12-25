# stage-viewer-web

A static web page for visualizing an [OpenKakutou](https://github.com/openkakutou) (MUGEN/Ikemen GO-compatible) stage (background): layers, BG elements, parallax scroll, and animated backgrounds, so a stage's composition can be thoroughly inspected. It reads stage data (`.def`) via a WebAssembly module built from the sibling [`stage`](https://github.com/openkakutou/stage) Go library. Read-only.

<!-- vibe:begin:features -->
This project is in early-stage development. You can already load a stage by picking or dragging in the folder that contains its files — the app reads them, automatically finds the referenced background sprite sheet even in a subfolder or under a slightly different letter case, and clearly names which file is missing if it can't be found. The stage's name and its layers are there as soon as its file is read, and the preview says how many of its pictures have come ("5 of 13 pictures") while they appear, so the screen never looks blank or broken while a stage loads; a picture that cannot be read is named. Once loaded, the stage's name, author, camera bounds, and stage boundaries are shown right away — a missing name or author is displayed as "Unknown" instead of a blank field, and the panel states plainly whether the stage is 2D or 3D. Every background element/layer is listed next to a live visual preview of the composed background, drawn in the correct front-to-back order — selecting an element in the list highlights it in the preview, a missing sprite shows a clear placeholder instead of breaking the preview, and a stage with no background elements shows an explicit message. For a 2D stage, the preview shows the stage's entire content by default — nothing is clipped even if it extends past the stage's declared screen area — and you can zoom and pan to explore all of it; a stage that already fits within that area looks exactly as it did before. A switch shows where a match stands on it: the ground line, the two fighters' places and the bounds of the fighters and of the camera. Choosing a layer says how it moves (`delta`, `velocity`, `sin`) and which background controllers act on it, each with its lines of the `.def`. A view toggle next to the Play/Pause control switches between this "Overview" and a "Game window" mode that shows exactly the fixed camera crop a player actually sees in-game, useful for checking the exact in-game framing — switching mid-playback never interrupts or resets it. The preview also plays back over time: a Play/Pause control starts and stops it, elements with a configured scroll ratio pan at a different rate than others, and animated background elements cycle through their frames — pausing and resuming never resets or skips ahead, and an element with broken animation data shows a clear error indicator instead of freezing or breaking the preview. Stages using Ikemen GO's 3D model extension show their actual 3D model in the preview, lit by its declared environment lighting and composited together with any flat background elements the stage also defines — freely orbit, pan, and zoom around it. A stage with no 3D model looks exactly as before, and a 3D model or lighting file that can't be found or loaded shows a clear message instead of a broken or blank preview. You can switch the app's language (English or French) live from the toolbar, with no page reload — even a currently loaded stage, an error message, or in-progress playback updates immediately and keeps running — and your choice is remembered the next time you open the app.
<!-- vibe:end:features -->

<!-- vibe:begin:install -->
Requires [Node.js](https://nodejs.org/) `^20.19.0` or `>=22.12.0`.

```sh
npm install
```

Verify the install worked by running the test suite:

```sh
npm test
```

To update dependencies to their latest allowed versions:

```sh
npm update
```

Download a specific version of the `stage` library's WebAssembly build (needed to load a stage):

```sh
npm run wasm:download -- v0.41.0
```
<!-- vibe:end:install -->

<!-- vibe:begin:usage -->
Start a local dev server with hot reload:

```sh
npm run dev
```

Build the static site for production (output in `dist/`):

```sh
npm run build
```

Preview a production build locally:

```sh
npm run preview
```

Run the test suite:

```sh
npm test
```

Run the linter/formatter (auto-fixes issues in place):

```sh
npm run lint
```

Run the visual-regression suite (compares real rendered screenshots against committed baselines):

```sh
npm run test:visual
```
<!-- vibe:end:usage -->

<!-- vibe:begin:docs-index -->
- [docs/architecture.md](docs/architecture.md) — how the app is put together: the main modules, how a stage's data would flow through them, and its WebAssembly dependency.
- [docs/development.md](docs/development.md) — local dev setup notes, including how to fetch the `stage` library's WebAssembly build.
- [docs/testing.md](docs/testing.md) — how the test suite is structured, including how it exercises the real WebAssembly module and works around test-environment quirks.
<!-- vibe:end:docs-index -->
