// P5：工具栏全量接线（新建/打开/保存/导入/提示词/撤销/重做/导出/画幅/阴影）。
import type { Aspect, Sensor } from "../types";
import { ASPECTS, SENSORS } from "../types";
import type { Store } from "../state/store";
import { newProject } from "../state/store";
import { openProjectFile, saveProjectFile, copyText } from "../export/files";
import { buildAiPrompt, buildAiRevisePrompt } from "../ai/prompt";
import { showImportModal, showServerFileList } from "./modals";
import { normalizeProject } from "../state/normalize";
import { modelLists } from "../scene/assets";
import { exportStoryboardSRT } from "../export/subtitles";
import { editAlbum } from "./AlbumEditor";
import { fileSyncApi } from "../sync/fileSync";

export interface ToolbarHooks {
  toggleOverlay?: () => void;
  exportPng?: (withOverlay: boolean) => void;
  exportSheet?: () => void;
  exportHtml?: (kind: "album" | "review" | "album-pdf") => void;
  exportSheetCSV?: () => void;
  exportLightMap?: () => void;
  switchView?: () => void;
}

export function initToolbar(store: Store, hooks: ToolbarHooks): { update: () => void } {
  const $ = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;
  for (const id of ["btn-new", "btn-open", "btn-save", "btn-import", "btn-prompt", "btn-undo", "btn-redo", "btn-png", "btn-sheet", "btn-sheet-csv", "btn-lightmap", "btn-view"]) {
    $(id).disabled = false;
  }

  const title = document.querySelector<HTMLInputElement>("#proj-title")!;
  title.onchange = () => {
    const value = title.value.trim() || store.project.title;
    title.value = value;
    if (value !== store.project.title) store.transact((p) => { p.title = value; });
  };
  title.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") title.value = store.project.title;
    if (e.key === "Enter" || e.key === "Escape") title.blur();
  };
  function menu(id: string, button: string, maxWidth?: number): void {
    const panel = document.getElementById(id)!;
    const trigger = $(button);
    if (maxWidth) {
      const media = matchMedia(`(max-width: ${maxWidth}px)`);
      const adapt = () => {
        panel.toggleAttribute("popover", media.matches);
        trigger.hidden = !media.matches;
      };
      media.addEventListener("change", adapt);
      adapt();
    }
    panel.addEventListener("beforetoggle", () => {
      const anchor = trigger.getBoundingClientRect();
      panel.style.left = Math.max(4, Math.min(anchor.left, window.innerWidth - 176)) + "px";
      panel.style.top = anchor.bottom + 6 + "px";
    });
    panel.addEventListener("click", (e) => {
      if ((e.target as Element).closest("button") && panel.hasAttribute("popover")) panel.hidePopover();
    });
  }
  menu("exports", "btn-export");
  menu("extra-actions", "btn-extra-actions", 1050);
  menu("view-settings", "btn-view-settings", 590);
  $("btn-review").onclick = () => hooks.exportHtml?.("review");
  $("btn-album").onclick = () => hooks.exportHtml?.("album");
  $("btn-album-pdf").onclick = () => hooks.exportHtml?.("album-pdf");
  $("btn-album-settings").onclick = () => editAlbum(store, () => hooks.exportHtml?.("album"));
  $("btn-clean").onclick = () => hooks.exportPng?.(false);
  $("btn-srt").onclick = () => exportStoryboardSRT(store.project);
  const app = document.getElementById("app")!;
  for (const panel of ["shots", "inspector"]) {
    const toggle = $("toggle-" + panel);
    toggle.onclick = () => {
      const open = app.classList.contains("open-" + panel);
      app.classList.remove("open-shots", "open-inspector");
      if (!open) app.classList.add("open-" + panel);
    };
  }
  document.getElementById("view3d")!.addEventListener("pointerdown", () => app.classList.remove("open-shots", "open-inspector"));

  $("btn-new").addEventListener("click", async () => {
    if (!window.confirm("新建项目？当前项目会保留在撤销历史里（Ctrl+Z 可退回）。")) return;
    const sync = fileSyncApi();
    if (sync && !(await sync.savePending())) return;
    sync?.unbind();
    store.replaceProject(newProject());
  });
  $("btn-open").title = "打开并自动绑定：AI 改这个文件时页面即时刷新";
  const openViaBrowser = (): void => {
    openProjectFile()
      .then(async (raw) => {
        const { project, warnings } = normalizeProject(raw, modelLists());
        if (warnings.length > 0 && !window.confirm(`文件有 ${warnings.length} 处已自动修正：\n${warnings.slice(0, 8).join("\n")}\n\n继续打开？`)) {
          return;
        }
        // 浏览器选的文件拿不到路径，无法绑定；若还绑着别的文件先解开，
        // 否则之后随手一改就会把这边的内容整体写回绑定文件（树下墓前 被覆盖就是这么来的）
        const sync = fileSyncApi();
        if (sync && !(await sync.savePending())) return;
        sync?.unbind();
        store.replaceProject(project);
      })
      .catch((err: Error) => window.alert(err.message));
  };
  $("btn-open").addEventListener("click", () => {
    const sync = fileSyncApi();
    if (!sync) {
      openViaBrowser();
      return;
    }
    // 打开 = 绑定：从服务端最近文件里选，免去手填路径
    showServerFileList(
      (p) => void sync.bind(p),
      openViaBrowser,
    );
  });
  $("btn-save").addEventListener("click", () => saveProjectFile(store.project));
  $("btn-import").addEventListener("click", () => showImportModal(store));
  $("btn-prompt").addEventListener("click", (e) => {
    // 普通点击 = 复制提示词；Shift+点击 = 复制「当前项目给 AI 修改」
    if ((e as MouseEvent).shiftKey) {
      const request = window.prompt("要让 AI 怎么改？", "") ?? "";
      void copyText(buildAiRevisePrompt(store.project, request)).then((ok) =>
        flash($("btn-prompt"), ok ? "已复制 ✓" : "复制失败"),
      );
    } else {
      void copyText(buildAiPrompt()).then((ok) =>
        flash($("btn-prompt"), ok ? "已复制 ✓" : "复制失败"),
      );
    }
  });
  $("btn-undo").addEventListener("click", () => store.undo());
  $("btn-redo").addEventListener("click", () => store.redo());
  $("btn-png").addEventListener("click", (e) => {
    hooks.exportPng?.(!(e as MouseEvent).shiftKey); // Shift = 不带辅助线
  });
  $("btn-sheet").addEventListener("click", () => hooks.exportSheet?.());
  $("btn-sheet-csv").addEventListener("click", () => hooks.exportSheetCSV?.());
  $("btn-lightmap").addEventListener("click", () => hooks.exportLightMap?.());
  $("btn-view").addEventListener("click", () => hooks.switchView?.());

  // 画幅 / 传感器
  const aspectSel = document.getElementById("aspect") as HTMLSelectElement;
  aspectSel.innerHTML = "";
  for (const a of ASPECTS) {
    const opt = document.createElement("option");
    opt.value = a;
    opt.textContent = a;
    aspectSel.appendChild(opt);
  }
  aspectSel.addEventListener("change", () => {
    store.transact((p) => {
      p.aspect = aspectSel.value as Aspect;
    });
  });
  const sensorSel = document.getElementById("sensor") as HTMLSelectElement;
  sensorSel.innerHTML = "";
  for (const s of SENSORS) {
    const opt = document.createElement("option");
    opt.value = s;
    opt.textContent = s === "FF" ? "全画幅" : s === "APSC" ? "APS-C" : "M43";
    sensorSel.appendChild(opt);
  }
  sensorSel.addEventListener("change", () => {
    store.transact((p) => {
      p.sensor = sensorSel.value as Sensor;
    });
  });

  document.getElementById("btn-overlay")?.addEventListener("click", () => hooks.toggleOverlay?.());

  const shadowsCb = document.getElementById("shadows") as HTMLInputElement;
  shadowsCb.addEventListener("change", () => {
    window.dispatchEvent(new CustomEvent("storyboard:shadows", { detail: shadowsCb.checked }));
  });

  function flash(btn: HTMLButtonElement, text: string): void {
    const orig = btn.textContent;
    btn.textContent = text;
    setTimeout(() => {
      btn.textContent = orig;
    }, 1200);
  }

  function update(): void {
    $("btn-album-pdf").textContent = store.project.album?.includeNotes ? "写真本 PDF · A4 含备注" : "写真本 PDF · A4";
    $("btn-album").textContent = store.project.album?.includeNotes ? "写真本 HTML · 含备注" : "写真分镜本 HTML";
    $("btn-undo").disabled = !store.canUndo();
    $("btn-redo").disabled = !store.canRedo();
    if (document.activeElement !== title) title.value = store.project.title;
    document.title = store.project.title + " · Storyboard Studio";
    if (document.activeElement !== aspectSel) aspectSel.value = store.project.aspect;
    if (document.activeElement !== sensorSel) sensorSel.value = store.project.sensor;
  }

  update();
  return { update };
}
