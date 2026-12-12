import { expect, it } from "vitest";
import { sampleProject } from "../src/state/store";
import { buildReview } from "../src/export/review";

it("离线审阅页只携带画面、灯位、时间码和审阅文字", () => {
  const p = sampleProject();
  p.title = "测试 & 审阅";
  p.shots[0].name = '正面 "全景"';
  p.shots[0].description = "风吹过 <树叶>";
  p.shots[0].notes = "内部备注";
  const frames = p.shots.map(() => ({ image: "data:image/jpeg;base64,AA", map: "data:image/png;base64,BB" }));
  const html = buildReview(p, frames);
  expect(html).toContain("测试 &amp; 审阅");
  expect(html).toContain("正面 &quot;全景&quot;");
  expect(html).toContain("风吹过 &lt;树叶&gt;");
  expect(html).toContain("00:00:03.000 – 00:00:06.000");
  expect(html.match(/<article>/g)).toHaveLength(2);
  expect(html.match(/<img /g)).toHaveLength(4);
  expect(html).not.toMatch(/内部备注|<script|https?:|mikoto/);
});
