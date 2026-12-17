# Rebuttal Studio

[打开线上写作台](https://krumpguo.github.io/openreview-rebuttal-preview/)

面向 OpenReview rebuttal 的独立 Markdown 写作台。文档侧栏支持新建、切换、重命名和删除；写作区可以切换编辑、分栏和预览模式。复制按钮保留原始 Markdown，不会自动改写公式。

左侧 Markdown 编辑器带有 HackMD 风格工具栏：撤销 / 重做、加粗、斜体、删除线、标题、代码、引用、无序列表、有序列表、任务列表、链接、图片、表格、分隔线和注释。选中文本后点击按钮即可切换对应 Markdown 语法；`⌘/Ctrl+B` 加粗、`⌘/Ctrl+I` 斜体、`⌘/Ctrl+K` 插入链接、`⌘/Ctrl+Shift+X` 删除线。

「清理空白」会压缩表格中多余的空格、合并连续空行，并把单独成行的 `$$` 公式块合并为一行，同时保留代码块、行内代码、行内公式和 Markdown 硬换行。它会直接修改当前文档，但可在本次提示条中一键撤销。

「AI 助手」可以上传 PDF / TeX / TXT 格式的论文与审稿意见，选择 DeepSeek 模型后生成中文修改建议和英文 Rebuttal 草稿。需要补充实验时，提示词要求模型输出实验方案表格、结果占位符和留空的结论列。修改建议保留在对话面板中，草稿可写入新文档或追加到当前文档。PDF 文本在浏览器本地提取。

在 AI 助手的「编辑当前文档」模式中，可直接输入“删除以 … 开头的段落”或“把第二段改为两句话”，点击「执行修改」即更新左侧 Markdown，无需上传材料或追加草稿。此模式仅将当前文档源码与本次指令发送给 DeepSeek。若目标不明确、原文无法唯一定位或等待期间正文已变化，不会覆盖文档；切换文档或关闭助手会取消待执行的修改。可在本次会话撤销最近一次 AI 修改，且不会覆盖之后的手工编辑。

每份文档都有独立的 AI 助手。论文材料、审稿意见、对话历史和未发送的输入按文档保存；切换或重命名不影响上下文，删除文档会一并删除它的助手记录。生成期间切到别的文档，回复仍回到原文档。旧版共用的材料与对话不会自动混入新助手，可在目标文档的空助手中选择导入。

同一浏览器内的助手共用 DeepSeek API Key 和模型设置。密钥和对话只保存在当前浏览器（`localStorage`），不会写入 GitHub；请勿把 API Key 提交到仓库。论文与审稿意见会发送到 `api.deepseek.com`，使用前请确认目标会议允许，并注意 API 调用计费。

草稿保存在当前浏览器，旧版草稿会迁移为「原有草稿」。没有账户、云端同步或投稿提交功能。MathJax 由应用自身提供；若使用 OpenReview 允许的 `/images/` 图片语法，预览会向 `openreview.net` 请求图片资源，但不会发送草稿正文。

## 本地运行

需要 Node.js 22.12 或更高的 22.x，或 24.x 及以上。

```sh
npm ci
npm run dev
npm test
npm run build
```

## 渲染兼容范围

取自 [OpenReview Web 参考提交](https://github.com/openreview/openreview-web/tree/00a445a954e656b285e39b17755ac98b5f33ae38)：

- [Marked 规则](https://github.com/openreview/openreview-web/blob/00a445a954e656b285e39b17755ac98b5f33ae38/client/view.js#L4503-L4533)：GFM、普通换行、原生 HTML、图片和任务列表。
- [DOMPurify 规则](https://github.com/openreview/openreview-web/blob/00a445a954e656b285e39b17755ac98b5f33ae38/app/AppInit.js#L31-L43)：标签白名单、属性清理和链接处理。
- [MathJax 配置](https://github.com/openreview/openreview-web/blob/00a445a954e656b285e39b17755ac98b5f33ae38/lib/mathjax-config.js)：在 Markdown 转成 HTML 并清理之后排版；不会自动修补公式。版本固定为 Marked 15.0.6、DOMPurify 3.4.17、MathJax 3.2.2。
- 右栏移植 OpenReview 内容区的排版规则。可用宽度、字体环境和会议字段设置可能不同，不保证像素级一模一样。提交前请在目标会议表单的 `Preview` 验证，不需要投稿来验证。

`tests/openreview-renderer.test.mjs` 覆盖换行、表格、图片、HTML、任务列表、链接、TeX 预处理和 Mermaid 代码块。

## 发布

把项目推送到公开 GitHub 仓库的 `main` 分支。在仓库 **Settings → Pages → Build and deployment** 将来源选为 **GitHub Actions**，然后在 **Actions → Deploy to GitHub Pages** 运行工作流。之后推送到 `main` 会重新构建、测试和部署。

## 许可证

项目使用 `AGPL-3.0-or-later`。渲染规则和右栏样式改编自 OpenReview（© 2019–2026 OpenReview），见 `LICENSE`。这是非官方工具。
