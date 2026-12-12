// P2：属性面板外壳 + 本镜对象列表；按选中对象切换子面板。
import { renderLightMapCanvas } from "../export/lightmap";
import GUI from "lil-gui";
import type { Store } from "../state/store";
import { nextId } from "../state/store";
import type { SceneManager } from "../scene/SceneManager";
import { characterDef, getManifest, propDef } from "../scene/assets";
import { groundName, skyName } from "../scene/environment";
import { buildActorPanel } from "./panels/actorPanel";
import { buildPropPanel } from "./panels/propPanel";
import { buildCameraPanel } from "./panels/cameraPanel";
import { buildEnvironmentPanel } from "./panels/environmentPanel";
import { buildLightPanel } from "./panels/lightPanel";

export interface PanelCtx {
  store: Store;
  sm: SceneManager;
  requestRender: () => void;
  refreshThumbs: () => void;
  rebuildPanel: () => void;
}

export function initInspector(ctx: PanelCtx): { update: () => void } {
  const { store } = ctx;
  const rootEl = document.getElementById("inspector")!;
  rootEl.innerHTML = "";

  const filter = document.createElement("input");
  filter.id = "obj-search";
  filter.type = "search";
  filter.placeholder = "查找对象、编号、机位或环境…";
  filter.setAttribute("aria-label", "搜索当前镜头中的对象");
  filter.oninput = renderList;
  rootEl.appendChild(filter);

  const listEl = document.createElement("div");
  listEl.id = "obj-list";
  rootEl.appendChild(listEl);

  const panelEl = document.createElement("div");
  panelEl.id = "obj-panel";
  rootEl.appendChild(panelEl);

  let gui: GUI | null = null;
  let structKey = "";

  const ctx2: PanelCtx = { ...ctx, rebuildPanel: () => rebuildPanel() };

  function addRow(): void {
    const bar = document.createElement("div");
    bar.className = "obj-add";
    const add = (text: string, fn: () => void): void => {
      const b = document.createElement("button");
      b.textContent = text;
      b.addEventListener("click", fn);
      bar.appendChild(b);
    };
    add("＋人物", () => {
      const chars = getManifest().characters.map((c) => c.id);
      store.transact((p) => {
        const shot = p.shots[store.shotIndex];
        const id = nextId(shot.actors, "A");
        shot.actors.push({
          id,
          label: characterDef(chars[0])?.name ?? id,
          model: chars[0] ?? "man",
          position: [Math.round(shot.actors.length * 0.8 * 100) / 100, 0],
          facing: 0,
          pose: { preset: "stand", joints: {} },
          gaze: null,
        });
        store.selected = { type: "actor", id };
      });
    });
    add("＋道具", () => {
      const props = getManifest().props.map((p) => p.id);
      store.transact((p) => {
        const shot = p.shots[store.shotIndex];
        const id = nextId(shot.props, "P");
        shot.props.push({
          id,
          model: props[0] ?? "box",
          position: [0.8 + shot.props.length * 0.6, 0],
          facing: 0,
        });
        store.selected = { type: "prop", id };
      });
    });
    add("＋灯", () => {
      store.transact((p) => {
        const shot = p.shots[store.shotIndex];
        const id = nextId(shot.lights, "L");
        shot.lights.push({
          id,
          role: "key",
          type: "soft",
          subject: shot.actors[0]?.id,
          azimuth: 45,
          elevation: 35,
          distance: 3,
          intensity: 1,
          colorTemp: 5600,
          showStand: false,
        });
        store.selected = { type: "light", id };
      });
    });
    rootEl.insertBefore(bar, panelEl);
  }

  function renderList(): void {
    listEl.innerHTML = "";
    const shot = store.shot;
    filter.hidden = shot.actors.length + shot.props.length + shot.lights.length < 7;
    const query = filter.hidden ? "" : filter.value.trim().toLowerCase();
    const row = (label: string, type: "actor" | "prop" | "light" | "camera" | "environment", id: string, extra = ""): void => {
      const kind = extra || kindName(type);
      if (query && !`${label} ${id} ${kind} ${type} ${type === "camera" ? "机位" : ""}`.toLowerCase().includes(query)) return;
      const el = document.createElement("button");
      const active = store.selected?.type === type && (type === "camera" || store.selected.id === id);
      el.className = "obj-row" + (active ? " active" : "");
      const badge = document.createElement("span");
      badge.className = "obj-kind k-" + type;
      badge.textContent = kind;
      const name = document.createElement("span");
      name.textContent = type === "prop" ? `${label} · ${id}` : label;
      el.append(badge, name);
      el.addEventListener("click", () => {
        store.setSelected(active ? null : { type, id });
      });
      listEl.appendChild(el);
    };
    shot.actors.forEach((a) => row(a.label ? `${a.label}（${a.id}）` : a.id, "actor", a.id));
    shot.props.forEach((pr) => row(pr.label || (propDef(pr.model)?.name ?? pr.model), "prop", pr.id));
    shot.lights.forEach((l) => row(`${l.id} · ${l.role}`, "light", l.id));
    row(`${shot.camera.mode === "manual" ? "手动" : "自动"} · ${shot.camera.focalLength}mm`, "camera", "camera");
    const sky = shot.environment?.sky ?? "studio";
    const ground = shot.environment?.ground ?? "studio";
    const envLabel = sky === "studio" && ground === "studio" ? "工作室" : `${skyName(sky)} / ${groundName(ground)}`;
    row(envLabel, "environment", "env", "环境");
    if (!listEl.childElementCount) {
      const empty = document.createElement("div");
      empty.className = "panel-title";
      empty.textContent = "本镜没有匹配的对象";
      listEl.appendChild(empty);
    }
  }

  function rebuildPanel(): void {
    if (gui) {
      gui.destroy();
      gui = null;
    }
    const sel = store.selected;
    panelEl.replaceChildren();
    if (!sel) {
      const overview = document.createElement("div");
      overview.className = "overview";
      const heading = document.createElement("strong");
      heading.textContent = store.shot.id + " · 灯位俯视图";
      const map = renderLightMapCanvas(store.project.title, store.shot, false, 360, true, ctx.sm.cameraState, true);
      map.setAttribute("aria-label", "人物、机位和灯光的相对位置");
      const hint = document.createElement("span");
      hint.textContent = "选择上方对象编辑参数，再点一次回到灯位图。";
      overview.append(heading, map, hint);
      panelEl.appendChild(overview);
      return;
    }
    gui = new GUI({ container: panelEl, autoPlace: false, width: 272, title: kindName(sel.type) });
    if (sel.type === "actor") {
      const actor = store.findSelectedActor();
      if (actor) buildActorPanel(gui, ctx2, actor);
    } else if (sel.type === "prop") {
      const prop = store.findSelectedProp();
      if (prop) buildPropPanel(gui, ctx2, prop);
    } else if (sel.type === "camera") {
      buildCameraPanel(gui, ctx2, store.shot);
    } else if (sel.type === "environment") {
      buildEnvironmentPanel(gui, ctx2, store.shot);
    } else if (sel.type === "light") {
      const light = store.shot.lights.find((l) => l.id === sel.id);
      if (light) buildLightPanel(gui, ctx2, light);
    }
  }

  function update(): void {
    const shot = store.shot;
    const key = [
      store.revision, store.shotIndex, shot.id, store.selected?.type, store.selected?.id,
      shot.actors.map((a) => `${a.id}:${a.label ?? ""}`).join(),
      shot.props.map((p) => p.id).join(),
      shot.lights.map((l) => l.id).join(),
    ].join("|");
    if (key !== structKey) {
      structKey = key;
      renderList();
      rebuildPanel();
    }
  }

  addRow();
  return { update };
}

function kindName(type: string): string {
  return { actor: "人物", prop: "道具", light: "灯", camera: "相机", environment: "环境" }[type] ?? type;
}
