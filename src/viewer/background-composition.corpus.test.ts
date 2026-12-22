// Real-stage-corpus rendering sanity test (backlog item 010, reworked by item
// 024). Unlike every other test in this file's neighborhood, this one runs the
// full real pipeline (stage.wasm -> placeBGElements -> buildDrawPlan) against
// every `.def` file in a local, machine-specific corpus of real, unmodified
// stages — gated on the same `STAGE_CORPUS_DIR` env var the sibling `stage`
// repo's own `corpus_compat_test.go` uses (unset => skipped, never runs in CI
// or on another machine). `stage`'s own scan only proves a file *parses*; this
// one proves the module's placement of every layer is usable by the preview:
// every number finite, and a stage with sprites draws at least one of them on
// the 320 by 240 view of the game's camera. Where a layer goes is checked
// against Ikemen GO's pictures in `stage` (backlog 040), not re-derived here.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  loadSpriteSheet,
  loadStage,
  placeBGElements,
  resolveAnimationFrames,
  resolveSpritePixels,
} from "../wasm/bridge.ts";
import type {
  BGAnimation,
  BGElement,
  ResolvedFrame,
  Sprite,
} from "../wasm/types.ts";
import { GAME_VIEW, gameWindowCamera } from "./background-camera.ts";
import {
  type ResolvedSpritePixels,
  buildDrawPlan,
  classifyAnimationElements,
  collectSpriteRequests,
  spriteInfoByElement,
  spriteRequestKey,
} from "./background-composition.ts";

const STAGE_CORPUS_DIR_ENV = "STAGE_CORPUS_DIR";
const corpusDir = process.env[STAGE_CORPUS_DIR_ENV];

// -----------------------------------------------------------------------
// The corpus scan itself.
// -----------------------------------------------------------------------

function findDefFilesRecursively(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...findDefFilesRecursively(entryPath));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".def")) {
      found.push(entryPath);
    }
  }
  return found.sort();
}

/**
 * Resolves a `.def`-referenced sprite sheet filename against the files
 * actually present in the same directory, by basename — exact match first,
 * case-insensitive fallback second. Mirrors `basename-resolution.ts`'s own
 * rule (see `.vibe/decisions/001`), reimplemented directly against
 * `node:fs` here rather than reused: that module resolves against
 * already-gathered `GatheredFile`/browser `File` objects, which this
 * Node-side corpus walk never has.
 */
function resolveSiblingFileByBasename(
  dir: string,
  referencedName: string,
): { status: "found"; path: string } | { status: "not-found" } {
  const siblings = readdirSync(dir);
  const exact = siblings.filter((f) => f === referencedName);
  if (exact.length === 1)
    return { status: "found", path: path.join(dir, exact[0]) };

  const lower = referencedName.toLowerCase();
  const caseInsensitive = siblings.filter((f) => f.toLowerCase() === lower);
  if (caseInsensitive.length === 1) {
    return { status: "found", path: path.join(dir, caseInsensitive[0]) };
  }
  return { status: "not-found" };
}

type StageCheckOutcome =
  | { status: "skipped"; reason: string }
  | { status: "ok" }
  | { status: "failed"; problems: string[] };

const publicWasmDir = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "public",
  "wasm",
);
const stageBridgeOptions = {
  fetchWasmExecSource: async () =>
    readFileSync(path.join(publicWasmDir, "wasm_exec.js"), "utf-8"),
  fetchWasmBytes: async () =>
    new Uint8Array(readFileSync(path.join(publicWasmDir, "stage.wasm"))),
};

