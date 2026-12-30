---
name: dsh-vscode-mode-dev
description: dsh-vscode-mode 插件开发/发布强制经验集——发布必须打 tag 走 GitHub Actions（禁止本地 npm publish）、CI 测试断言平台陷阱（ubuntu 会踩 Windows 路径）、DSH host 环境约束（subprocess stdio inherit/EditorPrefs 主线程/PATHEXT 污染）、Unity 外部编辑器 API 注意。发布、写测试、改 host 集成/launcher/Unity 包、CI 排错时必须使用。技能本身支持自我更新（见文末协议）。
---

# dsh-vscode-mode 开发/发布经验集（自我更新型技能）

> updated: 2026-12-30 · 维护者：ddj（AI 会话按文末协议更新，保持精炼、去重）
- 2026-12-30 实录（v0.63.0 一键发布工具与 HTML 计划审批修复；发布提交 `8ee976d`，14 文件）：新增 `scripts/release.mjs` + `tests/releaseScript.test.ts`，一条命令完成预检/版本同步/三门/白名单暂存/提交推送/监视 CI 与 Release/校验 npm 与 GitHub 资产；修复计划页「回复」被当成批准（改为结算「继续规划」，只有页签「同意执行」才批准）与计划页未打包完成就弹审批（提交前先跑 `packPlanPage`，失败退回模型修页）。**本轮坑**：并行全量测试多次撞到计时抖动（`treeIndex`、`dapFakeAdapter`、`archiveDb` 15s 超时），单独复验通过；发布脚本已默认 `--test-workers 4`，高峰期可再调小。**流程坑**：发布脚本监视 CI/Release 需 10+ 分钟，单次命令执行超时约 120s 会在推送后中断——不要重跑发布，先 `git log` 与 `gh run list` 确认已提交/已推送，再后台运行 `npm run release -- --verify-only --version X.Y.Z`；门禁失败时 `syncVersion` 已改版本号，重跑同一命令幂等，勿手动回滚。
- 2026-12-30 实录（v0.62.0 Markdown 预览本地图片/Mermaid；发布提交 `dff93ac`，18 文件 / +2079 −28）：预览面板给官方 `MarkdownText` 补 `pathImages`（`api/file?path=` 同源路由）、`fileMentions`、`openExternalLink`、`renderCode` 委托，新增 frontmatter 字段表；`mermaid` 13.0.0 通过 tsdown `PANEL_ENTRIES` 新 key 打成懒加载 `client.mermaid.js`（约 2.6 MB，主包只多约 10 KB），`MermaidBlock` 用 `loadChunk('./client.mermaid.js')` + `detectColorScheme` + `edrv:theme-change` 重渲染。本地 typecheck 0（13.42s）/ 全量 Vitest 401 通过+1 跳过（4892 通过 / 15 跳过，52.36s）/ `node --test` 9/9（18.98s）/ build 8.92s。Release `52659054581` attempt1 挂已知抖动 `dapFakeAdapter` waitFor，`rerun --failed` attempt2 全绿；registry 0.62.0 `gitHead=dff93ac`、实包 30,109,749 B、SRI/shasum 与 3 个入口齐全，GH 资产 sha256 与 API digest 一致。**新坑**：用 PowerShell 双引号 here-string 生成含代码围栏/公式的 Markdown 样张会把反引号当转义符吃掉，样张必须用 write 工具写文件；`check-client-artifacts.mjs` 不会自动枚举新增分包，新增懒加载 chunk 后要看 `lib/client.<key>.js` 是否真的产出并手工校验产物。
- 2026-12-29 实录（v0.60.0 计划页打包失败自动修复；发布提交 `7aa2bc4`，16 文件 / +1064 −47）：打包失败时宿主用 DSH 辅助模型任务 `html-plan-repair`（偏好行 `auxiliary-model-html-plan-repair`）修复作者页，最多 2 次；候选页只在系统临时目录试打包，通过后才备份 `plan.html.bak` 并写回；修复失败切标准页，手动重试只 1 次；设置项 `planRepair` 默认开启，可在插件「AI 配置」页签关闭。本地 typecheck 0（15.68s）/ 全量 Vitest 397 文件通过 + 1 跳过（4798 通过 / 15 跳过，53.44s）/ `node --test` 9/9（20.45s）/ build 8.58s（`index.js` 1,836,767 B、`client.js` 1,300,790 B）。main CI `52493069296` 绿（2m03s）；Release `52493075474` attempt1 一次全绿（12m10s，Publish 09:43:01Z 完成、Verify 09:51:38Z 通过）。registry `0.60.0` `gitHead=7aa2bc4…`、latest=0.60.0、fileCount=929、unpackedSize=102,705,805；npm 实包 26,353,551 B 的 SRI/shasum 一致（sha256 `4031458c…`）；GH asset 26,353,637 B 的 sha256 `0c98df5a…` 与 API digest 一致；两包各 929 条仅 `lib/client.js` 不同，`lib/index.js`/`client.model.js`/`client.media.js`/`package.json` 逐字节相同且新标记齐全。真实 DSH 会话里未触发真实辅助模型调用，也未在真实 GUI 复验设置开关与页签三态。
  **本轮补充**：新增设置字段 `planRepair` 后，`tests/settingsAdaptive.test.ts` 的字段全集与 volatile 计数断言（29→30、`marked: 0, total` 两处）必须同步，否则全量必红；改 `buildSettingsSchema` 先全局搜该测试文件。
- 2026-12-29 实录（v0.59.0 OBJ 模型、音视频播放、图片查看操作与文件类型图标；发布提交 `714ba05`，40 文件 / +2665 −244）：`lib/client.media.js` 按需加载（7,731 B），宿主新增 `/edrv/media` Range 分片路由（单次最多 8MB，流式读盘）；OBJ 走现有 3D 查看器并读取同目录 `.mtl` 与贴图；图片预览改为适应窗口 + 指针缩放/拖动/双击切换并记住查看位置；图标补齐音频、模型、`.ogv`、`.univer` 等类型。本地 typecheck 0（12.62s）/ 全量 Vitest 395 文件通过+1 跳过（4787 通过 / 15 跳过，42.05s）/ `node --test` 9/9（17.77s）/ build 8.25s（`index.js` 1,822,208 B、`client.js` 1,297,788 B、`client.model.js` 755,426 B、`client.media.js` 7,731 B）；main CI `52472640499` 绿（2m17s）；Release `52472647516` attempt1 一次全绿（10m52s，Publish 07:28:45Z 完成、Verify 07:36:20Z 通过）。registry `0.59.0` `gitHead=714ba05…`、latest=0.59.0、fileCount=927、unpackedSize=102,621,832；npm tgz 26,331,241 B 的 SRI/shasum 一致（sha256 `f44800ca…`）；GH asset 26,331,632 B 的 sha256 `06b44231…` 与 API digest 一致；两包各 927 条仅 `lib/client.excel.js`、`lib/client.js` 不同（同长度，minify/CSS 顺序），`lib/index.js`、`lib/client.model.js`、`lib/client.media.js` 与本机构建逐字节相同且新标记齐全。当前运行中的 DSH 未重启，真实 GUI 复验留缺口。
  **本轮补充**：抽取式测试又踩新闭包依赖——`EditorView` 的 `receiptView` 改用 `imageViewRef` 后，`tests/receiptState.test.ts` 的 `editorState` 默认 scope 缺少该 ref，全量 1 例 `ReferenceError`；补默认注入 `imageViewRef: { current: null }` 后全绿。新增/调整 `EditorView` 闭包依赖后，先跑 `receiptState.test.ts`、`textPager.test.ts` 等 extraction 测试再跑全量。
- 2026-12-29 实录（v0.58.5 GLB/FBX 只读 3D 模型预览；发布提交 `0fefcdb`，28 文件 / +1825 −37）：新增按需加载的 `lib/client.model.js`（Three.js 0.188），支持旋转、缩放、平移、重置、线框、自动旋转、动画播放与模型统计；模型只读且切页签释放画布/贴图，GLB/FBX 读取上限 256MB；新增 `/edrv/model-asset` 仅读取模型目录内图片与 `.bin`，拒绝目录穿越、符号链接逃逸和网络地址。本地 typecheck 0 / 全量 Vitest 391 文件通过+1 跳过（4739 通过 / 15 跳过，42.61s）/ `node --test` 9/9 18.51s / build `lib/index.js` 1,816,133 B + `lib/client.js` 1,283,422 B + `lib/client.model.js` 741,692 B；无头 Chromium 实测真实 FBX、带动画 FBX、带外部贴图 GLB：渲染/旋转/缩放/线框/自动旋转/动画/销毁清理通过，确认读取 `tex_Card07.png` 与 `wood.png`。main CI `52446428473` 绿（2m38s）；Release `52446434285` attempt1/2 在 Test 挂已知计时抖动 `dapFakeAdapter` waitFor 超时（attempt1 另挂 `treeIndex`），Publish 未运行，attempt3 全绿（13m39s，Publish 于 04:17:42Z 完成，Verify 通过）。registry `0.58.5` `gitHead=0fefcdb…`、latest=0.58.5、fileCount=917、unpackedSize=102,376,189；npm tgz 26,267,433 B 的 SRI/shasum 与实包一致（sha256 `c00b4b79…`）；GH asset 26,267,524 B 的 sha256 `3b3edf94…` 与 API digest 一致；两包各 917 条仅 `lib/client.excel.js`、`lib/client.js` 不同（同长度，minify/CSS 收集顺序），`lib/index.js`、`lib/client.model.js`、`package.json` 与新源码逐字节相同且新标记齐全。实际运行中的 DSH host 未重启，真实 GUI 集成留缺口。
  **本轮补充**：全量测试暴露 `tests/textPager.test.ts` 从 `EditorView` 抽函数执行时未注入新格式判定 `isModelPath`，10 例红；在测试 scope 默认注入后全绿。以后新增文件格式 guard 必须同步所有 extraction 测试的依赖桩。发布前 `pnpm test` 全量仍是必要关卡，定向绿不足以覆盖这类闭包测试。
- 2026-12-29 实录（v0.58.4 计划页运行时随计划落盘；发布提交 `8565f6f`，10 文件 / +92 −10）：生成器与骨架写 `plan.html` 时把 `htmlplan.css` / `htmlplan.js` 复制到 `plans/<slug>/runtime/`，`readPlanRuntime` 共用读取，修复直接打开 HTML 时流程图、交互原型、工具条与主题样式不渲染；本地同步补齐已有 10 份计划页。本地 typecheck 0 / 全量 Vitest 388 文件通过+1 跳过（4717 通过 / 15 跳过，共 4732 例，47.57s）/ `node --test` 9/9 20.19s / build `index.js` 1,807,448 B + `client.js` 1,280,737 B；真实 Chrome 直接打开生成页：进度条、流程图 SVG、原型工具条、面板展开、主题切换、宽度调到 760px、live 原型点击计数 0→1 均通过。main CI `52419146192` 绿；Release `52419169764` attempt1 全绿（Publish、Verify 均 success）；registry `0.58.4` `gitHead=8565f6f…`、latest=0.58.4、fileCount=904、unpackedSize=97,998,709，npm 25,356,050 B 的 SRI/shasum 与 GH asset 25,356,070 B 的 sha256 `af384eb4…` 均与 API 一致，npm 包内 `lib/index.js` 与本机构建逐字节相同且含 `readPlanRuntime` / `writePlanRuntime`，入口齐全；两包 904 条仅 `lib/client.excel.js` 不同。
  **新坑（headless Chrome 里 sandbox live iframe 是 OOPIF）**：从 page target 的 `Runtime.enable` 只能看到 iframe context 创建后立即销毁；`/json/list` 里 `type:"iframe", url:"about:srcdoc"` 是独立 target，要查其 DOM 或点击探针需单独连它的 `webSocketDebuggerUrl`。
- 2026-12-28 实录（v0.58.3 界面计划默认可点原型与兼容修复；发布提交 `3cd1a89`，17 文件 / +427 −44）：规则改为界面/交互任务默认必须 `prototype` + `live: true`，静态图不算完成；PlanSpec 增加 `widths`、`fit`、`thumbnail`、顶层 `pageScript`（`DOMContentLoaded` 后调用 `HtmlPlan.ui`，64 KB 上限），新增示例 `ui-prototype-plan.spec.json` 与文档自检；同步纳入 `pack.mjs` 的 `textarea.src` 代码载体兼容、错误详情在 `--quiet` 下保留，以及 `cordis.patch.yml` 删除 DSH 已移除的 workflow 声明（Web 端 Claude Code 预设恢复）。本地 typecheck 0 / 定向 10 文件 163/163 / build `index.js` 1,806,540 B + `client.js` 1,280,737 B；main CI `52275680380` 绿；Release `52275687362` attempt1 全绿；registry `0.58.3` `gitHead=3cd1a89…`、latest=0.58.3、fileCount=904、unpackedSize=97,993,974，npm 25,355,154 B 的 SRI/shasum 与 GH asset 25,355,189 B 的 sha256 均与 API 一致，实包含 `spec-markdown.mjs`、示例、打包兼容标记且无 workflow 行。
  **新坑（生成器和打包器的代码载体必须同步）**：PlanSpec 生成的 `doc-code` 用 `<textarea class="src" hidden>` 携带代码，而 `pack.mjs` 原先只认 `<script type="text/plain">`，代码含 `<` 时会被判成裸露标签；两处必须同时兼容并在 `--quiet` 下保留错误详情。另一个流程坑：同一工作区可能有其它会话的未提交改动（本次 workflow 适配与 pack 修复），发布前要按 `git diff` 核对归属，把属于同一发布的内容精确纳入，不能盲用 `git add -A`，也不能误把其它 WIP 一起提交。
- 2026-12-28 实录（v0.58.2 快捷菜单新增 HTML 计划开关；发布提交 `224c925`，11 文件 / +779 −35）：快捷菜单根列顶部在「自动思考」下新增「HTML 计划」置顶开关，状态读取并订阅当前会话 `html-plan` 投影，点击经 `remote:commands` 执行 `/html-plan` 或 `/html-plan off`；无会话/不支持时禁用，切换中忽略重复点击，失败或 2 秒未确认回滚，切换会话隔离旧结果；不改 `quick-menu.json` 与 host 模式状态。本地：typecheck 0 / 定向 4 文件 98/98（2.07s）/ 全量 Vitest 388 通过+1 跳过（4708 通过/15 跳过，34.90s）/ `node --test` 9/9（20.00s）/ build `index.js` 1,803,380 B + `client.js` 1,279,920 B。main CI `52267854533` 绿；Release `52267862402` attempt1 在 Test 挂已知计时抖动 `tests/treeIndex.test.ts`「后台自愈：失效 3s 后索引自动更新」`expected null not to be null`（Publish 未运行），`rerun --failed` attempt2 全绿（Publish 09:44:46Z 接受、Verify 09:54:23Z 通过）。registry `0.58.2` `gitHead=224c925…`、latest=0.58.2，npm 实包 25,348,276 B 的 SRI/shasum 与 GH asset 25,348,130 B 的 sha256 `baef2c99…` 均与 API 一致；两包各 903 条，仅 `lib/client.js` 与 `lib/client.excel.js` 不同，`package.json`、`lib/index.js`、新源码相同，npm `lib/client.js` 含新开关文案与禁用态类。真实 GUI 未冒烟：Chrome 电脑操作授权超时，页面需刷新加载新客户端。
- 2026-12-28 实录（v0.58.1 修复结构化计划预览恢复；发布提交 `e0f0c66`，11 文件 / +587 −435）：**根因**是 v0.58.0 的 `exit_html_plan_mode({ slug, spec })` 只记录 `slug/spec`，而客户端 `planState` 的 `createPlanFeed` 与 `planFromEntries` 仍只读 `args.plan`，导致其它对话的计划页签停在“计划暂未能在文件编辑器打开”。修法：新增浏览器可用纯模块 `runtime/spec-markdown.mjs`（校验、图示 DSL、`specToMarkdown`、`submissionMarkdown`），宿主生成器与客户端共用；两条计划状态读取路径优先保留旧 `args.plan`，缺失时校验并派生 `HTML 计划页：plans/<slug>/plan.html`，恢复 `htmlPath`/`htmlPlanMode`；补 planState 实时/刷新/非法数据与 planBridge 结构化提交测试。本地 typecheck 0 / 定向 8 文件 158/158 / build `index.js` 1,803,380 B + `client.js` 1,275,842 B；真实 `quick-menu-html-plan-switch/plan.spec.json` 派生校验通过。main CI `52260660131` 绿；Release `52260666939` attempt1 全绿；registry `0.58.1` `gitHead=e0f0c66…`、latest=0.58.1、fileCount=902、unpackedSize=97,938,223，npm 25,339,962 B 的 SRI/shasum 与 GH asset 25,339,778 B 的 sha256 均与 API 一致，两个实包入口与 `spec-markdown.mjs` 都在。
  **新坑（改工具参数格式时必须同步所有事件读取方）**：`exit_html_plan_mode` 从 `{ plan }` 扩成 `{ slug, spec }` 后，客户端计划预览仍按旧字段恢复，单测只覆盖旧格式所以全绿但真实对话看不到计划。以后给工具增加/替换参数形状，先全局搜该工具名与 `args.<字段>` 的所有事件消费者（`planState`、`planBridge`、live feed、history 恢复），用新形状补实时与刷新回归；能共享的派生逻辑放到无 Node 依赖的纯模块，让宿主和浏览器共用。
- 2026-12-28 实录（v0.58.0 HTML 计划生成器与墨白页面；基线 `cf20103`，发布提交 `32e9e07`，23 文件 / +2147 −480）：AI 只交 PlanSpec v1（`exit_html_plan_mode({ slug, spec })` 或 `html_plan_page({ slug, spec })`），生成器校验字段、写 `plan.html` + `plan.spec.json` 并派生审批 Markdown；新增墨白/独立深色主题、宿主明暗同步、阅读进度、SVG 图标、决策卡与原型分段工具条，旧 Markdown/手写页兼容。本地：typecheck 0 / 定向 10 文件 163/163 / 全量 vitest 两次各挂 1 条无关计时（`svnActions` 隔离 26/26、`integrationMigration` 隔离 3/3）/ `node --test` 9/9 30.3s / build `index.js` 1,802,789 B + `client.js` 1,265,271 B；Chrome 浅/深/500px 冒烟通过。main CI `52255256790` 绿；Release `52255263394` attempt1 在 Test 挂 `dapFakeAdapter` 计时超时（Publish 未运行），`rerun --failed` attempt2 全绿；registry `0.58.0` `gitHead=32e9e07…`、latest=0.58.0、fileCount=900、unpackedSize=97,887,076，npm 25,325,932 B 的 SRI/shasum 与 GH asset 25,325,944 B 的 sha256 均与 API 一致，两个实包 900 条入口与 `lib/index.js`、`lib/client.js`、生成器与设计基线都在。未部署桌面 profile（仍 0.57.0）；web profile 为 link 开发形态。
  **新坑（`defineTool` 对象参数缺 `additionalProperties` 会在真实宿主装配期直接拒绝）**：`spec` 这类自由对象参数必须写 `{ type: 'object', additionalProperties: true }`（或 `true/false` 显式声明）；只写 `type: 'object'` 时 `@deepseek-ai/dsh-tools` 的 schema 编译会抛 `authorError`，而单测里 mock `defineTool` 为直接返回对象时不会暴露。新增/调整 tool 参数后用真实 `defineTool(options)` 跑一次不抛错测试，发布前再跑 `npm test`。
  **新事实（headless Chrome 最小布局宽度）**：`--window-size=390,1400` 的截图宽 390，但 CSS 视口仍 `innerWidth=500`（截图右侧被裁），会误判窄屏溢出；响应式冒烟至少用 `--window-size=500` 验证布局，确需 390 宽要用 DevTools 设备模拟。
