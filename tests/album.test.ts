import { expect, it } from "vitest";
import { buildAlbum } from "../src/export/album";
import { buildReview } from "../src/export/review";
import { normalizeProject } from "../src/state/normalize";
import { sampleProject } from "../src/state/store";

const models = { characters: ["mikoto"], props: ["chair"] };
const frames = Array.from({ length: 2 }, (_, i) => ({
  image: "data:image/jpeg;base64,photo" + i, map: "data:image/png;base64,map" + i,
}));

it("旧项目一键生成单文件，封面回退到首镜，默认隐藏内部备注", () => {
  const p = sampleProject();
  p.shots[0].notes = "不要公开";
  const book = buildAlbum(p, frames);
  expect(book.match(/<section /g)).toHaveLength(3);
  expect(book.match(/<dialog /g)).toHaveLength(2);
  expect(book).toContain("00:00:03.000 — 00:00:06.000");
  expect(book).toContain("主光");
  expect(book).toContain("35mm");
  expect(book.indexOf("photo0")).toBeLessThan(book.indexOf("photo1"));
  expect(book).not.toMatch(/不要公开|https?:|mikoto/);
  expect(() => buildAlbum(p, [])).toThrow("画面");
});

it("写真本编排可随 JSON 往返，封面跟随镜号，审阅页继续排除拍摄信息", () => {
  const p = sampleProject();
  p.album = { coverId: "S02", intro: "潮声", preparation: "带上白伞", includeNotes: true };
  Object.assign(p.shots[1], { chapter: "回程", cue: "慢慢转身", exposure: "f/2.8", notes: "内部提醒" });
  const { project } = normalizeProject(JSON.parse(JSON.stringify(p)), models);
  expect(project.album).toEqual(p.album);
  const book = buildAlbum(project, frames);
  expect(book.indexOf("photo1")).toBeLessThan(book.indexOf("photo0"));
  expect(book).toContain('href="#shot-1">02　回程');
  const review = buildReview(project, frames);
  for (const text of ["潮声", "带上白伞", "回程", "慢慢转身", "f/2.8", "内部提醒"]) {
    expect(book).toContain(text);
    expect(review).not.toContain(text);
  }
});

it("封面镜头移除、空镜、无灯和非布尔备注开关均可处理", () => {
  const { project } = normalizeProject({
    album: { coverId: "deleted", includeNotes: "true", intro: 22 },
    shots: [{ id: "one", notes: "保密", cue: {}, exposure: null, lights: [] }],
  }, models);
  expect(project.album).toBeUndefined();
  const book = buildAlbum(project, frames.slice(0, 1));
  expect(book).toContain("本镜未添加灯具");
  expect(book).not.toMatch(/保密|undefined|\[object Object\]|href="#shot-1"/);
});

it("未编排的长项目按顺序分为三章，手动章节延续至下一起点", () => {
  const p = sampleProject();
  p.shots = Array.from({ length: 9 }, (_, i) => ({ ...p.shots[0], id: String(i), name: "镜头" + i }));
  const all = p.shots.map(() => frames[0]);
  const book = buildAlbum(p, all);
  expect(book).toContain('href="#shot-3">02　镜头3');
  expect(book).toContain('href="#shot-6">03　镜头6');
  p.shots[0].chapter = "开篇";
  p.shots[7].chapter = "收尾";
  const manual = buildAlbum(p, all);
  expect(manual.match(/02　收尾<\/small>/g)).toHaveLength(2);
  expect(manual).not.toContain("02　镜头3");
});

it("镜号不作页面选择器，正文与表单特殊字符按纯文本显示", () => {
  const p = sampleProject();
  p.shots[0].id = 'A " & <序>';
  p.album = { intro: "</p><i>引言</i>" };
  p.shots[0].cue = "左 < 右 & 中";
  const book = buildAlbum(p, frames);
  expect(book).toContain("A &quot; &amp; &lt;序&gt;");
  expect(book).toContain("&lt;/p&gt;&lt;i&gt;引言");
  expect(book).toContain("左 &lt; 右 &amp; 中");
  expect(book).toContain('id="shot-0"');
});
