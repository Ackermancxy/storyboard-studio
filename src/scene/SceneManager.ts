// P2/P3：根据 store 的 Project 增量同步 three 对象（SPEC §3）。
// 相机：sync 时求解并存 cameraState；gaze 在摆姿势前注入。灯光同步在 P4。
import { contactShade } from "./nature";
import * as THREE from "three";
import type { Project, Shot } from "../types";
import { getAllPresets } from "../data/userPresets";
import { applyPose, autoGroundRig, postedBox, resolvePose, type ResolvedPose, type Rig } from "./rig";
import { applyGaze } from "./gaze";
import { aspectValue, cameraHudText, solveCamera, type CameraSolve } from "./camera";
import { buildMannequin, disposeMannequin, setRigColor, type Build } from "./mannequin";
import { buildProp } from "./props";
import { characterDef, propDef, cloneGltf, loadCharacter, readyTemplate, mmdHideTextures } from "./assets";
import { buildGltfRig, resolveBoneMap } from "./gltfRig";
import { bindMmdExpression } from "./mmdExpression";
import { EnvironmentRig } from "./environment";
import { kelvinToRGB, lightGain, placeLight, ROLE_COLORS } from "./lights";
import type { Selection } from "../state/store";

interface ActorEntry {
  group: THREE.Group; // 外层：position(x,z) + facing
  rig: Rig;
  modelKey: string;
  colorKey: string;
  /** 异步模型加载期间挂的占位盒；换入真 Rig 或删除 actor 后清空。
   *  必须挂在 actor 上，不能按 model 名共享——同模型的两个 actor 会互相顶掉，
   *  先建的那个永远换不上真模型。 */
  placeholderRig?: Rig;
}
interface PropEntry {
  group: THREE.Group;
  buildKey: string; // model+size+color，变了就重建
}
interface LightEntry {
  light: THREE.Light;
  target: THREE.Object3D;
  gizmo: THREE.Group;
  buildKey: string;
}

const HIGHLIGHT = 0x1e3f66;

export class SceneManager {
  private contacts = new Map<string, ReturnType<typeof contactShade>>();
  private actors = new Map<string, ActorEntry>();
  /** 每个人物摆好姿势后的世界包围盒，取景用 */
  private actorBounds = new Map<string, THREE.Box3>();
  private props = new Map<string, PropEntry>();
  private lights = new Map<string, LightEntry>();
  readonly lightGizmos = new THREE.Group(); // 导演/俯视视图可见
  shadowsOn = false;
  cameraState: CameraSolve | null = null;
  private hudSpec = "";
  /** 异步模型加载完/换入后需要补一次渲染（按需渲染管线） */
  requestRenderHook: () => void = () => {};

  // 环境（由每镜 environment 驱动）
  private gridMinor: THREE.GridHelper;
  private gridMajor: THREE.GridHelper;
  private plainFloor: THREE.Mesh;
  private plainFloorMat: THREE.MeshStandardMaterial;
  private shadowCatcher: THREE.Mesh;
  private baseHemi: THREE.HemisphereLight;
  private envRig: EnvironmentRig;

  constructor(readonly scene: THREE.Scene) {
    this.scene.add(this.lightGizmos);

    // 基础兜底照明 + 地面（原来在 main.ts 写死，挪进来按镜切换）
    this.baseHemi = new THREE.HemisphereLight(0xffffff, 0x2e2e38, 0.9);
    scene.add(this.baseHemi);
    this.gridMinor = new THREE.GridHelper(20, 20, 0x5a5a70, 0x404050);
    this.gridMajor = new THREE.GridHelper(20, 4, 0x707088, 0x707088);
    this.gridMajor.position.y = 0.002;
    scene.add(this.gridMinor, this.gridMajor);
    this.plainFloorMat = new THREE.MeshStandardMaterial({ color: 0x2a2a32, roughness: 1 });
    this.plainFloor = new THREE.Mesh(new THREE.CircleGeometry(15, 48), this.plainFloorMat);
    this.plainFloor.rotation.x = -Math.PI / 2;
    this.plainFloor.position.y = -0.001;
    this.plainFloor.visible = false;
    scene.add(this.plainFloor);
    this.shadowCatcher = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.ShadowMaterial({ opacity: 0.32 }),
    );
    this.shadowCatcher.rotation.x = -Math.PI / 2;
    this.shadowCatcher.receiveShadow = true;
    scene.add(this.shadowCatcher);

