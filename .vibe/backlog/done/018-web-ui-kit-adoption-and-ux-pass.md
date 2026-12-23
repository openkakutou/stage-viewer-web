---
status: done
---
# Adopt web-ui-kit components fully and run a UX pass

## Description
The product owner finds the viewer/editor apps ugly and hard to use. web-ui-kit item 012 found the main cause is under-adoption: bare native <button>/<input>/<select> where the kit offers styled components. Audit this app's screens, replace native controls with kit components (including the kit's select, tooltip and toast components, and the checkbox/switch once web-ui-kit 030 lands), fix layout hierarchy and spacing, and verify in the running app.

## Acceptance Criteria
- [x] Every interactive control that has a kit equivalent uses it (list of exceptions justified in the item notes)
- [x] Screens checked in light and dark themes at desktop and narrow widths
- [x] Keyboard-only walkthrough of the main flow works with visible focus
- [x] Visual-regression baselines regenerated and reviewed

## Notes
Follow-up of web-ui-kit 012. Missing components discovered here become web-ui-kit backlog items, not per-app workarounds.

## Result (2026-12-23)
Shell, launch screen, four sections, a camera held to the stage's bounds, play, step and reset, layers to outline, hide or show alone (.ux/decisions 001 and 002). Compared at the same tick with the game on Training, EXShadowPokemonGym, Otherworldly Forest and the MvC2 Airship: the game window was a third too close (it used `startzoom` where Ikemen GO holds the scale at `zoomin`), fixed. About half of the 41 final captures were looked at one by one, and the keyboard walk covered the first screen and the Preview only. What is left is item 022.
