// P2：镜头列表（缩略图 / 切换 / 新增 / 复制 / 删除 / 拖拽排序）+ 缩略图服务。
import * as THREE from "three";
import type { Project } from "../types";
import { nextShotId, newShot, type Store } from "../state/store";
import { ANGLE_ZH, aspectValue, FILM_GAUGE, SHOT_TABLE } from "../scene/camera";
import { preloadCharacters } from "../scene/assets";
import { matchesShot } from "../state/shotSearch";
import { durationMs } from "../state/timeline";
import { aspectDims } from "../export/render";
import type { SceneManager } from "../scene/SceneManager";

/** 缩略图长边像素 */
const THUMB_LONG_EDGE = 320;

/** 离屏小渲染器，逐镜按机位求解结果捕获缩略图 */
export class ThumbService {
  private renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  private camera = new THREE.PerspectiveCamera(45, 1.6, 0.02, 400);
  private thumbs = new Map<string, string>();
  private fingerprints = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private busy = false;
  private pending = false;
  /** 当前渲染画幅，跟项目走；写死宽高比会让竖画幅项目的人出框/变形 */
  private aspect = 1.6;

  constructor(
    private store: Store,
    private scene: THREE.Scene,
    private sm: SceneManager,
    private onThumb: (shotId: string, url: string) => void,
    private onDone: () => void,
    /** 捕获前后开关场景辅助物（gizmo/灯位线）；和主视口共用 scene，不关会被拍进缩略图 */
    private helpers: (visible: boolean) => void = () => {},
  ) {
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.setSize(320, 200, false);
    this.camera.filmGauge = FILM_GAUGE;
  }

  /** 缩略图长边固定 320，短边按项目画幅算（竖画幅 → 180×320） */
  private applyAspect(aspect: number): void {
    if (Math.abs(this.aspect - aspect) < 1e-6) return;
    this.aspect = aspect;
    const { w, h } = aspectDims(aspect, THUMB_LONG_EDGE);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.captureAll(), 300);
  }

  invalidate(): void {
    this.fingerprints.clear();
    this.schedule();
  }

  private async captureAll(): Promise<void> {
    if (this.busy) {
      this.pending = true;
      return;
    }
    this.busy = true;
    try {
      do {
        this.pending = false;
        const project = this.store.project;
        // 即使某个本地模型缺失，其他镜头仍要生成缩略图。
        await preloadCharacters(project.shots).catch(() => {});
        const activeIds = new Set(project.shots.map((shot) => shot.id));
        for (const id of this.thumbs.keys()) {
          if (!activeIds.has(id)) {
            this.fingerprints.delete(id);
            this.thumbs.delete(id);
          }
        }
        for (let i = 0; i < project.shots.length; i++) {
          if (project !== this.store.project) break;
          const shot = project.shots[i];
          const fingerprint = JSON.stringify([project.aspect, shot.camera, shot.actors, shot.props, shot.lights, shot.environment]);
          if (this.fingerprints.get(shot.id) === fingerprint) continue;
          this.captureShot(project, i);
          this.fingerprints.set(shot.id, fingerprint);
          // captureShot 把共享场景切到第 i 镜；让出线程前切回当前镜，否则主视口会闪成别的镜头
          this.sm.sync(this.store.project, this.store.shotIndex);
          this.sm.setSelected(this.store.selected);
          await new Promise((r) => setTimeout(r, 0));
        }
      } while (this.pending);
    } finally {
      this.sm.sync(this.store.project, this.store.shotIndex);
      this.sm.setSelected(this.store.selected);
      this.busy = false;
    }
    this.onDone();
  }

  captureShot(project: Project, index: number): void {
    const shot = project.shots[index];
    if (!shot) return;
    this.applyAspect(aspectValue(project.aspect));
    this.sm.sync(project, index);
    // 用该镜的机位渲染；canvas 与相机画幅必须一致，否则和 solveCamera 的取景对不上
    const cs = this.sm.cameraState;
    if (cs) {
      this.camera.position.copy(cs.position);
      this.camera.up.copy(cs.up);
      this.camera.lookAt(cs.target);
      this.camera.setFocalLength(shot.camera.focalLength ?? 50);
      this.camera.updateProjectionMatrix();
    }
    // 只在真正渲染这一帧时藏 gizmo。之前是在整段异步捕获期间一直藏着，
    // 缩略图多/模型大时捕获要十几秒，用户切到导演视图会看不到相机和灯位。
    this.renderer.shadowMap.enabled = this.sm.shadowsOn;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.helpers(false);
    try {
      this.renderer.render(this.scene, this.camera);
    } finally {
      this.helpers(true);
    }
    const url = this.renderer.domElement.toDataURL("image/jpeg", 0.72);
    this.thumbs.set(shot.id, url);
    this.onThumb(shot.id, url);
  }

  thumbOf(shotId: string): string | undefined {
    return this.thumbs.get(shotId);
  }
}


