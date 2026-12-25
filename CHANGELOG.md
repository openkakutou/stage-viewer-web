# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.23.0] - 2026-12-25

### Changed

- The four Capcom vs SNK 2 stages are drawn clean, not smeared as Ikemen GO draws them since January 2025: a texture transform that is a quarter turn with the T axis mirrored and no offset is left out, every other transform applies as before. A deliberate exception to Ikemen GO, as in the game (its decision 204; decision 014 here).

## [0.22.0] - 2026-12-25

### Added

- A layer that writes `positionlink` names the layer it follows in its facts, and says its own `delta` is not read; one with a `maskwindow` gives it. The layers are placed by the library, which now follows the link: a linked layer stood at its own start, 240 px too high on rbff-south-station.
- The stage's canvas is filled with the colour behind the layers before they are drawn: `bgclearcolor` (black when absent), or magenta with `debugbg = 1`, as Ikemen GO fills the view. It was the page's grey.
- Details gives that colour, with a swatch and the line it is written on, and the `mugenversion` and `ikemenversion` as the game reads them (with "not written" when the file has none), in English and French.
- A file with no `[BGDef]` section is told as "… is not a stage".

### Changed

- Uses the stage library v0.41.0. It refuses no text any more, as Ikemen GO (a header that does not close is skipped), so the error the page showed for a text like `[BGDef` is the "not a stage" message; the first block of an action number written twice is the one read and shown.
- The lines of the `.def` that "See the source" opens come from the library's `sectionSources`; the page no longer reads the text to find a section. A controller written before any `[BGCtrlDef]` is counted, as the library reads it.

## [0.21.0] - 2026-12-25

### Added

- A click on the stage chooses the layer seen under the pointer, by its own pixels (tiles, perspective and blend included): its outline on the stage, its row in the Layers list, its name under the stage. Each click at the same place goes to the layer behind; a faint haze or glow in front comes after what is seen through it. In the Preview, "Show in Layers" opens the list on its row. With the keyboard, the list does the same.
- The Layers section plays the stage: the timeline, Play, Step, Reset, the speed and, on a wide screen, the view, the fighters' distance and the marks are beside the list, as in the Preview.
- The lines of the `.def` for the ground, the fighters' bounds and the camera's bounds, one click from the Preview while "Ground, fighters and bounds" is on. The ground says where it comes from: `zoffset`, the layer `zoffsetlink` names, or the 3D model's offset.
- Choosing an `anim` layer says how long the frames of its animation last, with "See the frames of the animation" (the lines of its `[Begin Action]`): a sign that flashes has no velocity, sine or controller, and nothing said what to change.
- Choosing a layer at least half as wide as the screen says whether its picture still covers the screen at both ends of the camera, zoomed out, and else how many pixels of it are missing on each side.
- Details lists the background controllers of the stage, each with the layers it acts on and its source; those that act on no layer come first, with the ids no layer has.

### Fixed

- The stage opens where a round does. The camera was put at 0; the game's rests on `boundlow` when the floor tension or `tensionlow` push it there (ColdTourRussia: 4 and 6.75 pixels of the 240 of the view; Dengeki_Subway, whose `boundlow` is -24: 24 pixels), so the layers, the ground line and the fighters were off by as much. Checked on eight stages against the running Ikemen GO.
- `startx` and `starty` no longer shift the camera's bounds, and the camera starts from `startx` (it started from 0): the game reads the bounds from the stage's own origin.
- The zoom of a round's start counts the fighters' own places (`p1startx`, `p2startx`), not 140 pixels for every stage, and the height `tensionhigh` and `tensionlow` ask for.
- "End of what the camera shows" stops where the fighters stop taking the camera (their bounds and the tension), when that is short of the camera's bounds (Otherworldly Forest).

### Changed

- A press on the stage is a drag from 4 pixels on; under that it is a click.
- Uses web-ui-kit 0.29.5 (the popup of the `.def` lines numbers each line on its own row).

