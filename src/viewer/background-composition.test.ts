import { describe, expect, it } from "vitest";
import type { Sprite } from "../wasm/types.ts";
import type {
  BGAnimation,
  BGCtrlState,
  BGElement,
  BGPlacement,
} from "../wasm/types.ts";
import {
  DEFAULT_BLEND,
  INITIAL_PLAYBACK_STATE,
  MAX_DELTA_MS,
  PLACEHOLDER_SIZE,
  TICK_RATE_HZ,
  advancePlayback,
  blendDependsOnTicks,
  buildDrawPlan,
  classifyAnimationElements,
  collectSpriteRequests,
  placementBox,
  resolveElementAction,
  resolveLocalCoordSize,
  scalePlacement,
  sortElementsForComposition,
  spriteInfoByElement,
  spriteRequestKey,
  stepAnimClock,
} from "./background-composition.ts";

function sprite(overrides: Partial<Sprite> = {}): Sprite {
  return {
    group: 0,
    image: 0,
    width: 40,
    height: 20,
    axisX: 0,
    axisY: 0,
    palette: 0,
    ...overrides,
  };
}

function element(overrides: Partial<BGElement> = {}): BGElement {
  return {
    name: "el",
    type: "normal",
    sprite: { group: 0, image: 0 },
    actionNumber: 0,
    layerNo: 0,
    startX: 0,
    startY: 0,
    deltaX: 0,
    deltaY: 0,
    tileX: 0,
    tileY: 0,
    tileSpacingX: 0,
    tileSpacingY: 0,
    ...overrides,
  };
}

function animation(overrides: Partial<BGAnimation> = {}): BGAnimation {
  return {
    frames: [{ sprite: { group: 0, image: 0 }, time: 10 }],
    loopStart: 0,
    ...overrides,
  };
}

describe("advancePlayback", () => {
  it("advances cameraX and elapsedTicksExact in proportion to real elapsed time, at the fixed tick rate", () => {
    const halfSecondMs = MAX_DELTA_MS / 2;

    const next = advancePlayback(INITIAL_PLAYBACK_STATE, halfSecondMs);

    expect(next.elapsedTicksExact).toBeCloseTo(
      (halfSecondMs / 1000) * TICK_RATE_HZ,
      5,
    );
  });

  it("produces the same end state for many small steps as for one large step covering the same total time", () => {
    const totalMs = MAX_DELTA_MS - 20;
    const manySmallSteps = Array.from(
      { length: 60 },
      () => totalMs / 60,
    ).reduce(
      (state, deltaMs) => advancePlayback(state, deltaMs),
      INITIAL_PLAYBACK_STATE,
    );
    const oneBigStep = advancePlayback(INITIAL_PLAYBACK_STATE, totalMs);

    expect(manySmallSteps.elapsedTicksExact).toBeCloseTo(
      oneBigStep.elapsedTicksExact,
      5,
    );
    expect(manySmallSteps.cameraX).toBeCloseTo(oneBigStep.cameraX, 5);
  });

  it("clamps an unusually large delta (e.g. a backgrounded tab resuming) to MAX_DELTA_MS instead of jumping ahead", () => {
    const hugeGapMs = MAX_DELTA_MS * 100;

    const next = advancePlayback(INITIAL_PLAYBACK_STATE, hugeGapMs);
    const clampedOnly = advancePlayback(INITIAL_PLAYBACK_STATE, MAX_DELTA_MS);

    expect(next.elapsedTicksExact).toBeCloseTo(
      clampedOnly.elapsedTicksExact,
      5,
    );
  });

  it("never advances backwards for a zero or negative delta", () => {
    const next = advancePlayback(INITIAL_PLAYBACK_STATE, 0);

    expect(next.elapsedTicksExact).toBe(
      INITIAL_PLAYBACK_STATE.elapsedTicksExact,
    );
    expect(next.cameraX).toBe(INITIAL_PLAYBACK_STATE.cameraX);
  });
});

