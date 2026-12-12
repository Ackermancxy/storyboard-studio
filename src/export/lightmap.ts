// P5：俯视灯位图（单镜一张，2D 绘制：人物/道具/灯/相机位置与朝向）。
import type { Shot } from "../types";
import type { Store } from "../state/store";
import { solveCamera, type CameraSolve } from "../scene/camera";
import { characterDef } from "../scene/assets";
import { placeLight, ROLE_COLORS } from "../scene/lights";
import { downloadDataURL } from "./files";

const FONT = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';

const SIZE = 1056;

export function exportLightMap(store: Store, camera?: CameraSolve | null): void {
  const canvas = renderLightMapCanvas(store.project.title, store.shot, true, SIZE, false, camera);
  downloadDataURL(canvas.toDataURL("image/png"), `${store.project.title}_${store.shot.id}_灯位图.png`);
}

/** 画一张灯位图（分镜表复用；compact=true 时不标道具名，避免小尺寸下文字成团） */
export function renderLightMapCanvas(
  title: string,
  shot: Shot,
  withTitle = true,
  size = SIZE,
  compact = false,
  camera?: CameraSolve | null,
  dark = false,
): HTMLCanvasElement {
  const cs = camera ?? solveCamera(shot.camera, shot.actors.map(a => ({
    id: a.id, position: a.position, facing: a.facing,
    height: characterDef(a.model)?.height ?? 1.73,
  })), 1.5);
  const lights = shot.lights.filter(light => light.role !== "ambient");
  const placements = lights.map(light => {
    const subject = shot.actors.find(a => a.id === light.subject) ?? shot.actors[0];
    return placeLight(light.azimuth, light.elevation, light.distance ?? 3, subject?.position ?? [0, 0],
      subject?.facing ?? 0, characterDef(subject?.model ?? "")?.height ?? 1.73);
  });
  // 小图优先框住机位、灯和人物，远处背景建筑不影响比例。单独导出时保留全景。
  let extent = 0;
  for (const pos of [cs.position, cs.target, ...placements.map(p => p.position)]) {
    extent = Math.max(extent, Math.abs(pos.x), Math.abs(pos.z));
  }
  for (const entity of compact ? shot.actors : [...shot.actors, ...shot.props]) {
    extent = Math.max(extent, ...entity.position.map(Math.abs));
  }
  const range = Math.max(5, Math.ceil(extent * (compact ? 1.3 : 1.15)));
  const scale = size / (range * 2);
  const ink = dark ? "#dde3ec" : "#111";
  const green = dark ? "#69ddbb" : "#2f8f65";
  /** 世界 (x, z) → 画布坐标（+Z 朝下，+X 朝右） */
  const toXY = (x: number, z: number): [number, number] => [size / 2 + x * scale, size / 2 + z * scale];

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = dark ? "#191b22" : "#ffffff";
  ctx.fillRect(0, 0, size, size);

  const grid = Math.ceil(range / 20);
  ctx.strokeStyle = dark ? "#323640" : "#e4e4e8";
  ctx.lineWidth = 1;
  for (let i = -Math.floor(range / grid) * grid; i <= range; i += grid) {
    const [gx] = toXY(i, 0);
    const [, gy] = toXY(0, i);
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(size, gy);
    ctx.stroke();
  }
  // 坐标轴标注
  ctx.fillStyle = "#999";
  ctx.font = `12px ${FONT}`;
  ctx.fillText(`每格 ${grid}m`, 8, size - 10);
  const ambient = shot.lights.filter(l => l.role === "ambient");
  if (ambient.length) ctx.fillText("环境光 " + ambient.map(l => l.id).join(" / "), 8, withTitle ? 56 : 18, size - 16);
  ctx.fillText("+X →", size - 60, size / 2 - 6);
  ctx.fillText("↓ +Z", size / 2 + 6, size - 12);

  // 道具（灰方块）
  ctx.globalAlpha = compact ? 0.45 : 1;
  for (const prop of shot.props) {
    const [x, y] = toXY(prop.position[0], prop.position[1]);
    ctx.fillStyle = "#d8d3c8";
    ctx.strokeStyle = "#9a948a";
    ctx.lineWidth = 1.5;
    const r = compact ? 5 : 9;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    ctx.strokeRect(x - r, y - r, 2 * r, 2 * r);
    if (!compact) {
      drawFacingTick(ctx, x, y, prop.facing ?? 0, "#9a948a");
      ctx.fillStyle = "#777";
      ctx.font = `12px ${FONT}`;
      ctx.fillText(prop.label ?? prop.id, x + 12, y - 10);
    }
  }

  ctx.globalAlpha = 1;
  // 人物（圆 + 朝向）
  for (const actor of shot.actors) {
    const [x, y] = toXY(actor.position[0], actor.position[1]);
    const h = characterDef(actor.model)?.height ?? 1.73;
    const r = compact ? 9 : 10 + h * 3;
    ctx.fillStyle = actor.color ?? "#4a6a8a";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    drawFacingTick(ctx, x, y, actor.facing, dark ? "#ccd5e3" : "#222");
    ctx.fillStyle = ink;
    ctx.font = `bold 14px ${FONT}`;
    ctx.fillText(actor.label ?? actor.id, x + r + 4, y - r - 2);
  }

  // 灯（彩色点 + 指向线）
  lights.forEach((light, li) => {
    const place = placements[li];
    const [lx, ly] = toXY(place.position.x, place.position.z);
    const [ax, ay] = toXY(place.aim.x, place.aim.z);
    const color = `#${ROLE_COLORS[light.role].toString(16).padStart(6, "0")}`;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(ax, ay);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(lx, ly, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.font = `bold 13px ${FONT}`;
    const right = lx < size - 70 && (lx <= 70 || lx >= ax);
    ctx.textAlign = right ? "left" : "right";
    ctx.fillText(compact ? light.id : `${light.id} ${light.role}`, lx + (right ? 12 : -12), ly + (li === 1 ? -10 : 4));
    ctx.textAlign = "left";
    // 灯架符号：小三角
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(lx - 7, ly + 10);
    ctx.lineTo(lx + 7, ly + 10);
    ctx.lineTo(lx, ly + 1);
    ctx.closePath();
    ctx.stroke();
  });

  // 相机（绿方块 + 视线）
  const [cx, cy] = toXY(cs.position.x, cs.position.z);
  const [tx, ty] = toXY(cs.target.x, cs.target.z);
  ctx.strokeStyle = green;
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = green;
  ctx.fillRect(cx - 8, cy - 8, 16, 16);
  ctx.fillStyle = ink;
  ctx.font = `bold 13px ${FONT}`;
  ctx.fillText("相机", cx > size - 42 ? cx - 38 : cx + 10, cy + 16);

  // 标题
  if (withTitle) {
    ctx.fillStyle = ink;
    ctx.font = `bold 20px ${FONT}`;
    ctx.fillText(`${title} · ${shot.id} ${shot.name} · 灯位图`, 16, 30);
  }
  return canvas;
}

/** 朝向短刻线：facing 0 = 指向 +Z = 画布向下 */
function drawFacingTick(ctx: CanvasRenderingContext2D, x: number, y: number, facingDeg: number, color: string): void {
  const rad = ((facingDeg) * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dz = Math.cos(rad);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + dx * 26, y + dz * 26);
  ctx.stroke();
}
