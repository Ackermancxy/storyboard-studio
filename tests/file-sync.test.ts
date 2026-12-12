import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileSyncApi, initFileSync } from "../src/sync/fileSync";
import { newProject, Store } from "../src/state/store";

function reply(title: string, mtimeMs = 1) {
  return Response.json({ ok: true, mtimeMs, content: JSON.stringify(newProject(title)) });
}

describe("文件绑定", () => {
  let store: Store;
  const request = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    vi.stubGlobal("window", { addEventListener: vi.fn(), setTimeout, clearTimeout, setInterval });
    vi.stubGlobal("document", { addEventListener: vi.fn(), getElementById: () => new EventTarget() });
    vi.stubGlobal("fetch", request);
    store = new Store();
    initFileSync(store);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    request.mockReset();
  });

  it("切换到无法解析的文件后，改动仍只写入原文件", async () => {
    const sync = fileSyncApi()!;
    request.mockResolvedValueOnce(reply("旧项目"))
      .mockResolvedValueOnce(Response.json({ ok: true, content: "{" }))
      .mockResolvedValueOnce(Response.json({ ok: true, mtimeMs: 2 }));
    expect(await sync.bind("old.storyboard.json")).toBe(true);
    expect(await sync.bind("bad.storyboard.json")).toBe(false);
    expect(sync.path()).toBe("old.storyboard.json");
    store.transact(p => { p.title = "更新"; });
    expect(await sync.savePending()).toBe(true);
    expect(request.mock.calls[2][0]).toBe("/api/file?path=old.storyboard.json");
    expect(request.mock.calls[2][1]?.method).toBe("PUT");
  });

  it("等待打开时产生的本地编辑不会被迟到的响应覆盖", async () => {
    const sync = fileSyncApi()!;
    request.mockImplementationOnce(async () => {
      store.transact(p => { p.title = "继续编辑"; });
      return reply("另一份");
    });
    expect(await sync.bind("other.storyboard.json")).toBe(false);
    expect(store.project.title).toBe("继续编辑");
    expect(sync.path()).toBeNull();
  });

  it("只切换选中项不会写回，轮询带上已知的文件版本", async () => {
    request.mockResolvedValueOnce(reply("项目", 123.5))
      .mockResolvedValueOnce(Response.json({ ok: true, unchanged: true, mtimeMs: 123.5 }));
    await fileSyncApi()!.bind("a.storyboard.json");
    store.setSelected({ type: "camera", id: "camera" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1][0]).toBe("/api/file?path=a.storyboard.json&since=123.5");
    expect(store.canUndo()).toBe(false);
  });

  it("保存遇到磁盘冲突时拒绝换绑，保留未写回的项目", async () => {
    const sync = fileSyncApi()!;
    request.mockResolvedValueOnce(reply("原文件"))
      .mockResolvedValueOnce(Response.json({ conflict: true, content: "{}", mtimeMs: 3 }, { status: 409 }));
    await sync.bind("a.storyboard.json");
    store.transact(p => { p.title = "未保存"; });
    expect(await sync.bind("b.storyboard.json")).toBe(false);
    expect(sync.path()).toBe("a.storyboard.json");
    expect(store.project.title).toBe("未保存");
    expect(request).toHaveBeenCalledTimes(2);
  });
});
