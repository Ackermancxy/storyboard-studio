// 实时保存 + AI 协同：把页面绑定到一个 .storyboard.json 文件上。
//
// - 任何改动防抖 500ms 写回磁盘（走 serve.mjs 的 /api/file）
// - 每 1s 查一次文件 mtime；AI 改了文件 → 自动重新加载（保留当前镜头/选中项）
// - 两边同时改 → 顶部浮动条二选一，默认「保留我的版本」
// - 没有 File System Access API（Firefox 不支持），所以绑定方式是在工具栏里输入路径
import type { Store } from "../state/store";
import { normalizeProject } from "../state/normalize";
import { modelLists } from "../scene/assets";

const LS_PATH = "storyboard.boundFile.v1";
const WRITE_DEBOUNCE = 500;
const POLL_MS = 1000;

type FileReply = {
  ok?: boolean;
  path?: string;
  mtimeMs?: number;
  content?: string;
  conflict?: boolean;
  unchanged?: boolean;
  error?: string;
};

/** 给「打开」流程复用：选文件 = 绑定（打开即协同） */
export interface FileSyncApi {
  path(): string | null;
  bind(rawPath: string, mode?: "load" | "overwrite"): Promise<boolean>;
  savePending(): Promise<boolean>;
  unbind(): void;
}

let apiSingleton: FileSyncApi | null = null;

/** initFileSync 之后可用；未初始化（测试/异常）时返回 null */
export function fileSyncApi(): FileSyncApi | null {
  return apiSingleton;
}

