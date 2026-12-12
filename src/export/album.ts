import type { Project, LightRole, Shot } from "../types";
import { cameraHudText } from "../scene/camera";
import { buildTimeline, timecode } from "../state/timeline";
import { escapeHtml as esc, type Frame } from "./html";
import css from "./album.css?raw";
import reader from "./album-reader.js?raw";

const roles: Record<LightRole, string> = {
  key: "主光", fill: "补光", rim: "轮廓光", back: "背景光", practical: "场景光", ambient: "环境光",
};

function chaptersFor(shots: Shot[]) {
  const custom = shots.some(s => s.chapter?.trim());
  const count = custom || shots.length < 6 ? 1 : 3;
  const chapters: { start: number; title: string }[] = [];
  const byShot = shots.map((shot, i) => {
    const title = shot.chapter?.trim();
    const autoStart = !custom && i === Math.floor(chapters.length * shots.length / count);
    if (i === 0 || title || autoStart) {
      chapters.push({ start: i, title: title || shot.name || shot.id });
    }
    return chapters.length - 1;
  });
  return { chapters, byShot };
}

function paragraph(cls: string, text?: string): string {
  return text?.trim() ? `<p class="${cls}">${esc(text.trim())}</p>` : "";
}

function lighting(shot: Shot, map: string, i: number): string {
  const legend = shot.lights.map(l => {
    const placement = l.role === "ambient" ? "" : ` · 方位 ${l.azimuth}° · 仰角 ${l.elevation}° · ${l.distance ?? 3} m`;
    return `<li><b>${esc(l.id)}　${roles[l.role]}</b>　${l.colorTemp ?? 5600} K${esc(placement)} · 强度 ${l.intensity}</li>`;
  }).join("");
  return `<dialog id="plan-${i}" aria-labelledby="label-${i}">
    <form method="dialog"><button autofocus>关闭 ×</button></form>
    <h3 id="label-${i}">${esc(shot.id)}　/　机位与布光</h3>
    <img src="${esc(map)}" alt="机位与灯位俯视图">
    ${legend ? `<ul>${legend}</ul>` : "<p>本镜未添加灯具</p>"}
  </dialog>`;
}

/** 自包含的翻页写真本。页面锚点只用顺序号，镜头 ID 和所有文案只作为纯文本。 */
export function buildAlbum(project: Project, frames: Frame[]): string {
  const { shots, album } = project;
  if (!shots.length || frames.length !== shots.length) throw new Error("写真本缺少镜头画面");
  const { total, spans } = buildTimeline(shots);
  const { chapters, byShot } = chaptersFor(shots);
  const cover = Math.max(0, shots.findIndex(s => s.id === album?.coverId));
  const title = esc(project.title);
  const [heading, ...subtitle] = title.split(" · ");
  const intro = album?.intro || Array.from(shots[0].description).slice(0, 96).join("");
  const number = (n: number) => String(n + 1).padStart(2, "0");
  const toc = chapters.map((ch, i) => `<a href="#shot-${ch.start}">${number(i)}　${esc(ch.title)}</a>`).join("");
  const index = shots.map((s, i) => `<a href="#shot-${i}" title="${esc(s.name)}" aria-label="${esc(s.id + " " + s.name)}">${number(i)}</a>`).join("");
  const pages = shots.map((s, i) => {
    const ch = byShot[i];
    const { start, end } = spans[i];
    const camera = cameraHudText(s.camera, project.sensor);
    const light = s.lights.filter(l => l.role !== "ambient").map(l => `${roles[l.role]} ${l.colorTemp ?? 5600} K`).join("　/　");
    const last = i === shots.length - 1;
    return `<section id="shot-${i}" class="tone-${ch % 3}"><div class="spread">
      <figure><img class="frame" src="${esc(frames[i].image)}" alt="${esc(s.name)}">
        <figcaption>${esc(s.id)}　/　${timecode(start, "csv")} — ${timecode(end, "csv")}　/　${(end - start) / 1000} 秒</figcaption>
      </figure>
      <article>
        <small>${esc(s.id)}　/　${number(ch)}　${esc(chapters[ch].title)}</small>
        <h2>${esc(s.name || s.id)}</h2>
        ${paragraph("story", s.description)}
        ${paragraph("cue", s.cue)}
        ${paragraph("spec", camera + (s.exposure ? "　/　" + s.exposure : ""))}
        ${album?.includeNotes === true ? paragraph("notes", s.notes) : ""}
        ${paragraph("lights", light)}
        <nav>
          <a href="#${i ? "shot-" + (i - 1) : "cover"}">← 上一页</a><a href="#cover">目录</a>
          <button aria-haspopup="dialog" aria-controls="plan-${i}">机位与布光</button>
          <a href="#${last ? "cover" : "shot-" + (i + 1)}">${last ? "回到封面" : "下一页 →"}</a>
        </nav>
        ${lighting(s, frames[i].map, i)}
      </article></div></section>`;
  }).join("\n");
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · 写真分镜本</title><style>${css}</style></head><body>
<section class="cover" id="cover"><div class="spread">
  <figure><img src="${esc(frames[cover].image)}" alt="封面 · ${esc(shots[cover].name)}">
    <figcaption>${esc(shots[cover].id)}　/　${esc(shots[cover].name)}</figcaption>
  </figure>
  <article>
    <small>STORYBOARD STUDIO　/　写真分镜本</small>
    <h1>${heading}</h1>
    ${subtitle.length ? `<div class="subtitle">${subtitle.join(" · ")}</div>` : ""}
    ${paragraph("story", intro)}
    <div class="stats">${shots.length} 镜　/　${esc(project.aspect)}　/　${timecode(total, "csv")}</div>
    <nav class="index" aria-label="镜头索引">${index}</nav>
    <nav class="toc" aria-label="章节">${toc}</nav>
    ${paragraph("notes", album?.preparation)}
    <button id="print-album" type="button" title="在打印窗口选择另存为 PDF，并启用背景图形">导出 A4 PDF · 竖版每页 3 镜</button>
    <p class="help">← → 翻页　·　Home 回封面　·　点击缩略图跳转</p>
  </article>
</div></section>
${pages}
<script>${reader}</script></body></html>`;
}
