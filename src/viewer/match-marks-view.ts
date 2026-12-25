// Draws the match's marks (`match-marks.ts`) over the stage, which the pointer
// goes through: an SVG on the game's 320 by 240 view, each line drawn on a
// wider dark one so that it shows on any picture, and their names as text of
// the page, the same size however small the stage is.
import { t } from "../i18n/i18n.ts";
import { GAME_VIEW } from "./background-camera.ts";
import type { MatchMarks } from "./match-marks.ts";

export interface MatchMarksView {
  element: HTMLElement;
  show(marks: MatchMarks): void;
}

/** The size of Kung Fu Man standing, `size.height` and twice `size.ground.front`: the stand-in's box. */
const FIGHTER_HEIGHT = 60;
const FIGHTER_WIDTH = 32;

/** How far down the view the ground may be with its name still fitting under it. */
const ROOM_UNDER_GROUND = 0.9;

const SVG = "http://www.w3.org/2000/svg";

function svgElement<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, String(value));
  }
  return element;
}

/** A path drawn twice: the wide one behind it, then the line. */
function outlined(path: string, className: string): SVGElement[] {
  return ["halo", "line"].map((part) =>
    svgElement("path", {
      d: path,
      class: `match-marks__${part} match-marks__${part}--${className}`,
    }),
  );
}

/** A name whose `side` is at `x` and whose bottom is at `y`, in view pixels; `below` is on the left with its top there. */
function label(
  text: string,
  x: number,
  y: number,
  side: "left" | "middle" | "right" | "below",
): HTMLElement {
  const element = document.createElement("span");
  element.className = `match-marks__label match-marks__label--${side}`;
  element.textContent = text;
  element.style.left = `${(x / GAME_VIEW.width) * 100}%`;
  element.style.top = `${(y / GAME_VIEW.height) * 100}%`;
  return element;
}

/** The outline of a standing figure of `scale`, its feet at `x`, `ground`. */
function fighterPath(x: number, ground: number, scale: number): string {
  const height = FIGHTER_HEIGHT * scale;
  const half = (FIGHTER_WIDTH * scale) / 2;
  const head = height * 0.12;
  const neck = ground - height + 2 * head;
  return [
    `M ${x} ${ground - height}`,
    `a ${head} ${head} 0 1 1 0 ${2 * head}`,
    `a ${head} ${head} 0 1 1 0 ${-2 * head}`,
    `M ${x - half} ${ground}`,
    `L ${x - half / 2} ${neck}`,
    `L ${x + half / 2} ${neck}`,
    `L ${x + half} ${ground}`,
    "Z",
  ].join(" ");
}

export function buildMatchMarksView(): MatchMarksView {
  const element = document.createElement("div");
  element.className = "match-marks";
  element.setAttribute("role", "img");
  const drawing = svgElement("svg", {
    viewBox: `0 0 ${GAME_VIEW.width} ${GAME_VIEW.height}`,
    preserveAspectRatio: "none",
  });

  return {
    element,
    show(marks) {
      const { ground, fighters, wallLeft, wallRight, sight, zoom } = marks;
      const { written } = marks;
      const { width, height } = GAME_VIEW;
      element.setAttribute(
        "aria-label",
        t(
          "marks.description",
          "The ground line, where the two fighters stand, and the bounds of the fighters and of the camera",
        ),
      );
      const parts = [
        ...outlined(
          `M ${sight.left} ${sight.top} H ${sight.right} V ${sight.bottom} H ${sight.left} Z`,
          "sight",
        ),
        ...outlined(`M ${wallLeft} 0 V ${height}`, "wall"),
        ...outlined(`M ${wallRight} 0 V ${height}`, "wall"),
        ...outlined(`M 0 ${ground} H ${width}`, "ground"),
      ];
      const groundName = t("marks.ground", "Ground (zoffset {{value}})", {
        value: String(written.ground),
      });
      const labels: HTMLElement[] = [];
      if (ground < height * ROOM_UNDER_GROUND) {
        labels.push(label(groundName, 2, ground + 2, "below"));
      } else {
        labels.push(label(groundName, 2, ground - 1, "left"));
      }
      fighters.forEach((x, index) => {
        parts.push(...outlined(fighterPath(x, ground, zoom), "fighter"));
        const top = ground - FIGHTER_HEIGHT * zoom;
        labels.push(label(`P${index + 1}`, x, top - 1, "middle"));
      });
      const wall = (value: number): string =>
        t("marks.wall", "Fighters' bound ({{value}})", {
          value: String(value),
        });
      let leftName = wall(written.wallLeft);
      if (wallLeft < 0) leftName = `← ${leftName}`;
      let rightName = wall(written.wallRight);
      if (wallRight > width) rightName = `${rightName} →`;
      labels.push(
        // One lower than the other: they would meet on a phone.
        label(leftName, Math.max(wallLeft, 0) + 2, height * 0.2, "left"),
        label(rightName, Math.min(wallRight, width) - 2, height * 0.3, "right"),
      );
      const sightRight = Math.min(sight.right, width);
      labels.push(
        label(
          t("marks.sight", "End of what the camera shows"),
          sightRight - 2,
          sight.bottom - 1,
          "right",
        ),
      );
      drawing.replaceChildren(...parts);
      element.replaceChildren(drawing, ...labels);
    },
  };
}
