import type { Shot } from "../types";
import { ANGLE_ZH, SHOT_TABLE } from "../scene/camera";
import { groundName, skyName } from "../scene/environment";
import { propDef } from "../scene/assets";

export function matchesShot(shot: Shot, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/);
  if (!terms[0]) return true;
  const cam = shot.camera;
  const text = [
    shot.id, shot.name, shot.description, shot.notes, shot.chapter, shot.cue, shot.exposure,
    cam.shotSize, SHOT_TABLE[cam.shotSize ?? "MS"].zh, ANGLE_ZH[cam.angle ?? "eye"], `${cam.focalLength}mm`,
    skyName(shot.environment?.sky), groundName(shot.environment?.ground),
    ...shot.actors.flatMap(a => [a.label, a.model, a.pose.preset]),
    ...shot.props.flatMap(p => [p.label, p.model, propDef(p.model)?.name]),
  ].join(" ").toLowerCase();
  return terms.every(term => text.includes(term));
}