describe("classifyAnimationElements", () => {
  it("classifies an anim element with no matching action-number block as no-animation", () => {
    const el = element({ type: "anim", actionNumber: 200 });

    const statuses = classifyAnimationElements(
      [el],
      null,
      new Map(),
      new Map(),
    );

    expect(statuses.get(0)).toEqual({ kind: "no-animation" });
  });

  it("classifies a blank-sentinel resolution as blank, not an error", () => {
    const el = element({ type: "anim", actionNumber: 200 });
    const animations = { "200": animation() };
    const resolved = new Map([[0, { group: -1, image: -1 }]]);

    const statuses = classifyAnimationElements(
      [el],
      animations,
      resolved,
      new Map(),
    );

    expect(statuses.get(0)).toEqual({ kind: "blank" });
  });

  it("classifies a resolved sprite absent from the sheet as unresolved-sprite", () => {
    const el = element({ type: "anim", actionNumber: 200 });
    const animations = { "200": animation() };
    const resolved = new Map([[0, { group: 9, image: 9 }]]);

    const statuses = classifyAnimationElements(
      [el],
      animations,
      resolved,
      new Map(),
    );

    expect(statuses.get(0)).toEqual({
      kind: "unresolved-sprite",
      sprite: { group: 9, image: 9 },
    });
  });

  it("classifies a resolved sprite present in the sheet as resolved", () => {
    const el = element({ type: "anim", actionNumber: 200 });
    const animations = { "200": animation() };
    const resolved = new Map([[0, { group: 0, image: 0 }]]);
    const meta = new Map([[spriteRequestKey(0, 0), sprite()]]);

    const statuses = classifyAnimationElements(
      [el],
      animations,
      resolved,
      meta,
    );

    expect(statuses.get(0)).toEqual({
      kind: "resolved",
      sprite: { group: 0, image: 0 },
    });
  });

  it("does not classify normal/parallax elements at all", () => {
    const el = element({ type: "normal" });

    const statuses = classifyAnimationElements(
      [el],
      null,
      new Map(),
      new Map(),
    );

    expect(statuses.has(0)).toBe(false);
  });
});

describe("sortElementsForComposition", () => {
  it("draws layer 0 (behind) before layer 1 (in front)", () => {
    const back = element({ name: "back", layerNo: 0 });
    const front = element({ name: "front", layerNo: 1 });

    const order = sortElementsForComposition([front, back]);

    expect(order.map((e) => e.name)).toEqual(["back", "front"]);
  });

  it("preserves original file order among elements sharing the same layer", () => {
    const a = element({ name: "a", layerNo: 0 });
    const b = element({ name: "b", layerNo: 0 });
    const c = element({ name: "c", layerNo: 0 });

    const order = sortElementsForComposition([c, a, b]);

    expect(order.map((e) => e.name)).toEqual(["c", "a", "b"]);
  });

  it("does not mutate the input array", () => {
    const input = [
      element({ name: "front", layerNo: 1 }),
      element({ name: "back", layerNo: 0 }),
    ];
    const originalOrder = input.map((e) => e.name);

    sortElementsForComposition(input);

    expect(input.map((e) => e.name)).toEqual(originalOrder);
  });
});

describe("spriteRequestKey", () => {
  it("produces the same key for the same group/image pair", () => {
    expect(spriteRequestKey(1, 2)).toBe(spriteRequestKey(1, 2));
  });

  it("produces distinct keys for distinct pairs, including a group/image swap", () => {
    expect(spriteRequestKey(1, 2)).not.toBe(spriteRequestKey(2, 1));
  });
});

