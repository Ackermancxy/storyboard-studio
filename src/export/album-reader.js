// 离线阅读器。缩略图复用正文图片，长项目也只嵌入一套完整画面。
document.getElementById("print-album").addEventListener("click", async () => {
  await document.fonts.ready;
  window.print();
});
const pages = [...document.querySelectorAll("section")];
document.querySelectorAll(".index a").forEach((a, i) => {
  const img = pages[i + 1].querySelector(".frame").cloneNode();
  img.alt = "";
  a.replaceChildren(img);
});
document.querySelectorAll("button[aria-controls]").forEach(button => {
  button.addEventListener("click", () => document.getElementById(button.getAttribute("aria-controls")).showModal());
});
addEventListener("keydown", event => {
  if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]")) return;
  const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
  if (!keys.includes(event.key)) return;
  // 长页滚到中间时仍按本页翻页。
  let i = pages.findIndex(page => page.getBoundingClientRect().bottom > innerHeight * 0.25);
  if (event.key === "ArrowRight") i++;
  if (event.key === "ArrowLeft") i--;
  if (event.key === "Home") i = 0;
  if (event.key === "End") i = pages.length - 1;
  event.preventDefault();
  pages[Math.min(pages.length - 1, Math.max(0, i))].scrollIntoView();
});
