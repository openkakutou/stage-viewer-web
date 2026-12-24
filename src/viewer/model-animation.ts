// Pure, three.js-free node animations of a 3D stage, played as Ikemen GO does
// (src/model.go:1310-1420 reading, 2623-2790 sampling and 2708-2765 stepping
// @ 54d4148a): every animation plays at once, one step being 1/60 s, each
// looping on its own length (the longest of its samplers), unless its extras
// say otherwise. Including its quirks: a channel shorter than its animation
// extrapolates its first two keys, and two rotation keys with a negative dot
// product take the inverse of the first one instead of its opposite.

export type AnimationPath = "translation" | "rotation" | "scale" | "weights";
export type Interpolation = "LINEAR" | "STEP" | "CUBICSPLINE";

export interface AnimationChannel {
  readonly node: number;
  readonly path: AnimationPath;
  readonly interpolation: Interpolation;
  readonly times: ArrayLike<number>;
  /** Components per key: 3 for translation and scale, 4 for rotation, the morph target count for weights. */
  readonly size: number;
  readonly values: ArrayLike<number>;
}

export interface AnimationData {
  readonly channels: readonly AnimationChannel[];
  /** Extras `enabled`: false only for the strings "0" and "false", as Ikemen GO compares them. */
  readonly enabled: boolean;
  /** Extras `loopCount`: negative for no limit. */
  readonly loopCount: number;
}

export interface SampledValue {
  readonly node: number;
  readonly path: AnimationPath;
  readonly values: number[];
}

const STEP_SECONDS = Math.fround(1 / 60);

/** Reads Ikemen GO's `enabled` and `loopCount` extras of an animation. */
export function readAnimationExtras(extras: unknown): {
  enabled: boolean;
  loopCount: number;
} {
  const result = { enabled: true, loopCount: -1 };
  if (typeof extras !== "object" || extras === null) return result;
  const record = extras as Record<string, unknown>;
  if (typeof record.loopCount === "number")
    result.loopCount = Math.trunc(record.loopCount);
  if (record.enabled === "0" || record.enabled === "false")
    result.enabled = false;
  return result;
}

function lastTime(channel: AnimationChannel): number {
  return channel.times[channel.times.length - 1] ?? 0;
}

/** The key the sample starts from: -1 before the first key, and 0 when the time is past the last one (the extrapolating quirk). */
function previousKey(times: ArrayLike<number>, time: number): number {
  for (let i = 0; i < times.length; i++) {
    if (time > 0 && time <= (times[i] ?? 0)) return i - 1;
  }
  return 0;
}

function sampleVectors(channel: AnimationChannel, time: number): number[] {
  const { times, size, values, interpolation } = channel;
  let previous = previousKey(times, time);
  const holds =
    interpolation === "STEP" || previous === -1 || times.length === 1;
  if (holds) {
    if (previous === -1) previous = 0;
    const base =
      interpolation === "CUBICSPLINE"
        ? previous * 3 * size + size
        : previous * size;
    return Array.from({ length: size }, (_, i) => values[base + i] ?? 0);
  }
  const t0 = times[previous] ?? 0;
  const delta = (times[previous + 1] ?? 0) - t0;
  const rate = (time - t0) / delta;
  if (interpolation === "LINEAR") {
    return Array.from({ length: size }, (_, i) => {
      const a = values[previous * size + i] ?? 0;
      const b = values[(previous + 1) * size + i] ?? 0;
      return a * (1 - rate) + b * rate;
    });
  }
  const square = rate * rate;
  const cube = square * rate;
  return Array.from({ length: size }, (_, i) => {
    const at = (key: number, part: number) =>
      values[key * 3 * size + part * size + i] ?? 0;
    return (
      (2 * cube - 3 * square + 1) * at(previous, 1) +
      delta * (cube - 2 * square + rate) * at(previous, 2) +
      (-2 * cube + 3 * square) * at(previous + 1, 1) +
      delta * (cube - square) * at(previous + 1, 0)
    );
  });
}

type Quat = [number, number, number, number]; // x, y, z, w

function dot(a: Quat, b: Quat): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
}

function normalized(q: Quat): Quat {
  const length = Math.sqrt(dot(q, q));
  if (length === 0) return [0, 0, 0, 1];
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length];
}