- 2026-12-28 实录（v0.57.0 HTML 计划页收益模块；基线 v0.56.0 @ `8cb2360`，发布提交 `6532a10`，22 文件 / +391 −29）：标题下方固定 `<doc-gains>`「做完你能得到什么」模块，标准页从 `## 做完你能得到什么` 提取且不占主张编号，规则/简报/骨架要求填写，`exit_html_plan_mode` 拒绝缺收益小节的正文，`pack.mjs --lint-only` 对缺或空的 `doc-gains` 报错，旧计划页自动打包走 `--legacy-plan` 保持可打开。本地：typecheck 0 / 定向 21 文件 294 条全过 / 全量 vitest 386 文件通过 + 1 跳过、4673 通过 / 15 跳过、45.25s / `node --test` 9/9 19.20s / build `index.js` 1,758,263 B + `client.js` 1,264,541 B；真 Chrome 158 浅/深主题冒烟通过、Console 0 错。main CI `52211914539` 绿；Release `52211930559` 一次全绿（Publish、Verify 均 success）；registry `0.57.0` `gitHead=6532a10`、latest=0.57.0、fileCount=895、SRI/shasum 与 npm 实包 25,279,162 B 一致、入口齐全且含新标记；GH asset 25,279,307 B 的 sha256 与 API digest 一致（差 145 B 为 publish 重跑 prepare 的 `lib/client.js` 差异）。未部署桌面 profile（仍 `0.56.0`）；web profile 为 link 开发形态。
- 2026-12-28 实录（v0.56.0 适配 DSH 0.4.0-rc.1；发布提交 `6e0c1fb`，30 文件 / +905 −1329）：**根因是客户端 `inject` 仍用旧 `timer` 键，rc.1 已改为 `std:timer`，浏览器半不激活导致旧「文件编辑」页签只显示官方兜底文案**；`dsh-app-boot@0.4.0-rc.1` 的 `unmetRequirements` 用 `includePrerelease: true`，旧 `engines.dsh >=0.2.3-alpha.3` 实际放行 rc.1，版本范围不是本次截图主因。同时迁 `remote:*`/`uiSession:*` 冒号键，宿主侧工作区改由 `environments.mainDirectory(defaultEnvironmentId)` 读主目录（规则/片段/技能库共用），`engines.dsh` 按新基线收紧为 `^0.4.0-rc.1`。本地：typecheck 0 / 10.33s；定向 18 文件 475 通过、2 跳过；默认并行全量两次各挂 1 条既有计时（`search.test.ts:338` 隔离 43/43，`unloadCleanliness.test.ts:165` 隔离 11/11），串行全量 386 文件通过 + 1 跳过、4662 通过 / 15 跳过 / 193.08s；`node --test` 9/9 / 16.38s；build 6.15s（`index.js` 1,754,447 B、`client.js` 1,264,541 B）。按用户选择未部署桌面 profile，真实 rc.1 GUI 留缺口。main CI `52206604982` attempt1 绿（2m17s）；Release `52206622757` attempt1 一次全绿（10m34s，Publish 步骤 02:06:31Z 完成、Verify 通过）；registry `0.56.0` `gitHead=6e0c1fb`、latest=0.56.0、fileCount=895、unpackedSize=97,679,518 B，npm 25,272,351 B 的 SRI/shasum 与实包一致，GH asset 25,272,397 B 的 sha256 与 API digest 一致；两包各 895 条仅 `lib/client.js` 不同（同为 1,259,693 B，minify 顺序），`package.json`、`lib/index.js`、新增源码逐字节相同，`std:timer`、冒号键、`mainDirectory` 标记均在实包内。
- 2026-12-22 实录（v0.55.1 新会话技能按钮并入选项行；基线 `5722acc`，发布提交 `4b0c6ed`，6 文件 / +59 −6）：本地 typecheck 0 error；`node --test` 9/9 22.15s；build 最终 10.83s（`lib/index.js` 1,754,006 B、`lib/client.js` 1,264,537 B）。全量 Vitest 本机默认并行多次计时抖动（首轮 `archiveDb` 15s 与 `unloadCleanliness` 5s 超时，隔离 24/24 通过；后续默认并行仍超时，一次 10 个失败），改用 `pnpm exec vitest run --no-file-parallelism` 全量串行通过：384 文件通过+1 跳过、4659 通过/15 跳过、250.20s。**本机高负载时计时用例会假红，先隔离确认，再用串行全量留证。** 真实页面：新会话首屏 `conversation.hero.options` 行内按钮 `position: static` 81×28，卡片旧按钮 `display:none`、卡片 `padding-top:0px`，弹层读到 38 个技能并在按钮上方 8px；已有会话仍只显示卡片顶部按钮。main CI `50962494383` attempt1 绿；Release `50962520205` attempt1 一次全绿（Publish 03:27:08Z 完成、Verify 03:35:45Z 通过，约 8 分 37 秒）；registry `0.55.1` `gitHead=4b0c6ed`、latest=0.55.1、fileCount=894、unpackedSize=97,678,827 B；npm 实包 25,272,320 B 的 SRI/shasum 匹配，GH asset 25,272,278 B 的 sha256 与 API digest 匹配。两包各 894 条文件，仅 `lib/client.js` 不同（同为 1,259,689 B，minify 差异），`package.json`、`lib/index.js` 逐字节相同；npm 实包 `lib/client.js` 含 `edrv-skill-picker-hero`、`edrv-skill-row`、`conversation.hero.options` 与 `padding-top:0!important`，源码标记齐全。
- 2026-12-21 实录（v0.55.0 技能管理与输入框技能选择；发布提交 `80b8784`，49 文件 / +3718 −160）：本地 typecheck 12.12s；全量 vitest 384 通过+1 跳过、4659 通过/15 跳过、48.67s；`node --test` 9/9 20.32s；build 8.81s（`lib/index.js` 1,754,006 B、`lib/client.js` 1,263,641 B）。main CI `50749178977` 绿；Release `50749198085` 一次全绿，Publish 07:15:29Z 接受、Verify 07:24:06Z 通过；registry 07:24:26Z 可读，`gitHead=80b8784`、latest=0.55.0、fileCount=894、SRI/shasum 与 npm 实包一致。npm 实包 25,271,592 B 与 GH asset 25,271,636 B 的 894 条文件仅 `lib/client.js` 不同（minify 差异），其余 893 条逐字节相同，`package.json`、`lib/index.js` 与新增源码一致，新技能标记在实包内。**新计时抖动**：全量首跑 `tests/archiveDb.test.ts` 高批次数种子超过 15s 超时，隔离 13/13 通过、与改动无关，第二轮全量绿。**浮层契约坑**：`tests/overlayScope.test.ts` 按源码字符串要求根节点含单引号 `'data-edrv-view'`，TSX 写 `data-edrv-view="1"` 仍判红；用 `{...{ 'data-edrv-view': '1' }}` 或 `React.createElement`。Lua 引用测试的动态 URI 必须用 `pathToFileUri`，手拼 `'file:///'+posix路径` 在 ubuntu 会与 `pathToFileURL` 不一致。
- 2026-12-17 实录（v0.54.1 HTML 计划修改强制原地更新原计划文件；基线 v0.54.0 @ `c522c7e`，发布提交 `ef7161f`，20 文件 / +638 −41）。
  **事实（npm 与 GH asset 的差异转移到大 chunk）**：两包 876 条文件里只剩 `lib/client.excel.js` 不同，但同为 11,384,075 B、
  204,857 个差异字节、排序后字节多重集 SHA-256 完全相同；首个差异是 `meta.stylesheets` 键顺序（npm 先 `src/client/excel/panel.css`，
  GH 先 `vendor/@univerjs/preset-sheets-core/lib/index.css`），仍是 publish 重跑 prepare 时 CSS Map 收集顺序不同。
  `lib/index.js`、`lib/client.js`、`package.json`、新增 `src/htmlPlanPageGuard.ts` 与技能文档逐字节相同；跨包比较用 digest + 多重集。
  **本轮闭环**：typecheck 0（10.61s）/ vitest 380 文件通过 +1 跳过（381）、4636 通过 / 15 跳过、41.37s / `node --test` 9/9 19.99s
  （`npm run test` 总 63.44s）/ build 8.67s，`index.js` 1,700,493 B、`client.js` 1,160,059 B；main CI `49972557978` 绿；
  Release `49972563398` attempt1 在 Test 挂已知抖动 `treeIndex`（expected null）与 `dapFakeAdapter`（waitFor 超时），Publish 未运行 →
  `rerun --failed` attempt2 **全绿**（Publish 04:09Z 完成、Verify 04:16:59Z 通过，无剩余红灯）；registry `0.54.1`
  `gitHead=ef7161f`、latest=0.54.1、fileCount 876、SRI/shasum 与 npm 实包一致（25,093,252 B）；GH asset 25,093,196 B
  的 sha256 与 API digest 一致；实包含守卫文案、`Original plan page for revisions` 状态提示与技能原地修改规则。
- 2026-12-16 实录（v0.53.9 修复计划页骨架注释吞掉真实引用与附件；基线 `23fe0e5`，发布提交 `fba21e6`，6 文件 / +79 −7）。
  **坑（模板注释里直写未闭合的示例标签会被 pack 当成真实元素，代价最高）**：v0.53.8 在 `templates/plan.html` 注释里写了
  `<doc-code src="src/file.ts" lines="10-20">`（无闭合），`pack.mjs` 扫描整页未跳过 HTML 注释，从注释示例一路匹配到
  页面第一个真实 `</doc-code>`，把真实引用和附件一起替换成 `src/file.ts` 错误卡，还留下未闭合 `<!--` 让正文在浏览器里消失。
  修法 = 读取页面后先把 HTML 注释替换为等长空白（保留换行和行号，`<script>/<style>/<textarea>/<title>` 原始块不动），
  模板示例 tag 改写成 `&lt;doc-code …&gt;`；回归测试覆盖「真实骨架注释 + 真实引用 + 附件」和「注释示例不吞真实引用块」。
  以后给模板加带标签示例的注释，务必转义或避开 `<doc-*` 字面量。
  **本轮闭环**：typecheck 0 / 定向 6 文件 42/42 通过 4.00s / vitest 378 文件通过 + 1 跳过、4607 通过 / 15 跳过、45.67s /
  `node --test` 9/9 19.56s / build `index.js` 1,682,633 B、`client.js` 1,157,507 B；真实 Chrome 冒烟临时打包页
  246,106 B：代码/文案引用与文本附件正常显示、错误卡 0、Console 无报错、注释示例不在产物里，临时文件已删；
  main CI `49752772733` 绿；Release `49752781662` **一次全绿**（Publish 08:26:10Z 完成、Verify 08:33:45Z 通过）；
  registry `0.53.9` `gitHead=fba21e6`、latest=0.53.9、fileCount=873、SRI/shasum 与下载实包一致；
  npm 实包与 GH asset 同为 25,065,366 B，873 条文件全部相同，`pack.mjs` 含 `blankComments`、模板含转义示例。
  另：`23fe0e5`（纯技能文档提交）的 main CI 曾因已知抖动 `tests/dapFakeAdapter.test.ts` waitFor 超时红一次，非本批改动。
- 2026-12-16 实录（v0.53.8 计划页内容引用与页面子 Agent；基线 v0.53.7 @ `54edb73`，发布提交 `a92efc8`，21 文件 / +1142 −117）。
  **坑（registry 版本地址带 `?ts=` 缓存参数会返回 404，代价最高）**：发布后轮询
  `https://registry.npmjs.org/dsh-vscode-mode/0.53.8?ts=…` 连续 404 约 13 分钟，而 Release Verify 已于 07:15:32Z 全绿；
  去掉查询参数、直接请求 `/dsh-vscode-mode/0.53.8` 立即 200。判就绪只看无查询参数的响应，别把带 `?ts=` 的 404 当成未上架。
  另：PowerShell 7 的 `Get-FileHash.Hash` 是十六进制字符串，算 SRI 要先 `[Convert]::FromHexString()` 再转 Base64。
  **本轮闭环**：typecheck 0 / 定向 26/26 2.78s / vitest 378 文件通过 + 1 跳过、4605 通过 / 15 跳过、37.32s /
  `node --test` 9/9 17.88s / build `index.js` 1,682,633 B、`client.js` 1,157,507 B；真实 Chrome 临时打包页冒烟通过
  （代码/文案引用、折叠展开、错误卡，Console 无报错，临时文件已删）；main CI `49739675418` 绿；
  Release `49739692384` **一次全绿**（Publish 07:02:21Z 完成，Verify 约 07:15:32Z 通过）；registry `0.53.8`
  `gitHead=a92efc8`、latest=0.53.8、fileCount=873、SRI/shasum 与下载实包逐字节一致；npm 实包 25,065,089 B
  对 GH asset 25,064,918 B，873 条文件仅 `lib/client.js` 不同（仍是 publish 重跑 prepare 的 minify 顺序），
  `package.json`、`lib/index.js`、`content-ref.mjs`、`htmlplan.js` 逐字节相同且新标记齐全。
- 2026-12-14 实录（v0.53.5 计划页「回复」按钮插不上、点完卡在「发送中」；基线 v0.53.4 @ `c4fec50`，发布提交 `853031b`，4 文件 / +52 −7）。
  **坑（桥接脚本按文案 `continue` 整页跳过，代价最高）**：计划页 `BRIDGE_SCRIPT` 原本
  `find(/copy response|复制答复/i)` 找不到复制按钮就 `continue` —— 页脚文案一变，「回复」按钮**自己也不会插**，
  用户视角是「计划页没有回复入口」。修法 = 匹配放宽到 `/copy|复制|答复/`，找不到复制按钮时 `append` 到页脚末尾
  而不是跳过；`diag` 补 `no-copy` 标记，日志才能区分「没挂上」与「挂上了」。
  **坑（单向等宿主确认会永久占住忙态）**：页面按钮置灰等 `respond-result`、面板 `busy` 等 RPC 返回，
  宿主这一轮不确认（审批已在别处结算、会话切走）就永久停「发送中…」，只能刷新页签。修法 = 面板用
  `Promise.race` 20 秒作权威侧、页面侧同窗兜底，两边都要回 `respond-result` 让按钮复位；超时文案必须写明
  「答复可能已送达」，否则用户会重发一次。
  **事实（metadata 先可读、包体后到，本次差约 16 分钟）**：`registry.npmjs.org/dsh-vscode-mode/0.53.5` 与
  `dist-tags.latest` 在 10:48:59Z 已可读，同一时刻 tarball 仍回 `{"error":"Not found"}`（21 B / 404），
  到 **10:54:54Z** 才 200；期间 `npm pack dsh-vscode-mode@0.53.5` 报的是误导文案
  `This package name is not valid`，判据只看 HTTP 状态码。`release.yml` 的 Verify 是 30×30s=15 分钟窗口，
  10:53:52Z 超时判红、比包体就绪早 62 秒 → **Verify 红不等于未上架**，按既有规矩独立核验，不重跑含 publish 的 job。
  **本轮闭环**：typecheck 0 / vitest 375 文件（4564 通过 / 15 跳过）49.58s / `node --test` 9/9 /
  build `index.js` 1,653,426 B、`client.js` 1,151,883 B；main CI `49266637532` 绿；Release `49266655944`
  前 14 步全 success、仅 Verify 窗口超时红；registry `gitHead=853031b`、latest=0.53.5、fileCount 867；
  **npm 实包与 GH asset 逐字节相同** `sha256:0e12ed2f…`（18,038,876 B），包内 `lib/index.js` 1,653,426 B、
  `lib/client.js` 1,146,925 B（本地 1,151,883，差 5 KB 仍是内联 CSS 的 CRLF），四个新标记齐全；
  `docs/release-*.md` 不在 `files` 内、不进包（与历史一致）。
- 2026-12-14 坑（`ctx.fs.writeBytes` 的首参不是路径字符串，代价最高）：真实签名是
  `writeBytes(target: FsTarget, data, expected?, signal?, sandboxPolicy?)`，`FsTarget` 由 `resolve()` 产出
  （`{targetKey, displayPath}`）。传字符串时宿主读 `target.displayPath` 得 undefined，`expandHomePrefix`
  的 `requested.startsWith(...)` 抛 `TypeError: Cannot read properties of undefined (reading 'startsWith')`，
  而 `hostWrite` 把这句异常当成"沙箱拒绝"只提示一次就回落 node:fs —— 于是 v0.48.0 之后这条通道**从未真正生效**，
  现象只是日志里一句「ctx.fs 写入不可用，已回落 node:fs」。正确写法 = `writeBytes(await fs.resolve(path), bytes)`，
  `resolve` 与 `writeBytes` 必须取自同一服务对象（实现依赖 `this`，别把方法摘下来单独调用）；
  只有 resolve 抛错或写入被拒才是真回落。新增 host 写盘一律照此。
- 2026-12-14 实录（v0.53.3 对话链接的绝对路径拼写让页签归一失配；基线 v0.53.2 @ `58ff3fa`，发布提交 `0212b32`，5 文件 / +111 −8）。
  **坑（外部地址带进来的绝对路径拼写会让页签归一静默失败，代价最高）**：DSH 0.3 的会话文件链接由 chat 端
  `fileAddressFor(sessionId, cwd, path)` 把路径按会话目录解析成**绝对路径**再编码进
  `dsh-resource://file/session/<id>/<abs>`，且解析链路会产出 `/D:/Work/a.ts`（盘符前多一个斜杠）的拼写；
  插件把解码出的路径直接当页签路径，`relativeOf(path, cwd)` 是字符串前缀比对，首字符不同即失配 →
  绝对路径原样进页签 → Host 解析 `/D:/...` 取不到文件 → 面板落「文件已在磁盘删除」；
  `insertTab` 按原串去重也合并不掉 → 同一文件出两个页签。修法 = `tabActions.ts` 新增 `canonicalOf`
  （反斜杠归一 + 折叠重复分隔符 + 去盘符前导斜杠，UNC/POSIX 不动），`relativeOf`/`absoluteOf` 共用。
  规矩：**凡路径来自外部地址/协议，先做拼写归一，再做前缀比对、去重与持久化**。
  **可复用的验收手法（不开真链接也能打到故障层）**：`web` profile 是 junction 到源码，`npm run build` 即部署
  （`prepare` 的 prebuild 先删 `lib/`，构建期间 GUI 侧栏编辑器会短暂空白，收工整页刷新即恢复）；页面里
  `window.dispatchEvent(new CustomEvent('edrv:open-editor', { detail: { path } }))` 后读 `[data-edrv-tab-path]`
  与 `[role=tabpanel]` 文案；页签持久化在 `localStorage['edrv.editor.v3.ws:<scope>']`，重载后能直接看
  `/D:/…` 是否被 `normalizeTabs` 归一（实测 10 条记录 → 9 个页签、重复项合并）。
  **本轮闭环**：typecheck 0 / vitest 372 文件通过 + 1 跳过、4,515 通过 / 15 跳过 38.6s / `node --test` 9/9 /
  build `index.js` 1,601,251（不变）+ `client.js` 1,133,124（+204）；main CI `49205103165` 绿；
  Release `49205115126` **一次全绿**（Test 72s，publish 接受 03:27:04Z，Verify 03:35:05Z 通过，约 8 分钟可读）；
  registry `0.53.3` `gitHead=0212b32`、latest=0.53.3、SRI/shasum 与实包逐字节一致、fileCount 856；
  npm 实包 17,937,995 B 对 GH asset 17,938,042 B（差 47 B 容器层），`lib/index.js` 同长、`client.js` 同为 1,128,286 且含新归一段。
  **抖动新锚点**：全量首轮挂 `tests/quickMenuHost.test.ts`「serves repeated reads from cache until the file changes」
  （`expected 1 to be +0`，并发下写盘与缓存判定竞态），隔离 8/8 绿、第二轮全量绿 → 不改测试。
- 2026-12-14 实录（v0.53.2 内置预设的过期用户层覆盖可感知；基线 v0.53.1 @ `a7fb583`，发布提交 `17bebbe`，9 文件 / +545 −4）。
  **坑（loader 只让 `disabled` 写 `!!js`，`name` 必须是字面字符串，代价最高）**：想让内置 Claude Code 预设的
  office 行（宿主 `0.2.3-alpha.2` 把 `dsh-tool-office` 改名 `dsh-tool-document`）跨宿主版本自适应，
  设想的写法是 `name: !!js <探针>`——**做不到**。`cordis-plugin-loader` 的 `validateOptions` 是
  `check('name', 'a string', v => typeof v === 'string', true)` + `check('disabled', 'a boolean', … || isJsExpr(v))`，
  注释写死 `only \`disabled\` takes an expression`；`!!js` 标量解析成 `{ __jsExpr }` 标记对象，而插值只作用在
  `config`（`interpolate(fiber.ctx, config)`），`disabled` 走单独的 `_resolveDisabled`。
  三条验证（都跑过）：官方 lib 直调 `validateOptions({ name: { __jsExpr: '…' } })` → `name must be a string`；
  桌面端 `0.3.0-rc.1` 的 `app.asar` 内同一函数原文逐字相同（用 `buf.toString('latin1')` + `indexOf` 定位即可，
  别先解包 asar）；**`dsh --profile web --patch <临时文件> --dump-config` 退出码 0、原样打印 `name: !!js ...`
  ——dump-config 不校验 name 类型，拿它当验收依据会得到假绿灯**。
  候选替代「同一插件两行声明 + 互补 `!!js disabled`」技术上成立（`dsh-agent-preset-registry` 的 `auditRows`
  对 `entry.disabled` 直接 `continue`，不会判 never started），但它把「探针解析失败」变成静默丢能力，未采用。
  **事实（从插件位置判定「宿主有没有装某包」恒失败）**：桌面端 profile 的 `node_modules/@deepseek-ai` 里只有
  `cosmokit`、`schemastery`，宿主包在 `app.asar` → 任何「解析不到即过期」的自检都会把正常环境全量误报。
  自检口径只能退到「用户层覆盖与本包随宿主声明是否同一代」（纯文本比对，`src/presetAudit.ts`）。
  **事实（用户层覆盖的替换粒度）**：profile 按 entry id 覆盖 bundle 预设时 `config` 是**整段替换**，不是深合并；
  用户抄一份旧预设进用户层、宿主改名后那一行导入失败 → 整条预设 invalid → 新建会话只报一句 `never started`，
  而插件自身照常启动，极易误判成「插件更新失败」。插件侧能做的只有告警，不能改用户配置。
  **本轮闭环**：typecheck 0 / 受影响 21/21（`presetAudit` 14 + `claudePreset` 7）1.4s / 全量第二轮 372 文件、
  4,513 通过 / 15 跳过、31.7s（首轮挂已知抖动 `unloadCleanliness.test.ts` LSP 卸载两例，隔离 11/11 绿、
  不在本批 diff）/ `node --test` 9/9 / build `index.js` 1,601,251 B、`client.js` 1,132,920 B（未改客户端）。
  Release run `49201273250` **一次全绿**（Typecheck→Test→Build→Pack→Release→Publish→Verify 全 success，无需重跑）；
  registry `0.53.2` `gitHead=17bebbe`、latest=0.53.2、`engines.dsh=>=0.2.3-alpha.3`、sha1 `38e8abfb…` 与 SRI
  `sha512-a+y4swI+…` 与下载实包逐字节一致、fileCount 856；npm 实包 17,936,686 B 对 GH asset 17,936,752 B，
  856 条清单完全相同、`lib/index.js`/`package.json`/`cordis.patch.yml`/`src/presetAudit.ts` 逐字节相同，
  **只有 `lib/client.js` 不同**（publish 重跑 prepare 的 minify 顺序，历史常态）。
  **新事实（发布可读时延）**：本次 publish 接受后约 2–4 分钟 registry 就能查到，期间 `npm view` 报 E404 属正常传播；
  别按历史「10–58 分钟」预判失败，有界轮询即可。
  **可复用的验证手法**：拿用户机器上那份被删掉的覆盖备份（`cordis.patch.yml.bak-*`）当夹具，临时 vitest 文件里
  `copyFileSync` 到 `mkdtempSync` 出来的假 profile 再跑真实审计函数——既覆盖真实 60 KB 文本形状，
  又不碰用户配置；跑完删文件（`git status` 确认只剩预期改动）。
- 2026-12-14 实录（v0.53.1 去掉 `engines.dsh` 上界；基线 v0.53.0 @ `2cc083b`，发布提交 `379abdb`，5 文件 / +111 −17）。
  **坑（`engines.dsh` 上界是单向门，代价最高）**：0.53.0 带着 `<0.3.0-0` 发布后，DSH `0.3.0-rc.1` 的宿主上
  框架闸门判 incompatible 直接跳过、插件管理器版本页同时显示「新版本需要更新 DSH」并挡掉安装
  （用户实报截图：`0.53.0 需要 engines.dsh >=0.2.3-alpha.3 <0.3.0-0，当前 DSH 为 0.3.0-rc.1`）。
  **声明只写上限的下限那一半就够**：门槛放宽只是允许安装，真差异由能力探测兜底；写窄了没有任何补救路径，
  只能改声明再发一版。已发布版本不可变，所以修法只能是 `0.53.1` 另发，不能改 0.53.0。
  **验证口径（比 semver 单测更贴近真实闸门）**：直接用官方导出跑对照——
  `cd D:/Application/Tools/DeepSeekHarness; node --input-type=module -e "import { evaluatePluginCompatibility as ev } from '@deepseek-ai/dsh-app-boot'; ..."`
  传 `(manifest, {}, '0.3.0-rc.1')`：旧声明返回 `{"engines.dsh":">=0.2.3-alpha.3 <0.3.0-0"}`（不兼容），
  新声明返回 `undefined`（兼容），`0.2.3-alpha.2` 两边都被拦——下限没被顺手放开。
  发布后再对**包内** `package.json` 跑同一函数复核一次，证明上线的那份声明才是生效的那份。
  **事实（Release 连红两轮、第三次全绿）**：`tests/dapFakeAdapter.test.ts:236` 的 `waitFor 超时`
  （5s 窗等 `phase==='paused'`，适配器是 spawn 出来的子进程）在 ubuntu runner 上连续两轮 5051/5060ms 复现，
  本地隔离跑 7/7 绿 947ms、v0.53.0 同用例 CI 绿 → 按抖动处理，第二次 `gh run rerun --failed` 后全绿。
  该用例自带 15000ms 测试预算，只有 5s 轮询窗是余量；连续红时先怀疑窗口与 runner 负载，别先改逻辑。
  **本轮闭环**：本地 typecheck 0 / vitest 371 文件（4498 通过 / 15 跳过）30.75s / `node --test` 9/9 /
  build `index.js` 1,595,553 B、`client.js` 1,132,920 B；Release run `49192083426` **第三次 attempt 全绿**
  （Test → Build → Pack → GitHub Release → Publish → Verify 全 success）；registry `0.53.1`
  `gitHead=379abdb`、latest=0.53.1、`engines.dsh=>=0.2.3-alpha.3`、SRI/shasum 与下载实包逐字节一致
  （17,928,759 B / 855 条、入口齐全、包内 `engines.dsh` 同值）；GH asset `sha256:be421ada…`（17,928,773 B，差 14 B 仍是容器层）。
