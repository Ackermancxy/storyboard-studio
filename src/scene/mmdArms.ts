import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import type { Rig, ResolvedPose } from "./rig";

type Side = "L" | "R";
type Finish = (pose: ResolvedPose, preset: string) => void;
const rad = MathUtils.degToRad;
const zAxis = new Vector3(0, 0, 1);
const fingers = ["人", "中", "薬", "小"];
const segments = ["１", "２", "３"];

// MMD 绑定姿态下拇指朝 +Z。朝掌心弯曲时两侧手指绕 Z 的符号相反。
function handShape(preset: string, active: boolean, finger: number): number {
  if (active) {
    if (preset === "point" || preset.startsWith("point_")) return finger ? 54 : 0;
    if (preset.startsWith("peace_")) return finger < 2 ? 0 : 54;
    if (preset === "fist_cheer") return 57;
    if (preset.startsWith("wave") || preset === "salute" || preset === "tiptoe_look") return 3;
  }
  if (preset === "cat_pose") return 34;
  if (preset === "surprise") return 10 + finger * 2;
  if (preset === "arms_crossed" || preset.startsWith("sit_")) return 5 + finger;
  return 10 + 3 * finger;
}

/** 只处理带同轴「腕+」袖骨的标准 PMX 骨链，普通 GLTF 及自定义轴保持原样。 */
function bindArm(rig: Rig, side: Side): Finish | undefined {
  const sign = side === "L" ? 1 : -1;
  const prefix = side === "L" ? "左" : "右";
  const arm = rig.joints.get(`upperArm_${side}`);
  const elbow = rig.joints.get(`lowerArm_${side}`);
  const hand = rig.joints.get(`hand_${side}`);
  const sleeve = rig.grants?.find(g => g.obj.name === prefix + "腕+" && g.joint === `upperArm_${side}`);
  if (!arm || !elbow || !hand || !sleeve || !arm.restDir || !elbow.restDir || sleeve.ratio !== 1 ||
      arm.obj.name !== prefix + "腕" || elbow.obj.parent !== arm.obj || hand.obj.parent !== elbow.obj ||
      sleeve.obj.parent !== arm.obj.parent || sleeve.obj.position.distanceToSquared(arm.obj.position) > 1e-8 ||
      [arm, elbow, hand, sleeve].some(j => Math.abs(j.restRootFrame.w) < 0.99999)) return;

  const axis = arm.restDir;
  const cancel = arm.obj.parent;
  const shoulder = cancel?.parent?.parent;
  const lift = shoulder && cancel && shoulder.name === prefix + "肩P" && cancel.name === prefix + "肩C"
    ? { shoulder, cancel, rest: shoulder.quaternion.clone(), counter: cancel.quaternion.clone() } : undefined;
  const digits: { bone: Object3D; rest: Quaternion; finger: number; joint: number }[] = [];
  fingers.forEach((name, finger) => {
    let parent = hand.obj;
    for (const [joint, suffix] of segments.entries()) {
      const bone = parent.children.find(b => b.name === prefix + name + "指" + suffix);
      if (!bone) break;
      digits.push({ bone, rest: bone.quaternion.clone(), finger, joint });
      parent = bone;
    }
  });
  const delta = new Quaternion();
  const direction = new Vector3();
  return (pose, preset) => {
    const pitch = pose[`upperArm_${side}`].pitch ?? 0;
    const upper = arm.obj.quaternion;
    const lower = elbow.obj.quaternion;

    // 腕+ 由腕 IK 指向肘，跟随大臂摆动即可。把轴向拧转也交给衣料会扯开袖口。
    direction.copy(axis).applyQuaternion(upper);
    sleeve.obj.quaternion.setFromUnitVectors(axis, direction);

    // A 字绑定的屈肘欧拉角含有大量轴向旋转。将其中一部分移到上臂，
    // 上臂右乘 T，前臂左乘 T⁻¹。T 绕肩肘连线旋转，肘、腕和手掌均不移位。
    const along = axis.x * lower.x + axis.y * lower.y + axis.z * lower.z;
    const roll = 2 * Math.atan2(along, lower.w);
    delta.setFromAxisAngle(axis, MathUtils.clamp(roll * 0.62, -1.35, 1.35));
    upper.multiply(delta);
    lower.premultiply(delta.invert());

    // 上举时锁骨微抬。肩C 抵消肩P的转角，避免手臂跟着多抬一次。
    if (lift) {
      const angle = sign * rad(14) * MathUtils.smoothstep(pitch, 65, 165);
      delta.setFromAxisAngle(zAxis, angle);
      lift.shoulder.quaternion.copy(lift.rest).multiply(delta);
      lift.cancel.quaternion.copy(lift.counter).multiply(delta.invert());
    }
    const other = pose[side === "L" ? "upperArm_R" : "upperArm_L"].pitch ?? 0;
    const active = pitch >= other || preset === "wave_both";
    for (const { bone, rest, finger, joint } of digits) {
      const amount = handShape(preset, active, finger);
      const bend = amount * (joint === 0 ? 0.84 : joint === 1 ? 1.2 : 0.57);
      bone.quaternion.copy(rest).multiply(delta.setFromAxisAngle(zAxis, -sign * rad(bend)));
    }
  };
}

export function bindMmdArms(rig: Rig): Finish | undefined {
  const left = bindArm(rig, "L");
  const right = bindArm(rig, "R");
  if (!left && !right) return;
  return (pose, preset) => {
    left?.(pose, preset);
    right?.(pose, preset);
  };
}
