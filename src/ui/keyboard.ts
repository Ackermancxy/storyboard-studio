// P2/P3/P7：快捷键。Tab/T 视图、W/E 模式、Delete、1–9、Ctrl+D、? 帮助。
import type { Store } from "../state/store";
import { nextId } from "../state/store";
import { showHelpModal } from "./modals";

export function initKeyboard(
  store: Store,
  hooks: {
    timeline: { toggle(): void; pause(): void; step(delta: number): void };
    setMode: (m: "translate" | "rotate") => void;
    toggleView: () => void;
    toggleTop: () => void;
    frameAll: () => void;
    toggleFly: (target: "view" | "shot" | "selected") => void;
    exitFly: () => void;
    isFlying: () => boolean;
  },
): void {
  window.addEventListener("keydown", (e) => {
    const t = e.target instanceof HTMLElement ? e.target : document.body;
    if (document.querySelector("dialog[open]")) return;
    const modal = [...document.querySelectorAll(".modal-backdrop")].at(-1);
    if (modal) {
      if (e.key === "Escape") modal.querySelector<HTMLButtonElement>("[data-act=cancel], [data-act=close]")?.click();
      return;
    }
    if (e.isComposing || ("showPopover" in HTMLElement.prototype && document.querySelector(":popover-open"))) return;
    if (t.matches("input,textarea,select") || t.isContentEditable) return;
    if (!hooks.isFlying() && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === " ") {
        if (t.matches("button") && t.matches(":focus-visible")) return;
        e.preventDefault();
        if (!e.repeat) hooks.timeline.toggle();
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        hooks.timeline.step(e.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      if (e.key === "Escape" || ["t", "f", "v", "x", "tab", "?", "/"].includes(e.key.toLowerCase())) hooks.timeline.pause();
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      store.redo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicateSelected(store);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // F 视图相机 / V 机位相机 / X 选中对象（再按同键或 Esc 退出）
    const flyKey = e.key.toLowerCase();
    if (!e.altKey && (flyKey === "f" || flyKey === "v" || flyKey === "x")) {
      e.preventDefault();
      hooks.toggleFly(flyKey === "f" ? "view" : flyKey === "v" ? "shot" : "selected");
      return;
    }
    if (e.key === "Escape" && hooks.isFlying()) {
      hooks.exitFly();
      return;
    }
    // 飞行中：移动键归飞行器，别抢 W/E 的 gizmo 切换与空格等
    if (hooks.isFlying()) {
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "q", "e", "c", " "].includes(k)) return;
    }
    switch (e.key) {
      case "Tab": if (t === document.body || t.tagName === "CANVAS") { e.preventDefault(); hooks.toggleView(); } break;
      case "t": case "T": hooks.toggleTop(); break;
      case "Home": e.preventDefault(); hooks.frameAll(); break;
      case "w": case "W": hooks.setMode("translate"); break;
      case "e": case "E": hooks.setMode("rotate"); break;
      case "?": case "/": showHelpModal(); break;
      case "Delete": case "Backspace": deleteSelected(store); break;
      default:
        if (/^[1-9]$/.test(e.key)) {
          const i = parseInt(e.key, 10) - 1;
          if (i < store.project.shots.length) store.setShotIndex(i);
        }
        break;
    }
  });
}

function deleteSelected(store: Store): void {
  const sel = store.selected;
  if (!sel || sel.type === "camera" || sel.type === "environment") return;
  if (sel.type === "actor") return store.deleteActor(sel.id);
  store.transact((p) => {
    const shot = p.shots[store.shotIndex];
    if (sel.type === "prop") shot.props = shot.props.filter((x) => x.id !== sel.id);
    if (sel.type === "light") shot.lights = shot.lights.filter((l) => l.id !== sel.id);
  });
}

function duplicateSelected(store: Store): void {
  const sel = store.selected;
  if (!sel) return;
  const shot = store.shot;
  if (sel.type === "actor") {
    const src = shot.actors.find((a) => a.id === sel.id);
    if (!src) return;
    const clone = structuredClone(src);
    store.transact((p) => {
      const s = p.shots[store.shotIndex];
      clone.id = nextId(s.actors, "A");
      clone.position = [clone.position[0] + 0.5, clone.position[1] + 0.3];
      s.actors.push(clone);
    });
    store.setSelected({ type: "actor", id: clone.id });
  } else if (sel.type === "prop") {
    const src = shot.props.find((x) => x.id === sel.id);
    if (!src) return;
    const clone = structuredClone(src);
    store.transact((p) => {
      const s = p.shots[store.shotIndex];
      clone.id = nextId(s.props, "P");
      clone.position = [clone.position[0] + 0.5, clone.position[1] + 0.3];
      s.props.push(clone);
    });
    store.setSelected({ type: "prop", id: clone.id });
  }
}
