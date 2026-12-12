// P2：项目状态、事件、快照式撤销重做、localStorage 自动保存（SPEC §3）。
import type { Actor, Project, Prop, Shot } from "../types";
import { modelLists } from "../scene/assets";
import { normalizeProject } from "./normalize";
import { defaultLights, newShot } from "./shotFactory";

export type Selection = { type: "actor" | "prop" | "light" | "camera" | "environment"; id: string } | null;

const LS_KEY = "storyboard.project.v1";
const MAX_UNDO = 100;

export function newProject(title = "未命名项目"): Project {
  return { version: 1, title, aspect: "3:2", sensor: "FF", shots: [newShot("S01", "新镜头")] };
}

function loadStored(): Project | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Project;
    if (p?.version === 1 && Array.isArray(p.shots) && p.shots.length > 0) {
      return normalizeProject(p, modelLists()).project;
    }
  } catch {
    /* 损坏的存档当没有 */
  }
  return null;
}

/** 无存档时的示例项目：2 镜（站立全景 / 坐椅子中景） */
export function sampleProject(): Project {
  const p = newProject("示例项目");
  const s1 = p.shots[0];
  s1.name = "全景";
  s1.description = "人物全身站立，交代环境与体态";
  s1.actors = [{
    id: "A", label: "主角", model: "mikoto", position: [0, 0], facing: 15,
    pose: { preset: "stand" }, gaze: null,
  }];
  s1.camera = { mode: "auto", focalLength: 35, shotSize: "FS", azimuth: 20, angle: "eye", placement: "center" };
  s1.lights = defaultLights("A");
  const s2 = newShot("S02", "坐姿中景");
  s2.description = "坐在椅子上，腰部以上中景";
  s2.actors = [{
    id: "A", label: "主角", model: "mikoto", position: [0, 0], facing: -20,
    pose: { preset: "sit_chair" }, gaze: "camera",
  }];
  s2.props = [{ id: "P1", model: "chair", position: [0, 0], facing: -20 }];
  s2.camera = { mode: "auto", focalLength: 50, shotSize: "MS", azimuth: -15, angle: "eye", placement: "left-third", subject: "A" };
  s2.lights = defaultLights("A");
  p.shots.push(s2);
  return p;
}

/** 新建镜头的默认三点光在 shotFactory 里，这里 re-export 方便旧引用 */
export { defaultLights } from "./shotFactory";

type Snapshot = { project: Project; shotIndex: number; selected: Selection };
type Change = "edit" | "navigate";

