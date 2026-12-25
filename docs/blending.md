# Blended layers

A layer with a `trans` (add, sub...), or whose animation frames carry a transparency of their own, is drawn
as Ikemen GO draws it. The factors come from the `stage` module (`drawStage` gives each layer's blend, see its `docs/wasm.md`);
this page is how they become pixels on a Canvas 2D, and what is exact. Source of the formulas:
Ikemen GO `src/render.go` `renderWithBlending` and `src/shaders/sprite_lib.frag.glsl` @ 54d4148a.

## What Ikemen GO does

For one sprite pixel of colour C (0 to 1) and alpha A, over what is behind it, B, with `s = src / 255` and
`d = dst / 255` (the module's factors, already clamped, a sum of 256 already turned into 255). A paletted
sprite is blended with factor `SrcAlpha`, an RGBA one is premultiplied and blended with factor `One`; both
come to `C * A` below. Every pass is clamped to 0..1 by the framebuffer.

| Mode | Passes (in order) | Result |
|---|---|---|
| none, add | if d < 1: `B * (1 - A * (1 - d))`; if s > 0: `+ C * A * s` | `B * (1 - A * (1 - d)) + C * A * s` |
| none (s = 1, d = 0) | opaque fast path | `B * (1 - A) + C * A` |
| add (s = 1, d = 1) | full add fast path | `B + C * A` |
| sub | if d < 1: `B * (1 - A * (1 - d))`; if s > 0: `- C * A * s` | `max(0, B * (1 - A * (1 - d)) - C * A * s)` |
| subadd | if d > 0: `B - mean(C) * A * d`; if s > 0: `+ C * A * s` | `max(0, B - mean(C) * A * d) + C * A * s` |

`mean(C)` is `(R + G + B) / 3`: Ikemen GO draws the first subadd pass with its colour effect forced to grey.
`s = 0, d = 1` draws nothing. The sum `A * (1 - d)` is the alpha of the first pass, so it also darkens only
where the sprite is.

`mask`: with `masked` true palette index 0 is transparent (A = 0). With `masked` false (mask -1) Ikemen GO sets
A to 1 and keeps the colour premultiplied (`sprite_lib.frag.glsl:126-133`): each pixel is `C * A` and opaque.
The module gives index 0 as (0, 0, 0, 0), so an unmasked index 0 is black here; Ikemen GO draws the palette's
own colour 0.

## On a Canvas 2D (`src/viewer/blend-draw.ts`)

Canvas 2D has source-over, `lighter` (add), `difference` and `globalAlpha`. No subtraction, no factor on what
is behind. Each term is made of those, exactly (up to 8-bit rounding):

- `B * (1 - A * k)`: a black copy of the sprite (colour 0, the sprite's alpha), source-over, `globalAlpha = k`.
- `+ C * A * s`: the sprite, `lighter`, `globalAlpha = s`.
- `- X`: invert the rectangle (`difference` with white: `1 - B`), draw X `lighter`, invert again. A pixel
  nothing was drawn on is inverted twice, so it comes back exactly; a pixel that got `1 - B + X` comes back
  as `B - X`, clamped at 0 by the `lighter` step's clamp at 1.
- grey: a copy of the sprite whose three channels are their mean.

So every mode is exact; nothing is approximated, except:

- 8-bit rounding: the canvas keeps premultiplied 8-bit colour, one level per pass, two on a
  half-transparent edge pixel. `tests/visual/blend-pixels.spec.ts` allows 1 level on its hand-computed pixels.
- `globalAlpha` quantisation to 1/255 (the same order).
- an unmasked paletted sprite's index 0 (black, above).
- an animation's `Interpolate Blend` is not read by the module: a fading frame is drawn at its written factors.
- over a 3D model layer the sprite is drawn plain: the model is another element of the page, the canvas has
  nothing opaque to read.

## Cost

A sprite is drawn from its bitmap; its variants (black, grey, or opaque when it is not masked) are canvases made
once per sprite, with the canvas's own operations except the grey one, which reads the pixels, so a frame is only `drawImage` calls: 1 for none and a full add, 2 for add with `dst < 1` or
`sub` with `dst = 255` (invert, draw, invert = 3 fills/draws), up to 5 for subadd. Headless Chromium with
software rendering (no GPU), Otherworldly Forest (60 layers, 20 blended, the most of the 58 stages of the
`ikemen-quick-versus` collection): a redraw takes a median 27 ms at 1280x720 (game window) and 46 ms at
2985x3638 (overview), against 117 ms and 101 ms before (the old path rebuilt an `ImageData` per sprite per
frame). A GPU-backed canvas is faster.