describe("collectSpriteRequests", () => {
  it("collects one request per distinct sprite reference used by normal/parallax elements", () => {
    const elements = [
      element({ type: "normal", sprite: { group: 0, image: 0 } }),
      element({ type: "parallax", sprite: { group: 1, image: 3 } }),
    ];

    const requests = collectSpriteRequests(elements);

    expect(requests).toEqual(
      expect.arrayContaining([
        [0, 0],
        [1, 3],
      ]),
    );
    expect(requests).toHaveLength(2);
  });

  it("deduplicates the same sprite reference shared by multiple elements", () => {
    const elements = [
      element({ sprite: { group: 0, image: 0 } }),
      element({ sprite: { group: 0, image: 0 } }),
    ];

    expect(collectSpriteRequests(elements)).toEqual([[0, 0]]);
  });

  it("excludes an anim element's own static sprite field, which is unused for that type", () => {
    const elements = [
      element({
        type: "anim",
        actionNumber: 5,
        sprite: { group: 0, image: 0 },
      }),
    ];

    expect(collectSpriteRequests(elements)).toEqual([]);
  });

  it("includes every distinct sprite referenced by an anim element's matching animation frames", () => {
    const elements = [element({ type: "anim", actionNumber: 200 })];
    const animations = {
      "200": animation({
        frames: [
          { sprite: { group: 0, image: 0 }, time: 10 },
          { sprite: { group: 0, image: 1 }, time: 5 },
        ],
      }),
    };

    const requests = collectSpriteRequests(elements, animations);

    expect(requests).toEqual(
      expect.arrayContaining([
        [0, 0],
        [0, 1],
      ]),
    );
    expect(requests).toHaveLength(2);
  });

  it("contributes no request for an anim element whose action number has no matching block", () => {
    const elements = [element({ type: "anim", actionNumber: 999 })];
    const animations = { "200": animation() };

    expect(collectSpriteRequests(elements, animations)).toEqual([]);
  });

  it("deduplicates a sprite shared between a static element and an animation frame", () => {
    const elements = [
      element({ type: "normal", sprite: { group: 0, image: 0 } }),
      element({ type: "anim", actionNumber: 200 }),
    ];
    const animations = {
      "200": animation({
        frames: [{ sprite: { group: 0, image: 0 }, time: 10 }],
      }),
    };

    expect(collectSpriteRequests(elements, animations)).toEqual([[0, 0]]);
  });
});

describe("resolveLocalCoordSize", () => {
  it("passes through a declared positive localcoord unchanged", () => {
    expect(
      resolveLocalCoordSize({ localCoordWidth: 640, localCoordHeight: 480 }),
    ).toEqual({
      width: 640,
      height: 480,
    });
  });

  it("defaults a zero-value localcoord (stage's own zero-value when [StageInfo] omits localcoord entirely) to MUGEN/Ikemen's 320x240", () => {
    expect(
      resolveLocalCoordSize({ localCoordWidth: 0, localCoordHeight: 0 }),
    ).toEqual({
      width: 320,
      height: 240,
    });
  });

  it("defaults only the dimension that is degenerate, keeping the other one declared", () => {
    expect(
      resolveLocalCoordSize({ localCoordWidth: 640, localCoordHeight: 0 }),
    ).toEqual({ width: 640, height: 240 });
  });

  it("defaults a negative or non-numeric (NaN) localcoord dimension the same way as zero", () => {
    expect(
      resolveLocalCoordSize({
        localCoordWidth: -10,
        localCoordHeight: Number.NaN,
      }),
    ).toEqual({ width: 320, height: 240 });
  });
});

function ctrlState(overrides: Partial<BGCtrlState> = {}): BGCtrlState {
  return {
    name: "el",
    visible: true,
    enabled: true,
    offsetX: 0,
    offsetY: 0,
    animAction: -1,
    ...overrides,
  };
}

describe("resolveElementAction", () => {
  const animations = { "200": animation(), "300": animation() };
  const torch = element({ type: "anim", actionNumber: 200 });

  it("keeps the element's own action when the controllers do not override it", () => {
    expect(resolveElementAction(torch, ctrlState(), animations)).toBe(200);
    expect(resolveElementAction(torch, undefined, animations)).toBe(200);
  });

  it("uses the overriding action when an animation block exists for it", () => {
    expect(
      resolveElementAction(torch, ctrlState({ animAction: 300 }), animations),
    ).toBe(300);
  });

  it("keeps the own action when the overriding action has no animation block", () => {
    expect(
      resolveElementAction(torch, ctrlState({ animAction: 999 }), animations),
    ).toBe(200);
  });
});