export class Store {
  project: Project;
  shotIndex = 0;
  selected: Selection = null;
  /** 每次 transact/undo/redo/replace 递增；UI 用它判断面板是否需要重建 */
  revision = 0;
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private pending: Snapshot | null = null;
  private listeners = new Set<(change: Change) => void>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.project = loadStored() ?? sampleProject();
  }

  subscribe(fn: (change: Change) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(change: Change = "edit"): void {
    if (change === "edit") this.scheduleSave();
    for (const fn of [...this.listeners]) fn(change);
  }

  get shot(): Shot {
    return this.project.shots[this.shotIndex];
  }

  /** 常规修改：自动入撤销栈 */
  transact(fn: (p: Project) => void): void {
    this.pushUndo();
    fn(this.project);
    this.clampIndices();
    this.revision++;
    this.emit();
  }
  /** 不入撤销栈的刷新（如文本改完、预设列表变化） */
  touch(): void {
    this.emit();
  }
  /** 拖动/滑杆中的实时预览：不入撤销栈，配对 endDrag 入栈 */
  preview(fn: (p: Project) => void): void {
    fn(this.project);
    this.emit();
  }
  /** 拖动开始时抓快照（重复调用不覆盖）——lil-gui 没有 onStartChange，用这个兜底 */
  beginDragOnce(): void {
    if (!this.pending) this.pending = this.snapshot();
  }
  beginDrag(): void {
    this.pending = this.snapshot();
  }
  endDrag(): void {
    if (!this.pending) return;
    this.undoStack.push(this.pending);
    while (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
    this.pending = null;
    this.revision++;
    this.emit();
  }

  private snapshot(): Snapshot {
    return structuredClone({ project: this.project, shotIndex: this.shotIndex, selected: this.selected });
  }

  private restore(snapshot: Snapshot): void {
    this.pending = null;
    this.project = snapshot.project;
    this.shotIndex = snapshot.shotIndex;
    this.selected = snapshot.selected;
    this.revision++;
    this.clampIndices();
    this.emit();
  }

  private pushUndo(): void {
    if (this.pending) {
      this.undoStack.push(this.pending);
      this.pending = null;
    }
    this.undoStack.push(this.snapshot());
    while (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }

  canUndo(): boolean { return this.undoStack.length > 0; }
  canRedo(): boolean { return this.redoStack.length > 0; }
  undo(): void {
    if (!this.canUndo()) return;
    this.redoStack.push(this.snapshot());
    this.restore(this.undoStack.pop()!);
  }
  redo(): void {
    if (!this.canRedo()) return;
    this.undoStack.push(this.snapshot());
    this.restore(this.redoStack.pop()!);
  }

  private clampIndices(): void {
    this.shotIndex = Math.min(this.shotIndex, this.project.shots.length - 1);
    if (this.shotIndex < 0) this.shotIndex = 0;
    this.validateSelection();
  }

  setShotIndex(i: number): void {
    const index = Math.max(0, Math.min(i, this.project.shots.length - 1));
    if (index === this.shotIndex) return;
    this.shotIndex = index;
    this.validateSelection();
    this.emit("navigate");
  }

  setSelected(s: Selection): void {
    this.selected = s;
    this.emit("navigate");
  }

  private validateSelection(): void {
    const sel = this.selected;
    if (!sel) return;
    const shot = this.shot;
    const exists =
      sel.type === "camera" ||
      sel.type === "environment" ||
      (sel.type === "actor" && shot.actors.some((a) => a.id === sel.id)) ||
      (sel.type === "prop" && shot.props.some((p) => p.id === sel.id)) ||
      (sel.type === "light" && shot.lights.some((l) => l.id === sel.id));
    if (!exists) this.selected = null;
  }

  /**
   * 磁盘文件被外部修改（AI 协同）后整体替换：保留当前镜头与选中项，
   * 这样 AI 改完用户还能接着调，而不是被打回第一镜。
   */
  externalReplace(p: Project, newBinding = false): void {
    // 跨文件撤销不能把上个项目内容自动写入新文件。
    if (newBinding) this.resetHistory();
    else this.pushUndo();
    const shotId = this.project.shots[this.shotIndex]?.id;
    this.project = p;
    this.revision++;
    const idx = shotId ? p.shots.findIndex((s) => s.id === shotId) : -1;
    this.shotIndex = idx >= 0 ? idx : Math.min(this.shotIndex, p.shots.length - 1);
    if (this.shotIndex < 0) this.shotIndex = 0;
    this.validateSelection();
    this.emit();
  }

  /** 整体替换项目（打开文件 / 导入 AI JSON / 新建），入撤销栈 */
  replaceProject(p: Project): void {
    this.pushUndo();
    this.project = p;
    this.revision++;
    this.shotIndex = 0;
    this.selected = null;
    this.emit();
  }

  deleteActor(id: string): void {
    this.transact(() => {
      const shot = this.shot;
      shot.actors = shot.actors.filter(a => a.id !== id);
      for (const a of shot.actors) if (a.gaze === id) a.gaze = null;
      for (const light of shot.lights) if (light.subject === id) light.subject = shot.actors[0]?.id;
      const subject = shot.camera.subject;
      if (subject === id) shot.camera.subject = undefined;
      if (Array.isArray(subject)) {
        const rest = subject.filter(value => value !== id);
        shot.camera.subject = rest.length ? rest : undefined;
      }
    });
  }

  findSelectedActor(): Actor | undefined {
    const sel = this.selected;
    return sel?.type === "actor" ? this.shot.actors.find((a) => a.id === sel.id) : undefined;
  }
  findSelectedProp(): Prop | undefined {
    const sel = this.selected;
    return sel?.type === "prop" ? this.shot.props.find((x) => x.id === sel.id) : undefined;
  }

  resetHistory(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.pending = null;
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flushLocal(), 500);
  }

  flushLocal(): void {
    if (this.saveTimer === undefined) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(this.project));
    } catch {
      console.warn("本地缓存写入失败，请下载项目 JSON 备份。");
    }
  }
}

/** 镜内唯一 id：按前缀取现有最大序号 +1（A/B/C…、P1/P2…、L1/L2…） */
export function nextId(existing: { id: string }[], prefix: string): string {
  // 注意：人物 id 是纯字母（A/B/C…），不能靠 parseInt 取最大值 —— "A".slice(1) 是 ""，
  // parseInt 得 NaN，原实现会再生成一个 "A" 造成重号（场景按 id 索引，重号会互相顶掉）
  const used = new Set(existing.map((e) => e.id));
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  if (prefix === "A") {
    for (const ch of letters) if (!used.has(ch)) return ch;
    let n = 1;
    while (used.has(`A${n}`)) n++;
    return `A${n}`;
  }
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export function nextShotId(shots: { id: string }[]): string {
  let max = 0;
  for (const s of shots) {
    const n = parseInt(s.id.replace(/^S/, ""), 10);
    if (Number.isFinite(n)) max = Math.max(max, n);
  }
  return `S${String(max + 1).padStart(2, "0")}`;
}

export { newShot };
