# Storyboard Studio

**English** · [简体中文](README.zh-CN.md)

Plan a photo shoot in 3D. Pose your cast, place the camera and lights, then play through the shots to see how the story reads. Keep editing in one JSON file or send the crew a self-contained HTML photo book.

![Four frames from Your Can showing the vending machine, folded arms, a wave and the closing portrait](docs/images/sequence.jpg)

### Your Can · 13 shots · 4:5 · 38.5 seconds

She arrives seven minutes early and buys two drinks. In **S04**, the camera holds on two cans on a bench. **S12** repeats the same 50 mm framing. Now there are four. They both bought an extra drink.

[Download the offline book](https://github.com/Ackermancxy/storyboard-studio/raw/refs/heads/master/docs/examples/your-can.html) · [Open the editable project](skills/storyboard/examples/你的那一罐.storyboard.json) · [See the lighting plan](docs/images/plan.jpg)

Open the downloaded HTML in a browser to see the finished frames without installing anything. The editable project includes the poses, props, cameras, lighting and direction for each shot. A fresh install uses a built-in mannequin. The pictures here use a separately installed Mikoto Misaka PMX model.

## Try the scene

Use Node.js 22.12+ and a browser with WebGL 2 on Windows, macOS or Linux. The editor and sample stories are in Chinese.

```sh
git clone https://github.com/Ackermancxy/storyboard-studio.git
cd storyboard-studio
npm ci
npm run build
npm start
```

1. Visit [the local editor](http://127.0.0.1:5219/). Choose **打开** (Open) → **浏览本机其他位置…** (Browse) and select `skills/storyboard/examples/你的那一罐.storyboard.json`.
2. Select **S07**. Try a different expression or adjust an elbow. Press `Tab` to switch between the shot and an outside view of the set.
3. Press `Space` to preview the cut. Choose **保存** (Save) to download your edited JSON. Choose **导出** (Export) → **写真分镜本 HTML** to make a book.

![The editor on shot 07, with a 4:5 camera view, shot list, timeline and overhead map](docs/images/editor.png)

## Direct the shoot

| Control | What you can do |
| --- | --- |
| Cast | Start with 118 pose presets, mirror a pose or adjust 17 joints. Compatible PMX rigs add shoulder, elbow, sleeve and finger motion plus facial expressions. |
| Camera | Set shot size, focal length, elevation and composition for automatic framing, or place the camera and target manually. |
| Set | Arrange props, mix ten skies with ten ground surfaces, then tune light positions, color temperatures and shadows. |
| Edit | Search by actor, prop, lens or description. Change the duration of matches together, clear the filter to reorder shots, then preview at different speeds or loop. |

Press `?` for shortcuts. For a second example, [After School](skills/storyboard/examples/放学后不想回家.storyboard.json) moves from a classroom at sunset to a station platform and a railway crossing in ten shots.

Outdoor previews include seeded foliage, textured ground, rippled water and soft contact shading. See the [arm and hand posing guide](skills/storyboard/references/natural-arms.md) for worked examples from the photo book.

## Give everyone the right file

![The cover of Your Can with a strip of all 13 shots and three chapter links](docs/images/cover.jpg)

**导出 → 编排写真本…** lets you pick a cover, set chapters, write the introduction and add on-set cues. The book embeds the images and lighting diagrams. Use the arrow keys to turn pages, `Home` to return to the cover and `End` for the last shot.

| Output | Use it for |
| --- | --- |
| [Photo book HTML](docs/examples/your-can.html) | Offline direction with [a page per shot](docs/images/chapter.jpg), exposure notes and lighting diagrams. Internal notes are opt-in. This example includes them. |
| A4 photo book PDF | Choose the PDF action in Export or on the offline cover. Select Save as PDF, A4 portrait, no margins, background graphics on and headers off. A standalone cover precedes three shots per page. Keeps chapter colors and the notes setting. Lighting dialogs remain interactive in HTML. |
| Review HTML | A script-free review copy that leaves out internal notes. |
| PNG | A clean frame, a frame with guides, a lighting map or a paginated A4 contact sheet. |
| CSV / SRT | A shot list with in/out times or timed captions from descriptions and shot names. SRT omits internal notes. |

## Reuse a character across projects

The [asset manifest](public/assets/manifest.json) ships with three procedural characters and [Xbot.glb](public/assets/models/Xbot.glb). Projects refer to characters by ID. The `mikoto` ID defaults to a mannequin.

1. Place your permitted PMX and its texture folders in `public/assets/models/mikoto/`. Keep their relative paths intact.
2. Copy the [example override](docs/examples/manifest.local.example.json) to `public/assets/manifest.local.json`, or merge the entry into your existing file. Match `file`, height and material filters to your model.
3. Run `npm run build` and reload. Every project using `mikoto` now picks up the local character. The rig adjustments happen at runtime and leave the mesh untouched.

Both local paths above are ignored by Git. See [model setup and troubleshooting](skills/storyboard/references/deploy.md) for GLB and PMX details.

## Work with an agent

**复制提示词** copies a prompt. Hold `Shift` while clicking to include the current project. Paste the result into **导入 AI JSON**, review the import, then append or replace shots. The [agent skill](skills/storyboard/SKILL.md) includes the [JSON schema](skills/storyboard/references/schema.md), examples and validator.

For shared editing, **绑定文件** binds a `.storyboard.json` file. The local server saves edits, watches for external changes and asks which version to keep if edits overlap. It defaults to your home directory. Set `STORYBOARD_FILE_ROOTS` to choose other roots, separated by `:` on macOS/Linux or `;` on Windows.

```sh
npm run setup                         # Build and install the launcher and skill
node scripts/install.mjs --skill-only # Install just the skill
npm run dev                           # Vite development server
npm run check                         # Types, unit tests and both example projects
npm run check:poses                   # Requires a measured local PMX profile
```

[Installation prompt](docs/INSTALL_PROMPT.md) · [Pose analysis](tools/pose-analysis/README.md) · [Contributor guide](skills/storyboard/references/updating.md) · [Specification](SPEC.md)

## Credits and licensing

The TypeScript and Three.js application code uses the [MIT license](LICENSE). Third-party characters, models and their renderings retain their own terms. The sample images and book feature Mikoto Misaka from *A Certain Scientific Railgun*, rendered with *とある 御坂美琴 Ver1.01*, for noncommercial digital viewing only. The original PMX and textures are excluded.