export function initShotList(
  store: Store,
  sm: SceneManager,
  scene: THREE.Scene,
  requestRender: () => void,
  setHelpers?: (visible: boolean) => void,
): { thumbs: ThumbService; update: () => void } {
  const root = document.getElementById("shot-items")!;
  const thumbs = new ThumbService(store, scene, sm, onThumb, requestRender, setHelpers);
  const search = document.querySelector<HTMLInputElement>("#shot-search")!;
  const empty = document.getElementById("shot-empty")!;
  const count = document.getElementById("shot-count")!;
  let revision = -1;
  let active = -1;
  const images = new Map<string, HTMLImageElement>();
  let matches: number[] = [];
  const batch = document.createElement("button");
  batch.id = "batch-duration";
  batch.title = "按当前镜头的时长批量设置，可用撤销恢复";
  batch.onclick = () => {
    const seconds = durationMs(store.shot.duration) / 1000;
    if (!window.confirm(`将${search.value ? "搜索结果中的" : "全部"} ${matches.length} 镜设为每镜 ${seconds} 秒？可撤销。`)) return;
    store.transact(p => { for (const i of matches) p.shots[i].duration = seconds; });
  };
  search.oninput = render;
  function resetFilter(): void {
    search.value = "";
    render();
  }
  document.getElementById("clear-search")!.onclick = resetFilter;

  function onThumb(shotId: string, url: string): void {
    const img = images.get(shotId);
    if (!img) return;
    img.src = url;
    // 卡片按项目画幅显示（CSS 里那个 8/5 只是没图时的兜底）
    img.style.aspectRatio = String(aspectValue(store.project.aspect));
  }

  // 预演时只切换当前卡片，不重建图片或重置列表滚动位置。
  function update(): void {
    if (revision !== store.revision) return render();
    if (active === store.shotIndex) return;
    active = store.shotIndex;
    copy.disabled = !matches.includes(active);
    remove.disabled = copy.disabled || store.project.shots.length === 1;
    root.querySelector(".active")?.classList.remove("active");
    const card = root.querySelector(`[data-index="${active}"]`);
    card?.classList.add("active");
    card?.scrollIntoView({ block: "nearest" });
  }

  function clearDropMarks(): void {
    root.querySelectorAll(".drop-before, .drop-after").forEach((el) => el.classList.remove("drop-before", "drop-after"));
  }

  function render(): void {
    const scroll = root.scrollTop;
    const reveal = active !== store.shotIndex;
    active = store.shotIndex;
    revision = store.revision;
    root.replaceChildren();
    images.clear();
    matches = [];
    store.project.shots.forEach((shot, i) => {
      if (!matchesShot(shot, search.value)) return;
      matches.push(i);
      const card = document.createElement("div");
      card.className = "shot-card" + (i === store.shotIndex ? " active" : "");
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.draggable = !search.value.trim();
      card.dataset.index = String(i);

      const img = document.createElement("img");
      img.dataset.shot = shot.id;
      img.draggable = false;
      images.set(shot.id, img);
      const url = thumbs.thumbOf(shot.id);
      if (url) img.src = url;
      img.alt = shot.name;
      img.style.aspectRatio = String(aspectValue(store.project.aspect));
      card.appendChild(img);
      const duration = document.createElement("span");
      duration.className = "shot-time";
      duration.textContent = `${durationMs(shot.duration) / 1000}s`;
      card.appendChild(duration);

      const label = document.createElement("div");
      label.className = "shot-label";
      label.textContent = `${shot.id} ${shot.name}`;
      card.appendChild(label);

      const cam = shot.camera;
      const meta = document.createElement("div");
      meta.className = "shot-meta";
      meta.textContent = [
        cam.shotSize ? SHOT_TABLE[cam.shotSize].zh : undefined,
        cam.angle ? ANGLE_ZH[cam.angle] : undefined,
        `${cam.focalLength ?? 50}mm`,
        `${shot.actors.length}人`,
      ].filter(Boolean).join(" · ");
      card.appendChild(meta);

      if (shot.description) {
        const desc = document.createElement("div");
        desc.className = "shot-desc";
        desc.textContent = shot.description;
        desc.title = shot.description;
        card.appendChild(desc);
      }

      card.addEventListener("click", () => {
        store.setShotIndex(i);
        document.getElementById("app")!.classList.remove("open-shots");
      });
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          card.click();
        }
      });
      card.addEventListener("dragstart", (e) => {
        e.dataTransfer?.setData("application/x-storyboard-shot", shot.id);
      });
      card.addEventListener("dragend", clearDropMarks);
      card.addEventListener("dragover", (e) => {
        e.preventDefault();
        const r = card.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        card.classList.toggle("drop-before", !after);
        card.classList.toggle("drop-after", after);
      });
      card.addEventListener("dragleave", () => card.classList.remove("drop-before", "drop-after"));
      card.addEventListener("drop", (e) => {
        e.preventDefault();
        const after = card.classList.contains("drop-after");
        clearDropMarks();
        const id = e.dataTransfer?.getData("application/x-storyboard-shot");
        const from = store.project.shots.findIndex(s => s.id === id);
        if (from < 0 || !card.draggable) return;
        let to = after ? i + 1 : i;
        if (from === to || from + 1 === to) return;
        store.transact((p) => {
          const [moved] = p.shots.splice(from, 1);
          if (from < to) to -= 1;
          p.shots.splice(to, 0, moved);
          store.shotIndex = to;
        });
      });
      root.appendChild(card);
    });
    const total = store.project.shots.length;
    count.textContent = search.value ? `${matches.length} / ${total}` : String(total);
    batch.textContent = `将当前时长应用到${search.value ? "匹配的" : "全部"} ${matches.length} 镜`;
    batch.disabled = !matches.length;
    empty.hidden = matches.length !== 0;
    const hidden = !matches.includes(active);
    copy.disabled = hidden;
    remove.disabled = hidden || total === 1;
    if (reveal) root.querySelector(".shot-card.active")?.scrollIntoView({ block: "nearest" });
    else root.scrollTop = scroll;
  }

  // 底部操作按钮
  const actions = document.createElement("div");
  actions.className = "shot-actions";
  for (const [text, fn] of [
    ["＋ 新增", () => {
      store.transact((p) => {
        const shot = newShot(nextShotId(p.shots));
        search.value = "";
        p.shots.push(shot);
        store.shotIndex = p.shots.length - 1;
      });
    }],
    ["复制", () => {
      const src = store.shot;
      const clone = structuredClone(src) as typeof src;
      store.transact((p) => {
        clone.id = nextShotId(p.shots);
        delete clone.chapter;
        clone.name = src.name + " 副本";
        search.value = "";
        store.shotIndex++;
        p.shots.splice(store.shotIndex, 0, clone);
      });
    }],
    ["删除", () => {
      if (store.project.shots.length <= 1) return;
      store.transact((p) => {
        const [removed] = p.shots.splice(store.shotIndex, 1);
        if (p.album?.coverId === removed.id) delete p.album.coverId;
      });
    }],
  ] as [string, () => void][]) {
    const btn = document.createElement("button");
    btn.textContent = text;
    btn.addEventListener("click", fn);
    actions.appendChild(btn);
  }
  const [, copy, remove] = actions.querySelectorAll("button");
  document.getElementById("shot-list")!.append(batch, actions);

  render();
  return { thumbs, update };
}
