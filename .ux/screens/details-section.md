---
slug: details-section
title: Details section
status: implemented
source: [src/viewer/characteristics-panel.ts, src/viewer/stage-controllers.ts]
---

# Details section

## Purpose
Read what the stage declares about itself.

## Layout
Section header, then one `wuik-panel`: name, author ("Unknown" when empty), camera bounds (left, right, high, low), stage boundaries, and a sentence saying whether the top and bottom bounds apply (a 3D stage) or not.

Then the background controllers: those that act on no layer first, with the ids no layer has, then all of them, folded, each with its group, type, tick, values, the layers it acts on and "See the source".