describe("stepAnimClock", () => {
  it("keeps the same base tick while the action is unchanged", () => {
    expect(
      stepAnimClock({ action: 200, baseTick: 0 }, 200, true, 12, 11),
    ).toEqual({ action: 200, baseTick: 0 });
  });

  it("restarts from the current tick when the action changes", () => {
    expect(
      stepAnimClock({ action: 200, baseTick: 0 }, 300, true, 30, 29),
    ).toEqual({ action: 300, baseTick: 30 });
  });

  it("restarts at the current tick on an action change even while the element is disabled", () => {
    expect(
      stepAnimClock({ action: 200, baseTick: 3 }, 300, false, 14, 10),
    ).toEqual({ action: 300, baseTick: 14 });
  });

  it("freezes the animation while the element is disabled by pushing the base tick forward", () => {
    // 4 ticks elapsed disabled: the animation must resume where it stopped.
    expect(
      stepAnimClock({ action: 200, baseTick: 3 }, 200, false, 14, 10),
    ).toEqual({ action: 200, baseTick: 7 });
  });
});

describe("collectSpriteRequests with every action requested", () => {
  it("includes the frames of actions no element plays itself, for an anim element to switch to", () => {
    const el = element({ type: "anim", actionNumber: 200 });
    const animations = {
      "200": animation({
        frames: [{ sprite: { group: 0, image: 0 }, time: 5 }],
      }),
      "300": animation({
        frames: [{ sprite: { group: 0, image: 1 }, time: 5 }],
      }),
    };

    expect(collectSpriteRequests([el], animations)).toEqual([[0, 0]]);
    expect(collectSpriteRequests([el], animations, true)).toEqual([
      [0, 0],
      [0, 1],
    ]);
  });
});

describe("classifyAnimationElements with an overriding action", () => {
  it("classifies against the overriding action's block instead of the element's own", () => {
    const el = element({ type: "anim", actionNumber: 999 });
    const animations = { "300": animation() };
    const resolved = new Map([[0, { group: 0, image: 0 }]]);
    const meta = new Map([[spriteRequestKey(0, 0), sprite()]]);

    const statuses = classifyAnimationElements(
      [el],
      animations,
      resolved,
      meta,
      new Map([[0, 300]]),
    );

    expect(statuses.get(0)).toEqual({
      kind: "resolved",
      sprite: { group: 0, image: 0 },
    });
  });
});

describe("blendDependsOnTicks", () => {
  const frame = (blend?: string) => ({
    sprite: { group: 0, image: 0 },
    time: 5,
    blend,
  });

  it("is true when a frame of the animation has a transparency of its own", () => {
    expect(
      blendDependsOnTicks({
        frames: [frame(), frame("AS64D192")],
        loopStart: 0,
      }),
    ).toBe(true);
  });

  it("is false when no frame writes one, whether the field is empty or missing", () => {
    expect(
      blendDependsOnTicks({ frames: [frame(""), frame()], loopStart: 0 }),
    ).toBe(false);
  });

  it("is false without an animation", () => {
    expect(blendDependsOnTicks(null)).toBe(false);
    expect(blendDependsOnTicks(undefined)).toBe(false);
  });
});

function placement(overrides: Partial<BGPlacement> = {}): BGPlacement {
  return {
    drawn: true,
    x: 10,
    y: 20,
    width: 40,
    height: 20,
    bottomX: 10,
    bottomWidth: 40,
    firstX: 0,
    countX: 1,
    stepX: 40,
    bottomStepX: 40,
    firstY: 0,
    countY: 1,
    stepY: 20,
    clipX: 0,
    clipY: 0,
    clipW: 320,
    clipH: 240,
    ...overrides,
  };
}

describe("scalePlacement", () => {
  it("multiplies every length by the factor and leaves the tile indices and the flag alone", () => {
    const scaled = scalePlacement(
      placement({ firstX: -2, countX: 5, bottomX: 12, stepX: 30 }),
      4,
    );

    expect(scaled).toMatchObject({
      drawn: true,
      x: 40,
      y: 80,
      width: 160,
      height: 80,
      bottomX: 48,
      bottomWidth: 160,
      stepX: 120,
      bottomStepX: 160,
      stepY: 80,
      clipW: 1280,
      clipH: 960,
      firstX: -2,
      countX: 5,
    });
  });
});

