import type { Store } from "../state/store";
import { buildTimeline, shotAt, timecode } from "../state/timeline";
import type { Viewport } from "./viewport";

export function initTimeline(store: Store, viewport: Viewport) {
  const play = document.querySelector<HTMLButtonElement>("#play")!;
  const prev = document.querySelector<HTMLButtonElement>("#prev-shot")!;
  const next = document.querySelector<HTMLButtonElement>("#next-shot")!;
  const loop = document.getElementById("loop")!;
  const speed = document.querySelector<HTMLSelectElement>("#speed")!;
  const seek = document.querySelector<HTMLInputElement>("#seek")!;
  const now = document.getElementById("time-now")!;
  const end = document.getElementById("time-end")!;
  const segments = document.getElementById("segments")!;
  let timeline = buildTimeline(store.project.shots);
  let cursor = 0;
  let index = store.shotIndex;
  let frame = 0;
  let lastTick = 0;
  let revision = store.revision;

  function drawTrack(): void {
    seek.max = String(timeline.total);
    end.textContent = timecode(timeline.total);
    segments.replaceChildren(...timeline.spans.map(({ start, end }, i) => {
      const span = document.createElement("span");
      span.style.flex = String(end - start);
      span.textContent = store.project.shots[i].id;
      return span;
    }));
  }

  function display(): void {
    seek.value = String(Math.floor(cursor));
    const text = timecode(cursor);
    if (now.textContent !== text) {
      now.textContent = text;
      seek.setAttribute("aria-valuetext", text);
    }
    prev.disabled = index === 0;
    next.disabled = index === timeline.spans.length - 1;
    segments.children[index].classList.add("current");
  }

  function pause(): void {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
    play.textContent = "▶";
    play.setAttribute("aria-label", "播放");
    document.body.classList.remove("playing");
  }

  function jump(ms: number): void {
    cursor = Math.max(0, Math.min(ms, timeline.total));
    const target = shotAt(timeline, cursor);
    if (target !== index) {
      segments.children[index].classList.remove("current");
      index = target;
      store.setShotIndex(index);
    }
    display();
  }

  function tick(t: number): void {
    const target = cursor + Math.max(0, t - lastTick) * Number(speed.value);
    lastTick = t;
    const repeat = loop.getAttribute("aria-pressed") === "true";
    jump(repeat ? target % timeline.total : target);
    if (cursor === timeline.total) pause();
    if (frame) frame = requestAnimationFrame(tick);
  }

  function toggle(): void {
    if (frame) return pause();
    if (viewport.mode !== "shot" || viewport.flying) viewport.setMode("shot");
    if (cursor >= timeline.total) jump(0);
    play.textContent = "Ⅱ";
    play.setAttribute("aria-label", "暂停");
    document.body.classList.add("playing");
    lastTick = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function step(delta: number): void {
    pause();
    viewport.exitFly();
    const target = Math.max(0, Math.min(index + delta, timeline.spans.length - 1));
    jump(timeline.spans[target].start);
  }

  store.subscribe((change) => {
    if (revision !== store.revision || index !== store.shotIndex) {
      pause();
      if (revision !== store.revision) {
        revision = store.revision;
        timeline = buildTimeline(store.project.shots);
        drawTrack();
      } else {
        segments.children[index].classList.remove("current");
      }
      index = store.shotIndex;
      cursor = timeline.spans[index].start;
      display();
    } else if (change === "edit") pause();
  });

  prev.onclick = () => step(-1);
  next.onclick = () => step(1);
  play.onclick = toggle;
  loop.onclick = () => loop.setAttribute("aria-pressed", String(loop.getAttribute("aria-pressed") !== "true"));
  seek.oninput = () => {
    pause();
    viewport.exitFly();
    jump(seek.valueAsNumber);
  };
  // 编辑、切换视角或弹窗时冻结播放，避免输入过程中切到别的镜头。
  document.addEventListener("pointerdown", (e) => {
    if (!(e.target as Element).closest("#timeline")) pause();
  }, true);
  document.addEventListener("focusin", (e) => {
    if (!(e.target as Element).closest("#timeline")) pause();
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  drawTrack();
  display();
  return { toggle, step, pause };
}
