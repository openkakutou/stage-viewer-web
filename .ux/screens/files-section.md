---
slug: files-section
title: Files section
status: implemented
source: [src/viewer/files-panel.ts]
---

# Files section

## Purpose
Check the stage at file level: which stage file, which sprite sheet, which 3D model.

## Layout
Section header, then one `wuik-panel` of three rows (term above value): the stage file and the sprite sheet with their folder-relative paths, and the 3D model (none for a 2D stage; its name and lighting file; or why it could not be loaded).