## [0.20.0] - 2026-12-25

### Added

- The stage says it is loading where one looks: a card in its middle, "Reading the sprite sheet…", then "5 of 13 pictures" with a bar, while the layers appear behind it as they come. The stage's name, the controls and the list of layers are there and usable meanwhile. It was an empty rectangle until the last sprite, the progress being in the Layers section only.
- A picture that cannot be read is named under the stage with the reason, and on its layer's row; so is a sprite sheet that cannot be read.
- "Ground, fighters and bounds", a switch under the stage: the ground line with its `zoffset`, a stand-in where each fighter is (the stage's own start places, or the distance slider's), the fighters' bounds, and the frame of all the camera can show, for 2D and 3D stages, in both views.
- Choosing a layer shows how it moves, under its row: its `delta`, `velocity`, `sin.x`, `sin.y` and `id`, and the background controllers that act on it (group, type, tick, values), each with "See the source". The row gives the layer's `id`, which tells the layers of one name apart.
- "See the source" on every layer of the Layers list, and on the Camera Bounds, Stage Boundaries and Ground of Details: a popup with the lines of the `.def` the layer or setting was read from, under the file's own line numbers, the line asked for marked (`[BG name]`, the n-th of that name; the first `boundleft`, `leftbound` or `zoffset` of its section). The stage library gives no line, so the viewer finds them in the file's own text.
- Details shows the ground line (`zoffset`, or the ground of the layer `zoffsetlink` follows), which no section gave.

### Changed

- A stage opens without freezing the page: on a loaded machine, Church Beach (a 10.8 MB sheet) shows its first picture after 1.4 s instead of 16 s, and after 2.4 s instead of 59 s on a CPU slowed 4 times, where the page was held for 30 s of CPU time and now for 0.2 s (median of 3; five stages in the backlog item 032). The stage module runs in a Web Worker, started with the launch screen; the sprites a sheet stores as PNG are decoded by the browser, with the module's own pixels (checked on the 392 of the 49 sheets of the collection); the sprites of the first picture are decoded first; the screen is built in several tasks, and a 3D model's textures are sent to the graphics card one at a time.
- A layer's row in the Layers list puts its three actions under its text (they did not fit beside it).
- Uses web-ui-kit 0.29.4 and the stage library v0.40.0: a stage with no `[Scaling]` or a scale written as 0 is read as Ikemen GO reads it, and the layers of a stage with no `mugenversion` 1.0 or 1.1 (and no `ikemenversion`) floor the camera position, as the game does (they stood 1 to 3 px off). The tests that place a layer by hand name `mugenversion = 1.1`, so they still measure the unfloored placement.

## [0.19.0] - 2026-12-24

### Changed

- The Layers section shows the stage beside the list of layers (above it on a screen as narrow as a phone), so that choosing a layer outlines it in sight: it was in another section. It is the Preview's own stage, moved while Layers is shown (its camera, its keys and its state stay), and put back in the Preview when another section is chosen. The list scrolls on its own.

## [0.18.0] - 2026-12-24

### Added

- On a screen as narrow as a phone (390 px) the toolbar takes two rows: the name of the app and of the stage, then the four actions in one row ("Open…", a keyboard icon for the shortcuts, the theme, the language); each keeps its full text as its accessible name.
- The Layers list is one stop of the Tab key (the arrow keys, Home, End and typing a number or a name move between the rows) and only the two actions of the row that is current are in the Tab order: a stage with eleven layers took 35 presses of Tab to cross, it takes five. Hide and Show alone name their layer ("Hide 0 · normal · layer 0 · (0, 650)"), and are bordered buttons (they looked like text). On a narrow screen a row has its actions under it, not squeezed beside it.
- The accessibility tree of the first screen, the toolbar, the four sections and the two dialogs is kept as tests (`tests/visual/keyboard-and-aria.spec.ts`), with the Tab walk of the Layers list and the height of the toolbar at 390 px.