describe("placementBox", () => {
  it("is the quad's rectangle for a plain sprite", () => {
    expect(placementBox(placement())).toEqual({
      x: 10,
      y: 20,
      width: 40,
      height: 20,
    });
  });

  it("covers both edges of a trapezoid: top 10..50, bottom -5..35 gives -5..50", () => {
    expect(placementBox(placement({ bottomX: -5, bottomWidth: 40 }))).toEqual({
      x: -5,
      y: 20,
      width: 55,
      height: 20,
    });
  });

  it("follows a mirrored sprite, whose width is negative, to its left edge", () => {
    expect(
      placementBox(
        placement({ x: 50, width: -40, bottomX: 50, bottomWidth: -40 }),
      ),
    ).toEqual({
      x: 10,
      y: 20,
      width: 40,
      height: 20,
    });
  });
});

describe("spriteInfoByElement", () => {
  const metaByKey = new Map([
    ["0,0", sprite({ width: 40, height: 20, axisX: 5, axisY: 7 })],
    [
      "1,2",
      sprite({ group: 1, image: 2, width: 8, height: 9, axisX: 1, axisY: 2 }),
    ],
  ]);
  const nothing = {
    width: 0,
    height: 0,
    axisX: 0,
    axisY: 0,
    offsetX: 0,
    offsetY: 0,
    flipH: false,
    flipV: false,
  };

  it("gives the size and axis of the sprite a normal element shows", () => {
    expect(
      spriteInfoByElement([element()], metaByKey, new Map(), new Map()),
    ).toEqual([{ ...nothing, width: 40, height: 20, axisX: 5, axisY: 7 }]);
  });

  it("gives an animated element its current frame's sprite with the frame's offset and flips", () => {
    const anim = element({ type: "anim", actionNumber: 3 });
    const info = spriteInfoByElement(
      [anim],
      metaByKey,
      new Map([[0, { kind: "resolved", sprite: { group: 1, image: 2 } }]]),
      new Map([
        [
          0,
          {
            group: 1,
            image: 2,
            offsetX: 4,
            offsetY: -3,
            flipH: true,
            flipV: false,
          },
        ],
      ]),
    );

    expect(info).toEqual([
      {
        width: 8,
        height: 9,
        axisX: 1,
        axisY: 2,
        offsetX: 4,
        offsetY: -3,
        flipH: true,
        flipV: false,
      },
    ]);
  });

  it("gives a 32 by 32 box with its axis in the middle to a placeholder: no animation, or a sprite the sheet lacks", () => {
    const box = {
      ...nothing,
      width: PLACEHOLDER_SIZE,
      height: PLACEHOLDER_SIZE,
      axisX: 16,
      axisY: 16,
    };
    expect(
      spriteInfoByElement(
        [element({ type: "anim" })],
        metaByKey,
        new Map(),
        new Map(),
      ),
    ).toEqual([box]);
    expect(
      spriteInfoByElement(
        [element({ sprite: { group: 9, image: 9 } })],
        metaByKey,
        new Map(),
        new Map(),
      ),
    ).toEqual([box]);
  });

  it("gives nothing to place to an animated element on the blank frame", () => {
    expect(
      spriteInfoByElement(
        [element({ type: "anim" })],
        metaByKey,
        new Map([[0, { kind: "blank" }]]),
        new Map(),
      ),
    ).toEqual([nothing]);
  });
});

