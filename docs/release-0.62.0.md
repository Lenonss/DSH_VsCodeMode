# dsh-vscode-mode v0.62.0 — Markdown 预览本地图片与高级语法

日期：2026-12-30　上一版：v0.61.0

## 背景

编辑区 Markdown 预览只把文本交给官方 `MarkdownText` 原语，没有传本地图片解析器，文档里的相对路径图片只显示替代文字；子目录文档里的相对链接按工作区根解析会打开错位置；开头的 YAML frontmatter 被当成正文分隔线；mermaid 代码块也没有图形渲染。

## 改动

- **本地图片**：预览按当前 Markdown 文件所在目录解析本地图片目标（相对路径、`./`、`../`、绝对路径、Windows 反斜杠、带空格或中文文件名、`%20` 转义、`?query/#hash` 后缀），复用 DSH 同源 `api/file?path=...` 路由显示；点本地图片打开编辑器现有图片预览页签，http(s) 外链图片点击在新窗口打开；解析失败时退回替代文字。
- **链接与行内代码**：本地链接与行内代码里的文件路径 token 按文档目录解析后打开，保留原语解析出的 `#L24` / `:24` 行号；外链通过 `openExternalLink` 在新窗口打开，当前 DSH 页面不动。
- **frontmatter**：文档开头由 `---` 包住的 YAML 块拆出来展示为可折叠字段表（标量、多行块、引号值），无效或非映射内容按原文展示，不混进正文。
- **高级语法**：继续使用官方 `MarkdownText` 原语，GFM 表格、任务列表、删除线、脚注、KaTeX 行内与块级公式、Shiki 代码高亮和 diff 围栏可用；原始 HTML 保持按文字显示、不执行标签；文档内标题锚点不支持滚动定位。
- **Mermaid**：新增 `mermaid` 13.0.0 依赖与独立懒加载分包 `lib/client.mermaid.js`（约 2.6 MB），`renderCode` 回调把 mermaid 围栏交给 `MermaidBlock`；跟随 DSH 明暗主题重新渲染，加载失败或渲染失败回退为源码并给出中文提示。
- **新增文件**：`src/client/md/mdDocPaths.ts`、`src/client/md/mdFrontmatter.ts`、`src/client/md/MermaidBlock.ts`、`src/client/md/mermaidEntry.ts`；修改 `mdPanel.ts`、`EditorView.ts`、`client-primitives.d.ts`、`editor.css`、`tsdown.config.ts`、`package.json`、`pnpm-lock.yaml`。
- **测试**：新增 `tests/mdDocPaths.test.ts`、`tests/mdFrontmatter.test.ts`、`tests/mdPanelRender.test.ts`、`tests/mermaidChunk.test.ts`，补充 `tests/markdownPreview.test.ts`。
- 包版本升到 `0.62.0`，README 安装示例与更新日志同步更新。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `npm run typecheck` 通过，0 error，13.42s |
| 定向测试 | 6 个文件 90/90 通过（`mdDocPaths` 52、`mdFrontmatter` 22、`markdownPreview` 8、`componentType` 4、`mermaidChunk` 2、`mdPanelRender` 2） |
| 全量测试 | `npm run test`：Vitest 401 文件通过、1 文件跳过，4892 通过、15 跳过，52.36s；`node --test` 9/9，18.98s；总耗时 73.64s |
| 构建 | `npm run build` 通过，8.92s；`lib/index.js` 1,851,046 B、`lib/client.js` 1,311,759 B、新增 `lib/client.mermaid.js` 2,601,674 B |
| Mermaid 运行时 | 无头 Chrome 加载 `lib/client.mermaid.js` 分包，`mermaid.render` 返回含 `<svg>` 的图形（1,890 字符） |
| 发布核验 | npm `gitHead=dff93ac…`、SRI/shasum 与实包一致、入口齐全；GitHub 资产 SHA-256 与 API digest 一致 |

## 发布记录

- 发布提交 `dff93ac0064ff88a254801325e7982e737a7e29f`，标签 `v0.62.0` 已推送。
- GitHub Actions：CI `52658920545` 成功；Release `52659054581` attempt1 在 Test 挂已知计时抖动 `tests/dapFakeAdapter.test.ts`（握手收尾 waitFor 超时，Publish 未运行），`rerun --failed` attempt2 全绿（14m25s，Publish、Verify 均 success）。
- npm registry：`version=0.62.0`、`gitHead=dff93ac…`、`latest=0.62.0`；实包 30,109,749 B，SRI/shasum 与元数据一致（sha256 `08b9c59f…`），入口 `lib/index.js`、`lib/client.js`、`lib/client.mermaid.js` 齐全，`lib/client.js` 含 `edrv-mdview-mermaid`、`client.mermaid.js`、`edrv-mdview-fm` 标记，`lib/client.mermaid.js` 为 2,601,674 B。
- GitHub Release 资产 30,109,582 B，sha256 `d278668c…` 与 API digest 一致。

## 已知缺口与回退边界

- 本机 DSH Web 有鉴权且 Computer Use 未开启，**未在真实 GUI 中自动点验**图片显示、点击图片、相对链接跳转与 Mermaid 图的页面效果；已用真实 `MarkdownPanel` 的服务端渲染装配测试（官方原语用桩替换）与 Mermaid 分包无头浏览器渲染代替。验证稿 `docs/md-preview-demo/guide.md` 留在本地工作区（未入库）。
- 原始 HTML 不执行标签，文档内 `#标题` 锚点不滚动定位，这是官方原语的能力边界。
- Mermaid 分包体积约 2.6 MB，只在文档出现 mermaid 图时按需加载；当前运行的 web profile 是源码链接开发形态，发布不自动安装或重启当前实例，刷新页面即可加载新客户端产物。