/** mathgl's `QuatSlerp`: normalizes both, then nlerp when nearly equal, else a rotation toward the part of `b` orthogonal to `a`. */
function slerp(a0: Quat, b0: Quat, amount: number): Quat {
  const a = normalized(a0);
  const b = normalized(b0);
  let d = dot(a, b);
  if (d > 0.9995) {
    return normalized([
      a[0] + (b[0] - a[0]) * amount,
      a[1] + (b[1] - a[1]) * amount,
      a[2] + (b[2] - a[2]) * amount,
      a[3] + (b[3] - a[3]) * amount,
    ]);
  }
  d = Math.min(1, Math.max(-1, d));
  const theta = Math.acos(d) * amount;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const rel = normalized([
    b[0] - a[0] * d,
    b[1] - a[1] * d,
    b[2] - a[2] * d,
    b[3] - a[3] * d,
  ]);
  return [
    a[0] * c + rel[0] * s,
    a[1] * c + rel[1] * s,
    a[2] * c + rel[2] * s,
    a[3] * c + rel[3] * s,
  ];
}

function sampleRotation(channel: AnimationChannel, time: number): number[] {
  const { times, values, interpolation } = channel;
  const previous = previousKey(times, time);
  if (interpolation !== "LINEAR" || previous === -1 || times.length === 1) {
    return sampleVectors(channel, time);
  }
  const rate =
    (time - (times[previous] ?? 0)) /
    ((times[previous + 1] ?? 0) - (times[previous] ?? 0));
  const key = (k: number): Quat => [
    values[k * 4] ?? 0,
    values[k * 4 + 1] ?? 0,
    values[k * 4 + 2] ?? 0,
    values[k * 4 + 3] ?? 1,
  ];
  let first = key(previous);
  const second = key(previous + 1);
  if (dot(first, second) < 0) {
    // Ikemen GO takes the inverse (conjugate over the squared length), not the opposite.
    const squared = dot(first, first);
    first = [
      -first[0] / squared,
      -first[1] / squared,
      -first[2] / squared,
      first[3] / squared,
    ];
  }
  return slerp(first, second, rate);
}

/** The state of the animations of one model: a clock per animation. */
export class AnimationPlayer {
  private readonly times: number[];
  private readonly loops: number[];
  private readonly durations: number[];

  constructor(private readonly animations: readonly AnimationData[]) {
    this.times = animations.map(() => 0);
    this.loops = animations.map(() => 0);
    this.durations = animations.map((animation) =>
      animation.channels.reduce(
        (longest, channel) => Math.max(longest, lastTime(channel)),
        0,
      ),
    );
  }

  /** The length in ticks of the longest enabled animation that loops for ever, or `null` when there is none. */
  loopTicks(): number | null {
    let longest = 0;
    this.animations.forEach((animation, index) => {
      if (!animation.enabled || animation.loopCount >= 0) return;
      longest = Math.max(longest, this.durations[index] ?? 0);
    });
    if (longest <= 0) return null;
    return Math.round(longest * 60);
  }

  /** Back to the first step: every clock at 0, as `model.reset` does. */
  reset(): void {
    this.times.fill(0);
    this.loops.fill(0);
  }

  /** Advances every enabled animation by one 1/60 s step. */
  step(): void {
    this.animations.forEach((animation, index) => {
      if (!animation.enabled) return;
      const duration = this.durations[index] ?? 0;
      let time = Math.fround((this.times[index] ?? 0) + STEP_SECONDS);
      let loops = this.loops[index] ?? 0;
      while (
        time >= duration &&
        duration > 0 &&
        (animation.loopCount < 0 || loops < animation.loopCount)
      ) {
        time = Math.fround(time - duration);
        loops += 1;
      }
      const ticks = 60 * time;
      if (Math.abs(ticks - Math.floor(ticks)) < 0.001) {
        time = Math.fround(Math.floor(ticks) / 60);
      } else if (Math.abs(ticks - Math.ceil(ticks)) < 0.001) {
        time = Math.fround(Math.ceil(ticks) / 60);
      }
      if (time >= duration && duration > 0) time = duration;
      this.times[index] = time;
      this.loops[index] = loops;
    });
  }

  /** The value of every channel of every enabled animation at its clock, once a step has run (before the first one the nodes keep their own). */
  sample(): SampledValue[] {
    const sampled: SampledValue[] = [];
    this.animations.forEach((animation, index) => {
      const time = this.times[index] ?? 0;
      if (!animation.enabled || time === 0) return;
      for (const channel of animation.channels) {
        const values =
          channel.path === "rotation"
            ? sampleRotation(channel, time)
            : sampleVectors(channel, time);
        sampled.push({ node: channel.node, path: channel.path, values });
      }
    });
    return sampled;
  }
}
