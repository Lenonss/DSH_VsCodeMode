# dsh-vscode-mode v0.59.0 — OBJ 模型、音视频播放与看图操作

日期：2026-12-29　上一版：v0.58.5

## 背景

3D 查看器此前只认 GLB 和 FBX，音频、视频文件会被让给官方提示「无法预览」，图片预览也只有简单的缩放按钮。这一版把 OBJ 模型接入现有 3D 入口，新增音频/视频只读播放页签，并重做图片查看的缩放、拖动与位置记忆；文件树和 SVN 等列表补齐插件已支持类型的图标。

## 改动

- **OBJ 模型预览**：`.obj` 与 GLB/FBX 共用只读 3D 查看器，按 `mtllib` 读取同目录 `.mtl` 与贴图，缺 MTL 时仍显示基础几何体；`.mtl` 经受限模型资源路由读取，`.mtl` 文件本身按普通文本打开。
- **音频/视频预览**：打开 `.mp3`、`.wav`、`.ogg`、`.m4a`、`.aac`、`.flac`、`.opus` 或 `.mp4`、`.m4v`、`.mov`、`.webm`、`.ogv` 进入只读播放页签，使用浏览器原生控件；宿主新增 `/edrv/media` Range 分片路由（单次最多 8MB），直接流式读盘，不整文件载入内存；切走或关闭页签时停止播放并释放解码器，不支持的编码显示错误提示。
- **旧设置兼容**：设置里的「原生预览文件类型」若保留旧版默认的音视频后缀，保存和读取时自动忽略，已支持的媒体始终由插件播放器接管；尚未支持的 `avi`、`mkv` 等仍让位官方。
- **图片预览交互**：图片默认完整放进预览区；滚轮或触控板围绕指针缩放，放大后直接拖动，双击在适应窗口和实际大小间切换；工具条和键盘提供同样操作，切页签后保留查看位置。
- **文件类型图标**：文件树、SVN 变更行和提交/更新窗口共用一套图标，补齐官方分类器漏掉的音频、3D 模型、`.ogv`、`.univer` 以及插件支持的纯文本、规则和代码片段类型，判断复用共享格式表。
- 新增按需加载脚本 `lib/client.media.js`；更新打开回执，音视频页签在播放器元数据就绪后才确认可打开；包版本升到 `0.59.0`，README 能力说明、安装示例与本说明同步更新。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `npm run typecheck` 通过，0 error，12.62s |
| 全量测试 | `npm run test`：Vitest 395 个文件通过、1 个跳过，4787 通过、15 跳过（共 4802 例），42.05s；`node --test` 9/9 通过，17.77s；总耗时 61.59s |
| 构建 | `npm run build` 通过，8.25s；`lib/index.js` 1,822,208 B、`lib/client.js` 1,297,788 B、`lib/client.model.js` 755,426 B、`lib/client.media.js` 7,731 B |
| 发布核验 | 由 GitHub Actions Release 工作流执行；发布后独立核对 npm `gitHead`、SRI/shasum、GitHub 资产 SHA-256 与包内入口 |

发布前修复了一处测试：`tests/receiptState.test.ts` 的抽取式测试缺少 `EditorView` 新增的闭包依赖 `imageViewRef`，在测试状态里补齐后全量通过。

## 发布记录

- 发布提交 `714ba05bda1498c6c9c0b0a3268f12d7fcf32b48`，标签 `v0.59.0` 已推送。
- GitHub Actions：CI `52472640499` 成功（2m17s）；Release `52472647516` attempt1 一次成功（10m52s，Publish 07:28:45Z 完成，Verify 07:36:20Z 通过）。
- npm registry：`version=0.59.0`、`gitHead=714ba05…`、`latest=0.59.0`、`fileCount=927`、`unpackedSize=102,621,832`；实包 26,331,241 B，SRI/shasum 与元数据一致（sha256 `f44800ca…`），入口 `lib/index.js`、`lib/client.js`、`lib/client.model.js`、`lib/client.media.js` 齐全。
- GitHub Release 资产 26,331,632 B，sha256 `06b44231…` 与 API digest 一致；npm 与 GitHub 两包各 927 条，仅 `lib/client.excel.js` 与 `lib/client.js` 字节不同（同为 minify/CSS 收集顺序差异），`lib/index.js`、`lib/client.model.js`、`lib/client.media.js` 与本机构建逐字节相同。

## 已知缺口与回退边界

- 媒体播放依赖浏览器原生解码能力，具体容器或编码能否播放由浏览器决定；不做转码、字幕、播放列表或编辑。
- 尚未支持的 `avi`、`mkv`、`flv`、`wmv`、`wma` 继续让位官方提示。
- OBJ 只读取同目录内的 `.mtl` 与贴图，网络地址和目录外文件不会读取；模型单文件读取上限仍为 `256MB`。
- 本次发布在独立会话完成验证，未重启当前运行的 DSH，也未在真实 GUI 中复验新页签交互；发布不会自动把新版本安装到当前 profile。
