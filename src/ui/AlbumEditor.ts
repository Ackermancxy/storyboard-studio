import type { Store } from "../state/store";
import { escapeHtml as esc } from "../export/html";

/** 所有改动先留在表单，确认时一起写回，避免和磁盘更新交叉覆盖。 */
export function editAlbum(store: Store, onExport: () => void): void {
  const { project, revision } = store;
  const { shots, album } = project;
  const dialog = document.createElement("dialog");
  dialog.className = "album-editor";
  dialog.setAttribute("aria-labelledby", "album-title");
  dialog.innerHTML = `<form>
    <h3 id="album-title">编排写真本</h3>
    <div class="album-fields">
      <label>封面镜头<select name="cover"><option value="">自动 · 第一镜</option>
        ${shots.map((s, i) => `<option value="${i}"${s.id === album?.coverId ? " selected" : ""}>${esc(s.id)}　${esc(s.name)}</option>`).join("")}
      </select></label>
      <label>封面引言<textarea name="intro" rows="3" placeholder="留空时摘录第一镜的描述">${esc(album?.intro ?? "")}</textarea></label>
      <label>拍摄准备<textarea name="preparation" rows="2" placeholder="场地、服装、道具清单…">${esc(album?.preparation ?? "")}</textarea></label>
      <p>只在每章第一镜填章名。全部留空时，长分镜会自动分章。</p>
      ${shots.map((s, i) => `<fieldset>
        <legend>${esc(s.id)}　${esc(s.name)}</legend>
        <label>章节起点<input name="chapter-${i}" value="${esc(s.chapter ?? "")}" placeholder="延续上一章"></label>
        <label>曝光建议<input name="exposure-${i}" value="${esc(s.exposure ?? "")}" placeholder="f/2.8 · 1/500s"></label>
        <label class="cue">现场口令<textarea name="cue-${i}" rows="2" placeholder="例如，听到第二声再回头。">${esc(s.cue ?? "")}</textarea></label>
      </fieldset>`).join("")}
    </div>
    <label class="album-notes"><input name="includeNotes" type="checkbox"${album?.includeNotes ? " checked" : ""}> 在写真本中加入内部拍摄备注</label>
    <div role="alert"></div>
    <div class="actions"><button type="button">取消</button><button>保存编排</button><button class="accent" value="export">保存并导出</button></div>
  </form>`;
  const form = dialog.querySelector("form")!;
  form.querySelector("button")!.onclick = () => dialog.close();
  form.onsubmit = (event) => {
    event.preventDefault();
    if (store.revision !== revision) {
      dialog.querySelector("[role=alert]")!.textContent = "工程已更新。请先复制需要保留的文字，取消后重新打开编排。";
      return;
    }
    const data = new FormData(form);
    const text = (key: string) => String(data.get(key) ?? "").trim() || undefined;
    const cover = text("cover");
    const settings = {
      coverId: cover ? shots[Number(cover)].id : undefined,
      intro: text("intro"),
      preparation: text("preparation"),
      includeNotes: data.has("includeNotes") || undefined,
    };
    const fields = shots.map((_, i) => ({
      chapter: text(`chapter-${i}`), cue: text(`cue-${i}`), exposure: text(`exposure-${i}`),
    }));
    const changed = fields.some((row, i) => row.chapter !== shots[i].chapter || row.cue !== shots[i].cue || row.exposure !== shots[i].exposure);
    if (changed || settings.coverId !== album?.coverId || settings.intro !== album?.intro ||
        settings.preparation !== album?.preparation || !!settings.includeNotes !== !!album?.includeNotes) {
      store.transact(p => {
        p.album = Object.values(settings).some(Boolean) ? settings : undefined;
        fields.forEach((row, i) => Object.assign(p.shots[i], row));
      });
    }
    dialog.close();
    if ((event.submitter as HTMLButtonElement)?.value === "export") onExport();
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
