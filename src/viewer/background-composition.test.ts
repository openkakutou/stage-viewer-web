import { describe, expect, it } from "vitest";
import type {
  BGAnimation,
  BGElement,
  BGPlacement,
  DrawnLayer,
} from "../wasm/types.ts";
import {
  INITIAL_PLAYBACK_STATE,
  MAX_DELTA_MS,
  TICK_RATE_HZ,
  advancePlayback,
  buildDrawPlan,
  collectSpriteRequests,
  firstPictureFirst,
  placementBox,
  resolveLocalCoordSize,
  scalePlacement,
  spriteRequestKey,
  stepPlayback,
} from "./background-composition.ts";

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
  it("advances elapsedTicksExact in proportion to real elapsed time, at the fixed tick rate", () => {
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
  });

  it("plays at a speed: 50 ms is 3 ticks at 1, 0.75 at a quarter, 1.5 at a half and 6 at double", () => {
    const at = (rate: number) =>
      advancePlayback(INITIAL_PLAYBACK_STATE, 50, rate).elapsedTicksExact;

    expect(at(1)).toBeCloseTo(3, 6);
    expect(at(0.25)).toBeCloseTo(0.75, 6);
    expect(at(0.5)).toBeCloseTo(1.5, 6);
    expect(at(2)).toBeCloseTo(6, 6);
  });

  it("clamps the gap before the speed: a backgrounded tab at double goes 12 ticks, not more", () => {
    const next = advancePlayback(INITIAL_PLAYBACK_STATE, 60_000, 2);

    expect(next.elapsedTicksExact).toBeCloseTo(12, 6);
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
  });
});

describe("playback and the camera", () => {
  it("holds nothing but the tick: playing a stage never moves its camera", () => {
    const next = advancePlayback(INITIAL_PLAYBACK_STATE, MAX_DELTA_MS);

    expect(Object.keys(next)).toEqual(["elapsedTicksExact"]);
  });
});

describe("stepPlayback", () => {
  it("moves to the start of the next whole tick, so a step always shows a new image", () => {
    expect(stepPlayback({ elapsedTicksExact: 2.7 }).elapsedTicksExact).toBe(3);
    expect(stepPlayback({ elapsedTicksExact: 5 }).elapsedTicksExact).toBe(6);
    expect(stepPlayback(INITIAL_PLAYBACK_STATE).elapsedTicksExact).toBe(1);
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

describe("buildDrawPlan", () => {
  const decodedByKey = new Map([
    ["0,0", { image: new Uint8Array(40 * 20 * 4), width: 40, height: 20 }],
  ]);
  const opaque = { mode: "none" as const, src: 255, dst: 0, masked: true };

  function layer(overrides: Partial<DrawnLayer> = {}): DrawnLayer {
    return {
      index: 0,
      group: 0,
      image: 0,
      placeholder: false,
      placement: placement(),
      blend: opaque,
      ...overrides,
    };
  }

  it("draws the layers in the order the module gave them, each at the box it placed", () => {
    const plan = buildDrawPlan(
      [
        layer({ index: 2, placement: placement({ x: 3 }) }),
        layer({ index: 0, placement: placement({ x: 1 }) }),
        layer({ index: 1, placement: placement({ x: 2 }) }),
      ],
      decodedByKey,
      1,
    );

    expect(plan.map((c) => [c.elementIndex, c.x])).toEqual([
      [2, 3],
      [0, 1],
      [1, 2],
    ]);
  });

  it("scales the placement to the canvas: factor 4 turns 10,20 of 40x20 into 40,80 of 160x80", () => {
    const [command] = buildDrawPlan([layer()], decodedByKey, 4);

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

  it("draws nothing for a layer the module marks as not drawn, and nothing for an empty answer", () => {
    expect(
      buildDrawPlan(
        [layer({ placement: placement({ drawn: false }) })],
        decodedByKey,
        1,
      ),
    ).toEqual([]);
    expect(buildDrawPlan([], decodedByKey, 1)).toEqual([]);
  });

  it("makes a placeholder of the placed box when the module says the sprite is not in the sheet", () => {
    const plan = buildDrawPlan(
      [
        layer({
          placeholder: true,
          placement: placement({ x: 7, bottomX: 7 }),
        }),
      ],
      decodedByKey,
      1,
    );

    expect(plan).toEqual([
      {
        kind: "placeholder",
        elementIndex: 0,
        x: 7,
        y: 20,
        width: 40,
        height: 20,
      },
    ]);
  });

  it("makes a placeholder of the placed box when the sprite's pixels were not decoded", () => {
    const plan = buildDrawPlan(
      [layer({ group: 1, image: 2 })],
      decodedByKey,
      1,
    );

    expect(plan.map((c) => [c.kind, c.x])).toEqual([["placeholder", 10]]);
  });

  it("gives each sprite command the blend of its own layer", () => {
    const add = { mode: "add" as const, src: 156, dst: 255, masked: true };
    const plan = buildDrawPlan(
      [layer({ index: 0 }), layer({ index: 1, blend: add })],
      decodedByKey,
      1,
    );

    expect(plan.map((c) => (c.kind === "sprite" ? c.blend : null))).toEqual([
      opaque,
      add,
    ]);
  });
});

describe("firstPictureFirst", () => {
  const view = { width: 320, height: 240 };
  function drawn(
    image: number,
    place: Partial<DrawnLayer["placement"]> = {},
  ): DrawnLayer {
    return {
      index: image,
      group: 0,
      image,
      placeholder: false,
      blend: { mode: "none", src: 255, dst: 0, masked: true },
      placement: {
        drawn: true,
        x: 0,
        y: 0,
        width: 40,
        height: 20,
        bottomX: 0,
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
        ...place,
      },
    };
  }

  it("asks for what is in sight first, back to front, then for what is drawn out of sight, then for the rest", () => {
    const requests: [number, number][] = [
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4],
    ];
    const offView = { x: 400, bottomX: 400 };

    const order = firstPictureFirst(
      requests,
      [drawn(4), drawn(2, offView), drawn(3)],
      view,
    );

    expect(order).toEqual([
      [0, 4],
      [0, 3],
      [0, 2],
      [0, 1],
    ]);
  });

  it("counts a tiled layer as in sight wherever its first copy is", () => {
    const tiled = { x: -90, bottomX: -90, countX: 10 };

    const order = firstPictureFirst(
      [
        [0, 1],
        [0, 2],
      ],
      [drawn(2, tiled)],
      view,
    );

    expect(order[0]).toEqual([0, 2]);
  });

  it("asks once for a sprite two layers show, and never for one that was not requested", () => {
    const order = firstPictureFirst(
      [[0, 1]],
      [drawn(1), drawn(1), drawn(9)],
      view,
    );

    expect(order).toEqual([[0, 1]]);
  });
});
