---
id: 005
date: 2026-12-24
status: accepted
---

# Room for the stage, the theme, the speed and the shortcuts

**Context.** After the timeline (decision 004) the stage was 717 pixels wide at 1440 by 900 with the controller groups closed, 520 with the 50 groups of EXShadowPokemonGym open, and at 1024 by 768 541 closed and 344 open; at 390 it was 366 closed and 211 open (the list of lanes pushed it). The title's panel (two lines of help), the timeline (a slider, a line, a line for the groups) and the row of controls took the height. The app had no theme switch, no speed and no keyboard shortcuts, unlike the other apps.

**What was tried, with the width of the stage measured at 1440, 1024 and 390 each time** (EXShadowPokemonGym, groups closed, then open):
1. Compacting the heading: the kit's `wuik-section-header` with the sentence as a `wuik-help-hint` in its `help` slot (no `description`), and the card's padding cut by two token overrides on the header (`--wuik-space-4` and `-5`). It gives back about 45 px of height.
2. The timeline in one row: the slider, the readout (tick, time, loop) and the groups' toggle on one line, wrapping on a narrow screen. About 22 px.
3. The groups' lanes opened over the lower part of the stage instead of under the timeline: the list is positioned above the row, over the stage, scrolling after 11 rem. Opening it takes nothing from the stage.
Not built, judged on the measures: the lanes beside the stage. At 1440 that takes width from a picture that is height-limited (so it is smaller for no gain), and at 390 the picture is width-limited with no room beside it.

**Result** (stage width, groups closed and open, the same since the lanes no longer push): 1440 by 900: 859 and 859 (was 717 and 520); 1024 by 768: 683 and 683 (was 541 and 344); 390 by 844: 366 and 366 (was 366 and 211). At 390 the stage is as wide as the column, its limit.

**Decision.**
- The sections keep their name in one line, the sentence one click away in the help hint (its label says which: "Help: Preview").
- **Theme**: the kit's `createThemeController` started first in `main.ts`, and its compact `wuik-theme-switch` in the toolbar and on the launch screen beside the language, remembered under `stage-viewer-web-theme`, as lifebar-viewer-web and character-viewer-web do.
- **Speed**: a select of a quarter, a half, normal and double, in the row of controls. It multiplies the playback clock (2D) and the model's clock; a gap longer than the clock's limit (a hidden tab) is cut before the speed applies.
- **Shortcuts** (the kit's `ShortcutManager` and `<wuik-shortcuts-panel>` in a dialog opened from the toolbar's "Shortcuts" button, as lifebar-editor and stage-editor): P play or pause, `.` step, `,` back a tick, R reset, `=` zoom in and `-` zoom out (the fighters' distance, 5% of the slider). Each is a plain character: no browser combination (Ctrl+R, Ctrl+P, Alt+arrows) and none of the keys the page uses (Space, the arrows, Page Up and Down, Home, End, Tab, Enter) is taken. A key typed in a text field or in a list (`<select>`, also inside a kit control's shadow DOM, where the event's target is the host) goes to that control. The buttons show their key as a tooltip and `aria-keyshortcuts`, live; the panel rebinds them (kept under `stage-viewer-web-shortcuts`) and its action names follow the language.
- The fighters' distance slider has 1000 steps, so the round start reads "140 px", not 141.

**Rejected.** A fifth section for the shortcuts (the launch screen lists a line per section, and a panel for six keys is not a section); global Space for play (it scrolls the page and presses the focused button).
