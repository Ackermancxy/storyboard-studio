import type { Project } from "../types";
import { buildTimeline, timecode } from "../state/timeline";
import { downloadText } from "./files";

export function buildStoryboardSRT(project: Project): string {
  const { spans } = buildTimeline(project.shots);
  return spans.map(({ start, end }, i) => {
    const shot = project.shots[i];
    const text = shot.description.trim() || shot.name.trim() || shot.id;
    // SRT 中空行标记下一条字幕。备注可能含内部拍摄信息，不随字幕导出。
    const lines = text.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
    return [i + 1, `${timecode(start, "srt")} --> ${timecode(end, "srt")}`, ...lines, ""].join("\r\n");
  }).join("\r\n");
}

export function exportStoryboardSRT(project: Project): void {
  const name = project.title.replace(/[\\/:*?"<>|]/g, "_") || "未命名";
  downloadText(buildStoryboardSRT(project), `${name}_分镜字幕.srt`, "application/x-subrip");
}