async function checkStageFile(defPath: string): Promise<StageCheckOutcome> {
  const defBytes = new Uint8Array(readFileSync(defPath));
  const result = await loadStage(defBytes, stageBridgeOptions);
  if (!result.ok) {
    // A real parse failure is `stage`'s own corpus scan's concern, not
    // this one's — this test only judges a *successfully parsed* stage's
    // rendering, so it skips rather than fails here.
    return { status: "skipped", reason: `failed to parse: ${result.error}` };
  }
  const stage = result.stage;
  // Backlog item 016: judge the same resolved size the real app renders
  // with (a raw 0x0 `.def` field falls back to MUGEN/Ikemen GO's 320x240
  // default), not the raw `.def` field — a `.def` genuinely omitting
  // `localcoord` is expected, no longer a degenerate stage.
  const referencedSprite = stage.bgDef.spriteFile;
  if (!referencedSprite) {
    return { status: "skipped", reason: "no sprite sheet reference" };
  }
  const sffLookup = resolveSiblingFileByBasename(
    path.dirname(defPath),
    referencedSprite,
  );
  if (sffLookup.status === "not-found") {
    return {
      status: "skipped",
      reason: `sprite sheet "${referencedSprite}" not found (or ambiguous) alongside the .def`,
    };
  }
  const sffBytes = new Uint8Array(readFileSync(sffLookup.path));
  const sheetResult = await loadSpriteSheet(sffBytes, stageBridgeOptions);
  if (!sheetResult.ok) {
    return {
      status: "skipped",
      reason: `sprite sheet failed to load: ${sheetResult.error}`,
    };
  }

  const elements: readonly BGElement[] = stage.elements ?? [];
  if (elements.length === 0) {
    return { status: "ok" };
  }

  const spriteMetaByKey = new Map<string, Sprite>();
  for (const group of sheetResult.spriteGroups) {
    for (const sprite of group.sprites) {
      spriteMetaByKey.set(spriteRequestKey(sprite.group, sprite.image), sprite);
    }
  }

  const requests = collectSpriteRequests(elements, stage.animations);
  const pixelResults = await resolveSpritePixels(
    sffBytes,
    requests,
    null,
    stageBridgeOptions,
  );
  const pixelsByKey = new Map<string, ResolvedSpritePixels>();
  requests.forEach(([group, image], index) => {
    const pixelResult = pixelResults[index];
    if (pixelResult?.ok) {
      pixelsByKey.set(spriteRequestKey(group, image), {
        pixels: pixelResult.pixels,
        width: pixelResult.width,
        height: pixelResult.height,
      });
    }
  });

  // Resolve tick 0 for every "anim" element with a matching animation
  // block, mirroring background-preview.ts's own first-render behavior —
  // a real stage's animated element must show a sensible frame immediately,
  // not just once Play is clicked.
  const resolvedSpriteByElementIndex = new Map<number, ResolvedFrame>();
  const requestable = elements
    .map((element, index) => ({ element, index }))
    .filter(({ element }) => element.type === "anim")
    .map(({ element, index }) => ({
      index,
      animation: stage.animations?.[String(element.actionNumber)],
    }))
    .filter(
      (entry): entry is { index: number; animation: BGAnimation } =>
        entry.animation !== undefined,
    );
  if (requestable.length > 0) {
    try {
      const animResult = await resolveAnimationFrames(
        requestable.map((entry) => ({
          animation: entry.animation,
          elapsedTicks: 0,
        })),
        stageBridgeOptions,
      );
      if (animResult.ok) {
        requestable.forEach((entry, i) => {
          const sprite = animResult.sprites[i];
          if (sprite) resolvedSpriteByElementIndex.set(entry.index, sprite);
        });
      }
    } catch {
      // Degrades the same way background-preview.ts does: leave whatever
      // was already resolved (nothing, at tick 0) rather than failing the
      // whole scan over a transient WASM-call failure.
    }
  }

  const animationStatusByElementIndex = classifyAnimationElements(
    elements,
    stage.animations,
    resolvedSpriteByElementIndex,
    spriteMetaByKey,
  );

  const sprites = spriteInfoByElement(
    elements,
    spriteMetaByKey,
    animationStatusByElementIndex,
    resolvedSpriteByElementIndex,
  );
  const placed = await placeBGElements(
    stage,
    0,
    gameWindowCamera(stage.bgDef, 0),
    GAME_VIEW,
    sprites,
    stageBridgeOptions,
  );
  if (!placed.ok) {
    return { status: "failed", problems: [`placeBGElements: ${placed.error}`] };
  }

  const problems: string[] = [];
  placed.placements.forEach((placement, index) => {
    const numbers = Object.values(placement).filter(
      (value): value is number => typeof value === "number",
    );
    if (!numbers.every(Number.isFinite)) {
      problems.push(
        `element "${elements[index]?.name ?? index}" (index ${index}): a placement number is not finite`,
      );
    }
  });
  const plan = buildDrawPlan(
    elements,
    spriteMetaByKey,
    pixelsByKey,
    placed.placements,
    1,
    animationStatusByElementIndex,
  );
  const spritesOnView = plan.filter(
    (command) =>
      command.kind === "sprite" &&
      command.x < GAME_VIEW.width &&
      command.x + command.width > 0 &&
      command.y < GAME_VIEW.height &&
      command.y + command.height > 0,
  );
  const hasPixels = elements.some((element, index) => {
    const info = sprites[index];
    return (
      (element.type === "normal" ||
        element.type === "parallax" ||
        element.type === "anim") &&
      info !== undefined &&
      info.width > 0 &&
      pixelsByKey.size > 0
    );
  });
  if (hasPixels && spritesOnView.length === 0) {
    problems.push("no sprite is drawn on the game's 320x240 view at its start");
  }

  return problems.length > 0
    ? { status: "failed", problems }
    : { status: "ok" };
}

describe("real stage corpus rendering sanity scan", () => {
  it.skipIf(!corpusDir)(
    "places every real corpus stage's layers with finite numbers and shows a sprite on the game's view",
    async () => {
      const defFiles = findDefFilesRecursively(corpusDir as string);
      expect(defFiles.length).toBeGreaterThan(0);

      const skipped: string[] = [];
      const failed: string[] = [];
      let checked = 0;

      for (const defPath of defFiles) {
        const outcome = await checkStageFile(defPath);
        const label = path.relative(corpusDir as string, defPath);
        if (outcome.status === "skipped") {
          skipped.push(`${label}: ${outcome.reason}`);
        } else {
          checked++;
          if (outcome.status === "failed") {
            failed.push(`${label}:\n  ${outcome.problems.join("\n  ")}`);
          }
        }
      }

      console.log(
        `corpus placement scan: ${defFiles.length} .def files under ${corpusDir} — ${checked} checked, ${skipped.length} skipped, ${failed.length} failed`,
      );
      if (skipped.length > 0) {
        console.log(`skipped:\n${skipped.join("\n")}`);
      }

      if (failed.length > 0) {
        throw new Error(
          `${failed.length} real corpus stage(s) produced an unusable placement:\n${failed.join("\n")}`,
        );
      }
    },
    120000,
  );
});
