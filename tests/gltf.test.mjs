import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { cloneGltf } from "../src/scene/assets";
import { buildGltfRig, MIXAMO_BONES } from "../src/scene/gltfRig";
import { applyPose, autoGroundRig, postedBox, resolvePose } from "../src/scene/rig";
import { presetMap } from "../src/data/poses";

async function template() {
  const bytes = readFileSync(new URL("../public/assets/models/Xbot.glb", import.meta.url));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return (await new GLTFLoader().parseAsync(buffer, "")).scene;
}

describe("仓库自带 Xbot.glb", () => {
  it("识别全部 Mixamo 关节，站姿按米归一化并放下双臂", async () => {
    const rig = buildGltfRig(cloneGltf(await template()), 1.75, 0, MIXAMO_BONES);
    expect([...rig.joints.keys()].sort()).toEqual(Object.keys(MIXAMO_BONES).sort());
    applyPose(rig, resolvePose({ preset: "stand" }, presetMap));
    autoGroundRig(rig);
    const box = postedBox(rig.root);
    expect(box.min.y).toBeCloseTo(0, 2);
    expect(box.max.y).toBeCloseTo(1.75, 1);
    const pos = key => rig.joints.get(key).obj.getWorldPosition(new Vector3());
    for (const side of ["L", "R"]) {
      expect(pos("upperArm_" + side).y - pos("hand_" + side).y).toBeGreaterThan(0.4);
    }
  });
  it("材质高亮和切换图层只影响当前实例", async () => {
    const original = await template();
    const a = cloneGltf(original);
    const b = cloneGltf(original);
    const material = obj => obj.getObjectByName("Beta_Surface").material;
    material(a).visible = false;
    expect(material(b).visible).toBe(true);
    expect(material(original).visible).toBe(true);
  });
});
