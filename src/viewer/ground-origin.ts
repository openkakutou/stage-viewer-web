// Where a stage's ground line comes from, as the stage library works it out
// (`ResolvedZOffset`, stage.go:1513-1527 and 1749-1761): `zoffset`, moved by the
// start of the layer `zoffsetlink` names, or the place of a 3D model.
import { t } from "../i18n/i18n.ts";
import type { BGdef } from "../wasm/types.ts";
import type { SettingRequest } from "./def-source.ts";

type Origin = "zoffset" | "link" | "model";

function groundOf(bgDef: BGdef): number {
  return bgDef.resolvedZOffset ?? bgDef.zOffset;
}

function originOf(bgDef: BGdef): Origin {
  // The same value either way: what `zoffset` says is what the game reads.
  if (groundOf(bgDef) === bgDef.zOffset) return "zoffset";
  if ((bgDef.zOffsetLink ?? -1) >= 0) return "link";
  if (bgDef.modelFile !== "") return "model";
  return "zoffset";
}

/** The ground's name on the stage, with its value and the key that gives it. */
export function groundName(bgDef: BGdef): string {
  const value = String(groundOf(bgDef));
  switch (originOf(bgDef)) {
    case "link":
      return t(
        "marks.groundLinked",
        "Ground ({{value}}: zoffset {{zoffset}}, moved by the layer with id {{id}})",
        {
          value,
          zoffset: String(bgDef.zOffset),
          id: String(bgDef.zOffsetLink),
        },
      );
    case "model":
      return t(
        "marks.groundModel",
        "Ground ({{value}}, from the model's offset)",
        { value },
      );
    default:
      return t("marks.ground", "Ground (zoffset {{value}})", { value });
  }
}

/** The line of the `.def` the ground is written on. */
export function groundSource(bgDef: BGdef): SettingRequest {
  switch (originOf(bgDef)) {
    case "link":
      return { kind: "named", name: "StageInfo", key: "zoffsetlink" };
    case "model":
      return { kind: "named", name: "Model", key: "offset" };
    default:
      return { kind: "named", name: "StageInfo", key: "zoffset" };
  }
}