describe("buildDrawPlan", () => {
  const metaByKey = new Map([["0,0", sprite()]]);
  const pixelsByKey = new Map([
    ["0,0", { pixels: new Uint8Array(40 * 20 * 4), width: 40, height: 20 }],
  ]);

  it("draws back to front by layerNo, file order within a layer, each at the box the module placed", () => {
    const plan = buildDrawPlan(
      [
        element({ name: "front", layerNo: 1 }),
        element({ name: "back-1" }),
        element({ name: "back-2" }),
      ],
      metaByKey,
      pixelsByKey,
      [placement({ x: 1 }), placement({ x: 2 }), placement({ x: 3 })],
      1,
    );

    expect(plan.map((c) => [c.elementIndex, c.x])).toEqual([
      [1, 2],
      [2, 3],
      [0, 1],
    ]);
  });

  it("scales the placement to the canvas: factor 4 turns 10,20 of 40x20 into 40,80 of 160x80", () => {
    const [command] = buildDrawPlan(
      [element()],
      metaByKey,
      pixelsByKey,
      [placement()],
      4,
    );

    expect(command).toMatchObject({
      kind: "sprite",
      x: 40,
      y: 80,
      width: 160,
      height: 80,
      pixelWidth: 40,
      pixelHeight: 20,
    });
    expect(command?.kind === "sprite" ? command.placement.stepX : 0).toBe(160);
  });

  it("draws nothing for an element the module does not draw", () => {
    const plan = buildDrawPlan(
      [element({ name: "hidden" }), element({ name: "shown" })],
      metaByKey,
      pixelsByKey,
      [placement({ drawn: false }), placement()],
      1,
    );

    expect(plan.map((c) => c.elementIndex)).toEqual([1]);
  });

  it("draws nothing for dummy, video and untyped elements, and for elements without a placement", () => {
    const plan = buildDrawPlan(
      [element({ type: "dummy" as never }), element()],
      metaByKey,
      pixelsByKey,
      [placement()],
      1,
    );

    expect(plan).toEqual([]);
  });

  it("makes an animated element without an animation a placeholder, and draws nothing for the blank frame", () => {
    const plan = buildDrawPlan(
      [element({ type: "anim" }), element({ type: "anim", actionNumber: 1 })],
      metaByKey,
      pixelsByKey,
      [placement(), placement()],
      1,
      new Map([[1, { kind: "blank" }]]),
    );

    expect(plan).toEqual([
      {
        kind: "placeholder",
        elementIndex: 0,
        x: 10,
        y: 20,
        width: 40,
        height: 20,
      },
    ]);
  });

  it("makes a reference the sheet lacks, or whose pixels failed to decode, a placeholder of the placed box", () => {
    const plan = buildDrawPlan(
      [
        element({ sprite: { group: 9, image: 9 } }),
        element({ sprite: { group: 1, image: 2 } }),
      ],
      new Map([...metaByKey, ["1,2", sprite({ group: 1, image: 2 })]]),
      pixelsByKey,
      [placement(), placement({ x: 100, bottomX: 100 })],
      1,
    );

    expect(plan.map((c) => [c.kind, c.x])).toEqual([
      ["placeholder", 10],
      ["placeholder", 100],
    ]);
  });

  it("follows a resolved animation frame", () => {
    const plan = buildDrawPlan(
      [element({ type: "anim", actionNumber: 1 })],
      metaByKey,
      pixelsByKey,
      [placement()],
      1,
      new Map([[0, { kind: "resolved", sprite: { group: 0, image: 0 } }]]),
    );

    expect(plan[0]?.kind).toBe("sprite");
  });

  it("gives each sprite command the blend of its own element", () => {
    const plan = buildDrawPlan(
      [element({ name: "sky" }), element({ name: "grade" })],
      metaByKey,
      pixelsByKey,
      [placement(), placement()],
      1,
      new Map(),
      new Map([[1, { mode: "add", src: 156, dst: 255, masked: true }]]),
    );

    expect(plan.map((c) => (c.kind === "sprite" ? c.blend : null))).toEqual([
      DEFAULT_BLEND,
      { mode: "add", src: 156, dst: 255, masked: true },
    ]);
  });

  it("draws a layer whose blend is unknown opaque with palette index 0 transparent, as before blends existed", () => {
    expect(DEFAULT_BLEND).toEqual({
      mode: "none",
      src: 255,
      dst: 0,
      masked: true,
    });
  });
});
