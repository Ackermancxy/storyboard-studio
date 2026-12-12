import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Store, newProject, sampleProject } from "../src/state/store";
import { normalizeProject } from "../src/state/normalize";

describe("项目历史与缓存", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("删除最后一镜后订阅者始终能拿到有效镜头，撤销也恢复选择", () => {
    const store = new Store();
    store.setShotIndex(1);
    store.setSelected({ type: "prop", id: "P1" });
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.shot.id));
    store.transact(p => p.shots.pop());
    expect(store.selected).toBeNull();
    store.undo();
    expect(store.selected).toEqual({ type: "prop", id: "P1" });
    store.redo();
    expect(seen).toEqual(["S01", "S02", "S01"]);
  });
  it("切镜和选择不触发持久化，页面离开前可立即保存未提交到缓存的编辑", () => {
    const store = new Store();
    store.setShotIndex(1);
    store.setSelected({ type: "camera", id: "camera" });
    vi.advanceTimersByTime(600);
    expect(localStorage.setItem).not.toHaveBeenCalled();
    store.transact(p => { p.title = "新片"; });
    store.flushLocal();
    vi.advanceTimersByTime(600);
    expect(localStorage.setItem).toHaveBeenCalledTimes(1);
    expect(localStorage.setItem).toHaveBeenCalledWith("storyboard.project.v1", JSON.stringify(store.project));
  });
  it("绑定不同文件时隔离撤销历史，同一文件的外部更新可撤销", () => {
    const store = new Store();
    store.replaceProject(newProject("历史"));
    store.externalReplace(newProject("另一个文件"), true);
    expect(store.canUndo()).toBe(false);
    store.externalReplace(newProject("协作修改"));
    store.undo();
    expect(store.project.title).toBe("另一个文件");
    expect(store.canUndo()).toBe(false);
  });
  it("删除人物时清理视线、灯光和多主体机位引用，撤销可完整恢复", () => {
    const store = new Store();
    const shot = store.shot;
    shot.actors.push({ ...structuredClone(shot.actors[0]), id: "B", gaze: "A" });
    shot.camera.subject = ["A", "B"];
    const original = structuredClone(shot);
    store.deleteActor("A");
    expect(shot.camera.subject).toEqual(["B"]);
    expect(shot.actors[0].gaze).toBeNull();
    expect(shot.lights.every(l => l.subject === "B")).toBe(true);
    store.undo();
    expect(store.shot).toEqual(original);
  });
  it("连续拖动仅占一步历史，结束后立即通知工具栏", () => {
    const store = new Store();
    const states: boolean[] = [];
    store.subscribe(() => states.push(store.canUndo()));
    for (const value of [50, 85]) {
      store.beginDragOnce();
      store.preview(() => { store.shot.camera.focalLength = value; });
    }
    store.endDrag();
    expect(states).toEqual([false, false, true]);
    store.undo();
    expect(store.shot.camera.focalLength).toBe(35);
    expect(store.canUndo()).toBe(false);
  });
});

describe("导入一致性", () => {
  it("机身、镜号和小数时长可往返，修复重复镜号不会抢占其他有效编号", () => {
    const p = sampleProject();
    p.sensor = "M43";
    p.shots[0].duration = 0.675;
    p.shots[0].id = "S02";
    const { project } = normalizeProject({ ...p, shots: [...p.shots, { id: "S03" }, {}] },
      { characters: ["mikoto"], props: ["chair"] });
    expect(project.sensor).toBe("M43");
    expect(project.shots[0].duration).toBe(0.675);
    expect(new Set(project.shots.map(s => s.id)).size).toBe(4);
    expect(project.shots[2].id).toBe("S03");
  });
});

it("导入和重开复杂场景不截断对象列表", () => {
  const input = {
    shots: [{
      actors: Array.from({ length: 9 }, (_, i) => ({ id: "A" + i, model: "man" })),
      props: Array.from({ length: 27 }, (_, i) => ({ id: "P" + i, model: "chair" })),
      lights: Array.from({ length: 13 }, (_, i) => ({ id: "L" + i, role: "fill" })),
    }],
  };
  const { project } = normalizeProject(input, { characters: ["man"], props: ["chair"] });
  expect(project.shots[0].actors).toHaveLength(9);
  expect(project.shots[0].props).toHaveLength(27);
  expect(project.shots[0].lights).toHaveLength(13);
});
