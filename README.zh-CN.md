# Storyboard Studio · 分镜工作室

[English](README.md) · **简体中文**

拍摄前，先在浏览器里摆好人物动作、机位和灯光，按每镜时长预演一遍。整组分镜保存在一个 JSON 文件里，现场可以直接翻看导出的离线 HTML 写真本。

![《你的那一罐》四连镜，依次为按下售货机、抱臂、招手和收尾人像](docs/images/sequence.jpg)

### 《你的那一罐》 · 13 镜 · 4:5 竖幅 · 38.5 秒

她早到了七分钟，买了两罐汽水。**S04** 用 50mm 镜头拍长椅上的两罐饮料。到了 **S12**，机位、焦距、构图都没变，画面里却有了四罐。原来两个人都替对方买了一份。

[下载离线写真本](https://github.com/Ackermancxy/storyboard-studio/raw/refs/heads/master/docs/examples/your-can.html) · [查看可编辑工程](skills/storyboard/examples/你的那一罐.storyboard.json) · [查看机位与布光图](docs/images/plan.jpg)

下载 HTML 后用浏览器打开，就能看到完整成片，无需安装软件。工程里保留了逐镜动作、道具、机位、灯光和拍摄口令。首次安装时，编辑器用内置人偶呈现动作。下方效果图使用了本机另行配置的御坂美琴 PMX 模型。

## 从这组分镜开始

推荐 Node.js 22.12 及以上版本，使用支持 WebGL 2 的浏览器。支持 Windows、macOS 和 Linux。编辑器与示例故事均为中文。

```sh
git clone https://github.com/Ackermancxy/storyboard-studio.git
cd storyboard-studio
npm ci
npm run build
npm start
```

1. 进入[本地编辑器](http://127.0.0.1:5219/)，点击 **打开 → 浏览本机其他位置…**，选取 `skills/storyboard/examples/你的那一罐.storyboard.json`。
2. 选中 **S07「认错人了」**，试着调整手肘或切换表情。按 `Tab` 在取景画面和导演视角之间切换，从侧面观察抱臂的姿势。
3. 按 `空格` 预演。点击 **保存** 下载修改后的 JSON，或用 **导出 → 写真分镜本 HTML** 生成离线写真本。

![编辑器中的第七镜，左侧为镜头列表，中间为竖幅取景，下方为时间轴，右侧为场景对象与俯视图](docs/images/editor.png)

## 设计一组镜头

| 控制项 | 可以调整的内容 |
| --- | --- |
| 人物 | 从 118 个姿势预设起步，镜像动作或微调 17 个关节。兼容的 PMX 模型支持肩膀、手肘、衣袖、手指联动，表情取决于模型自带的表情键。 |
| 机位 | 按景别、焦距、俯仰角和构图自动取景，也可以手动固定相机位置与目标点。 |
| 场景 | 放置道具，组合 10 种天空和 10 种地面，调整灯位、色温、强度与阴影。 |
| 剪辑 | 用人物、道具、焦距或描述组合搜索，批量调整匹配镜头的时长。清空搜索后拖拽排序，支持变速与循环预演。 |

按 `?` 查看快捷键。另一个样例[《放学后不想回家》](skills/storyboard/examples/放学后不想回家.storyboard.json)用 10 个镜头串起日落教室、蓝调站台和夜晚的铁路道口。

树木、樱花、灌木和树篱使用程序化枝叶。草地、泥土和水面带有细节纹理。室外人物有柔和的接触阴影。动作调校参见[手臂与手部](skills/storyboard/references/natural-arms.md)。

## 按用途导出

![《你的那一罐》离线写真本封面，含 13 镜缩略图和三个章节入口](docs/images/cover.jpg)

在 **导出 → 编排写真本…** 里选封面、分章节、写引言和现场口令。画面和灯位图会嵌入同一个 HTML。用方向键翻页，`Home` 回到封面，`End` 跳至最后一镜。

| 格式 | 用途 |
| --- | --- |
| [写真分镜本 HTML](docs/examples/your-can.html) | [每镜一页](docs/images/chapter.jpg)，随时查看口令、曝光建议和布光图。内部拍摄备注默认关闭，本例已主动开启。 |
| 写真本 PDF · A4 | 在编辑器「导出」菜单或离线写真本封面选择 PDF，打印目标选「另存为 PDF」。使用 A4 竖向、无边距、背景图形，关闭页眉页脚。沿用封面、章节配色及备注设置，封面独占一页，正文每页 3 镜。布光弹窗保留在 HTML 中。 |
| 离线审阅 HTML | 方便审阅的无脚本页面，自动省略内部备注。 |
| PNG | 纯画面、带辅助线的单镜画面、灯位图或分页 A4 分镜表。 |
| CSV / SRT | 带出入点的拍摄清单，或根据画面描述和镜头名生成的定时字幕。字幕不含内部备注。 |

## 跨工程复用同一个人物

[素材清单](public/assets/manifest.json)中有三种程序生成人偶和 [Xbot.glb](public/assets/models/Xbot.glb)。工程通过 ID 引用角色，`mikoto` 默认对应内置女生人偶。

1. 将有权使用的 PMX 和贴图目录放入 `public/assets/models/mikoto/`，保留贴图相对路径。
2. 将[配置样例](docs/examples/manifest.local.example.json)复制为 `public/assets/manifest.local.json`。已有配置时合并角色条目，按实际文件修改 `file`、身高与材质过滤项。
3. 运行 `npm run build` 并刷新页面。所有引用 `mikoto` 的工程都会使用本机角色。动作修正在运行时生效，原始网格和模型文件保持不变。

上述本机模型目录和配置文件已由 Git 忽略。更多 GLB、PMX 接入方式见[部署与排错](skills/storyboard/references/deploy.md)。

## 和 AI 一起写分镜

点击 **复制提示词**，按住 `Shift` 再点击可以带上当前工程。将 AI 返回的内容粘贴到 **导入 AI JSON**，预览后选择追加或替换。仓库附带的 [Agent Skill](skills/storyboard/SKILL.md) 提供 [JSON 字段说明](skills/storyboard/references/schema.md)、样例和校验器。

需要共同编辑时，用 **绑定文件** 指定一个 `.storyboard.json`。本地服务会自动写回改动，监听外部更新。若双方同时修改，可以选择保留的版本。默认读写范围为用户主目录，可以用 `STORYBOARD_FILE_ROOTS` 指定其他目录。多个目录在 macOS / Linux 下用 `:` 分隔，Windows 下用 `;`。

```sh
npm run setup                         # 构建应用，安装启动器与 Skill
node scripts/install.mjs --skill-only # 仅安装或更新 Skill
npm run dev                           # 启动 Vite 开发服务
npm run check                         # 类型、单测及两个公开样例的校验
npm run check:poses                   # 需要本机 PMX 骨架实测档案
```

[安装提示词](docs/INSTALL_PROMPT.md) · [姿势分析](tools/pose-analysis/README.md) · [开发与更新](skills/storyboard/references/updating.md) · [项目规格](SPEC.md)

## 署名与许可

基于 TypeScript 和 Three.js 的应用代码采用 [MIT 许可](LICENSE)。第三方角色、模型和相关渲染图沿用各自的使用条款。示例图片与写真本中的御坂美琴出自《某科学的超电磁炮》，使用「とある 御坂美琴 Ver1.01」模型渲染，仅供非商业数字展示。仓库不含该 PMX 原文件及贴图。
