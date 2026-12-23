---
slug: details-section
title: Details section
status: implemented
source: [src/viewer/characteristics-panel.ts]
---

# Details section

## Purpose
Read what the stage declares about itself.

## Layout
Section header, then one `wuik-panel`: name, author ("Unknown" when empty), camera bounds (left, right, high, low), stage boundaries, and a sentence saying whether the top and bottom bounds apply (a 3D stage) or not.