    this.envRig = new EnvironmentRig(scene, this.baseHemi);
  }

  /** 导演视图避障用：所有道具（墙/窗/柜子等会挡住视线的实体） */
  propGroups(): THREE.Object3D[] {
    return [...this.props.values()].map((e) => e.group);
  }

  /** 应用镜头里的 environment：天空/天气 + 地面预设；studio 时沿用背景色与网格地板 */
  private syncEnvironment(shot: Shot): void {
    const env = shot.environment;
    const bg = env?.background ?? "#141419";
    const studioGround = this.envRig.apply(env);
    const floor = env?.floor ?? "grid";
    this.gridMinor.visible = this.gridMajor.visible = studioGround && floor === "grid";
    this.plainFloor.visible = studioGround && floor === "plain";
    if (studioGround && floor === "plain") {
      // 地面色 = 背景色压暗，避免亮背景配死黑地板
      this.plainFloorMat.color.set(bg).multiplyScalar(0.45);
    }
  }

  sync(project: Project, shotIndex: number): void {
    const shot = project.shots[shotIndex];
    if (!shot) return;
    this.lastRebuild = () => {
      this.sync(project, shotIndex);
      this.requestRenderHook();
    };
    this.syncEnvironment(shot);
    this.syncProps(shot);
    // 机位先按站姿估算一次供 gaze 使用；人摆好后用实测包围盒重解
    this.solveShotCamera(project, shot, false);
    this.syncActors(project, shot);
    if (shot.actors.length > 0) {
      this.solveShotCamera(project, shot, true);
      if (shot.actors.some((a) => a.gaze)) this.syncActors(project, shot);
    }
    this.syncContacts(shot);
    this.syncLights(shot);
    this.applyHighlight();
  }

  /** 用柔和的接触阴影标明脚下位置，避免无阴影预览中出现悬浮感。 */
  private syncContacts(shot: Shot): void {
    const outdoor = ["grass", "dirt", "sand", "snow"].includes(shot.environment?.ground ?? "");
    const seen = new Set<string>();
    for (const actor of shot.actors) {
      if (!outdoor || (actor.elevation ?? 0) > .03 || actor.autoGround === false) continue;
      const bounds = this.actorBounds.get(actor.id);
      if (!bounds || bounds.min.y > .08) continue;
      seen.add(actor.id);
      let patch = this.contacts.get(actor.id);
      if (!patch) {
        patch = contactShade();
        this.contacts.set(actor.id, patch);
        this.scene.add(patch);
      }
      bounds.getCenter(patch.position);
      patch.position.y = .002;
      patch.scale.set(Math.max(.76,bounds.max.x-bounds.min.x+.45),Math.max(.58,bounds.max.z-bounds.min.z+.38),1);
    }
    for (const [id, patch] of this.contacts) {
      if (seen.has(id)) continue;
      this.scene.remove(patch);
      patch.geometry.dispose();
      patch.material.dispose();
      this.contacts.delete(id);
    }
  }

  /** §7.2：auto 用求解；manual 用存的 position/target */
  private solveShotCamera(project: Project, shot: Shot, measured: boolean): void {
    const aspect = aspectValue(project.aspect);
    const cam = shot.camera;
    if (cam.mode === "manual" && cam.position && cam.target) {
      const position = new THREE.Vector3(...cam.position);
      const target = new THREE.Vector3(...cam.target);
      const up = new THREE.Vector3(0, 1, 0);
      if (cam.roll) {
        up.applyAxisAngle(target.clone().sub(position).normalize(), THREE.MathUtils.degToRad(cam.roll));
      }
      this.cameraState = { position, target, up, distance: position.distanceTo(target), subjectHeight: 1.7 };
    } else {
      const actors = shot.actors.map((a) => ({
        id: a.id,
        position: a.position,
        facing: a.facing,
        height: characterDef(a.model)?.height ?? 1.73,
        elevation: a.elevation ?? 0,
        bounds: measured ? this.actorBounds.get(a.id) : undefined,
      }));
      this.cameraState = solveCamera(cam, actors, aspect);
    }
    this.hudSpec = cameraHudText(cam, project.sensor);
  }

  hudText(): string {
    return this.hudSpec;
  }

  get aspect(): number {
    return aspectValue(this.proj?.aspect ?? "3:2");
  }
  private proj: Project | null = null;

  private syncActors(project: Project, shot: Shot): void {
    this.proj = project;
    const seen = new Set<string>();
    const cameraPos = this.cameraState?.position ?? new THREE.Vector3(0, 1.5, 3);
    const headByid = new Map<string, THREE.Vector3>();
    for (const a of shot.actors) {
      headByid.set(a.id, new THREE.Vector3(a.position[0], (characterDef(a.model)?.height ?? 1.73) * 0.93, a.position[1]));
    }

    for (const actor of shot.actors) {
      seen.add(actor.id);
      const def = characterDef(actor.model);
      let entry = this.actors.get(actor.id);
      if (entry && entry.modelKey !== actor.model) {
        this.removeActor(actor.id);
        entry = undefined;
      }
      if (!entry) {
        const group = new THREE.Group();
        group.name = `actor:${actor.id}`;
        group.userData.entity = { type: "actor", id: actor.id };
        entry = { group, rig: null as unknown as Rig, modelKey: actor.model, colorKey: "" };
        entry.rig = this.buildCharacterRig(actor.model, actor.color, entry);
        group.add(entry.rig.root);
        group.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = true;
        });
        this.scene.add(group);
        this.actors.set(actor.id, entry);
      }
      const colorKey = actor.color ?? def?.color ?? "";
      if (colorKey !== entry.colorKey) {
        setRigColor(entry.rig, colorKey || "#c9a06b");
        entry.colorKey = colorKey;
      }
      entry.group.position.set(actor.position[0], 0, actor.position[1]);
      entry.group.rotation.y = THREE.MathUtils.degToRad(actor.facing);

      entry.rig.setExpression?.(actor.expression);
      const presets = getAllPresets();
      let pose: ResolvedPose = resolvePose(actor.pose, presets);
      entry.rig.root.position.y = entry.rig.hipHeight + (actor.elevation ?? 0);
      // gaze：第一遍摆好后取真实头部位置，再反算头颈（§5.6）
      if (actor.gaze) {
        applyPose(entry.rig, pose, actor.pose.preset);
        if (actor.autoGround !== false) autoGroundRig(entry.rig, actor.elevation ?? 0);
        entry.rig.root.updateMatrixWorld(true);
        const head = new THREE.Vector3();
        const marker = entry.rig.markers.get("noseTip") ?? entry.rig.joints.get("head")?.obj;
        if (marker) marker.getWorldPosition(head);
        else head.copy(headByid.get(actor.id)!);
        const target =
          actor.gaze === "camera"
            ? cameraPos
            : headByid.get(actor.gaze) ?? cameraPos;
        applyGaze(pose, head, target, actor.facing);
      }
      applyPose(entry.rig, pose, actor.pose.preset);
      if (actor.autoGround !== false) autoGroundRig(entry.rig, actor.elevation ?? 0);
      this.actorBounds.set(actor.id, postedBox(entry.rig.root));
    }
    for (const id of [...this.actors.keys()]) {
      if (!seen.has(id)) this.removeActor(id);
    }
  }

  /** P2：程序化木头人；P6：GLTF 异步加载（先占位盒，加载完自动替换） */
  private buildCharacterRig(model: string, color: string | undefined, entry: ActorEntry): Rig {
    const def = characterDef(model);
    if (!def || def.type === "procedural") {
      return buildMannequin({
        build: (def?.build ?? "male") as Build,
        height: def?.height ?? 1.73,
        color: color ?? def?.color ?? "#c9a06b",
      });
    }
    const instantiate = (template: THREE.Group): Rig => {
      const inst = cloneGltf(template);
      if (def.hideTextures?.length) mmdHideTextures(inst, def.hideTextures);
      const rig = buildGltfRig(inst, def.height ?? 1.75, def.rotateY ?? 0, resolveBoneMap(def.boneMap ?? "mixamo"));
      if (def.type === "mmd") rig.setExpression = bindMmdExpression(inst);
      return rig;
    };
    const ready = readyTemplate(def);
    if (ready) return instantiate(ready);
    // 首次加载时先给占位盒，模板加载好后构建真 Rig 并换入
    const rig = placeholderRig(def.height ?? 1.75, "#555555");
    entry.placeholderRig = rig;
    const replace = (newRig: Rig | null): void => {
      if (entry.placeholderRig !== rig || entry.rig !== rig) return; // 已被切换/删除
      entry.placeholderRig = undefined;
      if (newRig) {
        const parent = rig.root.parent;
        rig.root.removeFromParent();
        disposeRigObjects(rig);
        if (parent) parent.add(newRig.root);
        entry.rig = newRig;
      }
      this.lastRebuild?.();
    };
    void loadCharacter(def)
      .then((template) => {
        if (entry.placeholderRig === rig) replace(instantiate(template));
      })
      .catch(() => {
        // 失败：占位盒变红
        rig.root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh) (mesh.material as THREE.MeshStandardMaterial).color.set("#cc3333");
        });
        this.loadErrors.add(model);
        replace(null);
      });
    return rig;
  }

  readonly loadErrors = new Set<string>();
  lastRebuild: (() => void) | null = null;

  /** P4：数据驱动灯光 + 灯位 gizmo */

  private syncProps(shot: Shot): void {
    const seen = new Set<string>();
    for (const prop of shot.props) {
      seen.add(prop.id);
      const def = propDef(prop.model);
      const size = prop.size ? prop.size.join(",") : "";
      const buildKey = `${prop.model}|${size}|${prop.color ?? ""}`;
      let entry = this.props.get(prop.id);
      if (entry && entry.buildKey !== buildKey) {
        this.removeProp(prop.id);
        entry = undefined;
      }
      if (!entry) {
        const group = def
          ? buildProp(def, prop)
          : buildProp({ id: "box", name: "box", type: "procedural", shape: "box" }, prop);
        group.userData.entity = { type: "prop", id: prop.id };
        group.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            o.castShadow = o.receiveShadow = !o.userData.groundShade;
          }
        });
        this.scene.add(group);
        entry = { group, buildKey };
        this.props.set(prop.id, entry);
      }
      entry.group.scale.setScalar(prop.scale ?? 1);
      entry.group.position.set(prop.position[0], prop.elevation ?? 0, prop.position[1]);
      entry.group.rotation.y = THREE.MathUtils.degToRad(prop.facing ?? 0);
      entry.group.visible = true;
    }
    for (const id of [...this.props.keys()]) {
      if (!seen.has(id)) this.removeProp(id);
    }
  }

  /** P4：数据驱动灯光 + 灯位 gizmo */
  private syncLights(shot: Shot): void {
    const seen = new Set<string>();
    const defaultSubject = shot.actors[0];
    for (const spec of shot.lights) {
      seen.add(spec.id);
      const subject =
        shot.actors.find((a) => a.id === spec.subject) ?? defaultSubject;
      const subPos: [number, number] = subject?.position ?? [0, 0];
      const subFacing = subject?.facing ?? 0;
      const subH = characterDef(subject?.model ?? "")?.height ?? 1.73;
      const place = placeLight(
        spec.azimuth, spec.elevation, spec.distance ?? 3, subPos, subFacing, subH,
      );
      const kelvin = spec.colorTemp ?? 5600;
      const rgb = kelvinToRGB(kelvin);
      const color = new THREE.Color().setRGB(rgb.r, rgb.g, rgb.b, THREE.SRGBColorSpace);

      const buildKey = `${spec.role}|${spec.type ?? "soft"}|${kelvin}|${spec.intensity}|${shadowsKey(spec)}`;
      let entry = this.lights.get(spec.id);
      if (entry && entry.buildKey !== buildKey) {
        this.removeLight(spec.id);
        entry = undefined;
      }
      if (!entry) {
        let light: THREE.Light;
        if (spec.role === "ambient") {
          light = new THREE.HemisphereLight(color, 0x202028, lightGain(spec.intensity) * 0.5);
        } else if (spec.role === "practical") {
          light = new THREE.PointLight(color, lightGain(spec.intensity) * 4, 12, 2);
        } else {
          const dir = new THREE.DirectionalLight(color, lightGain(spec.intensity));
          dir.castShadow = this.shadowsOn && spec.role === "key";
          dir.shadow.mapSize.set(1024, 1024);
          dir.shadow.camera.left = -5;
          dir.shadow.camera.right = 5;
          dir.shadow.camera.top = 5;
          dir.shadow.camera.bottom = -5;
          dir.shadow.camera.far = 30;
          dir.shadow.bias = -0.00025;
          dir.shadow.normalBias = 0.012;
          dir.shadow.radius = spec.type === "soft" ? 8 : 1;
          light = dir;
        }
        const target = new THREE.Object3D();
        target.position.copy(place.aim);
        this.scene.add(target);
        if (light instanceof THREE.DirectionalLight) light.target = target;
        this.scene.add(light);

        const gizmo = this.buildLightGizmo(spec.id, spec.role);
        this.lightGizmos.add(gizmo);
        entry = { light, target, gizmo, buildKey };
        this.lights.set(spec.id, entry);
      }
      entry.light.position.copy(place.position);
      entry.light.intensity = lightGain(spec.intensity) *
        (spec.role === "practical" ? 4 : spec.role === "ambient" ? 0.5 : 1);
      if (entry.light instanceof THREE.DirectionalLight) {
        entry.light.target.position.copy(place.aim);
      }
      entry.target.position.copy(place.aim);
      entry.gizmo.position.copy(place.position);
      updateGizmoLine(entry.gizmo, place.aim);
    }
    for (const id of [...this.lights.keys()]) {
      if (!seen.has(id)) this.removeLight(id);
    }
  }

  private buildLightGizmo(id: string, role: string): THREE.Group {
    const g = new THREE.Group();
    g.name = `light:${id}`;
    g.userData.entity = { type: "light", id };
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 12, 10),
      new THREE.MeshBasicMaterial({ color: ROLE_COLORS[role as keyof typeof ROLE_COLORS] ?? 0xffffff }),
    );
    dot.name = "dot";
    g.add(dot);
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x8a8a9a }));
    line.name = "aimline";
    g.add(line);
    const label = makeTextSprite(id);
    label.position.y = 0.16;
    g.add(label);
    return g;
  }

  private removeLight(id: string): void {
    const entry = this.lights.get(id);
    if (!entry) return;
    this.scene.remove(entry.light);
    this.scene.remove(entry.target);
    this.lightGizmos.remove(entry.gizmo);
    entry.gizmo.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (o instanceof THREE.Sprite) {
        o.material.map?.dispose();
        o.material.dispose();
      } else if (mesh.isMesh || o instanceof THREE.Line) {
        mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) mat.dispose();
      }
    });
    entry.light.dispose();
    this.lights.delete(id);
  }

  setGizmosVisible(v: boolean): void {
    this.lightGizmos.visible = v;
  }

  setShadows(on: boolean): void {
    this.shadowsOn = on;
    for (const entry of this.lights.values()) {
      if (entry.light instanceof THREE.DirectionalLight) {
        entry.light.castShadow = on && entry.buildKey.startsWith("key");
      }
    }
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        const m = mesh.material as THREE.Material;
        if (m) m.needsUpdate = true;
      }
    });
  }

  private removeActor(id: string): void {
    const entry = this.actors.get(id);
    if (!entry) return;
    // 迟到的模型加载结果不要再换进已删除的 actor
    entry.placeholderRig = undefined;
    this.scene.remove(entry.group);
    disposeMannequin(entry.rig);
    this.actors.delete(id);
    this.actorBounds.delete(id);
  }
  private removeProp(id: string): void {
    const entry = this.props.get(id);
    if (!entry) return;
    this.scene.remove(entry.group);
    entry.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    });
    this.props.delete(id);
  }

  /** 点选用：从 mesh 往上找 entity 标记 */
  findEntity(obj: THREE.Object3D | null): { type: "actor" | "prop" | "light" | "camera"; id: string } | null {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (cur.userData.entity) return cur.userData.entity;
      cur = cur.parent;
    }
    return null;
  }

  groupOf(type: "actor" | "prop" | "light", id: string): THREE.Object3D | null {
    if (type === "actor") return this.actors.get(id)?.group ?? null;
    if (type === "light") return this.lights.get(id)?.gizmo ?? null;
    return this.props.get(id)?.group ?? null;
  }

  rigOf(id: string): Rig | undefined {
    return this.actors.get(id)?.rig;
  }

  // 只还原实际高亮过的材质，保留树叶、水体等材质本身的自发光。
  private highlights = new Map<THREE.MeshStandardMaterial, THREE.Color>();

  private applyHighlight(): void {
    for (const [material, original] of this.highlights) material.emissive.copy(original);
    this.highlights.clear();
  }

  setSelected(sel: Selection): void {
    this.applyHighlight();
    if (!sel || sel.type === "camera" || sel.type === "light" || sel.type === "environment") return;
    const group = this.groupOf(sel.type, sel.id);
    if (!group) return;
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        const m = mesh.material as THREE.MeshStandardMaterial;
        if (m?.emissive && !this.highlights.has(m)) {
          this.highlights.set(m, m.emissive.clone());
          m.emissive.add(new THREE.Color(HIGHLIGHT));
        }
      }
    });
  }
}