### Changed

- Uses web-ui-kit 0.28.0 (the empty state of the Preview is the kit's `<wuik-empty-state>`; the dialogs now have their names in the accessibility tree) and the stage library v0.35.0.

## [0.17.0] - 2026-12-24

### Added

- The stage is larger: at 1440 by 900 it is 859 pixels wide (it was 717 with the controller groups closed and 520 with them open), at 1024 by 768 683 (541 and 344). The section's title is one line with its sentence in a "?" help hint, the timeline is one row, and the controller groups' lanes open over the lower part of the stage instead of pushing it.
- A theme switch (the kit's), in the toolbar and on the first screen beside the language: the system's theme at first, then the choice, remembered.
- A playback speed: a quarter, a half, normal or double, for the layers' animations, the controllers and a 3D model.
- Keyboard shortcuts through the kit's shortcut manager, with its panel in a dialog (the toolbar's "Shortcuts" button): P play or pause, `.` step, `,` back a tick, R reset, `=` and `-` zoom (the fighters' distance). They leave the page's own keys alone (Space, arrows, Page Up and Down, Home, End, browser combinations, a text field or a list). The buttons show their key.

### Changed

- Uses web-ui-kit 0.27.0; the distance slider moves in finer steps and opens on 140 pixels.
- The visual baselines are held to 0.02% of their pixels (as stage-editor), not the preset's 2%; two runs of the same build gave the same pixels.
- The app drops its casts of the kit's elements: web-ui-kit 0.27.0 types every element (`createElement("wuik-slider")` and the others).

## [0.16.0] - 2026-12-24

### Added

- A timeline under the stage: a slider from tick 0 to the end of the stage's loop (the longest of its animations, controller groups and model animation; a minute when nothing loops) with the tick, its time and the loop's length ("No loop" otherwise). Drag it or use the arrows (a tick), Page Up and Page Down (a second), Home and End to go to any tick, forward or back, for 2D stages with BGCtrl and for 3D ones; Play goes on from there. A jump to tick 3600 takes one call of the module for a 2D stage (EXShadowPokemonGym, 100 controllers) and a few milliseconds of the model's steps for a 3D one (cvs2london), and a burst of jumps is answered by one draw.
- Checked against Ikemen GO frames: EXShadowPokemonGym (100 controllers) at tick 600, 1200 and 1800, reached by one jump of the timeline each, is within a quarter of a pixel of the game's picture.
- The controller groups are listed under the timeline, folded: one lane for each group with a mark at every tick one of its controllers acts (50 groups scroll in a short list).
- The fighters' distance, a slider from Close to Far beside the View choice, for a stage that zooms (zoomin or zoomout other than 1, or autozoom): the game window's camera zooms out as the game's does when the two fighters go apart, `320 / (distance + 2 * tension)` held between zoomout and zoomin (Ikemen GO's camera.go), and the camera's bounds follow the zoom (sideways, and the top with boundhighzoomdelta). An autozoom stage's lowest zoom now counts the height term, and a stage that does not autozoom the extension of its bounds, in its `MinScale`. Works for 2D and 3D stages.
- The 3D model is a row of the Layers list, first, with Hide and Show alone; showing a 2D layer alone hides the model, and the model alone hides every 2D layer. A model-only stage has its Layers list too.
- A 3D stage's 2D layers follow the same camera as its model, as Ikemen GO draws them (stage.go draws the model and the BG layers for one `pos` and `scl`): they were fixed on the screen. They are placed in the game's 320 by 240 view, as those of a 2D stage.
- A 3D stage's camera moves as a 2D stage's does: dragging, sideways and now up and down, or the arrow keys (8 stage units) when the stage has the focus, held inside the stage's camera bounds (boundleft, boundright, boundhigh, boundlow) in the game window. The 3D stage is a focus stop with a visible focus ring.
- A 3D stage has a Step button beside Play or Pause and Reset: it plays the model's animations one tick (1/60 s), and is off while playing. On a 3D stage that also has 2D layers, Step moves both.

### Changed

- Uses stage v0.34.0 and web-ui-kit 0.26.0, which ships its own types: `src/types/web-ui-kit.d.ts` and the `wuik-spinner[hidden]` rule are gone. The fighters' distance slider says "Close" and "Far" at its ends and the distance in pixels between, instead of a number from 0 to 100.
- The game window opens at the zoom the camera holds of the two fighters at their round-start places, `320 / (140 + 2 * tension)` held between zoomout and zoomin, and no longer at `startzoom` held between `MinScale` and `zoomin`: an autozoom stage with a large tension (Training with `autozoom` and `tension 400`) opens at 0.9412 in the game, and the viewer opened at 1, 22 pixels off at the edges. Checked against Ikemen GO frames of cvs2london, cvs2aomori, Otherworldly Forest and Training: the camera (zoom, range, scrolling) and the animation tick of the viewer land within half a pixel of the game's picture (960 by 720 view).
- The 3D preview's badge reads "3D preview": it used to add that the 2D layers stay screen-fixed, which is no longer true.
- The Overview does not move, for either kind of stage: a 3D stage's overview could be dragged sideways without a limit, a 2D stage's could not. Drag and arrow keys act in the game window only.

## [0.15.0] - 2026-12-23

### Changed

- The app is redone as `character-viewer-web` 0.20.0 and `lifebar-viewer-web` are, on `web-ui-kit` 0.24.0: a launch screen (what the app does, the kit's folder drop zone, one line per section), then a toolbar (the stage's name, "Open another stage...", the language) and four sections: Preview, Layers, Details and Files. The stage is the largest thing on screen at 1440, 1024 and 390 wide, sized to the room left and kept to its own shape. The overview/game window choice is a labelled select. A folder with several `.def` files asks which one with the kit's radio group, and a folder that fails to load puts the drop zone in its error look.
- The camera is moved by dragging the stage or with the arrow keys when it has the focus, inside the stage's own camera bounds (boundleft, boundright, boundhigh, boundlow); Reset puts it back with the playback at tick 0. Play no longer moves the camera by itself, and a Step button shows the next tick. The kit's pan-and-zoom viewport is gone from the 2D stage: its free zoom and a camera moved by dragging could not share the drag.
- Each layer in the Layers section can be hidden or shown alone, and the selected one is outlined on the stage.
- The game window opens at the zoom a match settles at (the start zoom held between the stage's `MinScale` and `zoomin`, as Ikemen GO's first camera update does): Training, EXShadowPokemonGym and Otherworldly Forest (zoomin 0.8) showed a third less of the stage than the game. Checked against game frames at the same tick, fighters at rest. The picture is no longer drawn with pixelated scaling, which the game does not use.
- The toolbar shows the real version: `src/version.ts` read a hand-kept `0.1.0`, it now reads `package.json`.
- A 2D stage opens framed as a match shows it (the game window), not as the overview of everything the camera can reach; the "Overview" choice is still there. A 3D stage already did.
- Playing a stage is faster: a tick is one call to the `stage` module, which now chooses each layer's sprite, animation frame and transparency itself, instead of the stage being sent at every tick and four calls a tick (EXShadowPokemonGym plays at about 59 images a second instead of 10, on a computer without a graphics card). A layer that shows an animation the stage does not define is no longer drawn as a box: it shows nothing, as in the game. A layer made of one small picture repeated over the screen (the colour grading of Otherworldly Forest) is painted in one go, and what falls outside the picture is not drawn: Otherworldly Forest plays at about 20 images a second instead of 4. Uses stage v0.30.0.

### Fixed

- A 3D stage with no light and no lighting file is no longer drawn as black shapes: it is drawn as Ikemen GO draws it, with the colours of its textures, vertex colours, transparent and additive parts, in Ikemen GO's drawing order (all 32 3D stages of the ikemen-quick-versus collection load and draw, in 0.2 to 1.6 seconds to the first picture). The preview opens on what the game's camera shows at the start of a round (the "Game window" view, or the "Overview" of everything the camera can reach, as for a 2D stage; drag to pan), in the game's 4:3 view, and "Play" plays the model's animations at 60 steps a second as Ikemen GO does. A stage with a light or a lighting file stays lit.
- The preview now draws every layer where Ikemen GO draws it (the `stage` module places them, stage v0.28.1): stages made for a higher resolution, with a drawing scale, with zoom settings, with sloped floors and walls, with mirrored or shifted animation frames, with a window cutting a layer or with repeating layers are no longer drawn too large, too low or flat, and sprites that are linked to another one (Otherworldly Forest) are drawn. The "Game window" view shows what the game shows at the start of a round. The "Overview" shows everything the game's camera can reach, from the ground up: centred on the stage's camera bounds and zoomed out until the bounds plus one screen fit the width, with the ground at the bottom (the sky of a very tall stage is cut at the top).
- Stages with blended layers (colour grading, fog, light, lens flares) are no longer drawn with every layer opaque: each layer is drawn with its `trans` (add, subtract...) and `alpha`, as Ikemen GO draws it, an animated layer's frames included, and a layer's `mask` decides whether the sprite's colour 0 is transparent. Otherworldly Forest and Church Beach, which used to be covered by their colour grading, now show their scene. Uses stage v0.26.0.
- The semi-transparent edges of a stage's PNG sprites are no longer darkened: sprites are decoded as Ikemen GO does. Stages also load with one module less to download.
- An internal error of the `stage` module shows its message instead of stopping the page's action without one.

## [0.14.0] - 2026-12-10

### Fixed

- A stage whose look depends on background controllers (layers shown or hidden on a timer, moved, swaying, switching animation) is now played in the preview as Ikemen GO plays it, instead of being shown static or wrong. A stage whose controllers name several layers (`ctrlID = 7,8`) now loads.

### Added

- A "Reset" control next to Play/Pause returns the preview to its first moment, camera and animations included.

### Changed

- Uses stage v0.19.0, which applies Ikemen GO's defaults to keys a stage omits (for example a layer without `delta` now scrolls with the camera).

- Moved to the redesigned shared look (web-ui-kit 0.17, "Studio": dark by default, new colour tokens, 14 px text and 34 px controls).

## [0.13.2] - 2026-09-21

### Fixed

- A stage whose file omits its coordinate space now renders its composed background preview at the standard 320x240 default instead of collapsing to a blank canvas.

## [0.13.1] - 2026-09-21

### Fixed

- Loading a stage folder, decoding its sprites, or loading its 3D model/environment now shows a visible spinner instead of plain text only — the screen no longer looks blank or broken while a stage loads.

## [0.13.0] - 2026-09-20

### Added

- The composed background preview for a 2D stage now has a "view" toggle between "Overview" (the whole stage content, the existing default) and "Game window" (the original fixed camera-window crop a player actually sees in-game) — useful for checking the exact in-game framing. Switching mode while Play is active keeps playback running smoothly with no jump or reset. Not shown for a 3D (model-based) stage, which always uses the game-window framing.

## [0.12.0] - 2026-09-18

### Added

- The composed background preview now shows a 2D stage's entire content by default — background elements, camera bounds, or stage boundaries positioned outside the stage's declared screen area are no longer clipped, and can be explored with the existing zoom/pan control. A stage whose content already fits within the declared screen area looks exactly as before. A 3D (model-based) stage is unaffected for now.

## [0.11.0] - 2026-09-16

### Added

- Added the internal groundwork for correctly sizing the background preview around a stage's actual content (a background element, camera bounds, or stage boundaries positioned outside the stage's declared screen area), rather than the fixed window used today — no visible change yet, laying the ground for an upcoming "show the whole stage" view.

