import type { Shot } from "../types";

// 统一采用整数毫秒，避免逐镜相加造成时间码漂移。
export function durationMs(seconds?: number): number {
  if (seconds === undefined || !Number.isFinite(seconds)) return 3000;
  return Math.max(500, Math.min(60000, Math.round(seconds * 1000)));
}

export function buildTimeline(shots: readonly Pick<Shot, "duration">[]) {
  let total = 0;
  const spans = shots.map((shot) => {
    const start = total;
    total += durationMs(shot.duration);
    return { start, end: total };
  });
  return { spans, total };
}

export type Timeline = ReturnType<typeof buildTimeline>;

/** 左闭右开；拖到整片末尾时停在最后一镜。 */
export function shotAt({ spans }: Timeline, ms: number): number {
  let lo = 0;
  let hi = spans.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (ms < spans[mid].end) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

export function timecode(ms: number, format: "short" | "srt" | "csv" = "short"): string {
  const t = Math.max(0, Math.floor(ms));
  const pad = (n: number) => String(n).padStart(2, "0");
  const sec = pad(Math.floor(t / 1000) % 60);
  const minutes = Math.floor(t / 60000);
  const fraction = String(t % 1000).padStart(3, "0");
  if (format === "short") return `${pad(minutes)}:${sec}.${fraction[0]}`;
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:${sec}${format === "srt" ? "," : "."}${fraction}`;
}