export function initFileSync(store: Store): void {
  const btnBind = document.getElementById("btn-bind") as HTMLButtonElement | null;
  const statusEl = document.getElementById("sync-status");
  const banner = document.getElementById("sync-banner");
  const bannerText = document.getElementById("sync-banner-text");
  const keepBtn = document.getElementById("sync-keep");
  const takeBtn = document.getElementById("sync-take");
  if (!btnBind || !statusEl || !banner || !bannerText || !keepBtn || !takeBtn) return;

  const remembered = localStorage.getItem(LS_PATH);
  let bound: string | null = null;
  let lastMtime = 0;
  /** 最后一次与磁盘一致的内容（我们自己写出的那份），用来判断是否真的有改动 */
  let lastWritten = "";
  let dirty = false;
  let applying = false;
  let writing = false;
  let bindingGeneration = 0;
  let bindRequest = 0;
  let writeTimer: number | undefined;
  let polling = false;
  let conflict: { content: string; mtimeMs: number } | null = null;

  const serialize = (): string => JSON.stringify(store.project, null, 2);

  function setStatus(text: string, cls: "ok" | "warn" | "err" | "saving" | "" = ""): void {
    statusEl!.textContent = text;
    statusEl!.className = cls ? `sync-status ${cls}` : "sync-status";
  }

  function timeStr(): string {
    return new Date().toLocaleTimeString("zh-CN", { hour12: false });
  }

  function showBanner(text: string): void {
    bannerText!.textContent = text;
    banner!.hidden = false;

  }

  function hideBanner(): void {
    banner!.hidden = true;
  }

  function updateButton(): void {
    btnBind!.textContent = bound ? `已绑定 ${bound.split("/").pop()}` : "绑定文件";
    btnBind!.title = bound
      ? `已绑定：${bound}\n改动会实时写回，AI 改文件时页面自动刷新。\n点击可换绑或解除。`
      : "绑定一个 .storyboard.json：改动实时写回，AI 改文件时自动刷新";
  }

  async function apiGet(path: string, since?: number): Promise<{ status: number } & FileReply> {
    try {
      const params = new URLSearchParams({ path });
      if (since !== undefined) params.set("since", String(since));
      const r = await fetch(`/api/file?${params}`);
      const j = (await r.json()) as FileReply;
      return { status: r.status, ...j };
    } catch (err) {
      return { status: 0, ok: false, error: String(err) };
    }
  }

  async function apiPut(path: string, content: string, baseMtimeMs?: number): Promise<{ status: number } & FileReply> {
    try {
      const r = await fetch(`/api/file?path=${encodeURIComponent(path)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, baseMtimeMs }),
      });
      const j = (await r.json()) as FileReply;
      return { status: r.status, ...j };
    } catch (err) {
      return { status: 0, ok: false, error: String(err) };
    }
  }

  /** 把磁盘内容灌进 store；保留镜头与选中项 */
  function applyRemote(res: { content?: string; mtimeMs?: number }, newBinding = false): boolean {
    if (typeof res.content !== "string") return false;
    let raw: unknown;
    try {
      raw = JSON.parse(res.content);
    } catch {
      setStatus("磁盘文件不是合法 JSON", "err");
      return false;
    }
    let project;
    try {
      project = normalizeProject(raw, modelLists()).project;
    } catch (err) {
      setStatus(`磁盘文件解析失败：${String(err)}`, "err");
      return false;
    }
    applying = true;
    try {
      store.externalReplace(project, newBinding);
    } finally {
      applying = false;
    }
    lastMtime = res.mtimeMs ?? 0;
    lastWritten = serialize();
    dirty = false;
    conflict = null;
    hideBanner();
    setStatus(`已同步磁盘 ${timeStr()}`, "ok");
    return true;
  }

  async function flush(force = false): Promise<void> {
    if (!bound) return;
    const requestedGeneration = bindingGeneration;
    while (writing) await new Promise((resolve) => window.setTimeout(resolve, 50));
    if (!bound || requestedGeneration !== bindingGeneration) return;
    const content = serialize();
    if (!force && content === lastWritten) {
      dirty = false;
      return;
    }
    if (conflict && !force) return;
    writing = true;
    const generation = bindingGeneration;
    const target = bound;
    setStatus("保存中…", "saving");
    const res = await apiPut(target, content, force ? undefined : lastMtime);
    writing = false;
    if (generation !== bindingGeneration) {
      if (dirty && bound) scheduleWrite();
      return;
    }
    if (res.ok) {
      if (typeof res.mtimeMs === "number") lastMtime = res.mtimeMs;
      lastWritten = content;
      dirty = serialize() !== content;
      conflict = null;
      hideBanner();
      setStatus(dirty ? "未保存…" : `已保存 ${timeStr()}`, dirty ? "warn" : "ok");
      if (dirty) scheduleWrite();
      return;
    }
    if (res.status === 409) {
      conflict = { content: res.content ?? "", mtimeMs: res.mtimeMs ?? 0 };
      showBanner("文件被外部修改（可能是 AI），你的改动还没写回");
      setStatus("未保存 · 有冲突", "warn");
      return;
    }
    setStatus(`保存失败：${res.error || res.status}`, "err");
    dirty = true;
  }

  function scheduleWrite(): void {
    window.clearTimeout(writeTimer);
    writeTimer = window.setTimeout(() => void flush(), WRITE_DEBOUNCE);
  }

  async function poll(): Promise<void> {
    if (!bound || writing || polling) return;
    const generation = bindingGeneration;
    const base = lastMtime;
    polling = true;
    const res = await apiGet(bound, base);
    polling = false;
    if (generation !== bindingGeneration || writing || base !== lastMtime || res.unchanged) return;
    if (!res.ok || typeof res.mtimeMs !== "number") return;
    if (res.mtimeMs === lastMtime) return;

    // 磁盘变了
    if (dirty || conflict) {
      conflict = { content: res.content ?? "", mtimeMs: res.mtimeMs };
      showBanner("文件被外部修改（可能是 AI），你的改动还没写回");
      setStatus("未保存 · 有冲突", "warn");
      return;
    }
    applyRemote(res);
  }

  /** 文件通过解析后才切换绑定。等待磁盘期间若用户继续编辑，保留原项目。 */
  async function bind(rawPath: string, mode: "load" | "overwrite" = "load", restoring = false): Promise<boolean> {
    const request = ++bindRequest;
    if (!(await savePending()) || request !== bindRequest) return false;
    const original = serialize();
    const res = await apiGet(rawPath);
    if (request !== bindRequest) return false;
    if (original !== serialize() || dirty || writing || conflict) {
      if (restoring) localStorage.removeItem(LS_PATH);
      setStatus("项目已有改动，已取消换绑", "warn");
      return false;
    }
    const creating = !restoring && res.status === 404 && !!res.path;
    if (!res.ok && !creating) {
      const reason = res.error || `HTTP ${res.status}`;
      if (restoring) setStatus(`未绑定：${reason}`, "err");
      else window.alert(`绑定失败：${reason}`);
      return false;
    }
    const target = res.path ?? rawPath;
    const load = res.ok && mode === "load";
    if (load && !applyRemote(res, target !== bound)) return false;
    bindingGeneration++;
    window.clearTimeout(writeTimer);
    bound = target;
    localStorage.setItem(LS_PATH, bound);
    updateButton();
    if (load) return true;

    store.resetHistory();
    lastMtime = res.mtimeMs ?? 0;
    lastWritten = "";
    dirty = true;
    conflict = null;
    hideBanner();
    store.touch();
    await flush();
    return !dirty;
  }

  async function savePending(): Promise<boolean> {
    if (bound && (dirty || writing)) await flush();
    if (dirty || conflict) {
      setStatus("请先处理未保存的更改", "warn");
      return false;
    }
    return true;
  }

  function unbind(): void {
    bindRequest++;
    bindingGeneration++;
    window.clearTimeout(writeTimer);
    bound = null;
    localStorage.removeItem(LS_PATH);
    lastMtime = 0;
    lastWritten = "";
    dirty = false;
    conflict = null;
    hideBanner();
    updateButton();
    setStatus("未绑定文件", "");
  }

  btnBind.addEventListener("click", async () => {
    const input = window.prompt(
      "绑定 .storyboard.json 路径（点「打开」选文件会自动绑定，一般不用手填）。\n" +
        "留空并确定 = 解除绑定；路径前加 ! = 用当前项目覆盖该文件。",
      bound ?? "~/Downloads/",
    );
    if (input === null) return;
    let p = input.trim();
    if (!p) {
      if (!(await savePending())) return;
      unbind();
      return;
    }
    let mode: "load" | "overwrite" = "load";
    if (p.startsWith("!")) {
      p = p.slice(1).trim();
      mode = "overwrite";
    }
    if (!p) return;
    void bind(p, mode);
  });

  keepBtn.addEventListener("click", () => {
    conflict = null;
    hideBanner();
    void flush(true);
  });

  takeBtn.addEventListener("click", () => {
    if (!conflict) return;
    applyRemote(conflict);
  });

  // 所有 store 变更：内容真的变了才标脏 + 防抖写回
  store.subscribe((change) => {
    if (change === "navigate" || applying || !bound) return;
    const content = serialize();
    if (content === lastWritten && !writing) {
      dirty = false;
      if (!conflict) setStatus("已同步", "ok");
      return;
    }
    dirty = true;
    if (conflict) {
      showBanner("文件被外部修改（可能是 AI），你的改动还没写回");
      setStatus("未保存 · 有冲突", "warn");
      return;
    }
    setStatus("未保存…", "warn");
    scheduleWrite();
  });

  updateButton();
  if (remembered) {
    setStatus("连接中…", "saving");
    void bind(remembered, "load", true);
  } else {
    setStatus("未绑定文件", "");
  }

  window.addEventListener("beforeunload", (e) => {
    if (!dirty && !writing && !conflict) return;
    e.preventDefault();
    e.returnValue = true;
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && dirty && !writing) void flush();
  });
  window.setInterval(() => void poll(), POLL_MS);

  // 服务端 fs.watch → SSE 即时推送；1s 轮询只作兜底
  try {
    const es = new EventSource("/api/events");
    es.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data) as { type?: string; path?: string };
        if (m.type === "file-changed" && m.path === bound) void poll();
      } catch {
        /* 忽略坏消息 */
      }
    };
  } catch {
    /* EventSource 不可用就靠轮询 */
  }

  apiSingleton = { path: () => bound, bind, savePending, unbind };
}