## [0.10.0] - 2026-09-13

### Added

- Added automated screenshot-comparison tests of the app's real rendered output: the composed background preview for a real 2D stage (`Dengeki_Subway`, the exact stage a past bug once made render as one oversized, broken-looking fragment) and a real 3D model-based stage's rendered preview. Runs in CI on every push and fails the build if a real visual regression is introduced; has no effect on the app itself.

## [0.9.0] - 2026-09-10

### Added

- Added an opt-in developer check that scans real, unmodified stage files and verifies each one's background actually composes into a sensible picture (correctly sized and positioned), not just that the file loads without error — catches the class of "loads fine but looks broken" bug before a user notices it. Runs only when explicitly pointed at a local folder of stage files; never runs automatically and has no effect on the app itself.

## [0.8.1] - 2026-09-07

### Fixed

- Fixed the background preview showing one oversized, cropped fragment with everything else off-canvas for a stage authored at a higher resolution than its own coordinate space and scaled back down for display (e.g. `Dengeki_Subway`). Every background element and sprite is now drawn at its correctly scaled size and position, matching how the stage is meant to look. A stage that doesn't use this scaling renders exactly as before.

## [0.8.0] - 2026-09-07

### Added

- Users can now switch the app's language (English or French) live from a selector in the toolbar, with no page reload — every screen's text updates immediately, including a currently-shown loaded stage, error message, or in-progress playback, which keeps running uninterrupted. The chosen language is remembered the next time the app is opened.