- 2026-12-02 实录（v0.52.1 复制被改写成引用；基线 v0.52.0 @ `19a473a`，发布提交 `ef79359`，9 文件 / +430 −73）。
  **坑（复制拦截占用 `text/plain` 就会打断普通编辑动线，代价最高）**：为支持「编辑器选区 → 粘进输入框成引用 chip」，
  `refCopy.ts` 把剪贴板整段改写成 `@相对路径 Lx-Ly`。旧缓解只放行半行选区，但**整行选中恰好是复制一行的常见操作**
  （`Home`→`Shift+End`、点行槽、三击都算），于是「复制第 141 行粘到第 142 行」落下来是一句 `@docs/gui-acceptance.md L141`，
  还顶掉了原来的空行（用户实报，痕迹留在工作树 `git diff` 里）。定案 = 剪贴板永远写选区原文，引用只记内存旁路
  （`matchCopiedRef`：60 秒有效 + 文本须一致 + CRLF 归一），只有粘进 composer 才换成 chip；多光标/半行/空选区一律不接管。
  凡「为了让 A 场景多一步便利而改写标准剪贴板/事件默认值」的插件逻辑，都要先问「B 场景会因此变形吗」。
  **本轮闭环**：三门 typecheck 0 / vitest 371 文件（370 通过 + 1 跳过）、4489 例（4474 通过 / 15 跳过）26.49s /
  `node --test` 9/9 / build `index.js` 1,591,133 B、`client.js` 1,132,920 B；Release run `46888126035` **一次全绿 13m24s**
  （Publish 与 Verify 同轮 success）。registry `0.52.1` `gitHead=ef79359`、latest=0.52.1、SRI/shasum 与下载实包一致、
  fileCount 855；**npm 与 GH asset 逐文件完全相同**（`lib/index.js` / `lib/client.js` / `package.json` 哈希一致，
  tgz 只差 28 B 容器层：17,920,797 vs 17,920,825），包内 `client.js` 已含新逻辑标记（`text/plain` ×4、`6e4` 过期窗）。
  **老事实复现**：本地 Windows 构建 `client.js` 1,132,920 与包内 1,128,082 差约 4.8 KB（内联 CSS 的 CRLF），验收只认 digest。
  **抖动**：全量首跑挂已知锚点 `tests/dapFakeAdapter.test.ts`（`waitFor 超时`，`onAck` 用例），隔离 7/7 绿、重跑全量即绿。
- 2026-12-02 实录（v0.52.0 HTML 计划模式两处断流：要求修改不再关模式、提交路径钉死、状态文件被清扫删掉）。
  **坑（官方卡片的「要求修改」= ASK_CANCELLED，代价最高）**：`PlanReviewPanel` 只渲染「同意执行」和「要求修改」，
  后者走 `pending.dismiss()` → 整个提问 reject 成 `ASK_CANCELLED`，**不是**选「继续规划」标签（那个选项没有按钮可点）。
  插件若把 `ASK_CANCELLED` 当「用户要自己打字接管」去 `/html-plan off`，用户下一条修改意见就成了普通消息，
  模型看到状态句 inactive 直接开始执行。正解 = 只 `concludeTurn()`、模式保持开启（对齐官方 plan-mode）。
  **坑（旁车状态文件必须登记 `CACHE_SCHEMAS`）**：`sweepTreeCache()` 每次启动清扫 `user/`，未登记名字一律按未知残留删；
  `html-plan-mode.v1.json` 当初没登记 → 每次重启被删，`entered` 丢光、退回投影折叠（投影恰是会折错活跃态的那个）。
  实测 11:31 文件还在、11:40:49 重启后整份消失；同批还把落盘改成「读旧文件 → 合并 → 写」，两个宿主进程不再互相覆盖。
  **事实（判断模式是否真开着）**：系统提示里的规则段落是进入时粘住的，不代表当前活跃；判据看 `request/header`
  的 tools 是否含 `exit_html_plan_mode`（准入 = entered）**与**状态句（active），两者不能互相代替。
- 2026-12-02 实录（v0.51.1 拖拽遮罩卡死修复）。
  **坑（捕获阶段截断 drop 会卡住宿主遮罩，代价最高）**：引用接入为阻止浏览器把拖入文件当页面打开，在
  document 捕获阶段 `preventDefault()` + `stopPropagation()` 接管 `drop`；而 DSH 附件组件的全屏拖拽遮罩
  只在它自己的 `drop` 或 window 的 `dragend` 里复位（`dsh-client-ui-attachment/src/client/drop-events.ts`
  的 `reset`）→ 事件被截断后遮罩永不收起，界面看起来像卡死，只能刷新。修法 = 接管后补发一次
  `window.dispatchEvent(new DragEvent('dragend'))`（宿主只在 drop 里收文件，补 dragend 不会重复接入附件）。
  凡「在捕获阶段吃掉某类 DOM 事件」的插件逻辑，都要问一句「宿主本来靠哪个事件收尾」。
  **事实（外部文件别再按文件名猜路径）**：原来系统文件管理器拖入的文件会按 `file.name` 去工作区
  `edrv.resolveRef` 猜引用，猜不中只写编辑器状态栏提示——用户视角是「拖进来什么都没有」。已改为
  只接管资源管理器写入 `text/x-edrv-path` 的内部拖拽，外部文件一律放行给宿主当附件（与粘贴图片同语义）。
  判定函数由 `isRefDrop`（布尔）改成 `dropIntent`（`'ref' | null`），dragover 与 drop 必须共用同一判定，
  否则拖拽提示与落点结果会打架。
