import type { Scene } from "three";
import type { Project } from "../types";
import type { Store } from "../state/store";
import type { SceneManager } from "../scene/SceneManager";
import { aspectValue, cameraHudText } from "../scene/camera";
import { buildTimeline, timecode } from "../state/timeline";
import { renderLightMapCanvas } from "./lightmap";
import { aspectDims, OffscreenRenderer } from "./render";
import { downloadText } from "./files";
import { escapeHtml as escape, type Frame } from "./html";
import { buildAlbum } from "./album";

/** 自包含、无脚本。只嵌入渲染图和审阅文字，不打包工程、模型或拍摄备注。 */
export function buildReview(project: Project, frames: Frame[]): string {
  const { total, spans } = buildTimeline(project.shots);
  const title = escape(project.title);
  const cards = project.shots.map((shot, i) => {
    const { start, end } = spans[i];
    const label = escape(shot.id + " · " + shot.name);
    return `<article>
      <img class="frame" src="${escape(frames[i].image)}" alt="${label}">
      <section>
        <small>${timecode(start, "csv")} – ${timecode(end, "csv")}　/　${(end - start) / 1000}s</small>
        <h2>${label}</h2>
        <strong>${escape(cameraHudText(shot.camera, project.sensor))}</strong>
        <p>${escape(shot.description)}</p>
      </section>
      <img class="map" src="${escape(frames[i].map)}" alt="灯位俯视图">
    </article>`;
  }).join("\n");
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · 分镜审阅</title>
<style>
*{box-sizing:border-box}body{max-width:1260px;margin:auto;padding:4vw;font:15px/1.65 system-ui,sans-serif;color:#202631;overflow-wrap:anywhere}
header{border-bottom:2px solid;padding-bottom:20px}h1,h2{margin:.18em 0;line-height:1.35}
small{font:12px/1.5 ui-monospace,monospace;color:#586474}strong{color:#276187;font-size:.9em}
article{display:grid;grid-template-columns:42% 1fr 21%;gap:3%;align-items:center;padding:24px 0;border-bottom:1px solid #ccd3da;break-inside:avoid}
img{width:100%;display:block}.frame{max-height:46vh;object-fit:contain;background:#17181c}
p{white-space:pre-wrap;margin:10px 0 0}h2{font-size:1.25em}
@media screen and (max-width:720px){article{grid-template-columns:1fr 30%;gap:14px}.frame{grid-column:1/-1}}
@page{size:A4;margin:12mm}
@media print{body{padding:0;font-size:10pt}article{padding:5mm 0}.frame{max-height:65mm}small{font-size:8pt}header{break-after:avoid}}
</style></head><body>
<header><small>STORYBOARD STUDIO　/　分镜审阅</small><h1>${title}</h1>
${spans.length} 镜　·　${timecode(total)}　·　${project.aspect}　·　${project.sensor}</header>
${cards}</body></html>`;
}

export async function exportHtml(kind: "album" | "review" | "album-pdf", store: Store, sm: SceneManager, scene: Scene, progress: (n: number) => void): Promise<void> {
  const project = structuredClone(store.project);
  const { w, h } = aspectDims(aspectValue(project.aspect), 1280);
  const off = new OffscreenRenderer(scene, sm);
  const frames: Frame[] = [];
  try {
    for (const [i, shot] of project.shots.entries()) {
      const image = off.renderShot(project, i, w, h, "image/jpeg");
      const map = renderLightMapCanvas(project.title, shot, false, 420, true, sm.cameraState).toDataURL();
      frames.push({ image, map });
      off.restore(store);
      progress(i + 1);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  } finally {
    off.restore(store);
    off.dispose();
  }
  const name = project.title.replace(/[\\/:*?"<>|]/g, "_") || "未命名";
  if (kind === "album-pdf") await printAlbum(buildAlbum(project, frames));
  else if (kind === "album") downloadText(buildAlbum(project, frames), `${name}_写真分镜本.html`, "text/html");
  else downloadText(buildReview(project, frames), `${name}_分镜审阅.html`, "text/html");
}

/** 在独立文档中打印同一份写真本，避免编辑器样式和工具栏进入 PDF。 */
async function printAlbum(html: string): Promise<void> {
  const frame = document.createElement("iframe");
  frame.title = "A4 写真本打印";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-1200px;top:0;width:794px;height:1123px;border:0;pointer-events:none";
  const loaded = new Promise<void>((resolve, reject) => {
    frame.onload = () => resolve();
    frame.onerror = () => reject(new Error("写真本加载失败"));
  });
  frame.srcdoc = html;
  document.body.append(frame);
  try {
    await loaded;
    const win = frame.contentWindow;
    if (!win) throw new Error("无法打开打印窗口");
    await win.document.fonts.ready;
    win.addEventListener("afterprint", () => setTimeout(() => frame.remove(), 0), { once: true });
    win.print();
  } catch (error) {
    frame.remove();
    throw error;
  }
}