/** GLTF 加载前的灰色占位（P6 换真模型） */
function placeholderRig(height: number, color: string): Rig {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(height * 0.28, height, height * 0.18),
    new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
  );
  mesh.position.y = height / 2;
  root.add(mesh);
  return {
    root,
    joints: new Map(),
    height,
    hipHeight: height * 0.53,
    markers: new Map(),
  };
}

function shadowsKey(spec: Shot["lights"][number]): string {
  return spec.showStand ? "stand" : "";
}

/** 释放任意 rig 的几何/材质（占位盒与 GLTF 换出时用） */
function disposeRigObjects(rig: Rig): void {
  rig.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
      const m = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(m)) m.forEach((x) => x.dispose());
      else m?.dispose();
    }
  });
}

/** 照射方向线：gizmo 无旋转，直接用位置差 */
function updateGizmoLine(gizmo: THREE.Group, aimWorld: THREE.Vector3): void {
  const line = gizmo.getObjectByName("aimline") as THREE.Line | undefined;
  if (!line) return;
  const local = aimWorld.clone().sub(gizmo.position);
  const pos = line.geometry.getAttribute("position") as THREE.BufferAttribute;
  pos.setXYZ(1, local.x, local.y, local.z);
  pos.needsUpdate = true;
}

function makeTextSprite(text: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.beginPath();
  ctx.roundRect(14, 8, 100, 48, 10);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "28px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 64, 33);
  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(0.42, 0.21, 1);
  return sprite;
}