- 2026-11-30 实录（v0.51.0 计划页交互原型：`doc-mock proto` 工具条 + 检视器搬活节点 + `HtmlPlan.ui` + 标准页 ```ui 围栏）。
  **事实（计划页签的 sandbox 与可达性）**：页签 iframe 是 `sandbox="allow-scripts allow-forms allow-popups allow-downloads"`
  —— 无 same-origin（`localStorage` 抛错）、无 fullscreen（`requestFullscreen()` 必失败）；且该页签**只在计划未批准期间常驻**，
  计划批准后 GUI 里没有入口再打开它。真机验收用「同参数 sandbox 的 srcdoc harness」复刻：本地起静态服务器 +
  `fetch(page).then(t => iframe.srcdoc = t)`；需要脚本点坐标时再开 `allow-same-origin` 副本（检视器不碰 storage/fullscreen，差异可接受）。
  **坑（三个「看着能用其实不能」，都以「点了没反应」呈现）**：① 放大用 `cloneNode` 进弹层 → 副本没有监听器；
  改「搬活节点 + 占位符 + 关闭时搬回」。② `ui.mock().root` 写成每次重查的 getter → frame 被搬走后返回 `null`，
  页内脚本 `null.classList` 崩；改成首次取到就缓存。③ 弹层一上来 `setPointerCapture` → 吞掉内部按钮点击；
  改成指针移动 > 4px 才接管平移。
  **坑（pack lint 只认 ASCII 句号）**：`/[.?!]$/` 让所有中文主张恒被劝告「write a full sentence」；补 `。！？…` 后
  本仓计划页告警 7 条 → 1 条（剩下的 3 层位置主张按上游规则只写 `file:line`，属预期）。
  **本轮闭环（提交 `d9035bd`、tag `v0.51.0`）**：三门 typecheck 0 / vitest 370 文件（369 通过 + 1 跳过）、
  4471 用例（4456 通过 / 15 跳过）32.77s / `node --test` 9/9 / build `index.js` 1,589,582 B + `client.js` 1,132,933 B；
  CI `46400642779` 绿、Release `46400667175` **一次全绿 9m36s**（Publish 与 Verify 均 success，无需重跑）；
  registry `0.51.0` `gitHead=d9035bd`、latest=0.51.0、fileCount 855、SRI/shasum 与下载实包逐字节一致；
  npm 实包 17,913,398 B / GH asset 17,913,623 B，855 条里只有 `lib/client.js` 不同（**同长 1,128,095**、仅内容不同，
  仍是 publish 重跑 prepare 的 minify 顺序），技能运行时与示例文件两份完全相同。
- 2026-11-30 实录（v0.50.1 建会话自检 + 补记 0.50.0 漏写的修复；基线 v0.50.0 @ `667b70b`，发布提交 `1109d39`）。
  **教训（已发布版本的说明事后不要再改）**：0.50.0 的代码里早有 `workspaceIdOf` 三通道修复，发行说明却只写了
  删 MCP 栈；之后一个本地提交把这段折进 `docs/release-0.50.0.md`，等于给已发行版本补内容、与实包对不上。
  正解 = 已发布说明保持原样，补记写进下一个版本的 release 文档（0.50.1 第一节「补记：0.50.0 已生效的修复」）。
  **事实（同提交 CI 与 Release 一红一绿）**：0.50.0 的 main CI `46382684604` 在 Test 步红（1m25s），
  同提交 Release `46382689907` 的 Test 绿并 11m44s 全绿上架 → 按抖动处理，不改代码、不阻塞发布。
  **0.50.1 闭环**：main CI `46385913947` 绿（2m33s，Test 1m12s）、Release `46385927740` **一次全绿 11m14s**
  （publish 08:58:37Z 接受、Verify 09:07:12Z 通过，约 8.5 分钟）；registry `latest=0.50.1`、
  `gitHead=1109d39`、fileCount 854、shasum `e755e7f6…` / SRI `sha512-vN0zLyJC…` 与下载实包逐字节一致、
  `lib/index.js` + `lib/client.js` + `THIRD-PARTY-NOTICE.md` 齐全、客户端产物含 `会话未挂进工作区` 标记；
  **npm 实包与 GH asset 字节完全相同** `sha256:0e147376…`（17,899,102 B）。
  **事实（跨 OS 构建差异本次落在 client.js）**：本地 Windows build `index.js` 1,585,557 / `client.js` 1,132,933，
  npm 包里 `index.js` 同长、`client.js` 1,128,095（差 4.8 KB，内联 CSS 的 CRLF→LF）——核验收认各自 digest，不比长度。
  **新坑（`npx`/`npm` 经 PowerShell 包装在沙箱下假成功）**：`npx tsc …` 报
  `\\.\pipe\LOCAL\dotnet_… denied` 却仍打印 `$LASTEXITCODE=0`（变量没被设置，取到旧值）→ 判绿灯前先确认
  命令真的跑了；改用 `node node_modules/typescript/bin/tsc`、`node node_modules/vitest/vitest.mjs`
  裸跑。vitest 的 esbuild 仍要 spawn 子进程（workspace-write 下 EPERM），本次策略切 danger-full-access 后直跑即可。
  **新坑（git 与 PowerShell 管道）**：`git log -- <path> | Select-String` 报
  `程序'git.exe'运行失败： Access to the path '\\.\pipe\LOCAL\…' is denied` —— 只读的 git 查询也不能接管道，
  要么裸跑，要么 `git … --output=<工作区内路径>`。
  **抖动锚点新增**：`tests/unloadCleanliness.test.ts`「LSP provider 卸载（G4）」在并发全量下偶挂一次，
  隔离重跑 11/11 绿、重跑全量 369 文件全绿（4456 例 / 4441 passed / 15 skipped）→ 与既有抖动同判据，不改测试。
- 2026-11-30 实录（v0.47.0→v0.50.0：DSH 0.2.3-alpha.3 适配 + 硬门槛 + 两轮删代码）。
  **事实（框架级版本限制不用写代码）**：`engines.dsh` 一处声明即生效——启动由 `dsh-app-boot` 的
  `plugin-compatibility.ts` 判定（有它就忽略 peer，不满足直接跳过），管理器版本页读同一份
  `requirements` 显示「新版本需要更新 DSH」并挡安装。写窄了会**阻断安装**，只放宽不收窄。
  **代价（抬门槛=单向门）**：下限抬到 `0.2.3-alpha.3` 后旧宿主装不上，插件的"按版本分支/兼容报告/
  技能代际"全部变死代码，本轮一并删除（`compat.ts` 报告、`familyLabel`、旧 MCP 栈 7 个模块 + 13 条
  `mcp.*` RPC、tsdown 旧宿主样式自注入 + 审计断言），产物 host −111 KB / client −269 KB。
  **坑（删完要按"是否仍被调用"核）**：`@ts-nocheck` 文件（`McpSettings.ts`、`SvnPanel.ts`）里的死引用
  tsc 不报，只能靠 build + 真机加载发现；本轮脚本删块时还漏了孤立 `}`，靠 vitest 转译报错才暴露。
  **坑（用管道截断 pnpm 输出会杀掉 prepare）**：`pnpm typecheck` 会先跑 `prepare`（prebuild 删 `lib/` 再
  build），`| Select-Object -First N` 提前关管道会**中断构建**，`lib/` 只剩两个 chunk → 插件下次重启直接缺产物。
  改 package.json 后只用 `npx tsc`/`npx vitest`，或让 build 跑完整条管道（`Select-Object -Last`）。
  **事实（无 UI 核对会话内容）**：`~/.dsh/sessions/<ws>/session-*/session.v4.jsonl.zstd` 是**多帧 zstd**，
  Node 的 `zstdDecompressSync` 只解第一帧（251 字节）；按 magic `28 B5 2F FD` 切帧逐段解，能拿到
  系统指令段列表与工具描述，足以验证 Claude 预设（`tool:read` 等影子段消失、`tool:pwsh` 仍在、
  工具描述是 Claude 版）。
- 2026-11-30 实录（v0.46.0：设置页六页签重构 + 新对话默认模式 + 内置 Claude Code 预设；v0.46.1 补发第三方许可声明。
  基线 v0.45.0 @ `7c9c65e`，发布提交 `d3e6d3f`（0.46.0，21 文件）/ `f0e441c`（0.46.1，2 文件）。
  三门：typecheck 0 / vitest **378 文件（376 通过 + 2 跳过）、4647 通过 / 22 跳过、51.5s** / `node --test` 9/9 /
  build `index.js` 1,704,182 B、`client.js` 1,397,052 B、`claude-preset.js` 56.5 kB、`claude-preset-compaction.js` 11.0 kB。
  Release `46368481243`（0.46.0）一次全绿约 10 分钟（Publish 接受 14:46、registry 可读 14:54）；`46371239975`（0.46.1）同样一次全绿。
  四向闭环：0.46.0 `gitHead=d3e6d3f`、latest=0.46.0、SRI/shasum 与实包一致、fileCount 857，
  GH asset `sha256:a2df067c…`（18,136,763 B）对 npm 18,136,727 B（差 36 B 仍是 publish 重跑 prepare）；
  0.46.1 `gitHead=f0e441c`、latest=0.46.1、fileCount 858，**npm 与 GH asset 字节完全相同** `sha256:997346b4…`（18,139,154 B）。
  **新坑（PowerShell 的 JSON 校验放水，代价最高）**：改 profile `package.json` 删掉数组末项时留下行尾逗号，
  `ConvertFrom-Json` 照收不误而 Node `JSON.parse` 直接报错 → 桌面 profile 整个失效；暴露它的是
  `tests/openBridge.test.ts`（扫 `$DSH_HOME/profiles/*` 找唯一候选，坏 manifest 让候选数从 2 变 1 反而红）。
  规矩：改任何 profile / JSON 配置后用 `node -e "JSON.parse(fs.readFileSync(…))"` 复核，别信 PowerShell 解析器。
  **新坑（页面骨架改了，测试契约必须同批改）**：设置页重构后 `tests/mcpSettings.test.ts` 11 例全红——页签断言写的是旧六类；
  新页签按钮的 children 是 `[图标元素, <span>文案</span>]`，按文案定位要先 flatten。
  `mcpSettings`/`mcpIsolation` 的原语 mock 还必须补齐 `icons.ts` 在**模块加载期**探测的 8 个图标名与
  `FileTypeIcon`/`classifyFileType`，缺一个整文件导入即抛 “No 'IconXxx' export is defined on the mock”；
  `vi.mock` 工厂被提升，桩只能内联、不能引用外部常量。
  **新坑（`files` 漏发第三方许可声明）**：0.46.0 把第三方预收购进包内，却没把 `THIRD-PARTY-NOTICE.md` 加进 `files`——
  npm 只自动带 `LICENSE`/`README`，MIT 要求的声明没随包发；判据是 `npm pack --dry-run` 的 Tarball Contents，
  不是源码里有没有这个文件 → 0.46.1 补发。
  **流程事实（并发会话撞车时用干净树验证）**：发版期间另一个会话在同一工作区改 MCP
  （`src/client/index.ts`、`src/index.ts`、`src/rpc.ts`、`src/skills.ts`…），本地 typecheck 因对方未提交代码变红。
  用 `git worktree add --detach tmp/release-0.46.1 <sha>` + `cmd /c mklink /J <wt>\node_modules <主树>\node_modules`
  在干净树跑三门（typecheck 0、build 绿）；全量 vitest 在 worktree 连跑三次分别 6/8、0、1 例抖动
  （`search.test.ts` 9.6s、`recordsFeed` 计时），隔离重跑 37/37 绿——判据仍是「不在本批 diff + 隔离绿」。
  worktree 清理顺序：`cmd /c rmdir <wt>\node_modules` → `cmd /c rmdir /s /q <wt>` → `git worktree prune`。
> **发布时先读「发布流程」与「失败恢复」**；下方实录是历史证据，不授权当前重跑发布、改 tag 或部署。冲突旧口径以更新后的规则为准。
- 2026-11-30 实录（v0.45.0：计划页统一外壳与决策表格 + 计划模式状态旁车 + UI 材料页本地服务与素材收集；
  基线 v0.44.0 @ `4f1a39f`，发布提交 `03fdfd6`，40 文件 / +4,642 −452）。三门：typecheck 0 / vitest
  **378 文件（376 通过 + 2 跳过）、4630 通过 / 22 跳过、44.7s** / `node --test` 9/9 / build
  `index.js` 1,699,542 B + `client.js` 1,388,538 B；ui-kit 自检 `--selftest` 6/6、`--selftest-http`
  19 checks、`asset-*/standalone` `node --test` 26/26。main CI `46333763351` 绿；Release `46333767759`
  **一次全绿 11m43s**（Test 1m12s、Publish 接受 01:18:20Z、Verify 8m37s 通过）；registry 约 8–9 分钟后可读。
  四向闭环：`0.45.0` `gitHead=03fdfd6`、latest=0.45.0、SRI `sha512-VNV7nTRZ…` 与实包 sha512 一致、
  shasum `09fd6fbb…`、`dist.fileCount=846`；npm 与 GitHub asset 各 846 条文件清单逐一相同，唯一差异
  `lib/client.js`（1,378,928 / 1,378,914，+14 B，仍是 publish 重跑 prepare 的 minify 顺序）；asset
  `sha256:a86c6d0c…`（18,041,115 B）与 API digest 一致；包内 `templates/plan-shell.html`、
  `templates/plan.html`、`src/htmlPlanState.ts`、`src/planPageShell.ts`、`src/htmlPlanPageTool.ts` 齐全。
  **新坑（ui-kit 母版不能出现 http(s) 字面量）**：给读图设置加 `placeholder="https://api.example.com/v1"`，
  被宿主 `tests/uiIntakePage.test.ts` 的「母版自包含、无外链」断言拦下（`toMatch(/https?:\/\//i)`）→
  占位符改成不带协议的 `api.example.com/v1` 即绿。这类模板字面量断言只有全量跑得到，改技能文件时别只跑定向。
  **事实（模式状态旁车缺失时的表现）**：重启后若 `cache/user/html-plan-mode.v1.json` 不存在，
  `exit_html_plan_mode` 回「HTML 计划模式未激活」；系统提示里的规则段落是进入模式时粘住的、**不代表当前活跃**，
  别据此判断模式开着——重打一次 `/html-plan` 即可。
  **新坑（本轮计时抖动换了两处）**：全量并发下 `tests/search.test.ts`（8.8s）与 `tests/loader.test.ts`
  （5.0s 超时）各挂 1 例，隔离重跑 46/46 全绿、均不在本批 diff；已知抖动锚点再加两条，别改测试。
- 2026-11-27 实录（v0.44.0：UI 材料页 `ui_builder_intake` + 对话链接打开被界面状态恢复顶掉的修复；
  基线 v0.43.0 @ `3f5ca84`，发布提交 `c72a4f7`，32 文件 / 7,027+）。三门：typecheck 0 / vitest
  **375 文件（373 通过 + 2 跳过）、4616 用例（4594 通过 / 22 跳过）31.23s** / `node --test` 9/9 /
  build `index.js` 1,674,841 B + `client.js` 1,387,909 B。main CI `45928557239` 绿；Release
  `45928566907` 前 14 步全绿、**Verify 30/30 挂（15 分钟窗口内 registry 一直 404）**：publish 接受
  02:31:57Z、registry 可读 03:29:58Z（**约 58 分钟**）→ 按「接受后待公开」处理，未重跑、未重打 tag。
  四向闭环：`0.44.0` `gitHead=c72a4f7`、latest=0.44.0、shasum `08397dfb…`、SRI 与实包 sha512 一致、
  **npm 实包与 GitHub asset sha256 同为 `d9505711…`（17,958,448 B / 832 条）**，`lib/index.js` +
  `lib/client.js` + `src/client/state/recentOpen.ts` + `skills/…/runtime/intake/server.mjs` 齐全。
  **新坑（等发布时别用会「假等待」的工具）**：`gh run watch` 在非 TTY 下不刷新输出，`job_output`
  的 wait 在无输出时立即返回（看着像等了十分钟，实际一秒没等）→ 进度改用
  `gh api …/runs/<id>/jobs --jq '.jobs[0].steps[]'` + `Start-Sleep` 有界轮询；运行中取 job 日志
  会得 `BlobNotFound`，只能等运行结束后 `gh run view --log`。**Verify 15 分钟窗口对慢公开不够**，
  失败不等于未上架，按 60 分钟预算独立核验。
- 2026-11-26 实录（v0.40.0：`/test-check` 测试验收模式 + 侧栏「测试验收」面板；基线 v0.39.0 @ `aee6722`，
  发布提交 `64de5b4`，45 文件 / 29 新增）。本地三门：typecheck 0 / vitest **366 文件通过 + 2 跳过、
  4539 通过 / 22 跳过（34.83s）** / `node --test` 9/9 / build `index.js` 1,604,385 B + `client.js` 1,366,657 B。
  main CI `45742513500` **首跑挂已知抖动 `tests/dapFakeAdapter.test.ts:26`**（本地绿、不在本次 diff）→
  `gh run rerun --failed` 一次绿 1m47s；Release `45742972841` **一次全绿**（含 Publish + Verify）。
  四向闭环：registry `0.40.0` `gitHead=64de5b4`、latest=0.40.0、`dist.integrity` 与实包 sha512 一致、
  shasum `c5ae23c9…`、包内 17,755,567 B 且 `lib/index.js`/`lib/client.js`/`skills/dsh-vscodemode-test-check/SKILL.md`
  齐全、新标记 `test_check_report`/`edrv.testCheck.policy.save`/`测试验收`/`edrv.testCheck.sheets` 都在；
  GitHub asset 17,755,589 B、`sha256:5c55621d…` 与 API digest 一致（差 22 B 仍是 publish 重跑 prepare 的压缩顺序）。
  **本次新坑（抽取型用例依赖漂移，第二次踩）**：`EditorView` 的 `renderGroup` 从 `planTabExtras` 改读组件级
  `tabExtras`（计划 + 验收单两行）后，`tests/editorPane.test.ts` 的 `new Function(...scope)` 抽取执行报
  `tabExtras is not defined`；而**全量 4538 例只有这 1 例红**，定位起点是「失败用例是否抽取生产代码」。
  修法 = 在抽取 scope 补 `tabExtras`/`sheetActive`（按既有 `useOffice` 同法只注入语义最小桩），不改生产代码。
  **事实更正**：本仓 `plans/` 已在 `.gitignore`（计划页与发布 worktree 都不进库），此前「`git add -A` 会带上
  plans/」的说法不再成立；本次仅 `.dsh-ops/`、`.dsh/cache/`、`.sansheng/`、`*-trace.json.gz`、
  `tests/.open-migration-*`、`docs/acceptance-*.html` 属未跟踪残留，按精确清单排除即可。
- 2026-11-25 实录（v0.39.0：AI 追踪窗口差异模型 + 并行 WIP 的 HTML 计划模式，经用户确认一并发布；
  基线 v0.38.0 @ `a0ea8ec`，发布提交 `b71c817`）。
  **发布前做了隔离树校验**：`git diff --cached --binary --output=tmp/release.patch` → `git worktree add --detach tmp/release-tree HEAD`
  → `git apply` 补丁 → 给 worktree 建 `node_modules` junction → 三门全绿（typecheck 0 / vitest **352 文件通过 + 2 跳过，
  4386 通过 / 23 跳过** / `node --test` 9/9 / build）。**新坑（工作树与干净树产物差 9 KB 属正常）**：主工作树 build
  `index.js` 1,501,804 B + `client.js` 1,306,207 B（内联 CSS 带 CRLF）；干净 worktree 是 `index.js` 1,501,906 B +
  `client.js` 1,296,895 B（LF）。差异全来自内联 CSS 的行尾，不是漏模块：用字符串字面量集合 diff 确认后收工，
  验收以 CI 产物为准。线上：Release `45596191708` **首跑全绿 13m10s**（含 Publish + Verify），main CI `45596186003` 绿。
  四向闭环：registry `0.39.0` `gitHead=b71c817`、latest=0.39.0、shasum `54d803af…` / SRI `sha512-WtXdM6/w…`
  均与 npm 实包一致（17,566,277 B、783 条）；GitHub asset `sha256:25f16856…`（17,565,733 B）与 API digest 一致；
  两包 783 条、`lib/index.js`/`package.json`/新增 `src/**` 逐字节相同，只有 `client.js` 差 14 B（历史 minify 顺序）；
  新标记 `tracking_schema` / `差异窗口折入` / `校准一次` / `实时跟随` / `HTML 计划模式` 齐全。
  **运维事实（0.39 双宿主）**：桌面 profile 仍是 0.38 时会向共享库写 `opened_at=0` 的旧格式行、并把
  `pending_schema` 写回 6；新端按「已关窗」隐藏这些行，并用独立 `tracking_schema` 快路径避免重复迁移，
  但两端都升级前不要拿旧端面板当验收依据。
- 2026-11-25 实录（v0.38.0：合并式差异 + 卡顿治理，含并行 WIP 的 SVN 提交对话框与采集证据强度）。
  本地三门：typecheck 0 / vitest **350 文件通过 + 2 跳过、4373 通过 / 22 跳过（40.47s）** /
  `node --test` 9/9 / build `index.js` 1,388,527 B + `client.js` 1,296,424 B。
  Release `45545522173` **首跑挂 `tests/dapFakeAdapter.test.ts:26`（已知抖动，Test 在 Publish 之前，publish 未尝试）
  → `gh run rerun --failed` 一次全绿 9m53s**（含 Publish + Verify）；同 commit main CI `45544701570` 绿（2m24s）。
  四向闭环：registry `0.38.0` `gitHead=207c34c`、latest=0.38.0、SRI `sha512-b3mc474d…` 与 shasum
  `5731d019…` 均与实包一致、包内 778 条且 `lib/index.js`+`lib/client.js` 齐全、新标记
  `edrv.review.undoAll` / `[slow]` / `pending_history` / `installNoteTool` 都在；GitHub asset
  `sha256:0a1e4e57…`（17,457,553 B）与 API digest 一致。
  **新坑（代价最高：提交了 import 却没提交被 import 的新文件）**：`src/index.ts`/`store.ts`/`capture.ts`
  早已 import `pending/{noteTool,notes,receipt,verdict}.js` 与 `textEncoding.probe.js`，但这几个文件
  从未纳入 git——本地 typecheck/test/build 全绿只因为磁盘上有。CI 在 `Install deps` 的 `prepare`
  直接 `UNRESOLVED_IMPORT`，23 秒红掉，且 publish 未尝试。规矩：`git add -- <精确清单>` 必须覆盖
  **新增模块**而不只是修改文件；发布前把 `git status` 的 `??` 逐个过一遍，`src/` 与 `tests/` 下任何
  未跟踪的 `.ts` 都可能是被 import 的必需文件（用「该路径是否出现在某个 import 说明符」判定）。
  **事实（重打 tag 的可行前提与判据）**：首 tag 打在漏文件提交上、publish 从未执行、registry 无该版本、
  Release 无资产 → 取得用户明确批准后删远端 tag 并重打到修复提交（`207c34c`）即完成同版本发布；
  判据只有两条：publish 未尝试 + 版本未被占用/暂存。已公开或已接受时必须另发新版本。
- 2026-11-24 实录（v0.37.0：计划页「答复先送达再批准」——先 steer 正文再结算审批 + 幽灵待审记录闸门
  （无版本库状态时首次见路径必须有 mtime 证据）+ `edrv.pending.purge` / `edrv.archive.purge` 两个清理入口
  + 归档库每日清理；基线 v0.36.0 @ `0451975`，发布提交 `6ea0497`）。三门：typecheck 0 /
  vitest **345 文件通过 + 2 跳过、4312 通过 / 22 跳过（33.68s）** / `node --test` 9/9（12.3s）/
  build `index.js` 1,344,145 B + `client.js` 1,293,026 B。本轮无抖动。
  Release `45360040877` **一次全绿 12m0s**（含 Publish + Verify），main CI `45360028401` 绿（1m54s）。
  四向闭环：registry `0.37.0` `gitHead=6ea0497`、latest=0.37.0、shasum `00c22c61…` 与 sha512 SRI 均与实包一致、
  包内 772 条且新标记 `edrv.pending.purge`/`edrv.archive.purge`/`before-purge.bak` 齐全，
  GitHub asset digest `sha256:ee90d44d…`（17,390,777 B）与 API 一致。
  **两端 `lib/index.js` 与 `package.json` 逐字节相同**，只有 `lib/client.js` 差 14 B（npm 1,283,760 / gh 1,283,774，
  `prepare` 重构建的 minify 顺序，同历史）；**本地 Windows 构建的 client.js 是 1,293,026 B——跨 OS 构建差约 9 KB
  属正常，别拿本地产物大小当验收依据**，验收只认各自声明的 digest 与包内逐文件哈希。
  **新坑（vitest 汇总被打断/淹没）**：`npm run test` 的 stdout 末尾是整段缓冲 stderr，
  `job_output` 尾部常常看不到 `Test Files` 行，容易误判「还没跑完」。取数用溢出文件 grep
  `Test Files|Tests\s+[0-9]|Duration`；`node --test` 段用 `2>&1 | Select-Object -Last 12` 抓 `ℹ pass`。
  **事实（审批策略中途变 never + danger-full-access）**：此后 `npm run typecheck/test/build` 直接可跑，
  **先直接跑、失败再谈升权**；不要再默认带 `sandbox_permissions`（never 下这类请求会被自动拒）。
- 2026-11-24 实录（v0.36.0：审查捕获补上「非工具写盘」——`fs.watch` 采集 + 版本库补扫四触发点 +
  来源/归属字段 + 修改前内容四级降级 + 撤销白名单；MCP 托管后端会话计时。基线 v0.35.0 @ `9e35556`，
  发布提交 `0451975`）。三门：typecheck 0 / vitest **343 文件通过 + 2 跳过、4292 通过 / 22 跳过**、
  `node --test` 9/9 / build `index.js` 1,327,822 B + `client.js` 1,292,410 B。
  Release `45339595730` **一次全绿 10m32s**（含 Publish + Verify），main CI `45339581955` 绿。
  四向闭环：registry `0.36.0` `gitHead=0451975`、latest=0.36.0、shasum/sha256 与实包一致、入口齐全，
  GitHub asset digest `sha256:cd99e562…` 与 API 一致。**本轮两端产物内容完全相同**：771 条文件清单逐条同尺寸，
  `lib/index.js`(`a1cef7a1…`)、`lib/client.js`(`50486108…`)、`package.json`(`cd5f6d84…`) 哈希逐一相同，
  tgz 总长差 1 B 只在 gzip 容器层——比历史上「client.js 差几字节」更干净，**核对口径仍按各自 digest 独立验**。
  **坑（同一批里三次不同抖动，别改测试）**：连跑全量三次，各挂一个且互不相同——`uiState` 的
  `EPERM rename`（`%TEMP%` 竞争）、`dapFakeAdapter` 的 `waitFor 超时`、`treeIndex:195` 的
  `expected null not to be null`；三者隔离各 2 次全绿、均不在本次 diff，第四轮全量全绿。判据不变：
  「失败文件不在本批 diff + 隔离重跑绿 + 前次绿」三中即判抖动。**新增测试会抬高并行负载**，
  这类时间敏感用例更容易抖，发布前预留「多跑一轮」的时间预算，别在第三次红时改代码。
  **流程事实（他人 WIP 的处理）**：工作区里有并行会话留下的 6 个 MCP 改动（`src/mcpManaged|mcpManagerBridge|mcpRuntime`
  + 3 个测试），本次经用户明确批准并入同一发布提交；**默认仍是不碰**，按精确清单 `git add -- <paths>`，
  绝不用 `git add -A`（会带上 `.dsh-ops/`、`*.trace.json.gz`、`plans/` 等未跟踪产物）。
- 2026-11-24 实录（v0.35.0：HTML 计划页支持附件——`/html-plan` 声明 `attachments`、落盘 `plans/<slug>/assets/`、
  `<doc-attach>`/`<doc-file>`、打包内联与 `--keep-assets`；基线 v0.34.0 @ `b729ee8`，发布提交 `ce0cbf2`）。
  三门：typecheck 0 / vitest 340 文件通过 + 2 跳过、4246 通过 / 22 跳过 / 23.52s、
  `node --test` 9/9（10.5s）/ build `index.js` 1,283,041 B + `client.js` 1,289,459 B（同批两次构建差 14 B，minify 顺序）。
  Release `45309545910` **一次全绿 11m44s**（含 Verify，publish 02:06:32 后 Verify 同轮取到）；main CI `45309525803` 绿。
  **本轮两端包字节完全相同**：npm 与 Release asset 同为 17,299,511 B、sha256 `4dc30f10…`，
  说明历史上「两端不同」来自 `npm publish` 重跑 prepare 的 minify 顺序，不是必然。
  四向闭环：registry `0.35.0` `gitHead=ce0cbf2`、latest=0.35.0、SRI/shasum 与实包一致、包内
  `lib/index.js`+`lib/client.js`+`locale/zh.json`+技能运行时齐全，新标记 `attachments: true` /
  `define('doc-attach')` / `--keep-assets` / `allow-downloads` 都在。
  **新坑（本地 `npm run` 全部 `'tsc' is not recognized`）**：`node_modules/.bin` 缺失 + `.pnpm/@deepseek-ai+cordis@4.0.1_…`
  目录为空（与 v0.34.0 记的空目录坑同源）→ `pnpm install --frozen-lockfile` **14.1s 即修好**，
  顺带跑 `prepare` 重建 `lib`（所以修完先重跑三门，别拿修复前的构建当发布产物）。修复后 `npm run …` 正常。
  本次未跑 GUI 端到端（composer 拖附件 → `/html-plan`），披露缺口后按用户要求发布；本地开发形态重载插件可验。
- 2026-11-24 实录（v0.34.0：SVN 行图标判型 + 对话输入框崩溃兜底；基线 v0.33.1 @ `728a19d`，发布提交 `b729ee8`）。
  三门：typecheck 0 / vitest 340 文件（337 通过 + 1 失败 + 2 跳过）、4239 用例（4216 通过 + 22 跳过）33.30s，
  唯一失败是已知抖动 `tests/dapFakeAdapter.test.ts` 握手用例（throw 点 `:26`、调用点 `:236`，隔离重跑 7/7 绿、不在本次 diff）/
  `node --test` 9/9 / build `index.js` 1,267,739 B + `client.js` 1,288,762 B。CI `45303956449` 绿、Release `45303972925` **一次全绿**
  （含 Verify，5 分钟级）。四向闭环：registry `0.34.0` `gitHead=b729ee8`、latest=0.34.0、SRI/shasum 与实包一致
  （764+3 条、入口齐全、新代码标记 `edrv-composer-crash`/`svn.pathKinds` 都在），GitHub asset digest `sha256:371a848d…`。
  **这次两端包完全同形**（npm 与 asset 都是 17,272,368 B，`index.js` 1,267,739 / `client.js` 1,297,496 逐文件同长）——
  说明历史上「两端字节不同」来自 minify 顺序抖动，不是必然；验收仍按各自声明的 digest 独立核，不拿长度当证据。
  **新坑（pnpm store 里某目录被清空 → 插件 fiber 永不激活，代价最高）**：症状是整个 `/edrv/*` 404/405、
  插件自己的日志停在某一刻不再增长，而 `plugin_manager list_plugins` 里该条目 `enabled: true` 但 **`fiberPhase: null`**
  （其余 240 条全是 `active`）。根因是 workspace `node_modules/.pnpm/@deepseek-ai+cosmokit@1.8.5/.../cosmokit` 变成空目录
  （0 文件、无 package.json），`import schemastery` 直接 `Cannot find package …/cosmokit/index.js`。
  诊断链：`fiberPhase` → 在 profile 目录 `node --input-type=module -e "import('dsh-vscode-mode')"` 看真实报错 →
  补包（本次把 profile 里那份 cosmokit 1.9.0 复制进空槽，正解是稍后 `pnpm install` 按锁文件补回 1.8.5）→
  `plugin_manager set_plugin` 关→开（`include:dsh-vscode-mode`）即恢复，**不用重启 dsh web**。
  下次遇到「插件没生效」，先看 `fiberPhase` 再谈重启；重启治不了缺依赖。
- 2026-11-23 实录（v0.33.1 紧急修复：旧宿主（桌面端 0.2.2-rc.5）上 `/edrv/rpc` 全量 503 + 插件样式全丢；
  基线 v0.33.0 @ `299e992`，发布提交 `728a19d`）。本地门禁：typecheck 0 / vitest 338 文件（336 通过 + 2 跳过）
  **4199 通过 / 23 跳过**，其中 2 例失败均为已知计时抖动（`archiveDb.test.ts:211` 15s 超时、
  `treeIndex.test.ts:328` 自愈轮询；隔离重跑 33/33 全绿，且不在本次 diff）/ `node --test` 9/9 /
  build `index.js` 1,265,687 B + `client.js` 1,273,159 B。CI `45150222279` 绿（2m5s）；
  Release `45150244890` **首跑 Test 挂在 `dapFakeAdapter.test.ts:26` waitFor 超时（publish 未尝试）**→
  `gh run rerun --failed` 一次全绿。闭环：registry `0.33.1`、`gitHead=728a19d`、latest=0.33.1、
  SRI `sha512-zJqj1h…` 与实包一致、入口 `lib/index.js`+`lib/client.js` 齐全。**两端产物仍不同字节**
  （npm 17,256,093 B / sha256 `617e61f9…`；GitHub asset 17,256,407 B / sha256 `591caa74…`）：
  逐文件比 764 条里只有 `lib/client.js`(+14 B) 与 `lib/client.excel.js`(+1 B) 不同、`index.js` 完全相同——
  `npm publish` 的 `prepare` 会重新构建一次，压缩产物顺序不定，属既有已知差异，功能等价（两包都带
  `meta.stylesheets` 与 fallback 块）。
  **坑（桌面 profile 装包走不通 registry 时）**：profile 内 `pnpm add dsh-vscode-mode@X --save-exact`
  可能 `GET …tgz error (23) / TimeoutError`（本次实测）；本地已有 npm 实包时改为「解包整目录铺进
  `profiles/<p>/node_modules/dsh-vscode-mode` + 手工把 profile `package.json` 里依赖钉到同版本」，
  一样能让重启后加载新产物（记得先核 `(Get-Content …\package.json).version`）。
  **坑（worktree 里的 node_modules 是 junction）**：`git worktree remove` 会报 `Directory not empty`，
  `Remove-Item -Recurse` 会顺着 junction 删到真 node_modules；正确顺序 = `cmd /c rmdir <wt>\node_modules`
  → `cmd /c rmdir /s /q <wt>` → `git worktree prune`。
  两个坑都是 0.2.3 适配引入、且**只在 <0.2.3 宿主上现形**：
  **坑①（往宿主服务塞回调时丢 this，代价最高）**：把 `ctx.get('connection').requestRejection` 取出到局部变量
  再裸调（`const reject = conn?.requestRejection; reject(req)`）→ 类方法内部 `this.admit()` 为 undefined →
  每次调用抛 TypeError → 闸门兜底成 503，桌面端 `/edrv/rpc` 全灭、客户端重试风暴（14 分钟 1.4 万条）。
  0.2.3 已移除该围栏，所以 Web 端完全看不出。规矩：**跨宿主兼容层里从服务对象上取方法，一律
  `method.call(service, …)` 或整体保留对象**，并写一条「服务方法必须带接收者」的回归测试（本次
  `tests/httpGuard.test.ts`）。同类风险点：任何 `ctx.get(x)?.fn` 再调用的写法。
  **坑②（`meta.stylesheets` 是 0.2.3-only 通道）**：0.2.3 起插件 CSS 由宿主按 `meta.stylesheets` 安装，
  于是把运行期 `<style>` 注入整段删掉；但 0.2.2 的客户端模块系统是 `claimStyles()`——只认模块在物化期
  自己插的 `<style data-plugin-css>`。旧宿主上结果：鲸鱼 SVG 按原始尺寸铺满整屏（悬浮按钮）、设置弹窗
  退化成无样式文本、巨幅浮层还吞掉所有点击。修法 = 双通道：`meta.stylesheets` 保留给 0.2.3+，每个产物
  在 factory 体前置一段守卫式自注入（按样式文本指纹探测宿主是否已装，装了跳过）；审计脚本要真跑两态
  （缺失→注入 / 已装→不重复），不能只断言「产物里没有自注入」。
  **新事实（诊断入口）**：桌面端 `dsh-app://app/*` 的非静态请求由 Electron 主进程转发，`hostUrl`/`hostCookie`
  缺失时**由外壳直接回 503 空体**；插件闸门回的是 503 + JSON `{"ok":false,"error":"Host authentication service
  unavailable"}`。区分法：只看 `/edrv` 失败而 `/api` 正常，就别怀疑外壳（外壳挂了整站都挂）。
  **事实（本地核验链路，可复用）**：Electron 安装包的 DSH 版本在
  `resources/runtime/primary-runtime/runtime.json` 的 `desktopVersion`；
  用 `resources/app.asar` 做二分证据——按字节流搜 `requestRejection` / `stylesheets` /
  `authentication unavailable`，能直接判定该宿主有没有围栏、有没有 `meta.stylesheets` 消费方。
  **沙箱坑**：`npm run …`（npm.ps1 内部用管道抓子进程输出）与 `git log | Out-String`、`node … 2>&1`
  在 workspace-write 下都报 `\\.\pipe\LOCAL\dotnet_…` denied → 直接 `node node_modules/<pkg>/…` 裸跑、
  不接管道/重定向即可；vitest 仍需一次性升 danger-full-access（esbuild spawn EPERM）。
- 2026-11-23 实录（v0.33.0 发布：DSH 0.2.3 适配 + 官方 `mcpManager` 托管 + 审阅行注解 + 非 UTF-8 文本兼容；
  基线 v0.31.0 @ `8519ca5`）：本地三门 typecheck 0 / **335 文件通过 + 2 跳过（4194 passed / 22 skipped，31.61s）** /
  `node --test` fail 0 / build `index.js` 1,265,238 B + `client.js` 1,055,081 B（另有 rules/debug/excel/excelcodec）。
  提交 `c7d719e`（69 文件：48 改 / 21 新增）→ tag `v0.33.0` → Release run `45132096583` **15m35s 全绿**
  （含 `Verify published tarball`，一次过；同 commit 的 CI run `45132060696` 也绿）。四向闭环：
  registry `0.33.0` 200、`gitHead=c7d719e`、`latest=0.33.0`、SRI/shasum 与实包字节一致（764 条、`lib/index.js`
  与 `lib/client.js` 齐全）、GitHub asset `sha256:843ba38b…`（17,190,024 B）与 API digest 一致。
  **新事实（两端不再字节相同，原因已定位）**：npm 实包（17,190,031 B）与 Release asset 差 7 B，
  逐文件比对 764 条里只有 `lib/client.js` 不同——差异是 `meta.stylesheets` 的**键序**（同一批样式、长度一致），
  来自两次 `npm pack` 间样式表派发按目录遍历顺序生成；功能无差异。要对齐得让样式表派发按固定顺序（下一批可做）。
  **新坑（接口契约变了必须跑全量，定向全绿不算）**：本批改了 `installOpenPathRouter` 的入参（改为传探测到的
  `target`）和 MCP 表单默认值，定向测试全绿，全量挂 2 例：`tests/fileOpeners.test.ts` 还在用旧签名、
  `tests/mcpSettings.test.ts` 的「保存载荷精确相等」被新字段 `toolLoading: 'eager'` 打响。
  处置：测试改用新契约并补 `resolveOpenPathOwner` 用例；表单默认值**不落盘**（`EMPTY` 不带该字段，
  只有用户明确选过才写），既保住「保存无损」这条断言，也不往用户配置里加键。
  **新坑（沙箱与 git 的组合限制）**：workspace-write 下 `git add/commit/fetch` 报 `.git/index.lock` /
  `FETCH_HEAD: Permission denied`（只读的 status/diff/log 正常）；且 **git 的 stdout 不能接 PowerShell 管道或重定向**
  （`程序'git.exe'运行失败： Access to the path '\\.\pipe\LOCAL\…' is denied`）。
  可行写法：命令直接打控制台；需要落文件用 `git diff --output=<工作区内路径>`；沙箱临时目录（`$env:TEMP`）也常被拒，
  把中间产物放工作区内（`tmp/` 已被忽略）。写操作升 danger-full-access 后才正常。
  **记录**：0.32.0 只写了草案（`docs/release-0.32.0.md`）未单独发版，内容随 0.33.0 一起上线；
  发布说明 `docs/release-0.33.0.md` 已按七组主题重写，含需重启后的 8 条验收。
- 2026-10-19 实录（v0.17.0 发布：DSH 0.2.1 吸收——locale 元数据 meta 化、engines.dsh、workingDirectory 投影跟随 cd、
  会话级 recordsFeed 轮询收敛、ctx.locale 接入、plugins.detail.section；基线 v0.16.0 @ `8b79f8f`）：
  三门本地全绿（typecheck 0 / **3029 passed + 15 skipped · 225 文件通过 + 2 跳过** / `node --test` 9 passed /
  tsdown 双面 client 1718766 B、host 847975 B），本轮**无 dapFakeAdapter / archiveDb 抖动**。
  **新坑（locale 元数据两处都要改，只改一处等于没改）**：`dsh-app-boot` 的 `dictionariesOf` 只读
  `<specifier>/locale/<lang>.json` 里的 **`meta.title` / `meta.description`**（顶层 `title/description` 一律读不到），
  **且**该资源必须能从包 `exports` 解析——`ERR_PACKAGE_PATH_NOT_EXPORTED` 被 `missingResource` 当「不存在」静默吞掉，
  于是插件管理器常年显示 `package.json.name` 而**没有任何报错**。修法两件套：locale 文件包进 `{"meta":{...}}`
  **且** `exports` 补 `"./locale/*.json": "./locale/*.json"`；`files` 要含 `locale`。`icon` 走 manifest 相对路径，不受 exports 影响。
  **新坑（engines.dsh 一旦声明就独占兼容判定）**：官方 `unmetRequirements` 里 `engines.dsh` 存在时
  **peerDependencies 被完全忽略**，且不满足会 `throw` 直接**阻断安装**（不是告警）。所以绝不能写窄区间；
  官方以 `semver.satisfies(rt, range, { includePrerelease: true })` 求值，`>=0.1.0-rc.1 <0.3.0-0` 可一次放行
  0.1.x / 0.2.x 全线并拒绝 0.3 起。声明前全树扫描确认**官方包自己都不声明 engines.dsh**（本机 0 个），
  本插件会成为唯一声明者——这是有意的显式化，不是抄官方。
  **新坑（workingDirectory 只能可选探测，且客户端拿不到）**：0.2.1 起 `header.cwd` 是**原始**目录，`cd` 后当前目录在
  `sessionProjections` 的 `workingDirectory` 投影里；服务名 `workingDirectory`，`get(session)` 无 IO。
  必须 `ctx.get(...)` 探测 + try/catch + 回落 `header.cwd`，**绝不写进模块 `inject`**（旧版 DSH 会停等不存在的服务）。
  该投影**未声明 wire view**，客户端 `sessions` 快照的 `byId[id].cwd` 仍是 `header.cwd` → 跟随 cd 只能在 host 侧做。
  若函数签名收 `string | null` 而下游要 `string | undefined`，记得 `?? undefined`（TS2345）。
  **事实（多组件 5s 轮询同一 RPC 是常见浪费）**：差异角标 / 输入区 dock / 编辑器 / 体积角标各自
  `setInterval(load, 5000)` 拉同一个 `edrv.list`，同会话 5 秒 4 次。收敛方式 = 会话级共享订阅（按 sessionId 分桶、
  订阅者集合 + 引用计数、退订到 0 才清定时器与事件监听、`seq` 防陈旧、失败保留旧快照只分发错误）。
  **坑（locale 服务 register 与 bind 必须各自独立 try）**：写在一个 try 里时 `register` 抛错会把 `bind` 也拉黑，
  症状是「词典注册失败 → 文案直接退化成 key 本身」；拆开后能各自降级。
  **坑（slot label 改 thunk 才随语言热切换）**：官方 `SlotLabel = string | (() => string)`，thunk 每次读取重算；
  传死字符串则切语言后必须重注册 slot。
  **事实（plugins.detail.section 有两种 subject 形状）**：内置项 `{kind:'item', id}`、安装包 `{kind:'bundle', pkg:{name}}`；
  只判一种会在另一条路径静默不渲染。入口必须做形状校验，未知形状 return null。
- 2026-10-19 实录（v0.16.0 发布：C# provider DotRush 优先 + Roslyn solution/open + DAP dotnet runtime；基线 v0.15.9 @ `89af5e0`）：
  三门本地绿（typecheck 0 / 2961 passed + 15 skipped，负载敏感计时用例
  `tests/dapFakeAdapter.test.ts` 与 `tests/archiveDb.test.ts`（定向计时）首轮全量各挂 1 例，
  隔离重跑 20/20 全绿 → 判抖动非回归）/ tsdown 双面绿；Release 首跑同挂
  `dapFakeAdapter` waitFor 超时（publish 未执行），`gh run rerun --failed` 一次绿（5m）。
  四向闭环一次对齐：registry 0.16.0 `gitHead==8b79f8f`、`dist-tags.latest=0.16.0`、tag 同 commit、
  GitHub Release tgz（7,610,061 B）与 npm 实包 SHA256 同为 `509ac88f…`，SRI/shasum 双验一致。
  **已知抖动锚点新增**：`tests/archiveDb.test.ts` 定向计时用例（全量跑负载下易超时，隔离跑稳定）
  ——「本地全量绿」判据放宽为「失败用例隔离重跑绿 + 不在本次 diff」。
- 2026-10-16 实录（v0.15.9 发布：插件自我更新按钮 + 可用更新提醒；基线 v0.15.8 @ `800eb32`）：
  三门本地全绿（typecheck 0 / **2958 passed + 15 skipped · 220 文件** / node --test 9/9 /
  tsdown 双面：host 843914 B、client 1707844 B）；`release` 全绿直到 Publish to npm，仅
  `Verify published tarball` 报 not retrievable（第三次第三结局），registry 侧 200/gitHead/
  latest 三字段即时对齐，npm 实包与 GitHub asset SHA256 同为
  `45ffd4c3996cfeecde73ccad3d6622b3fbb836f87c81d4029507947948cbd12d`。**新坑（RPC 响应类型）**：
  RPC handler 返回类型被框架要求满足 `{ ok: true }` 交集，宽类型 `ok: boolean` 过不了
  typecheck——自 updateCheck/updateSelf 起统一用可辨识联合 `{ ok: true; ... } | { ok: false; error }`。
  **坑（PowerShell 管道覆写险毁文件）**：用 `Get-Content | -replace | Set-Content` 原地改大文件时
  管道在读未完成前就开写会截断只剩 3 行——技能/文档类文件一律用 edit 工具改，不用 PowerShell 管道覆写。
- 2026-10-09 实证（v0.14.5）：三门绿（2583通过/14跳过）；未改的 `tests/dapFakeAdapter.test.ts:26:9/:236:5` 报 `Error: waitFor 超时`，同提交Release与本地绿，仅CI失败任务重跑1次成功。npm响应 `Your package is being processed and may take a few minutes to become available.` 后约**25分23秒**才公开（01:32:53Z接受 / registry time 01:58:16.247Z）；15×30s Verify先超时，但main/tag/registry gitHead最终同为 `7833fac5c8b94ea940be34689e20d2345a5baea5`。npm实包与GitHub asset SHA256同为 `351280c1a7c19502a3212b8f6f20bf87defbd3524892e1b3b4516fc7c97719f7`，SRI与双入口通过。**未重跑Release、未重打tag、未部署DSH；真实GUI缺口经用户明确接受**。只确认异步处理中超过回读窗口，不猜测底层队列/CDN/stage原因。
- 2026-10-08 MCP 审计：`mcp__${serverName}__${rawName}` 非单射，不能凭最长前缀反解归属；跨全局/项目双向拒绝 `__` 命名交叠，并对历史歧义工具 fail-closed。`ACTIVE`/工具数不是健康证据，`unverified` 应中性色；右侧绿色开关仅启用。状态轮询用只读 `mcp.snapshot`，不复用带文件/reconcile 的列表；初读并发用 `Promise.allSettled` 等所有传输结束，避免半失败导致重叠请求。配置读取—修改—写入需串行，避免并发丢服务；模块加载的 rejected Promise 不能永久缓存，否则刷新无法恢复。官方回归设置 `DSH_MCP_HOST_ROOT` 后才算真实模块测试，资源-only 零工具合法。
- 当前桌面 profile 路径必须依据实际进程核验，不能套用下方旧版本 home 经验；2026-10-08 本机为 `C:\Users\1\.dsh\profiles\desktop`，Electron userData 与 Host profile 不是同一目录。
- 2026-10-08 坑：`ctx.fs.readText` 的缺失错误为官方 `FS_NOT_FOUND`，只认 Node `ENOENT` 会让无 `.mcp.json` 的其他注册项目阻断当前项目重名检查与挂载；按结构化错误码兼容两者，权限/IO/JSON 错误仍报告并保留最后有效连接，测试须模拟官方错误码而非仅模拟 Node errno。
- 2026-09-29 实录（v0.14.0 发布：**界面状态跨 DSH 重启持久化**；基线 `v0.13.1` @ `c8d9843`）：
  三门本地全绿（typecheck 0 / **179 文件通过 + 2 跳过；2377 通过 + 12 跳过** /
  `node --test tests/nativeOpen.test.mjs` 9/9 / tsdown 双面：host 734144 B、client 1499417 B）；
  `release` 一次过 **5m46s**，但**同 commit 的 CI 首跑挂 `tests/dapFakeAdapter.test.ts:26` `waitFor 超时`**
  （又是那个老抖动）→ `gh run rerun --failed` 一次即绿，别去改该测试。
  **注意 main 上共有两个时间敏感用例会抖**，另一种是 `tests/treeIndex.test.ts:195`
  （后台自愈用例 `expect(healed).not.toBeNull()`：fake 时间推进 + 真实 fs IO，靠 200×10ms 轮询等自愈完成）——
  docs-only 提交 `8f1be85` 的 CI 首跑挂的就是它，第 1 次 rerun 又挂回 `dapFakeAdapter:26`，
  第 2 次 rerun 才全绿。所以看到 main 变红先看是不是这两个用例，**别急着自己改代码**。
  四向闭环一次对齐：
  registry 0.14.0 `gitHead==dc16351`、`dist-tags.latest=0.14.0`、tag 同 commit、
  Release 挂 tgz（7,246,248 B，sha256:ab61d315…）。改动 = host 新增 `src/uiState.ts` +
  `paths.ts` 的 `uiStateFile`/`uiGlobalsFile`（`cache/workspace/<hash>/ui.v1.json`、
  `cache/user/ui-globals.v1.json`，写前合并、纳入 `CACHE_SCHEMAS` 白名单）+ RPC
  `edrv.uiState.get/set`（工作区/全局两分区）；客户端新增 `state/uiStatePersist.ts`（包装
  `localStorage` 写口去抖推送、启动回填、广播 `edrv:ui-state-ready`）、`mdPreviewCache.ts`、
  `navStateCache.ts`，并补记官方编辑 Tab 激活态。
  **坑（DSH home 看错目录，代价最高）**：本机 DSH **桌面端**的真实 home 是
  `%APPDATA%\dsh-desktop`（即 `C:\Users\1\.dsh-desktop`，Electron userData），
  `%USERPROFILE%\.dsh` 是 web profile / 手工安装的另一套。排查「host 没写盘」前**先用进程反查真实实例**：
  `Get-CimInstance Win32_Process` 找 `dsh\lib\bin.js --profile web`、看监听端口与
  `profiles\web\node_modules\<插件>` 指向哪；看错目录会让整份取证作废（本次就作废过一轮）。
  **坑（跨重启持久化只能落 host 磁盘）**：DSH 每次启动端口随机，`http://127.0.0.1:<port>` 就是 origin，
  只写 `localStorage` 的界面状态换一次启动即全丢；Electron `Local Storage\leveldb` 里并存十余个
  随机端口 origin 就是判据（但 `LOCK`/`LOG`/`MANIFEST`/当前 `.log` 被进程占用读不出，只能在
  其余 `.ldb` 上做字符串扫描）。
  **坑（水合失败语义）**：`apply` 期 host `requireSession` 尚未就绪会答「会话不存在」→ 取回抛错。
  水合必须**有界重试**（8×800ms），且**重试耗尽也要广播就绪**——别写 `if (filled > 0) emitReady()`，
  否则界面侧的迟到回填永不触发、且没有任何报错。`edrv.debug` 同样先 `requireSession`，
  冷启动期诊断要回退伪 cwd（`UI_AUDIT_CWD = 'ui-state'` → `logs/debug.<hashOf('ui-state')>.log`）才留得下。
  **坑（回填被空初值反杀）**：回填遵守「本地已有值优先」，而界面挂载即把空初值写进 `localStorage`
  （页签 `{"tabs":[],"active":null}` 仅 25 字符）→ 迟到回填永远填不进去。修法 = 写效应加
  「水合未结束不写存档」门控 + 恢复效应依赖里带水合完成标记（**侧栏恢复效应原先缺这个依赖，
  回填后不重读**）。这类「只有重启才复现」的问题**同 origin 刷新测不出来**，验证必须重启（换 origin）。
  **事实（取证锚点）**：host `debugRecord` 无条件落盘（缓冲 32 KB / 空闲 1s flush），是端到端取证的
  可靠锚点——设计任何跨进程记忆功能时，先给每个阶段埋无条件日志，再请用户重启一次，AI 自己读日志即可闭环，
  不必让用户搬运产物。
- 2026-09-28 实录（v0.13.1 发布：**快捷键入口收敛到官方弹窗**；基线 `v0.13.0` @ `75dd3d8`）：
  三门本地全绿（typecheck 0 / **175 文件通过 + 2 跳过；2326 通过 + 12 跳过**，连续两次一致 /
  `node --test tests/nativeOpen.test.mjs` 9/9 / tsdown 双面：host 726.52 kB、client 1.47 MB）；
  `release` 一次过 **6m34s**（含 npm publish + Verify）。四向闭环一次对齐：registry 0.13.1
  `gitHead==c8d9843`、`dist-tags.latest=0.13.1`、tag 同 commit、Release 挂 tgz（7,194,379 B，
  sha256:55239fc7…）。改动 = 删除独立「快捷键」设置区（`ui/ShortcutSettings.ts`）与随其失业的
  `src/client/shortcutRecorder.ts` + 其单测，VSCodeMode 通用页新增「打开官方快捷键配置」按钮
  （`openOfficialShortcuts()` → `registry.invoke('shortcuts.open')`，入口缺失/失败回退 `Ctrl+/` 文案）。
  **删页面前先 `git grep` 确认消费者**：`vsm-kb-*` 与 recorder 只被该页引用，才可一并清掉；
  同理 `client/keybindings.ts` 的 `COMMANDS`、`shortcutsOfficial.resetPluginKeys` 至此仅测试引用（可后续清）。
  **坑（并行会话 / 落后基线，代价最高）**：本地 `main` 可能落后 origin —— 本会话落后 2 个提交
  （= 另一个会话已发布并 npm 上线的 0.13.0），若把基于旧基线的改动直接提交推送会**整包回退别人的发布**。
  处置：先 `git fetch` + `git log HEAD..origin/main` 看清差异，`git stash push -u` 保护本地改动 →
  `git merge --ff-only origin/main` → 在新基线上重建改动（不要硬 pop 旧 stash，冲突面大且会带回旧内容）。
  **坑（依赖同步）**：基线前移后必须 `pnpm install --frozen-lockfile`（0.13.0 新增的 `semver`
  devDependency 未装会让 `tests/peerDeps.test.ts` 报 `Cannot find package 'semver'`，
  看起来像自己改坏了）。
  **坑（老抖动不再「一次即过」）**：`tests/dapFakeAdapter.test.ts:26` `waitFor 超时` 在
  `457750f` 的独立 main CI 上**连挂两次**（第一次 `gh run rerun --failed` 仍挂），第二次重跑才绿；
  遇到它别只重跑一次就下结论、也别去改那个测试。
- 2026-09-28 实录（v0.13.0 发布：官方 Desktop 适配——/edrv 接官方认证与有界请求体、
  应用基址兼容反代子路径与 `dsh-app:`、项目 MCP 按 agent 三面隔离、profile 用运行上下文、
  快捷键 normalized/录制收尾、私有 OPEN/lease ACK 外部打开、SVN 会话工具投递；
  **release 首跑挂 `tests/treeIndex.test.ts:195`**）：三门本地全绿（typecheck 0 /
  **2341 passed · 13 skipped · 175 文件** + `node --test tests/nativeOpen.test.mjs` 9/9 ·
  11.97s / tsdown 724.67kB + 1.49MB）；`release` 首跑挂「后台自愈：失效 3s 后索引自动更新」
  （`expected null not to be null`，fake timers + 真实 fs IO），**同 commit 的 CI 流水线绿**
  → 判据三分全中，`gh run rerun --failed` 一次过（typecheck/test/build/pack/Release/npm/Verify 全绿）。
  四向闭环一次对齐：registry 0.13.0 `gitHead==75dd3d8`、`dist-tags.latest=0.13.0`、tag 同 commit、
  Release 挂 tgz（7,216,347 B，sha256:088b65f5…）。**新坑（外部打开队列，务必先查）**：host 用
  `profileContext.dir`（反斜杠）写入 metadata 并做**严格字符串比较**，任何工具/手写用正斜杠写请求
  都会被**静默丢弃**（请求文件照样被删、不写 ACK、投递方只能等到 TTL 超时）——修法 = 按物理路径身份
  比较（win32 折叠分隔符 + 大小写，POSIX 保持大小写敏感），并给被拒请求补失败 ACK；测试必须**显式
  传平台**（否则 Windows 全绿、ubuntu 挂）。**新坑（Windows ACL）**：继承的 `PSModulePath` 会让
  `Get-Acl`/`Set-Acl` 自动加载失败，队列权限检查改用 .NET Framework
  `Directory/File.GetAccessControl` 直调；`SetOwner` 需特权，只设 DACL（当前 SID + OI/CI）即可。
  **新坑（官方 Desktop 隔离验证）**：packaged 启动**无条件** `setAsDefaultProtocolClient('dsh')`，
  无开关/env 可禁，只能运行时抑制（inspector 暂停替换）或换独立 OS/VM；且首次引导会**改写**私有
  profile 的 `cordis.patch.yml`（`[]` → 默认插件配置），验证驱动必须有「复用已初始化 profile」开关。
  **事实**：客户端 bundle `rev` 可用来确认 GUI 是否真的加载了新构建。
- 2026-09-28 实录（v0.11.0 发布：原生 SVN 更新窗口 + LSP 补全增强 + 设置文件就地打开 + 日志弹窗
  视觉重做；**首跑 CI 两个 job 同挂于新测试的平台陷阱**）：三门本地全绿（typecheck 0 /
  **2051 passed · 11 skipped · 156 文件 · 10.21s** / tsdown 双面）；`release` 首跑 **1.5min 即挂**
  `tests/settingsDocPath.test.ts:7`「returns the absolute settings document path for an exact match」
  与 `:12`「compares paths case-insensitively on Windows」——Windows 形状 fixture
  （`C:/Users/test/.dsh/cordis.patch.yml`）在 ubuntu 被 host `path.resolve` 当相对路径拼上 runner
  cwd（Received `/home/runner/work/DSH_VsCodeMode/DSH_VsCodeMode/C:/Users/test/.dsh/cordis.patch.yml`），
  `build` job 同断言同挂。修法 = `src/settingsDocPath.ts` 按 `platform` 参数选 `win32`/`posix`
  resolve（生产只传 process.platform，语义不变；win32 分支在 Linux CI 也能被真实覆盖）+ 补 POSIX
  大小写敏感用例；当时在发布前失败后删tag、push修复 `6a53f78`、重打tag后CI绿（历史记录，不授权当前重打；现按「失败恢复」严格前提与单独审批）
  （release 7m30s / build 1m30s）。四向闭环一次对齐：registry 0.11.0 `gitHead==6a53f78`（release
  commit）、`dist-tags.latest=0.11.0`、tag 同 commit、Release 挂 tgz（7,076,539 B，
  digest sha256:955c0c0829…）。**坑（新测试上 CI 的判据）**：本地 Windows 全绿 ≠ CI 绿——断言里只要
  出现盘符/反斜杠形状，先自问「ubuntu 上同一输入经 host `path.resolve` 会得到什么」；能用显式平台
  参数消解就不要加 skip（skip 会让该分支在 CI 永远无覆盖）。
- 2026-09-24 实录（v0.10.0 发布，SVN AI 深度分析发送链路重构；**dapFakeAdapter:234 连续第三次
  首跑抖动**）：三门本地全绿（typecheck 0 / **1974 passed · 11 skipped · 147 文件 · 11.19s** /
  tsdown 双面）；`build` 54s 绿；`release` 首跑 **48s 即挂** `tests/dapFakeAdapter.test.ts:234
  waitFor 超时`（判据三分全中：不在本次 diff + 本地全绿 + 前次 CI 绿）→ `gh run rerun <run-id>
  --failed` **4m38s 绿**（本轮连 Verify 一次过，无第三结局）。四向闭环一次对齐：registry 0.10.0
  HTTP 200 且 `gitHead==909df00`（release commit）、`dist-tags.latest=0.10.0`、tag v0.10.0 同
  commit、Release 挂 tgz（digest sha256:b051563e…）。规矩不变：该用例已**连续三次**发布首跑抖动，
  后续先核对失败日志、改动范围与publish是否已尝试，再按「失败恢复」有限重跑无发布副作用的任务。
- 2026-09-23 实录 + 坑（v0.9.0 发布，远端差异审查 issue #7 + SVN 变更 AI 智能分组 +
  0.1.7-alpha.2 适配 + Ctrl+点击首开落点修复；**Release 首跑直接绿**）：三门本地全绿
  （typecheck 0 / **1974 passed · 11 skipped · 147 文件 · 17.63s** / lockfile
  `pnpm install --frozen-lockfile --lockfile-only` 供应链自检过 + tsdown 双面）；
  `release` run 35852383226 job 全绿、本轮无 dapFakeAdapter 抖动，四向闭环一次对齐
  （registry 0.9.0 的 gitHead==c441359、latest=0.9.0、tag 同 commit、Release 挂 tgz）。
  **新坑（跳转第三次回归的根因）**：并行改码触发 client HMR 热重载（判据 = 保留
  console 里插件装配三行日志重复出现的轮次）→ React entry 重挂载 → **挂载级 ref
  （pendingFocusRef 等）随旧实例销毁、意图静默丢失** → 跨热重载必须保留的状态一律落
  `window.__*__` 挂点（修复 = `window.__edrvPendingNav__` 槽 TTL 30s、落点才清 + 落点前
  模型身份守卫；43 单测 + 首开/交接注入/同文件/搜索入口四轮现场复测）。规矩：**并行会话
  改码期间不要做跳转类现场复测**（HMR 风暴会伪造回归）；平静态复测才是有效证据。
  issue #7 已回评（含 host 侧改动、升级后须重启 DSH 的提醒）。
- 2026-09-23 坑（0.1.7-alpha.2 实测，**设置页 P0，两次截图证据**）：**0.1.7 的
  `SettingsForms.describe` 按 `volatileForm(schema)` 门槛下发 entry——Config schema
  无任何 `.volatile()` 字段 = 整条 entry 被跳过**，ns 不进 describe → client
  `configForms` 恒 `status='unavailable'` → 设置页「设置服务暂不可用，当前使用自动选择」
  + 控件禁用，host 写入抛 `has no volatile fields`（alpha.1 即存在，E2E 未闭环未暴露）。
  修法三件套：① Config 全字段 `.volatile()`（`buildSettingsSchema(z,{volatile:true})`，
  section 安装 schema **不标**——旧线无门槛且避免 `scope.get()` 引用污染）+ 能力守卫
  （缺方法/抛错降级，模块加载不炸）；② **依赖移入 dependencies 钉 `~3.18.4`**
  （3.18.1 无 `.volatile()` 方法！peer + 3.18.x 开区间会解析到任意旧版，重演 v0.5.2
  「用户端解析不到」教训）；③ 配置读点收敛 `configField/unref`——cordis `resolveConfig`
  把 volatile 字段解析成稳定引用（`Symbol.for('cosmokit.volatile.write')` 判据），
  不解引用则回退值全落默认。规矩：**插件自带「无自定义 config 字段」类注释必须随
  schema 字段实况复核**（cordis.patch.yml 曾因此漏声明）；兼容性页新增「Config volatile
  字段」行 + 条件告警，同类静默失败以后可在报告直接看见。
- 2026-09-23 实录（v0.8.0 发布，DSH 0.1.7 适配 P0×3 + 文件树原生打开；**dapFakeAdapter:234 连续第二次
  首跑抖动**）：三门本地全绿（typecheck 0 / **1843 passed · 11 skipped · 141 文件** / tsdown 双面）；
  `build` 首跑 41s 挂 `tests/dapFakeAdapter.test.ts:234 waitFor 超时`（与 v0.7.0 首跑逐字同款；判据三分
  全中：失败文件不在本次 diff + 本地全绿 + 前次 CI 绿）→ `gh run rerun <run-id> --failed` **53s 绿**；
  `release` 一次过 **5m30s**（含 Verify，无第三结局）。四向闭环：registry `0.8.0` 200、
  `dist-tags.latest=0.8.0`、`gitHead==4abf0f7`（release commit）、tag 同 commit + Release 挂 tgz。
  该用例的历史抖动仅作线索；后续必须核对三项判据及任务发布副作用，遵守「失败恢复」最多2次预算。
- 2026-09-22 实录（v0.7.0 发布，资源管理器右键菜单；**经历首跑失败→重跑→第三结局**，四向闭环仍一次对齐）：
  三门本地全绿（typecheck 0 err / **1745 passed · 7 skipped · 137 文件 · 19.7s** / build 双面绿）；`build` job 37s success。
  **首跑 `release` 35 秒即挂**：`tests/dapFakeAdapter.test.ts:234` 握手用例 `waitFor 超时`——该文件与 `src/dap/*`
  本次未改动、本地与 v0.6.0 CI 均绿 → 判**抖动非回归**，处置用 **`gh run rerun <run-id> --failed` 原地重跑**
  （发布未发生时无需走「删远端 tag 重推」流程，更省）。重跑测试全过、Release 已产出，但
  `Verify published tarball` 走满 15×30s 仍 `not retrievable` → 查 registry：`0.7.0` HTTP 200、
  `dist-tags.latest=0.7.0`、`gitHead==c7e15b0`（release commit）→ **v0.4.4 第三结局再现（公开可读晚于Verify窗口，
  不据此猜测CDN或stage根因；勿重跑publish防冲突）**，GitHub Release tgz digest `sha256:ffb9fb0f…` 补齐四向闭环。
  教训：`Verify` 步失败**先查 registry 三个字段（200 / latest / gitHead）再决定动作**；判「抖动 vs 回归」的
  判据 = 失败用例所在文件是否在本次 diff 中 + 本地与前次 CI 是否双绿。
- 2026-09-22 实录（v0.6.0 发布，全绿）：`build` 54s success、`release` **5m29s** success（含
  `Verify published tarball`）；四向闭环一次对齐：registry `0.6.0` 的 `gitHead` == `427b7ec`
  （release commit）、`dist-tags.latest` → `0.6.0`、tag 同 commit、Release 挂 tgz
  （digest sha256:52c2c3…）。改动 99 文件（DAP 断点调试 + SVN 补丁/汇总/导出），逐条核对后单提交不 stash。
- 2026-09-22 坑（v0.6.0 发布前实测，**新测试首次上 CI 前必查**）：伪造扩展清单的 fixture
  **漏抄真实清单字段**会产出本地/CI 双态失败——`dapDiscovery` 的 coreclr fixture 漏写
  `languages`（真实 DotRush 清单有 → 经 `LSP_LANG_EXT` 才映射出 `exts=['.cs','.csx']`），
  且只创建 `clrdbg.exe` 入口（Windows 走 `windows.program` 覆盖本地绿；ubuntu 回落基名
  `clrdbg` 不存在 → `available=false` 第 66 行必挂）。规矩：**fixture 模拟真实扩展时对照本机
  实际 package.json 抄全 `languages`/平台入口文件**；判「该修测试还是修实现」看三方契约
  （实现注释「皆空=不限=[]」、`bpAllowed` 空表不过滤、README「按**声明**语言过滤」）——
  三方一致则 fixture 错，改 fixture 不改实现。
- 2026-09-21 事实 + 坑（暂停态调试 hover 对齐 CodeBuddy，源码级核对 `CodeBuddy CN/resources/app/out/vs/
  workbench/workbench.desktop.main.js`）：CodeBuddy/VS Code 的调试浮窗是**独立 widget**（`debug.hoverWidget`
  → `.debug-hover-widget` / `.debug-hover-tree[role=tree]`，成员全量 + 行内折叠按钮），显示时调
  `preventDefaultEditorHover()`（`editor.updateOptions({hover:{enabled:false}})`）**禁用默认（LSP）hover**；
  **按住 Alt** 反过来隐藏调试浮窗、解除禁用 → 显示 LSP hover。本仓 Monaco hover 只能返回 markdown，
  等价实现落在三处：调试内容单块 HTML（`[data-edrv-dap]`，`src/client/dap/hover.ts`）、hover 层
  （`src/client/dap/hoverTree.ts`：给行打 `data-edrv-row=debug|lsp`、注入贴底提示层、按 Alt 切 display）、
  Alt 跟踪（`src/client/dap/hoverMode.ts`）。四个实测坑：
  **①（切换）别用 `showContentHover` 主动重算**：`getContribution('editor.contrib.hover')
  .showContentHover(光标处折叠 Range, 1 Immediate, 0 Mouse, false)` 看似是官方 `showEditorHover` 同法，
  但 `_startShowingOrUpdateHover` 在「新 anchor 与当前结果 anchor 相等」时**直接 return**
  （`HoverRangeAnchor.equals` 只比 range）⇒ 同一鼠标位置反复按 Alt **只有第一次生效**（且整块重渲染闪烁）。
  正解是**不动 provider 的显示层切换**：Alt 变化只改行的 `display` 与提示文案，瞬时、且不依赖 keydown 送达
  （`mousemove.altKey` 兜底）；`debugHoverOwns()` 让位逻辑随之作废（LSP 行默认隐藏、Alt 时显示）。
  **②（钩子）markdown 会剥掉 `class`**：本仓 vendored Monaco 的 markdown→DOM 管线把我们 hover 内容 HTML 里的
  `class` **全部丢掉**（`supportHtml:true` / `isTrusted` 都不豁免，页内实测三种写法全丢），**只有 `data-*` 存活**
  ⇒ 经 provider 返回的 HTML，交互钩子与 CSS 选择器**一律用 data-***；用 class 会静默失效（折叠按钮点了没反应、
  样式全不生效，且 tsc/单测都抓不到）。**③（提示常显）**贴底提示别用 `position: sticky`（滚动链在
  `.monaco-hover-content` 上，会被滚走）也别用 `:has(class)`（class 已被剥）：注入到 `.monaco-hover`
  （**滚动区之外**）`position:absolute;bottom:0`，并给容器打 `data-edrv-hint-host` + `padding-bottom` 预留同高。
  **④（树状态）**`createTreeState` 同 key 必须**复用**旧状态（按名+ref 判等），否则 hover 一重渲染
  `expanded/cache` 清零，观感是「点开又收起」；绑定要用批次末兜底扫描
  （`[data-edrv-tree]:not([data-edrv-wired])`），因为 markdown 内容是异步插入 DOM 的。
- 2026-09-18 实录（v0.5.3 发布，全绿）：`build` 41s success、`release` **5m34s** success
  （`Verify published tarball` 同轮内取到，非 staged）。三向闭环一次对齐：registry
  `dsh-vscode-mode/0.5.3` 的 `gitHead` == `7f71d8e`（release commit SHA）、`dist-tags.latest`
  → `0.5.3`、git tag `v0.5.3` → 同 commit、GitHub Release 挂 tgz asset（digest sha256:5027…）。
  本次改动全为本会话产物（mtime 全在 17:15–17:52 一簇），沿用「逐条核对后单提交、不 stash」口径；
  发布前三门实测：typecheck 0 err、**全量 1447 passed / 7 skipped（104 文件）**、build 双面绿。
- 2026-09-18 坑（v0.5.3 实测，**GUI 验证才能抓到的一类缺陷**）：**用 `typeof x === 'function'`
  判「React 组件是否可用」是错的**——官方 `MarkdownText` 是 `React.memo(...)` 产物
  （`MemoExoticComponent`），`typeof` 为 **'object'** 而非 'function'，函数判据恒 false →
  「兼容降级」分支在**所有新版 DSH 上永久生效**（预览只显示降级纯文本）。该缺陷**同时绕过
  tsc 与全部单测**：手写 ambient 垫片把导出声明得很宽松、纯函数测试不碰该守卫，
  唯一捕获途径是真实浏览器端到端。修法 = 抽纯函数 `isComponentType(value)`，按 React 自身
  口径判（`typeof === 'function'` **或** 带 `$$typeof` 的非 null 对象），并补单测固化
  「memo 替身的 typeof 必须是 object」这一前提（本仓 `src/client/md/componentType.ts`）。
  **教训：凡与 React 组件类型打交道的判据，必须有独立可单测的纯函数**，否则垫片 + `@ts-nocheck`
  会让类型系统完全失明；且**客户端 UI 新功能发版前必须真浏览器冒烟**（对齐既有「发布前仅跑三门
  不抓渲染期错误」条目）。
- 2026-09-18 坑（v0.5.3 实测，**新建数据损坏，已留证未修**）：**700ms 防抖自动保存会把
  「当前活动文件的内容」写进「先前文件的路径」**——症状是旧文件被静默覆盖成新文件内容。
  根因在 `EditorView.ts` 三处叠加：① `doSave` 用 `const path = active` 取路径、`ed.getValue()`
  取内容（**不同源**）；② `onEdit` 的 `arm(schedule, 700, () => doSave(true))` 闭包**触发时**才读
  `active`/`editorRef`；③ `edrv:open-editor` → `addTab` 入口**只 setActive、不 flushSave**
  （页签点击 / 关闭路径都调了 flushSave，唯独这个入口没有）。复现：编辑 A → 700ms 内开 B。
  判别「是不是本次改动引入」的归因实验：把触发概率的条件（如页签上限）设为 0 禁用掉，
  **仍复现即与本次无关**。修法方向（留待立项）：`doSave` 改为按 model uri 反解路径
  （已有 `modelPathOf`，保证 path 与 content 同源）**且**所有改 active 的入口统一先 `flushSave()`。
  同族教训：**任何会替换 Monaco host / 改变 active 的新入口，都必须先 `flushSave()`**，
  否则防抖到点时 `editorRef` 已空 → `doSave` 静默 return → 改动永不落盘（v0.5.3 的 Markdown
  预览切换已按此处理）。
- 2026-09-18 坑（v0.5.3 实测）：**改 `README.md` 必须顺手更新「安装」段的固定 tag 与
  「更新日志」**——该段常年停在旧版本号（v0.5.0 时发现还写着 v0.1.23；v0.5.3 时安装示例
  仍钉 v0.5.2）。发版清单里把它当固定动作：安装示例 3 处 tag（git/Release tgz 的文件名）
  + 顶部「近期关键版本」追加本条。
- 2026-09-18 实录（v0.5.2 发布，全绿）：`build` job 41s success、`release` job 4m32s success
  （含 `Verify published tarball`，**无需等满重试窗口**，本次公开核验很快完成，不据此归因CDN）。三向闭环一次性对齐：
  registry `dsh-vscode-mode/0.5.2` 的 `gitHead` == `980b7b2`（release commit SHA）、
  `dist-tags.latest` → `0.5.2`、git tag `v0.5.2` → 同 commit、GitHub Release 挂 tgz asset。
  事实：本次 **未** stash——改动全部 mtime 集中在同一 5 分钟内（16:30–16:34）且逐条核对确属本次内容，
  当时用 `git add -A` 单提交（仅历史实录，现须获批精确清单）；打 tag 前先确认远端无该 tag 且 npm 该版本 404。
- 2026-09-18 坑（v0.5.2 实测，**用户端 vs 开发形态差异**）：**开发形态（`link:` + junction）会掩盖
  npm 安装缺陷**——本仓 `node_modules` 有 devDependency 副本，`import('schemastery')` 能命中
  `.pnpm/schemastery@3.18.0`，而**用户 npm 安装（profile `nodeLinker: hoisted` + `autoInstallPeers: false`）
  下插件包只有 `dependencies`，解析不到**。判据：改依赖解析/包名相关代码后，别只在本机（dev-link）
  验证——用 `createRequire(anchor).resolve(spec)` 对**安装树入口**（`process.argv[1]` 锚点）与
  **插件自身路径**两个锚点分别探测，二者结果不一致即“只在用户端坏”的缺陷。
  （本轮实例：`fileOpenSettings` 用 `Promise.all([...hostImport('schemastery')])`，安装树里官方已把
  vendored 包改名为 `@deepseek-ai/schemastery` → 整体 reject → 设置 section 静默不装配，面板显示
  「设置 section 尚未装配」；修法 = 候选链解析 + 各依赖独立加载 + 命中库名进报告。）
- 2026-09-18 坑（v0.5.2 实测）：**VSIX 解包必须补 Unix 执行位**——`src/lsp/zip.ts` 的 `zipEntries`
  原先不读中央目录 `offset+38` 的 external attributes（Unix mode 在**高 16 位**，低 16 位仅 DOS 属性），
  `writeFileSync` 落盘默认 0o666 → macOS/Linux 上语言服务器 `spawn EACCES`（Windows 不检查执行位故
  开发机不复现；VS Code 自身解 VSIX 会按该 mode 调 `fs.chmod`）。修法 = 读 mode + 按 `bin/` 等入口名
  兜底 0o755（`src/lsp/extmgr.ts` 的 `execModeOf/applyExecBit`，best-effort 不阻塞安装）。
  测试注意：Windows 宿主 `chmod` 改不了执行位 → 真实落盘断言要 `it.skipIf(process.platform === 'win32')`。
- 2026-09-18 坑（v0.5.2 实测）：**平台专属命令不要“先试错的再回落”**——`revert.deleteCreated` 原先无条件
  先发 `powershell Remove-Item`，macOS/Linux 每次删除都先失败一次再走 `/bin/rm`（功能可用但有失败噪声与
  无谓 spawn）。规矩：按 `process.platform` 一次分派（抽纯函数 `removeFileArgv` 便于单测）。
- 2026-09-18 坑（v0.5.1 实测，**发布前必查**）：**改 `package.json` 的依赖/peer 后必须同步重生成
  `pnpm-lock.yaml`**，否则 CI 的 `Install deps`（`pnpm install --frozen-lockfile`）直接失败 ——
  症状极具迷惑性：CI 两个 job 都在 **~15 秒**内 failure，`Typecheck`/`Test`/`Build` 全部 **skipped**，
  annotations 只有一句「Process completed with exit code 1.」指向 workflow 文件行号（不是源码），
  看代码怎么都找不到问题。修法：`pnpm install --lockfile-only` 后提交 lockfile；本地自检 =
  `pnpm install --frozen-lockfile --lockfile-only` 返回 0。
  （判据：失败时间远小于跑测试所需时间 ⇒ 问题在安装/构建前置步骤，别去翻测试。）
- 2026-09-18 事实（v0.5.1 实测，恢复判据已收紧）：**Release 404本身不足以证明可安全重发**；还须证明publish从未尝试、版本未占用且取得单独审批（见「失败恢复」）。本轮 13 步全 success，
  `Verify published tarball` 约 **4.5 分钟**后成功；只能确认公开核验耗时，不据此判定CDN/stage原因。当时核对：
  registry `<pkg>/<ver>` 的 `gitHead` == release commit SHA、`dist-tags.latest` 已切换、
  git tag 指向同一 commit；现行验收还须下载实包核验SRI/manifest/入口（见「发布验收」）。
- 2026-09-18 事实（v0.5.1）：本仓 `tests/outline.test.ts`（自 v0.1.21 起未改）存在**既有顺序依赖**
  ——`npx vitest run --sequence.shuffle` 会偶发失败，而 CI 用默认顺序（不 shuffle）恒绿；
  排查「偶发失败」时先用 shuffle 复现并区分是否本次引入，别把它当自己的回归去改别人的测试。
- 2026-09-18 坑（v0.5.1 实测）：**官方 alpha 线会移除 client 快照字段，取「当前会话」必须走多级链**——
  DSH 0.1.6-alpha.2 起 `sessions.list` 快照不再有 `current`（改为 `uiSession.current`，其绑定源
  `getSnapshot().key` = sessionId），仍直读 `list.getSnapshot().current` 的代码**静默失效**（不报错，
  只是预热/LSP 同步/编辑 Tab 恢复/文件链接上下文全不工作）。取值顺序：`uiSession.current.key` →
  `list.current`（旧版）→ `byId` 中 `retainedBy.mainView > 0` 的首行 → 槽位 `props.sessionId`；
  `uiSession` 用 `ctx.get` 探测**别进 inject**（旧版无此服务会停等）。本仓实现在 `src/client/sessionScope.ts`。
- 2026-09-18 坑（v0.5.1 实测）：**`window.monaco` 跨插件重载存活，模块级 `registered` 守卫会失效**——
  插件重载后 bundle 重新求值使模块状态复位，但 Monaco 实例还在 → 每次重载**重复注册整套 provider**
  （补全/跳转/hover 翻倍）。规矩：provider 注册标记与注销器一律落 `window.__edrv*__`（跨代认领 + 可清理），
  并在 client `apply` 的 `ctx.effect` 卸载回调统一 dispose。改动前先 grep「`disposeXxx` 是否有调用方」——
  本仓曾出现 `disposeSnippets()` 定义完整却**零调用**（死代码），AI/LSP 两处更是完全没有复位路径。
- 2026-09-18 坑（v0.5.1 实测）：**peer 区间写 `>=0.1.0-rc.1 <0.2.0-0` 对 alpha 版本恒不匹配**——
  semver 要求比较器的元组自带预发布标识，否则该区间对**任何**预发布返回 false（实测
  `satisfies('0.1.6-alpha.2','>=0.1.0-rc.1 <0.2.0-0')===false`，而 `'0.1.0-rc.8'===true` 只因恰好落
  在下界元组内）。每条 alpha 线要显式写 `>=0.1.6-0 <0.2.0-0`。本仓守卫见 `tests/peerDeps.test.ts`。
- 2026-09-18 事实（v0.5.1 实测）：**host 半改动不随 client 热更新生效**——client 走 combo 端点按 rev 读盘
  可即时生效（新增 window 标记浏览器里能立刻读到），但 host 半在进程内**不重载**：`compat` RPC 仍报旧
  `TESTED_DSH_MAX` 而磁盘 bundle 已是新值。判别「跑的是不是新 host」= 调一个只有新代码才有的行为/RPC；
  **改 host 后必须重启 DSH 才能验收 host 侧效果**，别把「磁盘已改」当「已生效」。
- 2026-09-18 事实（v0.5.1）：`plans/` 在 `.gitignore:19` 被忽略 → 计划文件不会进发布提交（本轮 22 个
  文件全为 `src/`、`tests/`、`docs/`、`package.json`、`README.md`；现按获批精确清单暂存，不因目录被忽略就默认 `git add -A`）。
- 2026-09-18 事实（v0.5.0 实测，四条全绿一次过）：① **真实仓库数据样本不入库**——测试若依赖真实仓库导出（如 `svn log -g` 的 XML），把样本放 `tests/fixtures/*.xml` 并加进 `.gitignore`（已加），用例写成
  `const f = fileURLToPath(new URL('./fixtures/x.xml', import.meta.url)); it.skipIf(!existsSync(f))('…', () => …)`：本地有文件即真跑，CI 无文件自动 skip（v0.5.0 实测 43→42 passed + 1 skipped，两面都绿）；
  别指望 `git rm --cached` 之后 CI 还能找到它。② 本仓JS发布套件按获批范围执行（当时1337用例≈8s）；日常验证只跑受影响最小集，不扩展为Unity全量。
  ③ 本次 `release` 工作流 13 步全 success，含 `Verify published tarball`（**5 分 34 秒**才拿到 tarball，不据此归因CDN/stage）；当时核对registry `latest` 的
  `gitHead` == release commit SHA；现行验收还须核验实包完整性与入口，SHA元数据本身不闭环。④ 顺手更新 README 的**安装示例固定 tag** 与「更新日志」段——它常年停在旧版本号（v0.5.0 时发现还写着 v0.1.23）。
## 何时使用

- 发布新版本（commit/push/tag/npm 相关操作）。
- 编写或修改测试（尤其涉及路径、文件 URL、平台差异）。
- 修改 host 集成（subprocess/reg/csc）、launcher（C#/PS）、Unity 包（DshCodeEditor）。
- 新增/修改插件自带技能（`skills/` 随包 SKILL.md、`src/skills.ts` provider）。
- CI（GitHub Actions）失败排查。

## 仓库布局与 issue 修复

- 2026-09-22 事实：**本仓库真实开发 checkout 就是 `DeepSeekHarnessPlugin/packages/dsh-edit-review`**（remote 指向 Lenonss/DSH_VsCodeMode.git）；
  `packages/dsh-vscode-mode` 是停更的 v0.1.28 旧副本，缺官方侧栏文件（OfficialSideTab.ts/officialSidebar.ts），别在那里改。
- 2026-09-22 坑：edrv URI 拼绝对路径必崩——`'edrv:///' + encodeURI(path)` 遇 `/home/x` 拼出 `edrv:////`（4 斜杠），
  Monaco Uri.parse 抛 UriError 白屏（issue #5/#6，Linux/macOS 必现）；修法 = 先 `String(path ?? '').replace(/^\/+/, '')` 再拼，
  Windows 盘符形态不变；同源隐患在 lspClient.toEdrvUri（root 不匹配时 relativeLspPath 返回绝对路径）要一并修。
- 2026-09-22 坑：`@ts-nocheck` 文件里「调用未导入的标识符」typecheck 抓不到（OfficialSideTab 漏 import markEditorActive →
  卸载 ReferenceError）；排查运行时 ReferenceError 时优先核对 import 列表与调用点，别只看类型检查。
- 2026-09-22 坑：Monaco loader 失败永久卡死 = fail() 不清 `<script data-edrv-monaco-loader>` + 残留分支同步 boot()；
  且其他插件注入全局 `module`（loader.js 用 `typeof module < 'u' && !!module.exports` 判环境）会让 loader 误判 Node
  不挂 window.require → 注入前临时删全局 module/exports（onload/onerror 后还原）+ boot 前校验 require + 失败清标签
  + 残留分支「require 就绪才 boot，否则移除重注入」；boot 内 require 缺失直接 fail 报真实原因（别再重注入，防死循环）。
- 2026-09-22 坑（测试）：mock window.require 就绪时，loader 残留分支会走「require 就绪直接 boot」而非「移除重注入」——
  测「残留+require 缺失」场景必须初始 stub `{ require: undefined }`，注入后（onload 前）再换成就绪 require。
- 2026-09-22 坑（v0.4.4 引入，v0.4.6 修）：渲染期裸赋值 `ref.current = 后置const` 是 TDZ 必炸——FileExplorer 组件体
  134 行 `dirsMapRef.current = loadDir` 写在 157 行 `const loadDir` 之前 → 「文件编辑」Tab 挂载即 `Cannot access
  'loadDir' before initialization`，slot 错误边界清空正文全空白（无堆栈指向源码行，全平台）；且该 ref 无消费者（监听实际
  走 reloadDirRef）= 死代码。规矩：**渲染期 ref 镜像赋值必须放在被引用 const 定义之后**；删 ref 前先 grep 消费方。
- 2026-09-22 坑：发布前仅跑三门不抓组件渲染期错误（tests 全是纯逻辑，无 DOM 渲染测试）——v0.4.5 带着上述回归过全量
  1082 用例照发。**客户端 UI 改动发版前必须真实浏览器冒烟核心入口**（官方侧栏「文件编辑」Tab 打开 + 资源管理器挂载）；
  复现用 chrome-devtools：点侧栏入口卡片 → 看 console 是否 slot entry crashed。工具缺失时不得以三门绿替代；明确记录缺口并获用户接受，发布不等于已完成GUI验收。
- 2026-09-17 坑：Ctrl+点击「只打开文件不跳转行」的真因在 **EditorView 而非 opener**——跳转/model 同步 effect 用
  `content === null` 当就绪判据，跨文件切换那一帧 content 仍是**上一个文件**的内容（非 null），于是先建 model(A 内容)
  → reveal/setPosition(目标行) 生效 → B 真实内容到达触发 `setValue` → Monaco 重置光标到 1:1，而 pendingFocus 已消费
  → 落点永久丢失（同文件跳转不换内容故不复现，看起来「时好时坏」）。修法：门控一律用 `contentReady`（contentPath === active）。
  诊断法：hook ed 的 onDidChangeModelContent/setValue/setPosition 打时序日志，一条 trace 就能看出顺序错位。
- 2026-09-17 坑：**Monaco `model.getWordAtPosition()` 只返回 `{ word, startColumn, endColumn }`，不含行号**——
  直接把它当 range 透传会产出 `startLineNumber: undefined` 的非法装饰：`deltaDecorations` 正常返回 id、装饰也「挂上了」，
  但 DOM 里查不到该 class（零可见高亮，极易误判为「装饰没生效」）。必须用当前行补齐行号。另：零宽 range
  （start === end，Monaco 原生跳转 `collapseToStart` 后的常态）同样渲染不出任何高亮，需识别为「无区间」并回落到单词/整行。

## 发布流程（必须照做，禁止偏离）

> **一键发布工具（优先使用）**：仓库已提供 `npm run release -- --version X.Y.Z --summary "要点"`（实现在 `scripts/release.mjs`，单测 `tests/releaseScript.test.ts`）。它自动完成发布前检查（分支、暂存区、远端基线、本地/远端 tag、npm 版本占用）、同步 `package.json` 与 README 安装示例及带 `--summary` 的更新日志行、顺序跑 `typecheck`/`test`/`build`、按白名单暂存（已跟踪改动全收，未跟踪仅收 `src/ tests/ skills/ scripts/ locale/ assets/ unity/ .dsh/skills/ docs/release-<版本>.md` 与根配置文件，其余跳过并打印，需纳入用 `--include <文件>`）、提交 `release: vX.Y.Z <摘要>`、推送 `main` 与 `vX.Y.Z` 标签，再监视 CI/Release，最后校验 npm 元数据（gitHead/latest/SRI/shasum/入口）与 GitHub Release `.tgz` 资产 sha256。Release 失败时仅在 `Test` 步骤失败且 `Publish to npm` 未执行时自动 `gh run rerun --failed`，最多 2 次；其它失败直接停止。常用开关：`--dry-run`（只预检并打印待暂存清单，跳过 fetch/tag 占用阻断）、`--no-watch`、`--no-push`、`--test-workers <n>`（默认 4，限制测试并行进程数）、`--skip-tests`（仅调试）、`--verify-only --version X.Y.Z [--no-watch]`（只按远端 tag 对应 SHA 续验，不推送不重发，适合中断恢复或核对已发布版本）。门禁失败时 `syncVersion` 已把版本号写进工作区，直接重跑同一发布命令即可（幂等），不要手动回滚。工具不替代本节的审批、GUI 缺口确认、发布记录与失败恢复判断；它也不会自动写 `docs/release-X.Y.Z.md` 或安装/重启 DSH。

### 发布前与推送

1. **先审批、后写入/外部动作**：明确版本、具体文件清单、原有本地修改归属、验证范围、GUI缺口、恢复边界。发布不等于安装或部署，不能自动改profile/重启DSH。mtime与测试结果只辅助判断，不替代用户授权。
2. 用 `Get-Location`、`git status --porcelain`、remote/分支/HEAD、远端main/tag、registry版本与 `dist-tags.latest` 核对真实checkout和基线；远端前移或版本/tag已占用即停，不force push。不自动stash/merge别人的改动；如需隔离WIP或前移基线，追加审批并保存原件。
3. 版本同步 `package.json`、README安装示例（git/npm/tgz）、最新日志及发布说明；历史兼容声明不整体替换。仅依赖/peer变更时同步lock并验证frozen install，纯版本/文档改动不无谓重生lock。备份和验证报告可落 `plans/`，每次仍核对git忽略，不假定其状态永远不变。
4. 最终三门顺序为 `npm run typecheck` → `npm run test` → `npm run build`；本仓JS发布套件范围须在计划中写清，不扩大为Unity全量。保存退出码、测试通过/跳过/失败/耗时、双bundle结果与warning。先核验prebuild清理的绝对 `lib` 目标为本工作区普通目录、非junction。失败先定位，不偷偷修范围外源码。
5. UI改动须真实浏览器冒烟受影响入口、回退、主题/滚动并检查Console；测试与mock DOM不能替代。工具不可用时写清“未验证”，**取得用户明确接受缺口后**才发布，不伪造验收；不为冒烟启动替代GUI或自动部署。
6. **精确暂存获批清单**（`git add -- <paths>`），比较 `git diff --cached --name-only` 与清单、核对暂存diff及 `git diff --cached --check`。提交必须与三门已验证的内容一致；混合WIP不能仅暂存一部分却用脏树绿灯充当验证，需先获准隔离/验证实际提交树。commit：`release: vX.Y.Z <摘要>`。
   - 2026-11-09 事实（混合 WIP 下的提交树验证，可直接复用）：`git worktree add --detach <临时目录> HEAD` → `git diff --cached > <patch>` → 在 worktree 内 `git apply <patch>` → 用 junction 把主仓 `node_modules` 链过去（`fs.symlinkSync(主仓/node_modules, 'node_modules', 'junction')`）→ 跑三门 → `git worktree remove --force`。约 1.5 分钟就得到「与提交树完全一致」的绿灯（v0.28.0 实测：隔离树 300 文件 3819 通过 / 23 跳过，脏树 301/3835，差异正来自他人 WIP）。
7. 再查远端基线/版本占用 → `git push origin main` → `git tag vX.Y.Z` → `git push origin vX.Y.Z`；任一步失败即停，记录已成功的步骤，不能盲重复整串命令。核对main/tag指向发布提交。
8. tag触发 `.github/workflows/release.yml`：tag/版本一致 → 三门 → pack → GitHub Release tgz → **OIDC Trusted Publishing 发布 npm**（job 权限 `id-token: write`、npm ≥11.5.1；仓库已无 `NPM_TOKEN` secret，凭据按 run 签发）→ Verify；记录CI/Release run ID和步骤结论。**本仓禁止本地 `npm publish`**，只走获批CI，不读取凭据。观察权限/CLI版本以当前证据为准，不沿用旧whoami/版本结论。

### 发布验收与有限等待

- 分别记录：提交/tag、CI构建、Release资产、npm上传接受、npm公开元数据/实包、当前DSH部署与GUI验收。`npm publish`退出0或 `+ pkg@ver` **仅表示上传接受**；Verify失败**仅表示该窗口未验证完成**，不能推导“未上线”或“staged”。
- 读 `https://registry.npmjs.org/<pkg>/<ver>` 与 `/latest`（本仓稳定版目标latest）；确认version、`gitHead == 发布SHA`、目标dist-tag，再下载 `dist.tarball` 验证 `dist.integrity`（SRI）/shasum、包版本与 `package/lib/index.js` + `package/lib/client.js`。GitHub asset单独下载比API digest；若两端设计为同一个pack产物，还要比完整摘要。SHA/SRI/版本/入口不一致立即停止并报告，不当作传播慢；metadata SHA本身不证明实包字节或部署生效。
- `404`、latest未切换、time字段或Verify超时都不能证明staged；`Your package is being processed and may take a few minutes to become available.` 按“接受后待公开”处理，不猜CDN/安全扫描/队列根因。只有明确stage列表/响应或**已出现** `Cannot publish over previously staged version` 才判暂存并请维护者走官方2FA审批；不能用再次publish来试探stage，不代办审批。
- 等待建议：接受上传起最多60min、120s间隔，按当前工具/审批能力运行**一个**可取消后台任务；用job_output等待通知/结果，不另开重复探针。60min是操作预算，不是npm保证；404/408/429/5xx/超时按分类记录，429尊重Retry-After，401/403立即停查权限。TLS/代理/沙箱错误不证明registry未上架，按工具边界处理，不绕过限制。metadata就绪后进入独立完整性检查，不能把检查异常catch为“继续等待”。超时先复核现状，报告“上传接受、公开核验未完成”，保存时间/错误/证据并征求延长或暂停；没有用户批准不无限等待。
- 发布报告须含SHA/run链接、测试范围及计数/耗时、metadata/dist-tag、实包完整性/入口、未验证项与部署边界。只要独立核验闭环，可以报告“已发布”；同时如实保留Release workflow历史Verify红灯，不用重跑发布来洗绿。

### 失败恢复（先判断发布是否已尝试）

| 失败位置/证据 | 允许动作 | 禁止动作 |
| --- | --- | --- |
| 安装/typecheck/新测试/构建失败 | 查原文与改动范围；需要源码修复时追加审批 | 把平台路径断言失败一概判为抖动 |
| 已知计时抖动，失败测试及实现未改、本地与同提交/前次CI绿 | 记录用例与stack；按获批预算最多2次 `gh run rerun <id> --failed`，仅无发布副作用CI任务或publish从未运行的Release任务 | 不看日志直接重跑；已尝试publish后重跑整Release job |
| publish被跳过、拒绝，或日志/传输结果不明确 | 明确记录未尝试/失败/未知，查metadata与原响应，请用户决定凭据/CI恢复 | 未知状态当成安全重发；本地publish兜底 |
| publish 报 `ENEEDAUTH` / `need auth` | 查 npmjs 包 Settings 的 trusted publisher 是否 `Valid`、workflow 文件名是否逐字匹配（含 `.yml`、大小写）、job 是否有 `id-token: write`、npm CLI 是否 ≥11.5.1；缺配置就补配置后 `gh run rerun <id> --failed` | 恢复 `NPM_TOKEN` secret 兜底；把 `ENEEDAUTH` 当 registry 问题盲等 |
| 上传已接受后Verify失败或404 | 只读有限等待；就绪后独立校验实包 | 重跑含publish的job、重打同tag、擅自升版本 |
| 明确stage证据 | 引导维护者用当前官方支持的CLI/Web与2FA确认/审批 | AI代办审批，重发探针 |
| gitHead/SRI/入口不一致 | 立即停止，保留证据并请求恢复方案 | 当成延迟盲重试/宣称已发布 |

- 已知抖动锚点：`tests/dapFakeAdapter.test.ts:26` 的 `waitFor 超时`；`tests/treeIndex.test.ts:195` 的 `expected null not to be null`。行号会漂移，核对测试名/当前stack。两次重跑仍失败就停并汇报，既有经验不是永远免责。
- **重打tag不是默认恢复动作**：只有明确证明publish从未尝试、版本未被占用/暂存且无Release资产，并取得用户对删tag/重打的单独批准后才考虑。已公开/已接受/未知的版本保持不可变；需要修复时另批新版本，不覆盖发布历史。
- 日志优先 `gh run view <id> --log-failed` 或定向读取publish/verify步骤；再按实际权限回落check-runs/annotations。不能把旧“日志API需admin”当现行事实；504等临时故障有限重试，拿不到就明说，不猜失败原因，不输出token/env配置。

- 2026-11-15 事实（tag 已推但 CI 在 Test 步骤红）：`release.yml` 的 Test 早于 Publish，失败时
  npm 未上传、GitHub Release 未创建 → 修好后**删远端 tag 并重打到修复提交**可完成同版本发布
  （实测 0.30.0：首 tag `b3e7873` 红 → 修复提交 `c2e13a8`，删 tag 重打后 Release 12m43s 全绿，
  registry `gitHead=c2e13a8`、latest=0.30.0、npm 实包与 Release asset SHA256 同为 `e0ec1596…`）。
  但仍属「重打 tag」动作，按上方规矩应**单独取得用户批准**再执行；版本已公开/已接受时一律另发新版本。
- 2026-11-15 坑：`git add -- tests` 会把用例残留目录（`tests/.edrv-openbridge-*`、`tests/.edrv-unity-*`、
  `tests/.open-inbox-*`，随机后缀）一并暂存 → 已在 `.gitignore` 加 `tests/.edrv-*/`、`tests/.open-inbox-*/`；
  发布前核对 `git diff --cached --name-only` 时要看**完整路径**，不能只数条目数或按目录名信任。

### 历史教训（已纠偏）

- v0.4.2出现 `409 Conflict - Cannot publish over previously staged version "X"` 是明确stage证据；不能复刻“再publish看409”的危险诊断。v0.4.3/v0.4.4/v0.14.5证明相似404/Verify超时也会自行公开，不能单凭时间窗口归因。
- `git add -A` / 自动stash是早期实录，不作默认动作：先逐条确认归属与发布授权，优先精确清单；WIP隔离和恢复都须用户确认，不能盲stash pop覆盖前移基线。
- v0.3.3平台错误 `tests/skills.test.ts:158` 的 `'/D:/pkg/skills' !== 'D:/pkg/skills'` 说明Windows本地绿不保证ubuntu绿；先查失败步骤和断言。awesome PR #2532曾有过期固定tarball，修改外部收录要单独授权，优先npm映射避免冗余固定版本。
- 历史pnpm报 `unable to open database file` 不授权跳过脚本；本次用 `npm run` 保留pre/post hooks成功。换执行入口必须确认钩子/测试链等价并按现行沙箱规则处理，不能只调vitest而漏掉native-open或prebuild。
- 2026-11-11 凭据迁移（token 到期驱动）：写权限 granular token 最长 90 天 → 改 OIDC，仓库不再存任何 npm 凭据。顺序不可颠倒：先在 npmjs 包 Settings 建 trusted publisher（`Lenonss`/`DSH_VsCodeMode`/`release.yml`，**必须勾 Allow npm publish**，新配置 2 天内要完成首次发布否则作废）再推 tag；颠倒时 publish 报 `ENEEDAUTH`（Release 已生成、registry 404），配置 `Valid` 后 `rerun --failed` 即可补发。
- 2026-11-11 Verify 窗口实测：0.29.0 从 `+ pkg@ver` 到 registry 可读约 10 分钟，30s×15=7.5 分钟会先判失败 → 已改 30s×30=15 分钟；窗口只覆盖常态，超时仍按既有口径独立核验，不重跑含 publish 的 job（0.29.0 那次 run 保留红色、无法补跑因版本已占用）。
- 2026-11-11 现状：仓库 secrets 无 `NPM_TOKEN`、账号 token 清零、包策略 `Require 2FA and disallow bypass tokens`、账号 2FA 只剩 WebAuthn/passkey（npm 已停 TOTP 注册）→ 换机/重装前先加第二个安全密钥，否则失去 2FA 手段；改这些设置必须现场过 2FA，AI 只能在其后继续。
- 2026-11-11 本机坑：MSYS `tar -tzf` 列表带 CRLF，`grep -qx 'package/lib/index.js'` 会假报入口缺失 → 用 `grep -cxF` 或先 `tr -d '\r'`；CI 在 ubuntu 不受影响，别据此判包坏了。



- 2026-11-21 v0.31.0（提交 `2ef6f44`、tag `v0.31.0`）：本地三门 typecheck 0 / vitest 327 文件通过+2 跳过、
  4086 通过 / 22 跳过 / 36.07s、`node --test` 9/9、build `index.js` 1,215,428 B + `client.js` 1,024,039 B；
  Release run `44857099181` 全绿（推 tag 前先修 4 处陈旧断言：`settingsAdaptive`/`compat` 17→22 字段、
  `svn` 原生提交动作 id/顺序、`llmTask` 统一错误文案）。registry `gitHead=2ef6f44`、latest=0.31.0、
  npm 实包与 Release asset SHA256 同为 `0946d6ec…`，`lib/index.js`+`lib/client.js` 入口齐全。
  未实机复验：HTML 预览/计划页/答复「回复并执行」、SVN 提交对话框；按用户要求记录缺口后发布。

## HTML 预览自动打开（2026-11-26 实测）

插件自己的 file claim 会接走 `dsh-resource://file/**`，所以 `ctx.sidebarRight.openResource` 传**绝对路径**时会被路由回插件编辑器显示源码。要打开官方 HTML 预览：

1. 等 `hasOfficialHtmlPreview()` 为真（官方 documentpreviews 的 html body 可能晚于工具结果注册）；未就绪时用 lifecycle schedule 每秒重试，别立刻回退源码。
2. 把文件折算成**会话相对路径**，用 `buildFileAddress(relativePath, sessionId)` 生成 session 域地址（官方 text 类型的 `canOpen` 只接受 session scope）。
3. `openResource(address, { kind: 'text' })` 强制官方 text 页；documentpreviews 会按扩展名选 HTML body。传绝对地址或省略 kind 都会回到插件认领。

## 差异审查（DiffBox / 旁车）设计口径

- 2026-10-28 坑（**两套差异栏互相冒充，v0.20.4 修**）：插件并存官方栏与侧车栏，`DiffBox.ts:69` `if (props.official) return OfficialDiffBar`，
  而 `official` 只在 `review.page.overview.coveredPaths` 命中当前活动文件时非空；`coveredPaths` = `review_files WHERE current=1 AND decision='pending'`
  的 identity 集合（`src/reviewDb.ts:196-199`）→ **没有官方待审记录的文件一律回落侧车栏**，两者外观迥异却都没有标识，
  用户会断言「插件没更新」（桌面端真实误判，且当时 profile 里被 lockfile 钉在 0.20.2，双重误导）。
  修法 = 两栏同版式（`OfficialDiffBar` 与 `SidecarDiffBar` 共用 `reviewAllRow`），非官方栏标注 `SIDECAR_LABEL`「历史改动」+ Keep/Undo 作用域说明
  （内部术语「侧车」不得出现在界面上，2026-10-28 用户实报）；官方通道失败（`review.error`）经 `officialDownView()` 转成可读原因 + 重试（`refreshReview`），
  不再静默降级；「会话没在当前端激活」用中性 `reviewErrorTone='info'`，只有磁盘/回滚冲突才保留红色。
  排查口径：查归档 SQLite 的 `review_files.identity` 就能判断该文件该走哪套栏，别先怀疑版本。
- 2026-10-28 坑（桌面端「更新了新版」却没生效）：`dsh plugin --profile desktop …` 被拒（`profile "desktop" is managed exclusively by the Electron application`），
  只能在 profile 目录直接 `pnpm add dsh-vscode-mode@X --save-exact`；且 pnpm 有最小发布年龄策略（日志 `minimumReleaseAgeExclude`），
  刚发布的版本会被插件市场更新静默跳过并装回旧版（`.plugin-manager/logs/operation-*/pnpm.log` 里 `+ dsh-vscode-mode <旧版本>` 即证据）。
  桌面端 profile 是实目录（不是 Junction），升级后须重启桌面端才加载新 client bundle；`lib/index.js` 不变时只需重载前端。
- 2026-10-28 坑（**失效记录全 stale 时差异栏空白，v0.20.3 修**）：`pendingRegions=0` 时官方差异栏既不渲染 zone 也不给任何提示，
  用户只看到「待审 N + 位置 `—` + 上下箭头点了没反应」（桌面端真实报障）；prompt 待审数是**记录数**、箭头是**可定位块数**，两者不同源却无文案解释。
  修法 = 客户端纯函数 `src/client/reviewBar.ts`（`reviewBarView`）统一「位置 / 箭头禁用原因 / 失效叙事 / Keep 提示 / 待审标题」四条分支：
  全 stale 给「无可跳转 + 点 Keep 结案（只标记已采纳、不改写磁盘）」，`contentReady` 门控避免内容未载入时误报失效；
  `reviewError` 经 `sessionErrorText()` 归一（裸 `会话不存在` → 可读指引），`loadReview` 成功清同源陈旧错误。
  与 2026-09-15「可见性必须配套可操作性」同源，补的是另一半：**无操作可用时必须有解释**。
- 2026-09-23 事实（issue #7）：dsh-remote-ssh 远程工作区 cwd = **本机镜像**（根含 `.remote-ssh.json {profileId,host,user,remotePath}`，向上 ≤8 层判定，与上游 findMirrorRoot 同判据）；agent
  `remote_ssh_write` 直写远端不落镜像 → `capture.ts` 已扩展捕获（before=镜像快照 / after=args.content，before===after 不产记录）并以 **node:fs 写穿镜像**——勿走 ctx.fs，否则触发上游 2.4.14 写桥把相同内容
  再推回远端（重复 SSH 往返 + 补丁次序）；展示走 `RecordView.displayPath`（`recView(record, ws)` 运行时算、**不落盘**），client 一律渲染 `displayPath ?? path`，分组/打开仍用 `path`。
- 2026-09-23 坑（测试）：断言记录 `hunks` 用 `toEqual` 必须带上 `annotateHunks` 写入的 `afterStart/afterEnd`
  （如 `{oldText:'old',newText:'new',afterStart:0,afterEnd:3}`）——这是既有标注行为，漏了会 deep-equal 失败，不是回归。
- 2026-09-15 坑：`recordIsStale` 对「pending hunk 的 newText 已不在文件中」的记录**不归档**（只置 `conflict=true` 留在待处理列表供复核），
  而单文件 Keep/Undo 原先只认 `pendingRegions`（可定位差异）→ 这类文件恒留在差异栏、按钮置灰，全局 Keep All/Undo All 却是亮的（幽灵条目）。
  规矩：**给某类差异「可见性」时必须同时给「可操作性」**——`canDecideFile(pending, stale)` 决定按钮可用性、单文件决策作用域 = `pendingRegions + staleRegions`、
  host `revertHunk` 定位失败返回 `stale:true` 并由 `applyDecisions` 按「已回滚」记账（不写文件、状态栏提示「N 处已不存在于文件」）。
- 2026-09-15 事实：同一文件被连续/并发 edit 后，先前的 pending 记录会整批变成 conflict（before/after 链断裂、当前内容不等于任一快照）——这是正常现象而非 bug；
  判别某条记录是否真过时：逐条比对 hunk `newText` 在当前内容里的 `indexOf`（原始 + 归一化两种口径），全为 -1 即确属「已被后续修改覆盖」。

## 远程访问（经第三方远程插件，如 @linxin666/dsh-remote-web-ui）

- 2026-11-02 事实（v0.24.0）：**远程页面 403 不是登录问题**。宿主
  `connection.requestRejection()` 里 `if (!this.isTrusted(request)) return { rejection: 403 }`
  先于一切身份校验，`isTrustedApiRequest` 只认回环 / 监听 bind 地址 / `trustedHosts`，
  于是 LAN IP 或隧道域名来的请求**一律 403**（401 才是登录态失效）。插件自有路由 `/edrv/*`
  不在远程插件的改写白名单（`/api/`、`/sidebar/`、`/git/`、`/pet/`）内就全部直连被拒，
  文件管理器与 Monaco 同时挂。
- 2026-11-02 事实（适配口径）：远程插件的客户端补丁**只**覆盖 fetch / EventSource / WebSocket
  与 `<img|script|iframe>.src`；`link.href`、CSS `url()`、`new Worker`、ESM `import` 都不在其中。
  服务端 `/remote/<任意内部路径>` 才是 catch-all（同源设备 cookie + 回环重发 + 进程内凭据，
  **任何子资源类型都可达**）。因此适配 = `window.__DSH_REMOTE_CHANNEL_BOOT__`（远程插件在
  `<head>` 解析期安装的座位**对象**）存在时，把插件内部路径整体加 `/remote` 前缀
  （`src/shared/remoteChannel.ts` 的 `transportUrl`，仍经 `appUrl` 继承应用基址与 `dsh-app:`），
  本地/桌面保持 `/edrv`。**别改注册 `/api/edrv` 双挂载**：link/CSS/Worker/import 覆盖不到，
  只会做出「看起来能用」的半残版本；也别公开 vendor 路由或要求用户配 `trustedHosts`。
- 2026-11-02 事实（诊断）：加载失败先 `HEAD` 探测真实状态再给文案，403（Host 围栏）/
  401（登录失效）/404（资源或路由缺失）/0（请求未到达宿主）四类分开，只看 `onerror`
  或统一写「检查资源是否完整」会把网络/鉴权问题误报成资源缺失（`src/client/loadFailure.ts`）。
- 2026-11-02 事实：该代理的响应头白名单只放行 content-type / content-length /
  content-disposition / cache-control / etag / last-modified → 自定义 `x-edrv-mime` / `x-edrv-size` /
  `x-edrv-version` 会被丢掉，远程下二进制预览回退 base64（功能可用、体积偏大）；要直出需远程插件放行这三个头。

## 开发/部署形态切换（profile 安装形态）

- 开发形态 = profile node_modules 里 Junction → 源码目录（构建即生效）；正式形态 = npm 版本依赖。
  解除：备份 profile `package.json` → 依赖改 `^<version>` → `cmd /c rmdir` 删 Junction（只删重解析点，
  禁用 `Remove-Item -Recurse` 以防触达源码）→ profile 内 `pnpm install` → 重启 DSH 生效
  （运行中 host 半仍是旧代码）。解除后源码改动不再直达 profile，需走 tag 发布 + `pnpm install`。
- 2026-11-11 事实（开发形态热重载 host，可免重启）：profile 依赖为 `link:` + junction 时，重建
  `lib/` 不一定自动重载 host；用 Plugin Manager 关/开该插件（entryId `include:dsh-vscode-mode`）
  触发一次 profile recomposition，新的 host bundle 即生效，会话不中断。本会话实测：重载前同一
  `edrv.review.detail` 返回 `coarse=true`/+1141/−1140/1 hunk，重载后返回 `+2/−1`/2 hunks。
  重载后右侧栏 slot 可能停在与宿主无关的占位（`data-slot-error`、右栏宽度 0），整页刷新一次即恢复。
- 2026-09-08 坑：profile 依赖写 `file:...tgz` 但实际装的是手动 Junction 时，`readDevForm` 只认
  `link:` 前缀 → 兼容性报告误报「非开发形态」；依赖声明必须与实际安装方式一致。
- 2026-09-08 事实：web profile pnpm 为 `nodeLinker: hoisted`（无 .pnpm 分层，包是顶层实目录）；
  pnpm v11 默认拦截依赖构建脚本，白名单在 profile `pnpm-workspace.yaml` 的 `allowBuilds`。
- 2026-09-08 事实：`@vscode/ripgrep` 新版经平台可选包（`@vscode/ripgrep-win32-x64`）分发 rg.exe，
  不在 `@vscode/ripgrep/bin`（勿按旧路径判缺失）；rg 不可用时插件搜索报「ripgrep 不可用」并降级。
- 2026-09-22 坑：裸 Junction（manifest 依赖仍是版本号）会被 DSH 启动从插件缓存恢复成实目录覆盖 →
  持久开发形态 = manifest 依赖写 `link:<源码目录>` + Junction + profile `pnpm install`
  （本插件可直接 RPC `vscode.devFormSet {enabled:true,path}`，返回 restart:true 后重启生效）。
- 2026-09-22 事实：运行中判别 host 是否新构建——POST /edrv/rpc 调只有新代码才有的方法，旧版统一回
  「未知方法: ...」；vendor 静态资源看 `/edrv/vendor/*` 状态码与 Content-Type。
- 2026-09-22 坑：client CSS 构建期内联 `<style data-plugin-css>`（同 tagId 幂等跳过）→ 同文档热重载
  旧样式残留，改 CSS 必须整页刷新才生效；验证是否随包生效直接 grep lib/client.js。
- 2026-09-22 坑：编辑区新增命令式面板外壳（React 条件分支的空 div）不给尺寸样式 → flex 子项
  0 高度，面板执行正常但整片空白无报错；对齐 .edrv-monaco-host 模式（外壳 flex:1+min-height:0+
  position:relative，内层 absolute inset:0）。
- 2026-09-22 事实：client 包内加载第三方 ESM 库（v0.1.55 pdf.js）= vendor 产物入 assets/vendor/ +
  VENDOR_MIME 补扩展名（.mjs 必须 text/javascript，ESM import 严格校验 MIME；.bcmap/.pfb 等标 binary）+
  运行时一条 module-script 按序 import 产物挂 window handoff（打包器会改写源码内 import(URL)）；
  库枚举值跨版本漂移（pdf.js AnnotationEditorType.NONE=0/1），对照官方接线源码核实后再硬编码。
- 2026-09-10 坑：client bundle 由 host 按内容算 rev 实时读盘（改代码**不需要**重启 host），但浏览器按
  同一 rev URL 命中 HTTP 缓存 → 普通刷新仍跑旧 bundle；生效/验证必须 ignoreCache 硬刷新，判别 =
  `__DSH_BOOT__.entries` 里该包 rev 是否变化。
- 2026-09-10 事实：官方 UI 原语 `@deepseek-ai/dsh-client-ui-primitives` 是 loader 虚拟模块（磁盘无包
  目录，40+ 官方包 require 消费）→ 插件要用必须（a）加进 tsdown `CLIENT_EXTERNALS`，（b）加 ambient
  `.d.ts` 垫片，（c）审计脚本从 `dsh-web-frontend/dist/assets` 断言导出面；`Icon*` 组件直接渲染
  `<svg class=…>`（不是 span 包 svg，探针别用 querySelector('svg') 误判），props = `{size, className}`。
- 2026-09-10 事实：跟随官方主题（ctx.theme + 令牌）——`--dsw-alias-*` 定义在 **body**（不是 :root），
  `--shiki-background/-foreground` **不存在**（代码面底色用 `--dsw-alias-markdown-code-block`、前景用
  label-primary），令牌值可能是 `hsl(0 0% 4.3% / 5%)`（百分比 alpha 要 /100）；Monaco 的 token `''`
  基础规则会盖住 editor.foreground，必须显式覆盖 `.mtk1`；免挂编辑器的验证手段 = 先
  `monaco.editor.colorize()` 触发主题样式生成，再读 `<style>` 里 `.mtk*` 的实际颜色。
- 2026-09-10 坑：`[data-edrv-view]` 作用域内重新定义 `--dsw-alias-*` 会让插件永久不跟随 DSH 主题
  （v0.1.63 移除）→ 想跟随官方令牌就不要在插件作用域重定义同名变量，回落值写在 `var(..., 值)` 里。
- 2026-09-10 坑：DSH **没有** `window.dsh` 命名空间（全仓库无赋值；真实全局仅 `__ModuleLoader__`/
  `__DSH_BOOT__`/`__edrvExtPoll` 等）→ 插件对外暴露能力**禁止**挂 `window.dsh.*`：条件式
  `if (window.dsh) …` 是死代码、读取方恒得 undefined。改用 `window.__edrv*__` 风格自有键，
  且**首选模块内引用直传**（全局只作镜像）——v0.2.0 命令栏空列表即此因（桥装配日志正常但浮层读不到注册表）。
- 2026-09-10 坑：单实例「宿主认领」若 claim 返回 boolean 而调用方自造令牌（`claim() ? {} : null`），
  与 store 内部对象**身份不同** → release 的身份校验恒失败 → 令牌永久泄漏 → 之后任何实例都渲染 null，
  表现为 `Ctrl+Shift+P`「**完全没有反应**」且永不恢复（v0.3.0 修）。规矩：claim 必须**返回 internal
  存下的同一对象**、释放后 `notify` 让其余实例重试认领（宿主更替自愈，slot 重挂/骨架形态切换会触发）；
  且认领**禁止写在 render 期**（`useState` 初始化器等）——StrictMode 双调用会让首次认领被判失败。
- 2026-09-10 坑：排查「快捷键没反应」先判**按键是否已被捕获**——命令桥处理过就会 `preventDefault`，
  故「`defaultPrevented=true` 但 DOM 无浮层」= 命令已派发、无人渲染（宿主认领/挂载问题），
  与「按键根本没被处理」是两类故障，别混为一起查。第三个判据：**`defaultPrevented=false` 且命令
  的 `available()` 返回 false** = 可用性探测误判（桥按设计「不可用则不吞键」）→ 见下条。
- 2026-09-10 坑：**禁止用 `textarea.inputarea` 探测「编辑器是否打开文件」**——Monaco 在支持
  **EditContext API** 的浏览器（Chrome/Edge）里默认用它取代 textarea（源码
  `editContext: se(44,"editContext",!0)`），只建 `div.native-edit-context`，于是 `.monaco-editor
  textarea.inputarea` 恒为 0、`hasEditorModel()` 永假 → 13 条 `needsModel` 命令被静默隐藏且按键被
  放行（v0.3.0 的 `Ctrl+U`「完全没效果」即此因，v0.3.1 修）。正确判据：插件编辑器行内的 Monaco 实例
  ——`.edrv-editor-row .monaco-editor`（与输入实现无关；用 `.edrv-editor-row` 限定可避免误命中官方
  预览的 Monaco，否则无编辑器时快捷键会吞键）。凡是探测第三方库内部 DOM 结构的代码都要按此警惕：
  升级/换浏览器即可让选择器静默失效，且**不报错**（法一线索是「DOM 有编辑器但探测恒假」）。
- 2026-09-10 事实：判断「编辑器是否打开文件」的可靠信号是 **Monaco API**
  （`window.monaco.editor.getEditors().some(e => !!e.getModel())`）或插件自有类名，
  不要去猜 Monaco 的输入层 DOM（textarea / EditContext / 未来的实现都可能变）。

## DSH 对话输入框（composer）——写内容前必读

- 2026-09-11 坑：composer 有**两套坐标系**且混用会毁数据。`detect` 投影里 chip 只占 **1 个 U+FFFC**，
  `clipboard` 投影里占 `clipboardText` 全文（源码 `$composerLayout`：`pushLeaf('chip', kid, '￼', kid.getTextContent())`）。
  `insertReference/insertText/caretSpan` 全要 **detect 坐标**，而 `state.getSnapshot().draft` 是 **clipboard 投影**。
  拿 `draft.length` 当 detect 偏移 → 有 chip 时越界 → `selectSpan` 返回 null → 插入被拒。
- 2026-09-11 坑：`setDraft(text)` 是**整篇重建**且剔除 U+FFFC（`text.replace(REFERENCE_PLACEHOLDER_RE,'')` + `root.clear()`）
  → 一旦把它当「降级兜底」，就会**销毁用户已插入的全部 chip**并把引用退化成重复纯文本
  （v0.3.2 修的「连续添加多个引用显示异常」即此因）。规矩：降级用 `insertText`（就地替换、保留 chip）；
  两条通道都失败就**一个字节都不写**并回报失败，绝不用 setDraft 兜底。
- 2026-09-11 事实：插入位置用 `caretSpan()`——契约即 detect 坐标、无选区时回落文档末尾的塌缩 span
  （与插入 API 同坐标系，无需换算）；选区非塌缩取 `end` = 插入而非替换，不删用户选中内容。
  缺失/抛异常/非法值一律回落末尾。换算 detect↔clipboard：每个位于该点之前的 chip 多占 `length−1`。
- 2026-09-11 坑：验证 composer 时 **Lexical 不理会合成键盘事件**（`dispatchEvent(new KeyboardEvent(...))`），
  Ctrl+A/Ctrl+End 等都不会生效；移光标/清草稿要用 Selection + Range API，或 Chrome DevTools MCP 的真实按键。

## CI/测试平台陷阱（写测试前必读）

- 2026-12-28 坑（headless Chrome 冒烟取 DOM）：PowerShell 把 `--user-data-dir=(Join-Path …)` 直接写进命令行会被拆成多个目标，报 `Multiple targets are not supported in headless mode`；改用显式参数数组 `@('--headless=new','--user-data-dir='+$prof,…, $url)`。`--dump-dom` 的 stdout 用 `Start-Process -RedirectStandardOutput <临时文件> -Wait` 才能稳定读回；截图用 `--screenshot=<临时路径>`，浅/深主题可各建临时 `<html data-theme="dark">` 页面分别验证，临时目录用完即删。

- 2026-10-28 坑（DSH 0.2.2-alpha.2 实装 MCP 集成）：`tools.view` 为私有，改用 `get/definitions/schemas`；`renderToolsSdk` 位于 `dsh-tool-executor-ptc`，`tools.execute` 接受 `{calls:[{type:'tool-call',id,name,arguments:JSON字符串}],agent,signal}` 并返回 `results[]`。通过 `ctx.plugin` 挂载 native/PTC 执行器以满足 inject；卸载 scoped PTC 后不会自动回退 root，须显式挂载后续执行器。真实 stdio 回归用 `DSH_MCP_HOST_ROOT` + 可选 `DSH_CODEGRAPH_COMMAND`，HTTP mock 绿不等于当前 Host 已连接。

- CI 跑 ubuntu：新测试断言**禁止写死 Windows 反斜杠路径**。`path.join` 结果在 Linux 是 `/`
  分隔，断言前先 `.replace(/\\/g, '/')` 归一再比较（或两侧都用同一构造方式）。
- 2026-09-11 坑（**第二次踩，务必内化**）：`norm()` 归一化只解决反斜杠，**解决了不盘符**。
  `skillsDirOf('file:///D:/pkg/lib/index.js')` 断言 `'D:/pkg/skills'` 在 ubuntu 上得到
  `/D:/pkg/skills`（盘符被当成普通路径段）→ 恒失败，而**本地 Windows 是绿的**。
  规矩：路径类断言**不写死盘符/绝对 URL**——用 `fileURLToPath(new URL('..', import.meta.url))`
  取真实包根，两侧都由同一平台语义构造（`pathToFileURL` 造 URL、`join` 造期望值），
  两平台同时成立且更贴近真实调用。
- `pathToFileURL('C:\\x\\y')` 在 Linux 被当作**相对路径**按 cwd 解析（盘符不会成为路径段）；
  需要 file URL 的测试按 `process.platform` 分支构造合法 URL 并分别断言。
- 2026-11-15 坑（**同一条规矩第三次踩**）：给 `relativeCandidate` 写跨平台断言时把
  `relative('C:\\root','C:\\root\\src\\a.ts')` 写死 → ubuntu 上 `node:path.relative` 把盘符当普通段，
  返回 `''`，CI 在 Test 步骤红。规矩：**路径语义断言按 `process.platform` 分支取样本**，
  或只断言「同平台输入」的归一/越界行为；真实 rg 输出与运行平台一致，无需跨平台字面量。
- 2026-11-15 事实（extraction 型测试对新闭包依赖敏感）：`tests/{textPager,editorPane,receiptState}.test.ts`
  用 `new Function(...Object.keys(scope))` 跑从 `EditorView.ts` 抽出的真实函数。EditorView 新增局部依赖
  （v0.30.0 的 `useOffice`）后，这些用例抛 `ReferenceError: useOffice is not defined` →
  新闭包依赖必须同步注入 extraction scope（不涉及 Office 时注入 `() => false` 常量桩）。
  同类：给菜单加内置项要同步 `tests/menuItems.test.ts` 的期望 id 顺序；新增设置字段要同步
  `tests/{compat,settingsAdaptive}.test.ts` 的字段总数（15 → 17）与 `SNIPPET_LANGUAGES`（snippetLanguage 用例）。
- .NET Framework 的 csc 是 **C# 5 方言**：无局部函数、无字符串插值、无 is-pattern；
  给 launcher 写编译探针时用传统语法。
- 本地 Windows 全绿不代表 CI 绿——发布前自问：新断言在 Linux 上成立吗？
- 2026-09-08 坑：DSH 会话沙箱内 vitest 必挂 esbuild `spawn EPERM`（esbuild 异步 build/transform
  API 恒 spawn 服务子进程，`ESBUILD_WORKER_THREADS` 只救 *Sync 变体，vite 不用）→ 测试/发布
  三门在用户真实终端或 CI 执行，会话内只跑 typecheck（tsc 无子进程）与 build（rolldown 原生）；
  2026-09-22 补：策略 danger-full-access 时 vitest 直接可跑；workspace-write（审批 ask）下对同一
  `npm run test` 命令一次性升 danger-full-access 重跑即可（v0.1.57 三门实测 597 passed）。
  2026-10-28 补：绕过 vitest 用裸 node 直跑 TS 行不通——Node 24 的 `--experimental-strip-types` 不会把源码里
  `./x.js` 说明符映射到 `./x.ts`（`ERR_MODULE_NOT_FOUND`），纯函数验证仍走 vitest；另 `pnpm build` 会先做
  store 检查并因 `[ERR_SQLITE_ERROR] unable to open database file` 失败，发布三门一律用 `npm run typecheck/test/build`。

## DSH host 环境约束

- 2026-09-23 坑：workspace-write 审批模式下 pwsh 工具启动可能报 `SetNamedSecurityInfoW failed (Win32 5): grantWrite(<工作区>)`——
  沙箱给工作区挂写 ACL 被拒，**任何** pwsh 命令（含只读 ls）都起不来，非命令本身问题；处置 = 对**同一条命令**一次性升 danger-full-access
  重跑（审批策略为 never、升权也被拒时只能等策略切换），本会话 typecheck/vitest/build 均如此跑通。
- `ctx.subprocess.spawn` 的 stdio **必须** `{ stdout: 'inherit', stderr: 'inherit', stdin: 'ignore' }`；
  管道收集模式（`{ maxBytes }`）在受管环境报 `spawn EPERM`。只需退出码的命令（reg/csc）用
  inherit；`handle.done` 成功解析为 `{ exitCode, signal }`（非 `{code}`）。
- teardown/卸载路径里直调子进程用 node `child_process.spawn` + `stdio: 'ignore'`
  （`execFile` 异步重载不支持 stdio 选项，TS2769）。
- 2026-09-20 坑（**GUI 拉起绝不能走 `ctx.subprocess.spawn`**）：DSH 在 Win32 走 Windows Job runner，
  其 `launchWindowsJob` 与 runner 内部 spawn **硬编码 `windowsHide: true`**——连 `explorer.exe` 的窗口
  一起隐藏，症状是 `edrv.revealInExplorer` 回 `{"ok":true}` 但**资源管理器窗口根本不出现**（用户报
  「在文件浏览器打开不生效」）。同目录交替 `windowsHide` 实测 4/4 出窗 vs 0/4 不出，`cmd /c start` 与
  `powershell Start-Process` 均无效。修法 = 该路径改 node `child_process.spawn` + `{ stdio:'ignore',
  windowsHide:false, detached:true }`，只等 `spawn` 事件（GUI 进程退出码无意义）后 `child.unref()`；
  契约抽成纯函数 `revealSpawnOpts` 以便单测断言 `windowsHide === false`。
  凡「让 OS 弹窗/拉起外部 GUI」的新功能都要按此自检。
- 2026-09-20 坑：**验证 GUI 是否真弹出**别只看 RPC 返回或进程存在——`windowsHide` 只隐窗口、
  进程照起。判据用 `Get-Process explorer | Where MainWindowTitle`，且 Explorer 对**已打开**的
  同一目录只复用窗口不一定新建，必须挑没开过的目录或先关窗，否则误判「没生效」。
- 本会话审批策略为 never 时，pwsh 工具会降级 ConstrainedLanguage（子进程无输出、无
  `$LASTEXITCODE`，报 `Cannot run a document in the middle of a pipeline`）→ 派子代理跑构建；
  其环境 `PATHEXT` 被污染（=.CPL），需 cmd 内 `set PATHEXT=.COM;.EXE;.BAT;.CMD` 修正。
- PATH 里的 `bash` 是 WSL 残缺 stub（execvpe 失败）；shell 语法检查用
  `C:\Program Files\Git\bin\bash.exe`。
- 诊断通道：工作区注册表在 `~/.dsh/storages/workspace.json`
  （`tables.workspaces[id] = {path,title,sessionIds}`）；DSH `fs.resolve` 绝对路径直过
  （cwd 非边界），插件可读任意绝对路径文件，保存仍受会话沙箱 `policyOf` 约束。
- 2026-09-22 坑：沙箱内 `git push` 挂在凭据辅助器（Git sh.exe `couldn't create signal pipe`，Win32 error 5
  → could not read Username），commit 正常 → push 对同一命令一次性升 danger-full-access 重试即可。
- 2026-09-22 坑 / 2026-11-09 更正：workspace-write 审批模式下沙箱出站 HTTPS 受限——后台任务报 `The SSL connection could not be established`，
  前台 Invoke-WebRequest 报 `Authentication failed`（TLS 认证失败）→ 此时查 CI/registry/公开 API 用 web_fetch
  （api.github.com、registry.npmjs.org 直达）。**但升到 danger-full-access 后 `gh run list/view`、`gh release view`、
  `npm view`、`curl registry.npmjs.org` 都能直连**（v0.28.0 发布实测，四向闭环全程未用代理），别把旧结论当现行限制。
- 2026-09-08 事实：gh CLI v2.94 已登录 Lenonss（keyring token，credential.helper=`!gh auth git-credential`，
  gh git 协议默认 ssh）→ `gh repo edit/fork/pr`、git clone/ls-remote/推 fork 一次性升权后可用；
  外部仓库克隆用显式 https URL 走 gh 凭据助手，别用 gh 的 ssh URL。
- 2026-09-08 坑：git 身份只配在主检出仓库级（.git/config）无全局 → 新克隆 commit 报
  `Author identity unknown` → 克隆内补 `git config user.name/user.email`
  （Lenonss / lenonss@users.noreply.github.com）。

## Unity 外部编辑器（com.dsh.editor）

- `EditorPrefs` 等 Unity API **仅主线程**：后台线程只做网络 IO + 纯计算；baseUrl 等必须在
  主线程读好后闭包捕获；回退 UI 操作经 `EditorApplication.delayCall` 切回主线程。
- `CodeEditor.Register` 的安装条目路径可能被下拉按存在性过滤 → 用真实存在路径
  （`EditorApplication.applicationPath`），`TryGetInstallationForPath` 同时认虚拟路径与真实路径。
- "Open C# Project" 传入**空路径** → 视为打开 Unity 项目根。
- Unity 内置 `CodeEditor.OnOpenAsset` 对双击的**任何**资产（含 prefab/scene）回调 `OpenProject`，返回 true
  即视为已处理 → 外部编辑器必须按扩展名白名单过滤、不支持时 return false（对齐
  `DefaultExternalCodeEditor`），否则双击预制体/场景被外部编辑器劫持（v0.1.56 修复）。
- 极简 JSON 提取器偏移：`"key":` 起点 = `key.Length + 3`；`"key":"` 起点 = `key.Length + 4`。
- 内嵌包更新 = 整目录替换 + Unity 重新聚焦自动生效；版本号驱动设置页「可更新」徽标；
  Unity 生成的 `.meta` 文件要随 git 提交（稳定 GUID）。
- 2026-10-12 坑：桌面端 client 的 `ctx.get('sessions')` 服务面缺 `.open`（直调抛
  `TypeError: ... .open is not a function`）且可能缺 `.create` → 外部打开走 catch → ACK
  success=false → Unity 报「编辑器打开失败或取消」。**禁止直调 `sessions.open/create`**；
  改用 `materializeScope?.(id)` → `manager?.select?.(id)` → `open?.(id)` 多面切换（同
  `addToConversation.startDraftSession`），建会话缺 `.create` 时回落 `newDraftSession`
  多通道。客户端日志只有 `dbg(sessionId,text,level)` 经 `edrv.debug` 落 host
  `~/.dsh/dsh-vscode-mode/logs/debug.*.log`，console sink 不落盘——排查 client 侧原因靠
  dbg 探针而非 console.log。桌面 profile bridge 由 `ensureActiveBridge`（`vscode-mode:bridge`
  effect）开机自动 provisioning，`FindBridge(mode)` 在 `~/.dsh/profiles/*/dsh-vscode-mode/bridge/dsh-open.ini`
  按 `mode=` 定位。

## 插件技能组（随包 skills/）

- 2026-09-11 坑：**技能名必须 kebab-case**——`@deepseek-ai/dsh-skill` 的
  `SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/` 是硬校验，**下划线非法**；写 `dsh_vscodemode_mcp`
  会被 `skill-filesystem` 记 `ignored: invalid skill name` 直接丢弃，`ctx.skills.register()`
  则**抛错**。本插件技能组因此用连字符前缀 `dsh-vscodemode-`（注意与 MCP 的 `serverName`
  规则相反：那个 `/^[A-Za-z0-9_-]{1,32}$/` **允许**下划线）。
- 2026-09-11 事实：本插件的技能分发走**自研 provider**（`src/skills.ts` 注册进 `ctx.skills`），
  不用官方 `@deepseek-ai/dsh-skill-filesystem`。原因：profile 以 **junction** 安装本插件，
  Node ESM 按 **realpath** 解析 import，从工作区真实路径出发 walk 不到 profile 的
  `node_modules` —— `node --input-type=module -e "await import('@deepseek-ai/dsh-skill-filesystem')"`
  在包目录下恒 `ERR_MODULE_NOT_FOUND`；官方的 `customSkillDirs` 路子（`@openviking/dsh-memory-plugin`
  那种）需要 dev + peer 依赖 + registry `pnpm install`，且多拉一个 chokidar watcher。
  自研 provider 零依赖、开发/正式形态一致、可直接单测。
- 2026-09-11 事实：技能名冲突（registry 抛错）、`skills` 服务缺失、provider 注册失败都必须
  **降级不致命**——用 `ctx.inject(['skills'], cb)` 惰性获取（**别写进插件 `inject` 数组**，
  否则 skills 缺失时整个插件装载失败），`cb` 内 `sctx.get('skills') ?? sctx.skills` 双读
  （同 `fileOpenSettings.runSettingsInstall` 的写法）。
- 2026-09-11 事实：registry 有**收集缓存**（`collectCache`），provider 自己 parse 不缓存也没用——
  改 SKILL.md 要即时可见必须 `control.invalidate()`；`fs.watch` 的 watcher 挂 `'error'` 处理器
  （EventEmitter 无监听者时抛未捕获异常），并按 `control.signal` 关闭。
- 2026-09-11 事实：`package.json` 的 `files` 必须含 `"skills"`，否则 tarball 漏发 → 技能组恒为空；
  用「读真实 `skills/` 目录自检」的用例兜底。`skills/` 根目录**别放裸 `.md`**（会被当单文件技能解析，
  缺 frontmatter 就刷 `缺少合法 frontmatter` 告警）——约定文档放 README。

## 自我更新协议（技能如何更新自己）

1. **何时更新**：本次会话踩到本文件未记录的新坑（环境/流程/平台/接口），或既有条目已失效
   （API 变更、流程变更）。
2. **如何更新**：直接编辑本文件对应小节，追加一行 `- YYYY-MM-DD 坑：<现象> → <解法>`（一行
   讲完，超过两行说明就压缩）；失效条目改写而非堆叠。更新后把顶部 `> updated:` 改为当天。
3. **边界**：只沉淀会复发的事实与解法，不记录一次性调试过程与猜测；与既有条目重复时不加。
4. **同步**：本文件位于仓库内（`<项目根>/.dsh/skills/`），更新后随常规 commit/push 提交，
   技能内容即随仓库版本化。
