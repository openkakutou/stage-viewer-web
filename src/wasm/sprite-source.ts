// Where the preview gets the sprites of a stage's sheet: the sheet's list
// first, then, once the preview has said which sprites it needs and in what
// order, each one as an image to draw, then "done".
import { closeSheet, openSheet } from "./bridge.ts";
import type { WasmBridgeOptions } from "./bridge.ts";
import {
  type SpriteImageResult,
  type SpriteRequests,
  decodeSprites,
} from "./sheet-decoder.ts";
import type { SheetSprite } from "./types.ts";

export type { SpriteImageResult, SpriteRequests } from "./sheet-decoder.ts";

/** The sheet's sprites, or why the sheet cannot be read. */
export type SheetListResult =
  | { ok: true; sprites: SheetSprite[] }
  | { ok: false; error: string };

export interface SpriteHandlers {
  onSheet(result: SheetListResult): void;
  onSprite(group: number, image: number, result: SpriteImageResult): void;
  /** Every sprite asked for has come. */
  onDone(): void;
}

export interface SpriteFeed {
  /** Asks for the sprites, the first ones first. Once, after the sheet's list came. */
  decode(requests: SpriteRequests): void;
  cancel(): void;
}

/** Reads the sheet `sff`, whose bytes the caller gives up: they may move to another thread. */
export type SpriteSource = (
  sff: Uint8Array,
  handlers: SpriteHandlers,
) => SpriteFeed;

export function messageOf(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  return String(reason);
}

/** The source of the thread that calls it, on its own instance of the module. */
export function sheetSpriteSource(
  bridgeOptions?: WasmBridgeOptions,
): SpriteSource {
  return (sff, handlers) => {
    let cancelled = false;
    let handle: number | null = null;

    function free(): void {
      if (handle === null) return;
      closeSheet(handle);
      handle = null;
    }

    openSheet(sff, bridgeOptions).then(
      (sheet) => {
        if (sheet.ok) handle = sheet.handle;
        if (cancelled) {
          free();
          return;
        }
        if (sheet.ok) {
          handlers.onSheet({ ok: true, sprites: sheet.sprites });
        } else {
          handlers.onSheet(sheet);
        }
      },
      (reason) => {
        if (cancelled) return;
        handlers.onSheet({ ok: false, error: messageOf(reason) });
      },
    );

    return {
      decode(requests) {
        if (handle === null) return;
        void decodeSprites(
          handle,
          requests,
          handlers.onSprite,
          () => cancelled,
        ).then(() => {
          if (cancelled) return;
          free();
          handlers.onDone();
        });
      },
      cancel() {
        cancelled = true;
        free();
      },
    };
  };
}