## [0.7.0] - 2026-09-02

### Added

- Stages that use Ikemen GO's 3D model extension now show their actual 3D model in the preview, lit by its declared environment lighting, composited together with any flat background elements the stage also defines. The model can be freely orbited, panned, and zoomed. A stage with no 3D model looks exactly as before. A 3D model or lighting file that can't be found or loaded shows a clear message instead of a broken or blank preview.

## [0.6.0] - 2026-08-29

### Added

- The background preview now plays back over time: elements with a configured scroll ratio visibly move at a different rate than others as a simulated camera pans, and animated background elements cycle through their frames. A Play/Pause control starts and stops playback; pausing and resuming never resets or skips ahead. An animated element referencing a non-existent frame sequence, or a frame whose sprite is missing from the sheet, shows a clear error indicator instead of freezing or crashing the preview.

## [0.5.0] - 2026-08-27

### Added

- After loading a stage, every configured background element/layer is now listed (name, type, position, layer) next to a live visual preview of the composed background, drawn in the correct front-to-back order. Selecting an element in the list highlights it in the preview. A background element referencing a sprite missing from the loaded sprite sheet shows a clear placeholder instead of breaking the preview, and a stage with no background elements shows an explicit message instead of a blank preview.

## [0.4.0] - 2026-08-26

### Added

- After loading a stage, its name, author, camera bounds, and stage boundaries are now shown right away, with a missing name or author displayed as "Unknown" instead of a blank field, and a clear note on whether the loaded stage is 2D or 3D.

## [0.3.0] - 2026-08-25

### Added

- Users can now load a stage by picking or dragging in the folder that contains its files — the app reads them, automatically finds the referenced background sprite sheet even in a subfolder or under a slightly different letter case, and clearly names which file is missing if it can't be found.

## [0.2.0] - 2026-08-25

### Added

- The app now uses the shared OpenKakutou design system for its layout and visual style, and can load a stage file (background, camera, and layer data) through the underlying stage library — the on-screen file loading and preview screens themselves come in later updates.

[Unreleased]: https://github.com/openkakutou/stage-viewer-web/compare/v0.23.0...HEAD
[0.23.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.13.2...v0.14.0
[0.13.2]: https://github.com/openkakutou/stage-viewer-web/compare/v0.13.1...v0.13.2
[0.13.1]: https://github.com/openkakutou/stage-viewer-web/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/openkakutou/stage-viewer-web/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/openkakutou/stage-viewer-web/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/openkakutou/stage-viewer-web/releases/tag/v0.2.0
