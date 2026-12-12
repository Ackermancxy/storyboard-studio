import { describe, expect, it } from "vitest";
import { buildTimeline, durationMs, shotAt, timecode } from "../src/state/timeline";
import { sampleProject } from "../src/state/store";
import { matchesShot } from "../src/state/shotSearch";
import { buildStoryboardCSV } from "../src/export/csv";
import { buildStoryboardSRT } from "../src/export/subtitles";

describe("预演时间轴", () => {
  it("时长按毫秒取整并与编辑器保持相同上下限", () => {
    expect([undefined, NaN, -1, 0.5, 1.2346, 61].map(durationMs))
      .toEqual([3000, 3000, 500, 500, 1235, 60000]);
  });
  it("镜头交界归下一镜，片尾仍显示最后一镜", () => {
    const t = buildTimeline([{ duration: 0.6 }, { duration: 1.35 }, {}]);
    expect(t.total).toBe(4950);
    expect([-1, 599, 600, 1949, 1950, 4950, 5000].map(ms => shotAt(t, ms)))
      .toEqual([0, 0, 1, 1, 2, 2, 2]);
  });
  it("长片累积不漂移，时分秒进位正确", () => {
    const t = buildTimeline(Array.from({ length: 6000 }, () => ({ duration: 0.601 })));
    expect(t.total).toBe(3606000);
    expect(timecode(t.total, "srt")).toBe("01:00:06,000");
    expect(timecode(59999)).toBe("00:59.9");
    expect(timecode(60000)).toBe("01:00.0");
  });
  it("CSV 和 SRT 使用相同出入点，空描述回退到镜头名，移除多余空行及备注", () => {
    const p = sampleProject();
    p.shots[0].duration = 1.234;
    p.shots[0].notes = "仅摄制组可见";
    p.shots[0].description = " 跟拍\n \n停下 ";
    p.shots[1].description = " ";
    expect(buildStoryboardSRT(p)).toBe([
      "1", "00:00:00,000 --> 00:00:01,234", "跟拍", "停下", "",
      "2", "00:00:01,234 --> 00:00:04,234", "坐姿中景", "",
    ].join("\r\n"));
    expect(buildStoryboardCSV(p)).toContain("00:00:01.234,00:00:04.234\r\n");
    p.shots.reverse();
    expect(buildStoryboardSRT(p)).toContain("00:00:00,000 --> 00:00:03,000");
  });
});

describe("镜头搜索", () => {
  it("多个关键词同时匹配，支持大小写和中文", () => {
    const shot = sampleProject().shots[1];
    shot.notes = "室内";
    expect(matchesShot(shot, "  s02  主角 室内 坐姿 MS chair 50MM ")).toBe(true);
    expect(matchesShot(shot, "全景 坐姿")).toBe(false);
    expect(matchesShot(shot, "  ")).toBe(true);
  });
});
