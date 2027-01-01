# dsh-vscode-mode

[![npm version](https://img.shields.io/npm/v/dsh-vscode-mode?logo=npm&label=npm)](https://www.npmjs.com/package/dsh-vscode-mode)
[![GitHub release](https://img.shields.io/github/v/release/Lenonss/DSH_VsCodeMode?label=release)](https://github.com/Lenonss/DSH_VsCodeMode/releases)
[![CI](https://github.com/Lenonss/DSH_VsCodeMode/actions/workflows/ci.yml/badge.svg)](https://github.com/Lenonss/DSH_VsCodeMode/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/Lenonss/DSH_VsCodeMode)](LICENSE)

> DSH 上的**类 VSCode 编码体验**：Monaco 文件编辑器 + Agent 差异审查 + LSP 智能。
> 由 `@dsh-external/dsh-edit-review` 重构而来。

![同屏工作台：中央 AI 对话、右侧 Monaco 编辑器与底部差异操作条](docs/screenshots/workbench.png)

- 📝 **同屏编辑**：DSH 0.4.0-rc.1+ 官方右侧 Sidebar，AI 对话与文件编辑同屏
- 🔍 **差异审查**：只追踪 AI 文件工具真正改过的文件。AI 一动文件就开窗，窗口内 Unity、脚本、编辑器保存的改动都并进同一条差异；Keep / Undo 处理完就关窗，之后的改动不再冒记录。状态持久化重启不丢，同工作区所有对话共享列表与决定。
- 🧠 **LSP 智能**：转到定义 / 查找引用 / Peek 多结果选择 / 智能补全（注释索引）/ 签名帮助
- 🐞 **断点调试**：DAP 桥通用化，行内断点、`.dsh/launch.json`、四段调试面板
- ⌨️ **命令面板**：`Ctrl+Shift+P`，19 条命令开箱即用，可编程扩展

**安装**：`npm i dsh-vscode-mode`（需 DSH 0.4.0-rc.1+，装完重启 DSH）→ 详见[安装](#安装)。

**能力速览**

| 场景 | 你能得到什么 |
| --- | --- |
| 同屏编码 | 中央对话 + 右侧 Monaco，官方 Sidebar 多标签 / 分栏 / 浮出 / 全屏 |
| 审改动 | 只追踪 AI 动过的文件：开窗合并、关窗后不再记录；行内红绿差异、Keep / Undo、重启不丢 |
| 懂代码 | LSP：定义 / 引用 / Peek / 补全 / 签名帮助，按文件语言自动选后端 |
| 调问题 | DAP：断点、调用堆栈、变量、监视、调试控制台 REPL（Lua attach / .NET） |
| 管文件 | 活动栏 + 资源管理器 + 右键菜单 + 工作区搜索 + SVN 状态徽标 + 远程下载 |
| 看文档 | Markdown 预览、HTML 网页预览（官方渲染器）、HTML 计划页、HTML 结果页、PDF 注释编辑、Excel 基础编辑、只读数据预览、GLB/FBX/OBJ 3D 模型预览与音频/视频播放 |

## 目录

- [特性](#特性)
- [安装](#安装)
- [使用指南](#使用指南)
- [配置](#配置)
- [截图](#截图)
- [开发](#开发)
- [常见问题](#常见问题)
- [更新日志](#更新日志)

## 特性

### 1. 侧边栏文件编辑（推荐形态）

检测到 DSH 0.4.0-rc.1+ 官方右侧 Sidebar（`ctx.sidebarRightTabs` / `ctx.sidebarRight`）时，
编辑器注册为官方侧边栏 Tab，AI 对话（中央）与文件编辑（右侧）同屏，支持官方
多标签 / 分栏 / 浮出 / 全屏，打开路由即开即展开，官方引导页提供入口。

- **形态优先级**：官方 Sidebar > [dsh-better-sidebar](https://github.com/omdsh-dev/DSH-better-sidebar)
  （桥已归档，仅作旧版回退）> 中央文件编辑页签（零新依赖完整可用）；
  编辑器顶部与设置页「兼容性」子 Tab 给出对应引导。
- **文件链接（DSH 0.1.5+）**：聊天 / 文件树链接经官方 `ctx.sidebarRight.openResource`
  直达右侧栏；「文件链接使用工具」为 自动 / VSCodeMode 时以 extension 档认领
  `dsh-resource://file/**`（Monaco 打开，含行号定位），为「官方侧边栏」档时走
  官方文本查看器；畸形地址自动回落官方查看器。
- **文件页签**：脏点 / 关闭 / 「+」打开 / 右键菜单 / 固定（📌 排最前、隐藏 ×、
  随工作区持久化；**固定 = 保护**，批量关闭永不误关固定页签）。
- **页签数量上限**（通用设置 `maxOpenEditors`，默认 10，**0 = 不限制**）：超限时自动
  关闭**最久未使用**的页签；固定页签与当前活动页签受保护，脏页签在关闭前静默落盘。
- **页签栏滚轮横滚**：页签栏溢出（出现水平滚动条）时，鼠标滚轮（含触控板纵向手势）
  直接横向滚动页签栏；不溢出时不接管，`Shift+滚轮` 沿用浏览器原生横滚。
- **页签右键菜单**（对齐 VS Code）：添加到对话 / 关闭·关闭其他·关闭右侧·关闭已
  保存·全部关闭（`Ctrl+F4` 关当前）/ 复制路径·复制相对路径 / 在文件资源管理器
  （视图）中显示。关闭前未保存页签静默落盘；浏览器无法实现的条目（向右拆分 /
  新窗口）不提供。
- **工作区搜索填充**：编辑器有选中时执行「工作区搜索」（当前键位见官方快捷键目录），
  选中文本自动填入搜索框并立即搜索（多行选区取首行；填入后全选，便于直接改写）。
- **Markdown 预览**（v0.5.3）：打开 `.md` / `.markdown` 后，工具栏「预览」按钮、
  `Ctrl+Shift+V` 或命令栏「切换 Markdown 预览」切入 GFM 渲染（标题/列表/表格/代码块/
  引用/KaTeX），「以源码打开」切回编辑。渲染走官方 `MarkdownText` 原语，零新增依赖、
  自动跟随 DSH 主题；旧版 DSH 缺该原语时降级为纯文本预览。活动文件不是 Markdown 时
  不吞 `Ctrl+Shift+V`（保留「粘贴为纯文本」）。
- **HTML 网页预览**（v0.31.0）：`.html`/`.htm` 默认仍是 Monaco 源码编辑；路径栏「预览网页」、
  `Ctrl+Alt+V` 或命令栏「预览网页（官方渲染器）」在官方右侧栏打开 HTML 预览页签。渲染交给官方
  `dsh-client-ui-sidebar-documentpreview` 的内置 html body（沙箱 iframe；静态模式 DOMPurify + CSP，
  开 设置 → 通用 → 开发者工具 后执行脚本并内联相对 CSS/JS）。会话文件链接的 `.html` 由插件让位给
  官方渲染；旧版 DSH 无该渲染器时预览入口禁用、文件仍进文本编辑，绝不把源码送进纯文本查看器。
  相对图片不加载（官方只内联 script/link），需用 data URI。
- **HTML 计划模式**：`/html-plan [任务]` 进入一个独立模式（与官方计划模式同级、互斥）。
  宿主注册 `html-plan` 会话投影、两条系统提示规则（`html-plan:policy` 首次进入后常驻并限定「只在活跃时适用」，
  `html-plan:status` 每请求按活跃状态切换）与退出工具 `exit_html_plan_mode`；审批走官方 `userQuestions` 的
  `plan-review` 通道，批准或 `/html-plan off` 离开模式，重启/分叉随会话日志恢复；普通 `/plan` 完全不受影响。
  输入框底部工具行（`conversation.input.left`）在模式活跃时显示「HTML 计划模式」chip，点击即执行 `/html-plan off`。
  计划签渲染 HTML 页：主流程改为 AI 只交 PlanSpec v1（`exit_html_plan_mode({ slug, spec })` 直接生成并派生审批文字，
  或 `html_plan_page({ slug, spec })` 预览），生成器校验字段、写出 `plans/<slug>/plan.html` 和 `plan.spec.json`；
  字段错误按数据路径返回，校验失败不写文件。页面支持主张树、提示、代码/文案引用、流程/状态机、数据结构与受控原型块，
  修改时沿用原 slug 重新生成并只覆盖带生成标记的页面，不覆盖手写页。插件打开页签时仍用 `pack.mjs` 打包；
  旧 Markdown 提交与手写 `plan.html` 保持兼容，仍失败时回落 Markdown 计划预览。
  页面视觉改为墨白校样风格（独立深色配色、强调蓝只标操作与待决定、SVG 图标、阅读进度、目录与决策卡），
  并跟随 DSH 当前明暗主题。随包技能 `dsh-vscodemode-html-plan` 提供 PlanSpec/图示/原型写法与
  `ui-design-baseline` 设计规则，运行时按上游 html-plan 的 MIT 许可 vendor（作者 Thariq Shihipar，
  见 `skills/dsh-vscodemode-html-plan/LICENSE`）。
每张计划页在标题下方、主张树之前固定显示「做完你能得到什么」收益模块：结构化计划写进 `gains` 字段，
标准页从 Markdown 的 `## 做完你能得到什么` 小节生成，作者页用 `<doc-gains>` 编写，内容只写读者做完计划能得到的结果。
缺少该小节的计划正文会被 `exit_html_plan_mode` 拒绝；`pack.mjs --lint-only` 对缺少或内容为空的
`doc-gains` 报错，打开旧计划页时的自动打包保持兼容。
  已有代码/文案用 `ref` 围栏或 `<doc-code>` / `<doc-text>` 只写位置，插件在打开页面时从工作区读取原文；
  长引用默认折叠、超限显示错误卡，作者页带引用时不走缓存，文件改动后重新打开即可看到最新内容。
  附件：`/html-plan` 把图片/文件复制到 `plans/<slug>/assets/`，页面用 `<doc-attach>` 引用，自动打包内联成 data URI。
  打包失败自动修复（默认开启，设置页「AI 配置」可关）：宿主把作者页源码和打包报错交给 DSH 辅助模型的
  「计划页修复」任务（`auxiliary-model-html-plan-repair`，在「设置 → 模型 → 辅助模型」里选模型），最多修 2 次；
  修复版只在系统临时目录重新打包，通过后才备份原页为 `plan.html.bak` 并写回原文件。修复失败时页签改用标准页显示，
  并保留「重试修复」按钮（手动重试只试一次，不受开关影响）。
- **HTML 结果展示**：AI 要输出较长结果、报告、对比清单，或请用户确认验收内容时，使用随包技能
  `dsh-vscodemode-html-result` 并调用 `html_result_page({ slug, title?, spec })`。模型只交 ResultSpec v1
  （`title`、`blocks`、可选 `decisions` 确认问题、`summary`、`lang`、`pageScript`），生成器校验后写出
  `results/<slug>/result.html`、`result.spec.json` 和同目录 `runtime/`，字段错误按数据路径返回且不写文件；
  只覆盖带 `data-result-generated="1"` 生成标记的页面，不覆盖手写页。工具成功后客户端在编辑器的
  「结果页签」自动打开页面（只读，复用计划页的打包与 iframe 渲染，不显示计划模式的审批按钮）；
  页面里的确认卡和回复条可把「确认验收」或修改意见作为普通消息发回当前会话，发送失败时可填入对话输入框。
- **DSH 计划模式接入**：工作区 `plans/`、DSH `.dsh/plans/` 下的 Markdown 计划文件，
  以及成功生成且以 `# 计划：` / `# 计划:` 标题显式关联的 Markdown，默认以预览打开；
  指定行号的链接仍进入源码定位，普通 Markdown 的既有打开方式不变。
  当前会话成功写入/修改计划文件、提交完整计划后自动打开预览；刷新、历史翻页、重连和
  切换会话不会重播旧计划。官方「打开计划」及待审批计划同样转入文件编辑器的只读计划
  页签（最多保留 32 份，退出编辑器后不持久化虚拟正文），不写磁盘、不接入 LSP/SVN/保存；
  审批仍使用对话中的官方控件。打开失败可点击「在官方计划查看器打开」，不影响原审批。
  缺少官方 Sidebar/计划服务的旧版 DSH 保留原查看器；自动生成检测需要 Session 事件源。
- **3D 模型预览**（v0.59.0 起支持 OBJ）：打开 `.glb` / `.fbx` / `.obj` 后进入只读 3D 页签，支持左键拖动旋转、
  滚轮缩放、右键拖动平移、重置视角、线框、自动旋转和内置动画片段播放；显示网格数、三角面数与动画数。
  OBJ 会读取 `mtllib` 指向的同目录 `.mtl` 与贴图，缺少 MTL 时仍显示基础几何体；`.mtl` 本身按普通文本打开。
  模型页签不进入文本编辑、自动保存或文本差异流程，切走或关闭时释放画布与贴图资源。
  模型引用的同目录贴图、材质库和 `.bin` 文件经受限路由读取（拒绝目录穿越、符号链接逃逸、网络地址和非白名单文件），
  缺失时给出提示；单模型读取上限为 `256MB`。查看器 `lib/client.model.js` 按需加载，不影响普通文件打开速度。
- **音频/视频预览**：打开 `.mp3`、`.wav`、`.ogg`、`.m4a`、`.aac`、`.flac`、`.opus` 音频或 `.mp4`、`.m4v`、`.mov`、`.webm`、`.ogv` 视频后进入只读播放页签，使用浏览器原生控件播放、暂停、拖动进度、调音量和全屏（视频）。媒体经宿主 `/edrv/media` 的 Range 分片路由流式读取，不把整文件载入内存；切走或关闭页签时停止播放并释放解码器，浏览器不支持的文件编码会显示错误提示。设置里的「原生预览文件类型」若保留旧版默认的音视频后缀会被自动忽略，不会把已支持媒体让给官方不可预览页。
- **Monaco Editor**：语法高亮 / 行号 / `Ctrl+F` / `Ctrl+G` / `Ctrl+S` /
  700ms 防抖自动保存；顶部工具栏显示 路径 / 语言 / Ln,Col / 保存状态，提供
  差异 / 侧边栏 / 刷新入口。
- **导航历史**：后退 / 前进跨文件恢复焦点位置（工具栏 `←`/`→`、`Alt+←/→`、
  `Ctrl+Alt+-` / `Ctrl+Shift+-`、鼠标侧键 XButton 均可触发）；后退后新导航
  自动清空前进栈。

### Univer Office 可选联动（开发中）

安装并启用兼容的 `dsh-univer-office` 时，`.xlsx`、`.docx`、`.pptx` 可进入副本导入流程，`.univer` 在文件页签内展示 Viewer；CSV/TSV 通过右键「使用 Univer 编辑副本」显式进入。未启用或接口不兼容时不显示联动入口，既有 Excel 基础编辑与其他 Office 打开方式保持不变。不会自动安装、启用或升级 Univer。

- 完成当前会话的 Viewer 安全确认后，Office 打开会自动在工作区 `.dsh/cache/dsh-vscode-mode/univer/v1/` 中创建容器和 draft，不再要求输入副本路径。相同源内容复用已有缓存及编辑；源文件变化时保留旧缓存并提示，可显式「导入源文件新版本」，不自动覆盖或合入。失败记录保留，不盲目重放未知导入。
- 「设置 → VSCodeMode → 通用 → Univer 工作区缓存」显示当前工作区的受管理条目、体积和状态，可勾选并二次确认清理。缓存可能含唯一未导出的编辑，删除不可恢复；导入/其他进程操作中、版本变化、未知文件或运行中 Gateway 潜在占用均跳过，不自动停服务。只读不能清理。不会删除源文件、手动副本或自建 `.univer`。
- 缓存不参与自动TTL/容量清扫。建议按项目需要忽略上述专属目录，插件不会自行修改 Git/SVN 忽略规则。旧版本生成在源文件旁的副本不自动迁移。
- Viewer 仅适合可信单用户环境。Univer 0.4.0 上游代理不提供完整的逐会话/工作区隔离；安全确认不改变沙箱权限，URL 参数不是权限凭据。只读或无法确定策略的会话不加载 Viewer。会话切换或刷新后重新确认。
- `.univer` 不作为文本读写，Ctrl+S 不会导出或合入；已有 Excel 未导出编辑不自动迁移。关闭页签不代表合入、丢弃或撤销上游连接权限。
- 变更总览单独展示本会话已发现的 Univer 草稿，不扫描全工作区，不参与代码批量采纳/撤销。预览和语义审阅复用 Univer，确认/丢弃由用户在其界面操作。
- 当前适配目标为 Univer Office 0.4.0；依赖其可选 Host 服务结构和浏览器状态接口。会话 `cd` 后超出初始作用域不支持内嵌；缺少能力、鉴权失败和服务停止会分别提示，不直连 Gateway 绕过。

### Excel 基础编辑（v0.21.0）

- `.xlsx` 在文件编辑器中打开，支持多工作表、文本/数值/布尔值/日期、基础样式、行高列宽与合并单元格；公式限普通引用及 `SUM` / `AVERAGE` / `MIN` / `MAX` / `COUNT`。
- **只导出副本，不写原件**：使用「基础 · 导出副本」发起浏览器下载；`Ctrl+S`、自动保存和批量关闭均不会将 Excel 当文本写回。下载不表示浏览器已保存成功，也不会清除编辑脏标记。
- 「高级 · Excel / WPS」通过官方 Host 打开原件；未导出编辑不会自动带入高级应用。存在编辑时先询问打开原件、导出或取消。
- 宏格式 `.xlsm`、旧格式 `.xls` / `.xlsb` 不进入基础编辑。含图表、透视表、保护、复杂公式或其他未支持结构的 `.xlsx` 仅提供只读数据预览，禁止编辑和导出；损坏、加密或超预算文件拒绝解析。
- 编辑在当前页面的会话/文件范围保留，切换会话或视图不自动丢弃；关闭脏文件必须明确放弃，外部修改/删除不覆盖编辑。**不承诺刷新、崩溃或 DSH 重启后的恢复**，离开前请导出并确认下载。
- 资源上限：压缩文件 20MiB、单部件解压 32MiB、累计解压 100MiB、50 张工作表、200000 个已用单元格；不支持的导出编辑会报错，而不是静默剥离。

### 2. 命令栏与指令系统（v0.2.0）

`Ctrl+Shift+P`（或 `F1`）唤出 VS Code 式命令面板：输入即过滤（中文 / 分类 /
命令 id 均可命中），`↑↓` 选择、`Enter` 执行、`Esc` 关闭，每行显示 命令名 /
分类 / 当前键位；需要打开文件的命令在空编辑器时自动隐藏。

- **单一数据源**：命令目录（`ui/commandCatalog`）驱动命令栏和官方快捷键目录；
  键位查看/改绑统一走 DSH 官方快捷键配置（设置 → VSCodeMode → 通用 →
  「打开官方快捷键配置」，或 `Ctrl+/`），插件不再自建录键界面，绑定由官方服务持久化。
  旧版 DSH 没有该服务时继续使用原有窗口按键派发，旧 `keybindings` 设置仍可生效。
- **开放注册表**：`window.__edrvCommands__` 暴露 `register()` 注册命令；插件
  不再提供独立的运行时键位注册，改用 DSH 官方 shortcuts 配置。
- **开箱 20 条命令**：保存 / 快速打开 / 在文件浏览器中打开 / 显示所有命令 /
  切换侧边栏 / 工作区搜索 / 切换 Markdown 预览 / 后退·前进 / 上下页签 / 关闭当前页签 /
  上下编辑行 / 转到定义 / 查找引用 / 触发 AI 补全 / 配置代码片段 / 插入代码片段 /
  选中内容加为引用。

### 3. 代码片段（v0.3.0，VS Code 兼容）

支持 `.code-snippets`：`Ctrl+Shift+P` →「代码片段：配置代码片段」打开**居中浮窗**
（现有片段文件列表 + 新建入口），在 Monaco 中按普通文件编辑（JSON 高亮 /
保存即生效 / 支持 `scope` 字段）。

- **两处片段库**：全局 `~/.dsh/snippets/`（所有项目）+ 项目
  `<工作区>/.dsh/snippets/`（随仓库共享）；文件名即生效语言
  （`lua.code-snippets` → 仅 lua，`global.code-snippets` → 全语言），
  新建时可选生效语言。
- **IntelliSense 补全**：编辑 `.lua` 等文件时 `prefix` 自动列出（片段图标 +
  `body` 预览，`Tab` / `Enter` 展开，`$1` / `${2:默认值}` 占位符与 `$TM_*`
  变量可用）；也可「插入代码片段」按语言筛选插入光标处。
- RPC：`snippets.list/read/save/remove/entries`；保存后自动刷新补全缓存。

### 4. 快捷引用（v0.3.0）

选中内容后 `Ctrl+U` 把选中行范围加为**引用**（送入对话上下文，等价 VS Code 的
「Add Selection to Chat」）；无编辑器 / 无选中时该键位不吞键，正常输入不受影响。
（v0.3.1 修复可用性判定：改用与输入实现无关的 `.edrv-editor-row .monaco-editor`
判据，替换被 Monaco EditContext 输入通道取代的 `textarea.inputarea` 探测。）

- **插入点跟随输入框光标**（`caretSpan()`；无光标信息回落文档末尾，选中区域插在
  选区右边界而不替换），修复「连续添加多个引用时既有 chip 被销毁并重复为纯文本」。
- 通道被拒时降级为就地纯文本（保留既有 chip 与正确分隔空格）；两条通道都不可用
  则不写任何内容并提示重试。

### 5. LSP 智能（编辑器内）

`F12` / 右键「转到定义」、`Shift+F12`「查找所有引用」、`Ctrl+点击` 引用导航、
`Ctrl+hover` 可导航标识符下划线提示。v0.4.2 起统一委托完整 Monaco 原生命令：
**多结果弹 Peek 让用户选**，单结果直跳，取不到定义自动降级「转到引用」。

- **智能补全**：输入 `.` / `:` / `(` / `[` 自动弹出候选（`Ctrl+Space` 手动触发）。
  EmmyLua 的注释索引（`---@class` / `---@field` / `---@type`）会被解析为真实的成员列表，
  即对 `---@class` 标注的实例打 `p.` 能列出注解声明的字段/方法；候选项带类型图标、
  弃用标记与片段展开（`${1:占位}`）。文档走 `completionItem/resolve` 惰性拉取，列表响应保持轻量。
- **关键字与注解类型补全**（v0.11.0）：LSP 服务器没有返回候选时补齐 Lua 保留字
  （`local` / `function` …，`luaReservedWords`）；`---@type` / `---@param` 等注释内的基础类型
  （`number` / `string` …）即使在运行中 `quickSuggestions.comments='off'` 也会自动弹出；
  是否请求补全候选按适配器能力位裁决（`completionCap`）。
- **成员回退补全**（v0.11.0）：EmmyLua 没给出成员列表时按当前作用域推导可用成员
  （`memberScope`），补全不再空白。
- **签名帮助**：函数实参处（输入 `(` / `,`）显示参数签名并按当前实参高亮；
  多签名可切换。
- 定义查找带降级链（definition → declaration → 引用推导）；参数 / 局部变量
  （`this`、`pTarget` 这类）同样能跳到声明。
- **C/C++（clangd）**（本版新增）：自动发现 PATH、Homebrew（`brew install llvm`）与
  Xcode / CommandLineTools 里的 clangd，定义、声明、引用跳转与 hover 都走它；状态栏语言段
  显示 `LSP cpp`。**精准跳转依赖编译数据库**：clangd 会从文件所在目录逐级向上找
  `compile_commands.json` / `compile_flags.txt`，都没有时可在工程或工作区根放一份
  `.clangd`，用 `CompileFlags.Add` 补上 `-I` 与 `-std`——否则头文件解析失败，跨文件跳转会退化
  （实测会跳到同文件里的无关行）。
- 相关踩坑与修复见 [常见问题](#常见问题) 第 1–4 条。

### 6. 差异审查（核心能力）

差异来源由**差异追踪窗口**统一管理：AI 用文件工具真正改动某个文件时开窗，基线取这次写前
的磁盘内容；窗口未关之前，该文件被 Unity、脚本或编辑器保存继续改，全部并进同一条差异；
用户 Keep / Undo 处理完（或内容回到基线）就关窗，之后的改动不再生成记录，直到 AI 再次
改动该文件。没有开窗的文件不产生任何待审记录。

- 编辑器未打开 → 差异角标和总览；打开文件后 → 文件内增删区域、↑↓ 定位与
  Keep / Undo。无法唯一映射到当前内容的历史块仍可查看，但不会标在猜测的位置。
- 官方 `workspaceChanges` 快照只保留当前开窗的文件：Unity 在回合内自己改的文件不再
  借官方摘要冒出来；官方记录仍按工作区 SQLite 落库，切换历史时可见。
- **Keep** 只改变审查状态，不写文件；支持整条记录或单块处理，尚有 pending 块时
  文件仍在待审列表。文件级动作不暗中处理同路径的其他轮次。
- **Undo** 需要与差异一致的独立原始字节证据。写回校验当前内容、文件版本及操作日志，
  保留 BOM、行尾和末尾换行；脏缓冲、版本竞争或内容冲突时拒绝覆盖，不把失败当作成功已审。
  没有受控删除能力的新建文件等场景不强行启用。
- 窗口状态（基线、当前内容、开窗时刻、块判定）存在工作区 SQLite：宿主重启、插件重载、
  Web/桌面切换后仍在；重启后第一次列表面板或校准会把开窗文件与磁盘对齐，补齐离线期间的改动。
- 升级到 v0.39.0 时一次性清空旧待审、官方快照与旧工具活跃记录（不做同步整库备份），
  从零开始按窗口模型重新记录；归档批次保留。
- Web 与桌面两端共享同一工作区库，**两端都要升到 0.39.0**：只升一端时旧端仍按旧逻辑写行，
  新端会把没有 `opened_at` 的旧行按已关窗隐藏，两端看法不一致。

> v0.20.1 已完成重启后真实 GUI 的文件/块级审查与安全拒绝验收。Keep All / Undo All
> 已接入全部分页；批量 Undo 不是跨文件原子事务，遇冲突停止，已完成项不会自动恢复。

### 6.1 累计基线待审（对齐 dsh-diff-approval）

在保留现有面板的前提下，把待审内核换成**累计基线投影**：行为参考
[dsh-diff-approval](https://github.com/9087/dsh-diff-approval)（基线
`a661a7a31583057c8ba8bbeb73721a9b3ee0c57e`，MIT，Copyright (c) 2026 Wu Zhiwei），
只借用语义与内核，不引入它的界面资产（Markdown 预览、并排视图、字体子集、悬浮卡片）。

- **一条目一文件**：每路径只有一条待审条目，`oldText` 是最早基线、`newText` 是最新内容。
  同文件多次写入按更新时间折叠，基线取较早来源、内容取较晚来源，`sessionIds` 取并集；
  于是 A→B→C 显示 A→C，A→B→A 折叠归零（严格字节相等，不做 BOM/换行归一化）。
- **创建身份**：`earlierVersion: 'none'` 表示基线是"文件不存在"。写入推进基线即结束创建
  身份（转为 `'file'`），此后再 Revert 是写回而不是删除。
- **判定粒度**：块、行区间、文件、全部。**Keep 只推进投影、零写盘**；Revert 才写回文件，
  新建条目整条 Revert 等于删除该文件。块身份由当前差异现场推导，不依赖落库状态。
- **判定安全**：Revert 先按 `stat → read → stat` 确认内容和版本一致，再走
  `replaceIfVersion` 并写后读回；缺失重建使用 `createIfAbsent`。新建文件回退通过
  provider `deleteFile` 传递版本、取消信号和会话沙箱策略，旧 Host 缺能力时安全拒绝，
  不回落宿主直删。读回失败不按缺失处理、不提交决定。内容与投影不一致、
  条目已解决、行区间歧义时拒绝并给出原因码（`revision-mismatch` / `diverged` /
  `settled` / `unknown-block` / `no-block` / `ambiguous-block`）。
- **撤销/重做**：判定入 `pending_history`（游标模型，撤销后重做回到同一状态），
  幂等由 `operationId` 保证；决策栈跨重启保留（上游只在面板打开期间保留）。
- **差异来源**：对 `edit` / `write` / `str_replace_editor` 环绕工具执行读取真实前后字节；
  `apply_patch` 通过可选官方解析器枚举全部源/移动目标，再逐目标独立取证。结果中的
  `before:null` 不作为新建依据；部分成功只记录实际观测到的变化，unknown/畸形结果提供诊断。
  缺少 raw byte 能力、二进制、无可信基线或超限时不伪造可撤记录。UTF-8 BOM 和行尾按字节保留。
  dsh-ops 写工具同样环绕采集：`ops_edit_file` / `ops_write_file` / `ops_remove` 按 `arguments.path` 取证，
  `ops_copy` / `ops_move` 追加 `arguments.to`（源删除 + 目标新增各一条）；`ops_replace` 目标执行前未知，
  先按字面量 `pattern` 在替换作用域（`path`，glob 相对该作用域）内预读候选，最多 16 个文件，
  执行后用回执 `items` 对齐——回执完成却没预读到的路径只记采集诊断，绝不伪造基线；
  `dryRun` 预览不预读也不出条目。`bash`、代码生成器与 MCP 直接写盘不开新窗口，也不再进审查
  （这是 v0.39.0 的明确取舍：宁可漏收脚本产物，也不把 Unity 自己的改动记成待审）。
- **差异精度**：行差异先裁公共前后缀，再按两侧唯一出现的相同行做锚点递归切分，
  只在足够小的窗口内做 LCS；千行文件上的少量/分散改动按真实位置成块，不再因
  单元格上限整段替换。只有窗口内确实没有可匹配行时才整段替换并标 `coarse`；
  同时修正多 hunk 的 `oldStart/newStart` 行号（此前每块会多偏移一个上下文长度）。
- **采集诊断**：进程内按工作区最多 50 条、全局最多 500 条；会话/插件释放后清理，Host 重启不保留。
  它不替代官方持久化采集完整性记录，也不绕过写回内容和 provider 原子版本守卫。
- **采集作用域**：写前冻结当前 `workingDirectory`、provider 与目标；写后读回完成才释放
  同目标占用，卸载后不上报。只修正新采集，不自动搬迁历史目录归属错误的记录。
- **外部改动**：只有开窗中的路径会被跟随：文件被外部改写时，新内容折进同一条差异
  （基线不动、标未读），文件缺失时条目转为 `missing`；没开窗的路径直接丢弃，不建档、不记缺口。
  编辑器保存同样折入，但来源标为编辑器，Undo 前需要确认。
- **判定入口**：差异直接画在编辑器里，块级 Keep/Undo 用行内药丸；文件级 Keep/Undo
  在差异栏上。详情面板与批注（含「让 AI 应答」）已移除——判定与保持/撤销只走这两处。

与上游的有意偏差：

| 项 | 上游 | 本插件 | 原因 |
|---|---|---|---|
| 条目键 | 全局裸路径 | 工作区 + 路径 | 多工作区同名文件不能互相覆盖 |
| 文本存储 | 内存/全量 JSON | SQLite，有大小上限 | 大文件不拖垮 Host，超大只按时间戳比较 |
| Revert 写回 | 无条件写 | 稳定快照 + provider 版本守卫 + 写后读回 | 原子守卫依赖 provider 契约，缺版本拒绝写入 |
| 撤销栈 | 仅面板打开期间 | 持久化到 SQLite | 重启后仍可撤销上次决定 |
| 界面 | 自带整套 UI | 复用现有面板 | 保留本插件视觉与交互 |
| Perforce | 支持 | 支持，但只有假 shell 单测 | 本机无 p4 客户端，无法真机验证 |
| 新建文件 Revert | 删除文件 | provider 受控删除，内容与版本双检查 | 继承沙箱策略；旧 Host 缺删除能力时拒绝 |

数据与迁移：新增 `pending_*` 表，`SCHEMA_VERSION` 递增并用 `PRAGMA table_info` 判缺列后
`ALTER TABLE`。v7 会加 `tracking` / `opened_at` 两列并清空旧待审条目、旧官方快照与旧工具活跃行
（不做同步整库备份，避免大库上堵住事件循环）；归档批次保留。路径被待审投影接管后，旧 sidecar
写入口（`edrv.accept` / `edrv.reject` / `edrv.decideBatch` / `edrv.missingDecide` 等）直接拒绝，
避免双权威。

### 7. Monaco 离线分发

`assets/vendor/monaco` AMD 构建随包发布，经 `/edrv/vendor/*` 前缀路由全离线可用。
版本锁定 `monaco-editor@0.42.0-dev-20230906`（commit `e7d7a5b0`），用
`node scripts/vendor-monaco.mjs [--force]` 从 npm registry 复现铺入
（版本 + commit 双重断言，防静默换错构建）。

- v0.4.0 起为**官方完整构建**（`referencesController` / `peekView` / `gotoSymbol`
  齐备），修复「查找引用完全没反应」；本地化只保留英文基线 + 简体中文
  （`KEEP_NLS`），`sourceMappingURL` 铺入时剥离（官方指向未分发的 `min-maps/`）；
  构建后 vendor 约 10.3MB（替换前 21.5MB）。

### 8. PDF 浏览与编辑（v0.1.55）

打开 `.pdf` 在编辑区页签内直接浏览（连续滚动 / 翻页 / 缩放 / 文本选择，
cmaps 支持中文渲染）；工具条进入注释编辑：✎ 文本框 / 🖌 画笔 / 🖍 高亮，
`Ctrl+S` 或 💾 保存把批注写回原文件（`pdfDocument.saveDocument()` →
`edrv.saveBinary` base64 回写，工作区边界 + 32MB 上限约束）。

- 引擎离线 vendor 于 `assets/vendor/pdfjs`（build + viewer + cmaps +
  standard_fonts，约 5MB），经 `/edrv/vendor/pdfjs/*` 分发；升级用
  `node scripts/vendor-pdfjs.mjs [版本]`。
- 借鉴开源 [pdf.js](https://github.com/mozilla/pdf.js)（Apache-2.0）。
- **能力边界**：注释级编辑（开源方案不支持无损改写既有正文文字）；加密 PDF
  暂不支持。

### 9. 文件管理侧边栏（类 VSCode 活动栏 + 面板）

编辑器内嵌活动栏 + 可拖拽调宽面板区；首期「资源管理器」= 懒加载目录树
（展开实时读取、点文件打开、差异角标、活动文件高亮、`edrv:refresh` / 手动 ⟳，
可通过命令栏切换显隐并持久化），侧栏形态默认收起以节省面板宽度。

- 拖拽调宽下限 = 最小宽度（默认 300，设置 → VSCodeMode → 通用「编辑器」
  可调 180–560），拖拽低于最小宽度自动收起。
- 面板经注册表装配（`ctx.provide('edrvSidebarPanels')`），新增面板只加一条注册，
  不改编辑器布局。
- **资源管理器右键菜单**（v0.7.0，对齐 CodeBuddy 参考图，区分文件 / 文件夹 / 根空白区）：
  - 文件：打开方式…（已注册打开器中选择）｜ 在文件资源管理器中显示 ｜ 添加引用
    到对话 ｜ 剪切·复制 ｜ 复制路径·复制相对路径 ｜ 重命名…·删除 ｜ SVN 组。
  - 文件夹：新建文件…·新建文件夹（名称支持 `a/b.c` 嵌套）｜ 在文件资源管理器
    中显示 ｜ 添加引用到对话·在文件夹中查找…（搜索面板带目录过滤）｜ 剪切·复制·
    粘贴（剪贴板空时灰显）｜ 复制路径·复制相对路径 ｜ 重命名…·永久删除 ｜ SVN 组。
  - 根空白区 = 文件夹菜单去掉全部「仅非根」项；参考图中本架构无法实现的条目
    （在集成终端中打开 / 运行测试 / Build 等）不显示。
  - **下载到本机**（仅远程访问时出现，落在「复制相对路径」与「重命名」之间）：
    文件直接下载原文件；文件夹与根空白区弹出确认框，按需懒加载展开目录树、
    逐级勾选文件后逐个下载（不打包，勾选几个就下几个）。点下载后先选保存文件夹
    （Chrome/Edge 安全上下文下用目录选择器；Firefox/Safari 或非 https 回落浏览器
    默认下载目录并提示），文件按工作区相对路径写入。判定口径与页面的
    远程通道一致（`channelPrefix()` 非空），本机回环页面不显示。
  - 文件管理写操作走 `edrv.fsCreateFile / fsCreateDir / fsRename / fsDelete /
    fsCopy / fsMove`（工作区边界 + 同名拒绝 + 名称校验），删除带确认；重命名 /
    移动 / 删除与开着的页签自动同步（路径改写 / 关签）。剪切·复制·粘贴为应用内
    文件剪贴板（浏览器无系统文件剪贴板，语义对齐 VS Code）。

### 10. 规则管理（v0.1.49 / v0.1.50，参考 Codebuddy）

活动栏「规则」面板，管理 Cursor / Codebuddy 式 `.mdc` 规则文件：「用户规则」
（当前 `DSH_HOME/rules/`，兼容系统用户主目录下的 `~/.dsh/rules/`）与「项目规则」
（`<工作区>/.dsh/rules/`，随仓库共享）双 Tab。`DSH_HOME` 未设置时默认
`~/.dsh`，两个用户目录相同则只读取一次。两处同名规则以当前 `DSH_HOME/rules/`
为准（即使已停用也遮蔽旧规则）；删除当前版本后旧目录版本会重新生效。
新建写当前目录，编辑 / 启停 / 删除旧规则在旧目录原地进行，不自动搬迁；
操作旧规则可能影响其他仍使用该目录的 DSH 安装。

- 每条规则显示 文件名 / 相对路径 / 类型徽标（总是 = `alwaysApply`、自动 =
  `globs`、手动 = 仅索引）/ 描述；右侧常驻 编辑 / 删除 与滑动启用开关
  （只改写 frontmatter `enabled` 行，即时生效无需重启）。
- 新建 / 编辑提供面包屑头部 + 类型下拉与描述 / globs 控件，与原始 `.mdc`
  文本域双向同步（控件改写 frontmatter，文本域回读控件；`enabled` 与其余键
  原样保留）。
- 启用的规则经 host `systemPrompt.section`（order 400）注入每次装配：用户规则
  全局注入，项目规则按会话工作区注入（单条 16KB / 单域 64KB 截断预算；旧版
  DSH 无该服务时自动降级为纯管理 UI）。RPC：`rules.list/read/save/remove/toggle`。

### 11. MCP 管理（官方接管）

DSH 0.4.0-rc.1+ 由官方连接器接管 MCP。设置 → VSCodeMode →「MCP」只剩映射页：一句现状说明、
「打开插件页的「连接器」」按钮，以及官方 `mcpManager` 的服务器状态只读列表，不再有新增、编辑、
启停、删除。会话行的标记与悬浮详情使用官方台账的全局健康摘要（有失败或连接中才出现标记）。
插件不再读项目根目录的 `.mcp.json`，也不再注册 `discover_project_mcp`：
要保留的服务器改到「插件 → 连接器 → 自定义 MCP 服务器」里配，凭据重新填（官方存自己的凭据库）。
官方连接器的界面、表单与授权都由 DSH 自己提供，本插件不复制。0.56.0 起不再支持旧的插件自管 MCP 宿主。

完整配置、迁移与排错见随包 [官方连接器 MCP 技能](skills/dsh-vscodemode-mcp-connectors/SKILL.md)。

### 12. 插件自带技能组（v0.3.3）

一组 `SKILL.md` 随包分发并注册进 DSH 技能系统（自定义 skill provider，
`ctx.skills.registerProvider`）——**装了本插件即可用**，无需手工放到
`~/.dsh/skills`。当前收录六个技能：**`dsh-vscodemode-mcp-connectors`**
（官方 MCP：连接器安装与账号授权 / 自定义服务器字段 / `@deepseek-ai/dsh-mcp-manager/server` 行
写法 / 一个服务器顶多个仓库（`projectPath`）/ 工具名与按需加载 / 状态与排错 / `.mcp.json` 迁移）、
**`dsh-vscodemode-mcp`**（旧宿主插件自管 MCP 的历史文档，0.56.0 起不再提供入口）、
**`dsh-vscodemode-html-plan`**（HTML 计划页：主张树 + 图示 + 决策，运行时按上游
html-plan 的 MIT 许可随包）、**`dsh-vscodemode-html-result`**（HTML 结果展示：用 ResultSpec
生成 `results/<slug>/result.html`，在编辑器结果页签查看并把确认/反馈发回会话）、
**`dsh-vscodemode-test-check`**（`/test-check` 测试验收模式：
验收单 → 带证据的逐条结果 → 可交付快照）与 **`dsh-vscodemode-ui-kit`**
（UI 预制体搭建母版：按项目探测生成项目侧技能与结构库，并把一屏设计渲染成
可拖、可改文字、能回传 patch 的单文件 HTML 设计页）。装载状态见 设置 → VSCodeMode →
「兼容性」→「插件技能组」；编辑 SKILL.md 即时生效（fs.watch → invalidate）。

- **两代 MCP 技能互斥**：`src/skills.ts` 的 `SKILL_GENERATIONS` 表声明每个技能属于哪一代，
  provider 按宿主版本只放其中一套；闸门解析完成后调一次 `control.invalidate()`，
  当前会话的技能目录立即刷新，不用重开会话。

- **命名硬约束**：技能名必须 kebab-case（`/^[a-z0-9]+(?:-[a-z0-9]+)*$/`），
  下划线非法（`@deepseek-ai/dsh-skill` 直接拒绝）；本插件另加前缀白名单
  （不以 `dsh-vscodemode-` 开头跳过并告警，避免污染全局技能命名空间）。
- **frontmatter**：`name`（必填，kebab-case + 前缀）/ `description`（必填，
  模型靠它判断何时加载）/ `whenToUse`（可选）/ `disable-model-invocation`
  （true = 不进模型目录，仅人工显式调用）/ `user-invocable`（false = 禁止
  人工显式调用）；不接受遗留写法 `disableModelInvocation` / `modelInvocable` /
  `userInvocable`。
- **装载与降级**：`ctx.inject(['skills'])` 惰性获取（不写进 `inject` 数组），
  skills 服务缺失时插件其余功能不受影响；服务缺失 / 无 `registerProvider` /
  名冲突 → warn 跳过，不抛错、不影响装配；监听不可用时降级「改动需重载插件」。
- **为什么自研 provider**：开发形态（junction 安装）下官方
  `@deepseek-ai/dsh-skill-filesystem` 按 realpath 解析 import 会
  `ERR_MODULE_NOT_FOUND`（walk 不到 profile 的 node_modules），且每实例会
  多拉 chokidar watcher；自研零新依赖、开发 / 正式形态行为一致、可单测。

### 13. 会话性能管理（设置 → VSCodeMode →「性能优化」）

DSH 启动回放 `~/.dsh/sessions` 全部会话（V8 展开约 10×，可能 OOM）。该子页
提供四项治理手段：

- **盘点**：全工作区会话体积 / 活跃度 / 新旧一览（`edrv.perf.inventory`）。
- **移出归档（可逆）**：巨型 / 旧会话移到 `~/.dsh/sessions-archive`
  （同卷 rename + `.manifest.json`），免重启即从下次启动回放剔除；支持恢复 /
  清除（`movePlan / moveOut / restore / purgeArchive`）。活跃会话一律拒绝移出。
- **压缩调优**：一键把更低 `compaction-basic`（0.6 / 0.12）与 `tool-result-pruner`
  （4096）阈值写入 profile `cordis.patch.yml`（标记块 + 备份 `.bak-<ts>`，可撤销，
  重启生效）；⚠️ 压缩只追加事件、**不重写**已持久化日志——**存量瘦身靠
  「移出到归档」**。
- **会话体积指示器**：对话 header `edrv-perf-size` ≥1MB 显示、≥2MB 琥珀、
  ≥8MB 红，引导「一次任务一个短会话」。
- 治理原则：存量靠归档、增量靠压缩调优 + 短会话习惯 + 体积指示器；packChunks
  （chunk 打包存储）为 DSH 默认开启，无需再配置。

### 14. 外部改动自动同步（v0.4.4）

磁盘文件被外部改动（其他编辑器 / Unity / 脚本 / agent 工具 / 同步盘）后自动
跟进，不必手点 ⟳：

- **观测**：客户端每 1.5s 把已打开页签路径批量交给 host `edrv.versions`
  （一次请求多条 `fs.stat`，标签页隐藏时整轮跳过），与本地版本基线比对；
  文件树对应目录同步失效，客户端按 `edrv:file-changed` 事件去抖强制重列。
- **判定**：版本变化后**必须再比一次内容**（版本令牌含 `ctime`，格式化工具 /
  同步盘的「同字节重写」也会让它变化）；内容一致 → 只推进基线（不重载）；
  内容不同且缓冲**干净** → 自动刷入并提示「已同步外部修改」；内容不同且有
  未保存编辑 → **绝不覆盖**，编辑区提示条三选一（重新加载 / 覆盖磁盘 /
  保留本地）+ 状态栏「⚠ 外部已修改」；文件被删 → 提示「已被外部删除」，
  缓冲保留。
- **保存护栏**：保存带回上次读取的版本令牌，host 用 `replaceIfVersion` 守卫
  写入——磁盘被外部改过时**拒绝保存**并提示「文件已被外部修改」，由用户显式
  选择重新加载或用编辑器内容覆盖；冲突未处理期间自动保存被抑制。
- 老 host（无该 RPC）自动降级为无同步、无护栏，不报错。

### 15. 系统集成（v0.1.53；v0.13.0 更新打开链路）

设置 → VSCodeMode → 通用 →「系统集成」卡片提供文件管理器右键菜单与 Unity
外部脚本编辑器。两者现在共用按 profile 隔离的本机私有 OPEN 请求/ACK 通道，
无需向 launcher 或 Unity 提供 Host Cookie，也不依赖固定 HTTP 端口。

**① 文件管理器右键菜单**

- Windows 提供文件、目录、目录空白处三类入口；Linux 提供 Nautilus 脚本与
  Dolphin 服务菜单；macOS 提供 Finder Automator 快速操作配方。
- **注册和移除必须由用户在设置页显式操作**。插件 reload/更新只升级已注册的
  launcher 文件及配置，保留所选 profile；不会自动重注册或撤销系统菜单。
  卸载插件前如需清理菜单，请先点「移除注册」。
- Windows 优先使用编译后的 C# launcher，缺少编译器时回退 PowerShell；
  POSIX 使用 Bash launcher。三个入口统一调用随包 `dsh-open.mjs` producer，
  从配置读取所选 profile、私有收件箱和运行程序。
- 已打开的客户端可以领取请求并就地打开。需要唤起时，Desktop 使用官方
  `dsh://open` 入口，Web 使用用户选定的完整应用地址（含实际端口和部署子路径）。
  **唤起窗口或领取请求本身不代表打开成功**。

**打开与回执规则**

| 阶段 | 行为 |
|---|---|
| 投递 | producer 将带请求 id、目标 profile、路径和可选行列的 OPEN 请求写入当前用户私有队列 |
| 领取 | 客户端领取带 lease 的请求，按工作区/会话路由到文件编辑器 |
| 确认 | 只有目标路径对应的实际 Monaco model 或预览内容成功就绪，才提交匹配请求与 lease 的成功 ACK |
| 失败/超时 | 返回失败或未确认；不会把一个已展开的空页签视为成功 |

请求按 profile 与请求身份匹配，队列内容受类型、大小、时效和本机权限检查约束；
producer 只承担「打开」请求，不是通用 RPC 代理。旧 `edrvOpen/edrvPaths` URL
参数仍作为兼容入口保留，已不是 launcher 和 Unity 的当前主链。

文件与目录仍按现有工作区路由：工作区内文件进入相应会话；无会话时可创建会话；
目录根据是否位于已注册工作区内选择复用或新建。选择取消会结束该请求。行列定位
与真正加载的目标文件绑定，避免切换文件时把其他 model 的内容当成完成证据。

**② Unity 外部脚本编辑器（内嵌包 `com.dsh.editor` 0.3.1）**

1. 在设置卡片中选择 Unity 项目，执行安装/更新，将随包 UPM 目录复制到
   `<项目>/Packages/com.dsh.editor`；无需修改项目 manifest。
2. 首次安装会自动准备当前 profile 的独立 bridge，并写入本机项目提示
   `<项目>/UserSettings/dsh-editor.ini`；**无需先注册系统右键菜单**。
3. 在 Unity Preferences → External Tools 选择「DSH 文件编辑」。双击文本脚本、
   Console 报错行列或使用打开项目入口，会通过统一 producer 等待 ACK。
4. Unity 的「DSH 桥接配置」可填写绝对路径覆盖自动选择。优先级为：UI 显式覆盖 →
   项目 UserSettings 提示 → 提示缺失时的旧 shell 配置回退；损坏提示会报错，
   不会静默切换到另一个 profile。

UserSettings 提示包含本机 profile 路径，不适合作为团队共享配置。换机器或切换
profile 后应重新安装/更新桥接，或在 Unity UI 中显式指定对应 bridge 配置。

Unity 包保留文本/代码扩展名白名单与用户自定义扩展；Prefab、场景等资产仍交还
Unity 原生处理，不生成 csproj。Unity API 与 EditorPrefs 在主线程使用；后台任务
负责 producer 与 IO。安装目标已有同名目录但不是本包时拒绝覆盖，卸载仅删除该包目录。

- 管理 RPC：`edrv.integration.status/register/unregister`、`edrv.unity.list/add/remove/install`。
- 保存文件仍遵循当前会话沙箱策略；外部打开成功不扩大文件写入权限。
- 当前验证边界：Windows 官方 Desktop 已完成隔离启动与侧栏挂载等检查；Unity
  仅有 C# 编译桩与 9 项 hint 探针，尚未执行真实 Unity EditMode。Linux/macOS
  尚无本轮现场验证。具体完成项与待验收项见 [0.13 发布说明](docs/release-0.13.0.md)。

### 16. SVN 集成（v0.5.0）

底座是 **svn CLI**（跨平台，自动探测 `svn --version` / 工作副本根），
TortoiseSVN（`TortoiseProc.exe`）仅作 Windows 过渡增强：自研能力覆盖后对应官方项自动隐藏。

- **状态与变更**：侧栏「SVN」面板列出工作副本变更（`svn status --xml --no-ignore`），
  按状态着色与字母徽标、changelist 分组、未版本控制 / 忽略项开关、行内右键动作；
  文件树行尾同步显示状态徽标。
- **动作**：更新、刷新变更、与基线比较、加入版本控制、还原（**破坏性动作均带确认**）、
  清理工作副本（默认只清锁）；未覆盖的项回落 TortoiseSVN。
- **原生提交**（v0.31.0）：侧栏「提交…」/ 命令栏 / 文件树与页签右键 / 编辑区右键打开提交对话框——
  按 changelist 分区勾选（未版本控制与 `ignore-on-commit` 组默认不勾）、多行信息 + 最近信息、
  `✨ AI 生成日志`、提交前 `svn status` 重查（只提交仍有变更的路径）、未版本化 `?` 自动 add、
  缺失 `!` 自动 delete（两个开关可在设置关闭，关闭后这些文件进「跳过」不提交）、
  UTF-8 临时文件 + `--encoding utf-8` 提交中文日志、结果区给出新版本号与逐文件动作；
  冲突**不自动解决**，只列路径并提示先更新。
- **agent 工具**（v0.31.0）：19 个 `svn_*` 工具（`svn_status/info/diff/log/blame/list/cat/propget/proplist`
  + `svn_add/delete/revert/commit/update/resolve/cleanup/propset/propdel/changelist`）：会话绑定、
  路径白名单、只读工具可并行、写工具受只读设置拦截，输出统一归一无损 JSON（0.2.x 不会因
  `undefined`/NaN 整次失败）。
- **AI 提交信息**（v0.31.0）：`✨ AI 生成日志` 只分析**提交范围**（未勾选文件不进 prompt），
  首行 ≤72 字符，`plain`（中文「<模块>：<标题>」）/ `conventional` 两种风格；
  结果只回填信息框，**绝不自动提交**。AI 整理新增「建议拆分提交」段：每组带信息草稿，
  「逐组提交…」只预填提交对话框。
- **只读与超时**（v0.31.0）：设置可开**只读模式**（host 拒绝全部写操作 + 客户端置灰）与
  **命令超时倍数**（0.2–20）；服务器不可达（`E170013`）/无版本库（`E210005`）给可读文案
  而不是原始 stderr。
- **页面内非模态浮窗**（v0.15.4）：SVN 更新、日志、统计、补丁、目录对比及智能整理窗口与文件编辑共用浮窗外壳，可拖动标题栏移动、拖动右下角调整大小、点击置顶；窗口外仍可操作 DSH。文件对比独立浮出，不再替换主编辑区，打开其他文件时保留对比；关闭来源于更新窗口的对比时回到同一更新任务。确认与区间选择仍使用模态弹窗，日志快捷键只在日志窗口内处理。
- **更新窗口**（v0.11.0）：`SVN 更新` 打开插件内窗口——实时逐文件列表与动作着色（A/U/D/G/C/E/R）、
  完成汇总（版本号 / 计数 / 耗时 / 截断告警）、按右键目标限定**路径作用域**（只更新该子目录）、
  命令栏 / 文件树 / 页签 / 编辑区右键四入口一致、可取消；运行中任务按工作副本根**去重**且刷新或
  重开弹窗时**重挂附着**同一任务（不重复启动）；被中断的 svn 操作锁住工作副本时识别
  `E155037` 并给出「执行清理」引导（调 `svn.cleanup`，**不自动重跑更新**）。
- **日志弹窗视觉**（v0.11.0）：信息层级、修订序列签名元素、动作语义色归位重做，
  过滤 / 排序 / 多选 / 键盘 / 右键 / 拖拽行为不变。
- **日志弹窗**（对标 TortoiseSVN Revision Log Dialog）：过滤语法（空格=AND / `-` 排除 /
  `+` 纳入 / `!` 取反 / `"短语"` / 正则）、From-To 日期区间、列头排序 + 复位、
  上中下三段布局（列表 / 提交信息 / 变更路径，边界可拖拽）、Actions 徽标、
  受影响路径灰显或隐藏、Copy from 列、右键菜单、`F5` / `↑↓` 键盘、
  多选（Ctrl / Shift）与「比较两个修订」、**Stop on copy**、**Show Range 区间**、
  **Include merged revisions**（`-g`，合并进来的修订灰字缩进）、
  Show All（上限 5000 条，超出用区间取）、Statistics 统计窗（期间 / 按作者 / 按日期）、
  工作副本版号行加粗。
- **并排差异**：`与上一版本比较`（`cat -r REV` vs `REV-1`）、`比较两个修订`（`-r M:N` 方向按选中顺序）、
  `与工作副本比较`、`某版本 ↔ 工作区`，均复用同一差异视图。
- **诊断日志**：统一日志器 + `edrv.dlog.*` RPC + 命令栏「查看诊断日志」，
  排查白屏 / 加载失败时先看它。
- **RPC**：`svn.status / changes / diffBase / revert / add / log / diffRev / diffPair /
  diffWorking / wcRev / cleanup / update / tortoise`；更新窗口新增 `svn.updateStart /
  updatePoll / updateCancel / updateActive`（`svn.update` 保留兼容）；
  v0.31.0 新增 `svn.commitPlan / svn.commit / svn.aiCommitMsg`，`svn.aiPlan` 支持 `paths` 限定分析范围。

> 说明：`plans/`（含对标蓝图与实测结论）为本地开发资料，不入库。

### 17. 断点调试（DAP，v0.6.0）

编辑器内断点调试（DAP 桥通用化：适配器由扩展清单 `contributes.debuggers` 驱动，
不限定语言；Lua 链路复用已装 emmylua 扩展适配器，**零游戏侧改动**）：

- **断点**：编辑器行首点击（或 `F9`）切换断点，红点/灰点（禁用）持久化跨刷新保留；
  鼠标悬停在行首/行号区时显示**半透明预览红点**并切换为手型光标（对齐 VS Code 的 breakpoint hint）；
  侧栏「调试」面板断点列表支持启停复选框 / 删除 / 点击跳转（VS Code 断点视图形态）。
- **断点右键菜单与编辑浮层**（逐条对齐 CodeBuddy / VS Code 内核，文案取自官方中文语言包）：
  空行 → `添加断点` / `添加条件断点...` / `添加记录点...` / `添加触发的断点...`；
  已有断点 → `删除 断点`（`Delete`）/ `编辑 断点…` / `禁用断点`（记录点场景名词自动切换为「记录点」）；
  暂停中额外追加 `运行到行`。「编辑断点…」打开**整宽行内浮层**（View Zone：横跨整个编辑区、
  把下方内容推开，并高亮目标行）：左侧「模式下拉」（`表达式` / `命中次数` / `日志消息` / `等待断点`）+
  右侧**单行输入框**，切换模式时各模式内容独立记忆；`Enter` 确认、`Escape` 取消
  （提示写在输入框占位里）。
- **启动**：编辑区右上浮动工具条选择配置（读取工作区 `.dsh/launch.json`——插件专属文件，
  与 VS Code 的 `.vscode/launch.json` 互不干扰，旧共用文件首次读取时自动迁移过来；类型可用性由
  扩展清单裁决：未发现适配器/入口缺失的类型在下拉置灰并给原因）→ `F5` 启动/继续。
  `emmylua_attach` 按进程名自动附加（复刻 VS Code 扩展的进程枚举语义：窗口标题/进程名包含匹配，
  多候选时工具条切进程选择器明确选择）。
- **命中暂停**：断点命中自动打开对应文件并高亮停帧行；适配器上报 chunkname 由插件工作区
  索引反向映射为工作区文件（`findFileReq` 反向请求应答）。
- **四段调试面板**（活动栏「调试」）：调用堆栈（点击跳转）/ 变量（懒展开树，Variables + ENV）/
  监视（表达式持久化，暂停态求值）/ 断点 + 底部**调试控制台**（REPL 输入表达式即时求值）。
- **实现**：host 半 DAP 桥（`src/dap/*`）spawn 扩展清单声明的 DAP 适配器（`runtime: node`
  跑 js 入口 / 无 runtime 直启原生 exe，清单 `args` 随行），事件经缓冲 + 400ms
  活跃轮询上抛；断点先落 host，适配器就绪（initialized）后全量下发，并按适配器能力位
  发送 `configurationDone` 收尾握手（emmylua 未声明该能力 → 不发，行为不变）。
  `.dsh/launch.json` 配置全量透传给适配器（未识别字段原样保留，`${workspaceFolder}`/`${cwd}`
  已替换；`${command:...}` 为 VS Code 命令占位，启动时明确报错而非假解析）。
  命中行解析用 Monaco 官方 `getTargetAtClientPoint`（手算需扣 `padding-top`，实测易错行）。
- **回执与多线程**：断点回执消费适配器真实响应（可能挪行/判不可验证），未验证断点渲染
  空心红圈（对齐 VS Code）；栈帧 id 用适配器原生值（emmylua 保持栈下标私有语义），
  stopped 事件携带的真实 threadId 贯穿调用栈/单步/暂停（多线程适配器必需，emmylua 恒 1 不变）；
  断点按适配器声明语言过滤下发，杜绝跨语言串发。
- **能力边界**：`emmylua_attach` 仅 Windows（适配器原生限制）；适配器自动探测
  `~/.vscode/extensions`、`~/.vscode-server/extensions` 与插件扩展目录
  `~/.dsh/dsh-vscode-mode/extensions`（与 LSP 探测根一致）；求值/查看变量需处于暂停态。
  `运行到行` = 临时断点 + 继续（命中/手动继续后自动清理，不污染用户断点表）；
  `添加触发的断点...` 当前适配器不支持 → 点击给出明确提示（不做静默失败的假功能）。

### 18. 界面状态记忆（v0.14.0，跨重启）

DSH 每次启动监听随机端口，`http://127.0.0.1:<port>` 就是浏览器 origin，**只写
`localStorage` 的界面状态换一次启动就全丢**。本版把界面状态镜像到 DSH home，重启后
自动恢复。

- **记忆项**：打开的页签与活动页签（含固定态）、每个文件的光标与滚动位置（Monaco
  `saveViewState()`）、侧栏开关/宽度/面板、资源管理器展开与工作区折叠、官方编辑 Tab
  激活态、Markdown 预览态（按文件）、导航历史（前进/后退）、规则分页、搜索面板、
  SVN 过滤与折叠、调试面板监视与折叠、DAP 四段分栏高度、断点（按适配器语言）。
- **存储位置**：`DSH_HOME/dsh-vscode-mode/cache/workspace/<hashOf(cwd)>/ui.v1.json`
  （工作区私有）与 `cache/user/ui-globals.v1.json`（跨工作区共享，如工作区折叠）。
  写前合并，同一文件内多工作区/多键互不覆盖；单键超 64 KB 分片上传。
- **不镜像**：目录条目缓存（`edrv.cache.entries.v2.*`，体积大且可重建）；临时弹窗、
  未落盘的编辑缓冲不恢复。
- **恢复语义**：启动时取回镜像回填 `localStorage`，**本地已有值一律保留**（不覆盖
  当前 origin 的真实状态）；回填完成后广播 `edrv:ui-state-ready`，晚到的界面组件据此
  重跑恢复。取回失败按 8×800ms 有界重试，重试耗尽则退回纯 `localStorage`（行为与
  0.14.0 之前一致），不阻断插件加载、不拖慢启动（slot 注册前最多等 600ms）。
- **自检**：设置页「兼容性」与 RPC `edrv.compat` 可查看运行时报告；镜像读写的时间线记在
  `DSH_HOME/dsh-vscode-mode/logs/debug.<hashOf(cwd)>.log`（无会话期诊断落在
  `debug.<hashOf('ui-state')>.log`）。

### 19. 远程访问兼容（经第三方远程访问插件访问）

宿主 `/edrv/*` 的准入是 `connection.requestRejection()`，**Host 围栏优先于登录态**：
只认 loopback、监听 bind IP 与 `trustedHosts`。远程设备访问时 `Host` 不符即 403，
与是否已经登录无关（401 才是登录失效）。第三方远程访问插件
（`@linxin666/dsh-remote-web-ui` 等）把 `/api/`、`/sidebar/`、`/git/`、`/pet/` 改写到它的
`/remote` 通道，`/edrv/` 不在白名单内，所以文件管理器 RPC 与 Monaco 静态资源全部直连
宿主被拒。

本插件按「通道前缀」适配（`src/shared/remoteChannel.ts`）：

- **判定**：远程通道在 `<head>` 解析期安装座位对象 `__DSH_REMOTE_CHANNEL_BOOT__`；
  存在即认为本页经远程通道访问，前缀取 `/remote`，否则为空串。
- **覆盖**：`/edrv/rpc`（业务 RPC 与二进制预览）、Monaco 的 `loader.js` / AMD 模块 /
  `editor.main.css` / codicon 字体 / 语言 Worker（随 `paths.vs` 继承）、pdf.js 的
  worker 与 cmaps、`/edrv/assets/*` 图片全部走 `transportUrl()`，`appUrl()` 继续负责
  应用 base 与桌面 `dsh-app://` 协议，不硬编码主机或端口。
- **为什么不是 `/api/edrv`**：远程插件的补丁只改 fetch / EventSource / WebSocket 与
  `<img|script|iframe>.src`，`<link rel=stylesheet>`、CSS `url()`、`new Worker`、
  ESM `import` 都不经过补丁；服务端 `/remote/<内部路径>` 才是覆盖全资源类型的正式通道。
- **安全与兼容**：不新增路由、不改 `admitRoute`、不公开任何静态资源；`/remote` 门禁
  仍要求已配对设备（其设备 cookie 同源携带），转发到回环后本插件的权限校验照常执行；
  本地与桌面入口保持 `/edrv/*` 原样，未装远程插件时行为不变。

### 20. 模板语言高亮与语言映射审计（v0.30.0）

- **模板语言注册**（`src/client/monaco/templateLanguages.ts`）：随包 Monaco 只有
  handlebars / mustache / pug / twig / liquid / razor / freemarker2；本插件额外注册
  **EJS / Eta**（`ejs`）、**ERB**（`erb`）、**Nunjucks**（`nunjucks`）、**Jinja2**
  （`jinja`）、**Laravel Blade**（`blade`）、**Haml**（`haml`）、**Slim**（`slim`）。
  每个语言带 Monarch 词法（HTML 骨架 + 分隔符内代码段）与注释/括号/自动闭合配置；
  注册在 `editor.main` 加载完成的同一回调里、任何 `createModel` 之前，幂等且单语言失败
  不影响其他语言。只做词法分色，不提供语义服务。
- **语言映射三级解析**（`langOf`）：点文件名（`.eslintrc`/`.gitconfig`/`.env*`…）→
  复合后缀（`.blade.php`、`.d.ts`）→ 末段扩展名；全程小写归一，未知回落 plaintext。
- **审计测试**（`tests/langMap.test.ts`）：解析随包 `editor.main.js` 的语言贡献表，
  断言映射值真实存在、自定义 id 不与内置冲突、覆盖官方映射必须显式登记。
  升级 Monaco 后该测试会给出差集，避免「静默丢色」。

### 21. 搜索面板全局替换（v0.30.0）

搜索框右侧 **⇄** 展开替换行（设置 → 通用「搜索替换」开关，默认开）：

- **全部替换**：先 `dryRun` 预览命中数与文件数 → 确认弹窗 → 逐文件写入；
  结果分组头的 **✎** 只替换该文件的命中。
- **语义与搜索一致**：大小写 / 全词 / 正则（支持 `$1`）/ 包含 / 排除；
  字面量模式下 `$` 原样输出；可匹配空串的模式（如 `a*`）直接拒绝。
- **保真**：按行替换，CRLF 与 BOM 原样保留，只改写命中行。
- **安全**：执行前经 `edrv:flush-all` 让所有编辑器落盘（3s 上限，超时中止）；
  逐文件 `replaceIfVersion` 守卫，写盘瞬间被改动的文件记为该文件失败并继续；
  单次 ≤200 文件、单文件 ≤8MB，二进制/非普通文件跳过。

### 22. 会话引用接入（v0.30.0）

设置 → 通用「引用接入」开关（默认开），三条通道都只在官方对话输入区生效：

- **拖文件进来**：资源管理器文件行拖进输入框 → 引用 chip（内部 MIME `text/x-edrv-path`）；
  从系统文件管理器拖进来的文件（含图片）不拦，直接作为 DSH 原生附件；
- **复制选区**：编辑器里跨行（或整行单行）复制 → 剪贴板写入 `@相对路径 Lx-Ly`，
  粘贴回输入框落成 chip；半行选区仍按普通文本复制；
- **粘贴文件**：从系统文件管理器复制项目内文件后粘进输入框 → 按文件名解析成引用；
  图片仍走 DSH 原生附件。

路径解析走 host `edrv.resolveRef`（绝对路径 → 相对路径 → 文件名检索），多义时提示候选、
不瞎插；解析失败回退纯文本，不吞内容。旧版 DSH 或未打开会话时整体静默不生效。

## 安装

官方 `dsh plugin` 方式，三选一。下面以 `web` profile 为例；Desktop 或其他命名
profile 请替换为实际目标，不要把示例目录当成当前运行 profile。

> **升级须知**：近期版本的修复要点、验收缺口与回退边界见[更新日志](#更新日志)；
> 从 0.14.2 或更旧版本升级还须阅读[0.14.3 数据迁移与回退说明](docs/release-0.14.3.md)。

```bash
# ① Git 安装（clone + prepare 构建；推荐打固定 tag）
dsh plugin --profile web add github:Lenonss/DSH_VsCodeMode#v0.67.0

# ② npm 注册表（发布到 npm 后）
dsh plugin --profile web add dsh-vscode-mode@0.67.0

# ③ GitHub Release tgz 直装（Release asset 可用后）
dsh plugin --profile web add https://github.com/Lenonss/DSH_VsCodeMode/releases/download/v0.67.0/dsh-vscode-mode-0.67.0.tgz
```

> **DSH 版本政策（0.56.0 起）**：六项 DSH peer 仍统一声明为 `*`，另以
> `engines.dsh: "^0.4.0-rc.1"` 显式声明兼容基线——
> `engines.dsh` 一旦声明就**单独决定**兼容性（官方实现：`An own engines.dsh range
> decides alone and peerDependencies are ignored`），不满足时安装会被直接拒绝。
> 0.56.0 起只支持 DSH `0.4.0-rc.1` 及以上、`0.5.0` 以下的版本：
> 客户端使用 `std:timer` 服务键，宿主侧工作区目录改读默认环境，均不再兼容旧版 DSH。
> DSH 自身以 `includePrerelease` 求值，故 0.4 线的 rc 与正式版按同一区间判断。
> 开发与类型检查依赖固定为 `0.4.0-rc.1`；实际发布包以注册表声明为准。
> 替换已有包后需重启目标 DSH Host 并强制刷新原页面；仅刷新不会更新 Host。
>
> `dsh plugin ...` 是 pnpm 转发器：git 安装会克隆仓库、执行该包 `prepare` 脚本
> （tsdown 双面构建）后安装，再按 `dsh.bundle` 声明自动加入 profile 的 bundles
> 层。若 pnpm 提示构建脚本需批准，把 key 加到
> `~/.dsh/profiles/<profile>/pnpm-workspace.yaml` 的 `allowBuilds` 后重跑。

**安装即生效，无需任何手动配置**：本包自带的 `cordis.patch.yml` 是标准 bundle
自挂载补丁（`- insert: { id: dsh-vscode-mode, name: dsh-vscode-mode }`），加入
bundles 层后重启 DSH 即自动把插件行挂进 loader 树。**不要**再往 profile 用户层
`cordis.patch.yml` 手写 `insert`（旧的非标准做法，会与本 bundle 行撞同一 id，
触发 duplicate loader entry id 启动失败）。

自定义配置（如图标目录 `imageDir`）用 **id 定向覆盖**合并到 bundle 行上，
而不是再 insert 一次：

```yaml
# ~/.dsh/profiles/<profile>/cordis.patch.yml（用户层，应用顺序在 bundle 层之后）
- id: dsh-vscode-mode
  config:
    imageDir: C:/Users/me/Pictures   # 可选，默认读插件包内 assets/
```

> 迁移提示：若你之前按旧版指引在 profile 用户层手写过 `insert`（id 恰为
> `dsh-vscode-mode`），升级后请把那一段 `insert` 改成上面的 id 定向覆盖
> （或直接删除），避免与本 bundle 行重复装配。

- 更新：`dsh plugin --profile web update dsh-vscode-mode`
- 卸载：`dsh plugin --profile web remove dsh-vscode-mode`

## 使用指南

### 打开文件

- **文件树**：资源管理器面板点击打开；**文件链接**（DSH 0.1.5+）：聊天 / 文件树
  里的文件链接直达右侧栏编辑器（含行号定位）。
- **快速打开**：执行插件 QuickOpen 命令（键位见「设置 → 快捷键」）——`↑↓` 选择、
  `Enter` 打开高亮项、`Esc` 关闭，鼠标悬停与高亮同步；`Ctrl+P` 由官方文件切换使用。
- **差异入口**：对话输入框上方 dock 的「差异 N 个文件 · 查看下一个」按钮。

### 快捷键速查

以下是桌面端常见默认键位；Web / Linux 的浏览器或系统保留键可能不绑定。
实际生效键位以 **DSH 官方快捷键配置**为准：设置 → VSCodeMode → 通用 →「打开官方
快捷键配置」（或 `Ctrl+/`）。插件命令与官方命令同表展示、由官方统一校验冲突；
旧版 DSH 无官方 shortcuts 时沿用原有键位。

| 快捷键 | 功能 |
|---|---|
| `Ctrl+Alt+P`（桌面）/ `Ctrl+Alt+Shift+P`（Web Windows/macOS） | 插件快速打开文件（QuickOpen）；`Ctrl+P` 由 DSH 官方文件切换使用 |
| `Ctrl+Shift+P` / `F1` | 命令面板 |
| `Ctrl+U` | 选中内容加为引用（Add Selection to Chat） |
| `Ctrl+S` | 保存（另有 700ms 防抖自动保存） |
| `Ctrl+F` / `Ctrl+G` | 查找 / 跳转行 |
| `F12` / `Shift+F12` | 转到定义 / 查找所有引用 |
| `Ctrl+点击` / `Ctrl+hover` | 引用导航 / 可导航标识符提示 |
| 自定义键位 | 切换文件管理侧边栏（`Ctrl+B` 与 DSH 自身侧栏命令冲突，插件默认不绑定） |
| 以当前官方目录为准（Web 采用平台允许的组合） | 工作区搜索（有选中则填入搜索框）；不保证所有平台都使用 `Ctrl+Shift+F` |
| `Ctrl+Shift+V` | 切换 Markdown 预览（仅活动文件为 .md 时生效） |
| `Ctrl+Alt+V` | 预览网页（官方 HTML 渲染器；仅活动文件为 .html/.htm 且渲染器可用时生效） |
| `Ctrl+F4` | 关闭当前页签 |
| `Alt+←` / `Alt+→` | 后退 / 前进（跨文件恢复焦点位置） |
| `Ctrl+Alt+-` / `Ctrl+Shift+-` | 后退 / 前进（同导航历史） |
| 鼠标侧键 XButton | 后退 / 前进 |
| `Tab` / `Enter`（补全中） | 展开代码片段 |
| `F9` | 调试：切换光标行断点 |
| `F5` | 调试：启动 / 继续 |
| `F10` / `F11` / `Shift+F11` | 调试：单步跳过 / 步入 / 步出（暂停态） |
| `Shift+F5` | 调试：停止 |

### 差异审查流程

1. agent 执行 `edit` / `write` 后，对话输入框上方出现差异 dock。
2. 点击「差异 N 个文件 · 查看下一个」打开侧栏编辑器并聚焦差异；编辑器打开后
   dock 变为完整操作条：**Keep**（采纳）/ **Undo**（拒绝）/ 跳转 / 回滚 /
   归档对比。
3. 每条差异处理完成立即归档；DiffLauncher 全局总览支持按批次浏览 + 回滚；
   状态持久化到 `.dsh-edit-review.json`，重启不丢。

### 引用、片段与 LSP

- **快捷引用**：选中内容 `Ctrl+U`（或页签右键 / 文件树右键），插入点跟随输入框
  光标，送入对话上下文。
- **代码片段**：`Ctrl+Shift+P` →「配置代码片段」编辑 `.code-snippets`；编辑代码
  时 `prefix` 自动 IntelliSense 补全，`Tab` / `Enter` 展开。
- **LSP**：`F12` 转到定义（多结果弹 Peek 选择）、`Shift+F12` 查找引用、
  `Ctrl+点击` 导航；取不到定义自动降级「转到引用」。补全随输入 `.` / `:` / `(` / `[`
  自动弹出（`Ctrl+Space` 手动触发，`Tab` / `Enter` 采纳），函数实参处显示签名帮助。

## 配置

键位配置统一走 DSH 官方快捷键：设置 → VSCodeMode → 通用 →「打开官方快捷键配置」
（等价 `Ctrl+/`；官方入口不可用时按钮就地给出手动打开方式）。录键、冲突校验、
按平台默认值、恢复默认都在官方弹窗内完成，插件不再自建录键页面。键位持久化由官方
服务负责（Desktop：`userData/keybindings.json`；Web：`localStorage` 的
`dsh.keybindings.v1`）。旧版插件 `keybindings` 配置的单候选自定义值按当前平台
一次性尝试迁入官方存储；旧配置始终保留供其他平台及人工恢复，多候选、冲突、
不支持或未绑定的旧值不会被部分迁入或删除。

v0.13.0 在 0.12 官方接管的基础上修正真实 `normalized` 绑定与物理 Control/Meta
的转换；首次打开命令面板/QuickOpen 等入口按当前会话 scope 路由，不要求编辑器先挂载。
Web 工作区搜索使用官方当前平台允许的三修饰符组合，最终显示与冲突判断以官方目录为准。
v0.13.1 起插件不再自建录键界面（原独立「快捷键」设置页与共享录制模块已移除），
改由通用页的「打开官方快捷键配置」入口直达官方弹窗。

设置 →「VSCodeMode」页：

| 分区 | 说明 |
|---|---|
| 通用 | 新对话默认模式（读写 DSH 官方「新任务默认值」）/ 文件链接使用工具 / 官方快捷键配置入口 |
| 编辑器 | 侧栏最小宽度与页签上限 / 原生预览后缀 / 引用接入与搜索替换 / 实时跟随与定期校准 |
| 集成 | SVN 路径与提交策略 / 系统集成卡片 / 开发形态与插件更新 |
| MCP | 我的 MCP / 项目 MCP / MCP 市场（服务器可视化管理，stdio / streamable-http） |
| 语言与 AI | 语言服务器（LSP）安装与配置 / AI 内联补全 |
| 诊断 | 会话盘点与移出归档 / 压缩调优 / 兼容性报告 / Univer 工作区缓存 |

## 截图

> 以下截图取自 v0.23.5 的真实运行界面（DSH Web GUI + dsh-vscode-mode 右侧栏）。

### 同屏工作台

![同屏工作台：中央 AI 对话、右侧 Monaco 编辑器与底部差异操作条](docs/screenshots/workbench.png)

> AI 对话（中央）与 Monaco 文件编辑器（右侧官方 Sidebar）同屏；页签带差异角标，
> 底部原生 dock 汇总「差异 N 个文件」并提供 Keep All / Undo All。编辑器打开时
> 面板区可收起（`Ctrl+B` 切换，图标列常显），把宽度全部让给代码。

### 命令面板

![命令面板：Ctrl+Shift+P 列出视图 / 文件 / 导航 / 语言智能 / 代码片段 / 编辑 / 调试命令](docs/screenshots/command-palette.png)

> `Ctrl+Shift+P` 打开命令面板，命令按类别分组并支持模糊搜索；命令既可来自扩展清单
> 注册，也可由插件通过 `edrv.executeCommand` 编程调用。

### 差异审查

![差异审查：资源管理器文件树、编辑器行内差异与差异操作条](docs/screenshots/diff-review.png)

> 资源管理器展开工作区文件树（带差异角标），编辑器用行内红绿高亮展示 Agent 改动，
> 底部 dock 可逐文件切换、Keep / Undo，并提示当前记录还有几个待审文件。

## 开发

### 构建（自足，无需 DSH 源码 checkout）

```bash
pnpm install          # 安装 devDeps（typescript/tsdown/@types/node/@types/react/react/vitest）
pnpm build            # tsdown 双面：lib/index.js（host esm）+ lib/client.js（client cjs）
pnpm typecheck        # tsc --noEmit
pnpm test             # vitest 纯函数用例
npm pack              # 产物 tgz（含 lib/assets/src/cordis.patch.yml）
```

`scripts/build.sh` 被 `dev_build_plugin` 等注入工具调用（本地标准构建）。
`prepare` 脚本 = 构建，git 安装 / npm publish 都会自动执行。

### 一键发布

```bash
npm run release -- --version 0.63.0 --summary "本次发布要点"
```

脚本会依次做发布前检查（分支、远端基线、tag 与 npm 版本占用）、同步 `package.json` 与 README 安装示例、顺序执行 `typecheck` / `test` / `build`、按白名单暂存改动并提交、推送 `main` 与 `v<版本>` 标签，随后监视 CI 与 Release 工作流，最后核对 npm 实包摘要、入口文件和 GitHub Release 资产。本地暂存白名单之外的未跟踪文件会被跳过并打印；需要纳入时用 `--include <路径>`。

常用参数：`--dry-run` 只检查并打印将暂存的清单；`--no-watch` 推送后退出；`--verify-only --version <版本>` 只续验已有 tag，不重复推送或发布；`--test-workers <数量>` 限制全量测试并行进程数（默认 4，同时写入 `VITEST_MAX_FORKS` / `VITEST_MAX_THREADS`，避免并行高峰时 `archiveDb` 等计时用例超时）；`--no-push` 停在本地提交；`--skip-tests` 跳过测试门禁（仅调试用）。Release 的 Test 步骤失败且 Publish 未执行时，脚本最多自动重跑失败步骤 2 次；其它失败直接报告。发布只走 GitHub Actions 的 OIDC 流程，不在本地执行 `npm publish`。

### 开发形态（devForm）

开发形态 = 当前运行 profile 以 `link:` 依赖和链接入口指向源码目录。设置 → 通用
可查看和切换形态；切换成功后需要重启 DSH 才能加载新的 Host 代码。

- **定位当前 profile**：优先使用官方 `profileContext.dir`；旧宿主仅在依赖本插件的
  profile 候选唯一时回退。服务信息无效或候选有歧义时拒绝切换，不猜测 `web` 目录。
- **失败恢复**：写入前备份 manifest、lockfile 和原安装入口；安装失败时恢复原内容
  与链接身份。若恢复本身失败，会保留备份位置供处理，不能宣称已经恢复成功。
- **开发目录校验**：要求绝对路径、正确包身份，且不位于被替换的 profile
  `node_modules` 内；移除链接只处理链接本身，不递归删除源码。
- **运行程序**：有官方 `profileContext.packageManager` 时使用它提供的程序、参数和
  显式环境（含 Desktop 自带运行方式）；旧宿主再回退 PATH。

程序化调用继续使用插件已有 RPC，但须经当前已鉴权应用的同源通道；未携带有效
Host 身份的裸 HTTP/curl 请求不再是支持的接入方式。请求地址应保留应用子路径，
Desktop 应沿用当前 `dsh-app:` 应用上下文，不拼接固定 `localhost` 端口。

| 方法 | `args` | 行为 |
|---|---|---|
| `vscode.devFormGet` | `{}` | 读取当前形态，兼容性报告也包含 `devForm` |
| `vscode.devFormSet` | `{ "enabled": true, "path": "<源码绝对路径>" }` | 开启开发形态；按返回的 `restart` 重启 |
| `vscode.devFormSet` | `{ "enabled": false }` | 切回当前插件版本的正式依赖；按返回的 `restart` 重启 |

### 源码结构

```
src/
├── index.ts          Host 入口：name/inject/apply（薄装配，含兼容性报告启动日志）
├── shared/           ★ 双面契约（禁 node/react）：types/rpc/compat/mcp + remoteChannel（远程通道前缀）
├── compat.ts         ★ Host 兼容层：外部插件探测、路由/重复装配护栏、兼容性报告
├── devForm.ts        Host 开发形态管理：link:/junction 切换（RPC vscode.devForm*）
├── model.ts          Host 纯域逻辑（可单测）：normalize/markDecision/summary/批次/归档
├── store.ts          Host 存储层：sidecar 读写合并 + 归档持久化 + stale 检测
├── workspace.ts      Host 工作区文件扫描（TTL 缓存）+ 快速打开搜索
├── revert.ts         Host 回滚/删除（fs + subprocess，fs.contains 边界校验）
├── registry.ts       Host 每工作区记录桶注册表
├── tree.ts           Host 目录树纯函数（normalizeRel/toTreeEntries，可单测）
├── rules.ts          Host 规则管理：.mdc 解析/开关改写/注入渲染 + systemPrompt 装配
├── skills.ts         Host 技能组：SKILL.md 解析/扫描 + skill provider 注册（可单测）
├── fileVersions.ts   Host 文件新鲜度观察：批查版本令牌 + 失效目录树索引（可单测）
├── rpc.ts            Host RPC 分发表（类型化 handler 表替代巨型 switch）
├── routes.ts         Host webServer 路由（/edrv/rpc、/edrv/assets/*、/edrv/vendor/*）
└── client/
    ├── index.ts      Client 入口：slot 注册；官方/betterSidebar/中央页签三形态互斥分流
    ├── compat.ts     ★ 设置桥四级降级+晚到重试（configForms→webUiSettings→settingsScope）、slot 安全注册
    ├── officialSidebar.ts ★ 官方右侧 Sidebar 桥（DSH 0.1.5+，唯一维护面）
    ├── sidebarBridge.ts  betterSidebar 桥（归档，仅旧版回退）
    ├── rpc.ts / events.ts / watchDecision.ts（外部改动同步纯逻辑）
    ├── state/        records.ts（摘要/计数/空差异）+ regions.ts（差异区域/行裁剪）
    ├── monaco/       loader.ts（AMD 加载/语言映射）+ diffRender.ts（差异自绘渲染）
    ├── pdf/          pdfLoader.ts + pdfPanel.ts（PDFViewer 接线/注释/保存回写）
    ├── pdfPreview.ts / imagePreview.ts / htmlPreview.ts / diffDock.ts（纯函数，可单测）
    ├── htmlPlan/     planPage.ts（标记/打包/状态/答案纯逻辑）+ planActions.ts（官方动作桥）+ HtmlPlanPanel.ts
    ├── sidebar/      ★ 面板系统：registry.ts + SidebarView.ts + panels/（文件树/搜索/规则）
    ├── styles/editor.css  编辑区样式（tsdown CSS-inline 注入）
    └── ui/           EditorView / OfficialSideTab / QuickOpen / DiffBox /
                      ConversationDiffDock / DiffLauncher / DiffBadge / McpSettings
```

随包目录（`package.json` 的 `files`）：`lib/`（构建产物）、`assets/`（Monaco /
pdf.js vendor + 图标 + launcher）、`skills/`（插件技能组）、`src/`（随包发布，
便于阅读实现）、`unity/`（内嵌 UPM 包）、`cordis.patch.yml`。`skills/dsh-vscodemode-html-plan/` 内含上游 html-plan 运行时
（MIT，作者 Thariq Shihipar；许可见该目录 `LICENSE`）。

### 架构要点

- **捕获**：Host 监听 `tools/result`，对 `edit` / `write` 取 `result.value` +
  `result.meta.diffs` 落记录。
- **持久化**：工作区旁车 `.dsh-edit-review.json`（version 2，按 cwd 分桶，写前
  合并，v1 自动迁移）；归档 `.dsh-edit-review-archive.json`（按 path+batch
  合并批次，含每 hunk 决策与 before）。
- **RPC 与资源路由**：`/edrv` 接口先经官方 `connection.requestRejection(req)`
  校验 Host 身份，认证能力缺失时拒绝请求。RPC 校验方法、JSON content-type、
  envelope 和对象参数，同时检查 Content-Length 与实际读取字节上限；响应不缓存。
  Client 按应用 document base 解析 RPC、资源与 vendor URL，保留反向代理子路径，
  支持 HTTP(S) 和 Desktop 的 `dsh-app:` 来源。
- **批次 / 融合 / 归档**：每次新 edit/write 递增文件 batch，早于最新批次的未归档
  差异自动"融合"归档；每条差异处理完成立即单条归档；DiffLauncher「归档」页按
  批次浏览 + 回滚。
- **Client 挂点**：官方右侧 Sidebar Tab（DSH 0.1.5+：类型定义 id `dsh-vscode-mode`、
  kind `edrvEditor`，正文挂 keyed slot `sidebar.right.pane.tab`；优先级最高）>
  betterSidebar Tab `edrv-editor`（归档，仅旧版回退）> `conversation.view` 页签
  （id `edrv-editor`）+ `conversation.session.header.utilities`（id `edrv-diff-badge`）
  + `conversation.input.dock`（id `edrv-diff-dock`，唯一差异栏）。内部路由 / slot /
  事件 / CSS 前缀沿用 `edrv-*`（防回归），包身份 `dsh-vscode-mode`。
- **兼容层**（`src/compat.ts` + `src/client/compat.ts`）：运行时探测
  `@deepseek-ai/dsh-mcp-client`、设置桥（`configForms` 0.1.7+ → `webUiSettings` →
  `settingsScope`，含 15×2s 晚到有界重试）、
  `/edrv` 路由前缀冲突与本插件重复装配（duplicate loader entry）护栏；
  `@deepseek-ai/dsh-settings` / `schemastery` 动态加载（缺失时插件仍可加载，
  设置持久化降级）。「VSCodeMode」设置页 →「兼容性」子 Tab 或 RPC `edrv.compat`
  可查看完整报告。
- **扩展缝**：新能力 = `shared/rpc.ts` 加方法 + `src/rpc.ts` 加 handler +
  `client/` 加组件，其余模块零改动；`monaco/*` 是可复用的编辑器服务（资源树 /
  对比 / 诊断面板共用）；`edrvSidebarPanels` 注册表承载后续面板（搜索 / 差异 /
  时间线），`edrv.listDir` 为通用目录树 API。
- **Host 模块来源**：动态加载优先锚定运行中 DSH 的入口安装树；已解析模块的执行
  错误不会被旧开发依赖副本掩盖。本轮官方 Host 审计与现场基线是 `0.1.7-rc.2`，
  依赖声明、源码能力探测和现场验证是不同层次，详见 [版本适配矩阵](docs/version-adaptation.md)。
- **子进程环境与回收**：LSP/DAP 等共用环境清理，按变量名排除父环境中的
  KEY/PASSWORD/SECRET/TOKEN 与 `DSH_*` 隐式信息；用户显式配置的环境仍会传递。
  Windows 使用进程树终止，POSIX 使用独立进程组；回收是 best effort，不能保证
  清除主动脱离进程组或受系统权限限制的后代进程。
- **代码更新生效**：Host 改动需要重启 DSH；Client 需要重建产物并刷新原应用页面。
  只有对应开发构建 watcher 和 HMR 接收端同时工作时，才可依赖自动更新。

### CI（GitHub Actions）

- `.github/workflows/ci.yml`：push/PR → install → typecheck → test → build →
  `npm pack` 校验 + 上传 tgz。
- `.github/workflows/release.yml`：打 `v*` tag → 同上构建 → GitHub Release
  （附 tgz）→ 用 **Trusted Publishing（OIDC）** 发布 npm，不再依赖仓库 secret
  `NPM_TOKEN`。前提：npm 包设置里已配置 trusted publisher
  （`Lenonss` / `DSH_VsCodeMode` / `release.yml`，且允许 `npm publish`）；
  配置未生效时 publish 步骤以 ENEEDAUTH 失败，GitHub Release 仍照常生成。

### 开发期注入（超级模组注入器，可选）

- 热装配：`dev_install_package {dir: packages/dsh-edit-review}`
- 更新：`dev_reload_package {packageName: "dsh-vscode-mode"}`
- 卸载：`dev_uninject_plugin {match: "dsh-vscode-mode"}`（生产环境用
  `dsh plugin remove`）

## 常见问题

**1. LSP 一直显示未启动 / 重启后定义与引用失效（v0.3.4 修复）**

根因：host 侧文档跟踪（tracker）与服务器注册表（manager）是**两套独立结构**——
「重新检测 / 保存配置 / 运行时重装」只摘除 manager 条目、保留 tracker 计数，
此后 `tracker.open()` 对已打开文档恒返回 `false`，该语言**永久不可用直到重启
宿主**。修复三处：① `sync` 在 manager 缺条目时**自愈补建**（计数不重复增，
见 `resolveServer`）；② 重置类操作**同时清 tracker**（`tracker.reset(root,lang)`
与 manager 同范围成对调用）；③ 设置页状态改为**反映真实运行相位**（原先
`edrv.lsp.detect` 硬编码 `idle`，卡片恒显「未启动」）。另收尾宿主退出时残留的
LSP 子进程（原先 `ctx.effect` 清理不覆盖进程退出）。

**2. 引用查找完全没反应，无任何报错（v0.4.0 修复）**

根因：离线 Monaco 是被**裁剪的构建**，缺 `gotoSymbol` / `peekView` 贡献模块，
`editor.action.referenceSearch.trigger` 等动作在运行时不存在，`Ctrl+点击` 与
`Shift+F12` 走原生 Peek 的路径静默失败。修复：换**官方完整构建**（
`referencesController` / `peekView` / `gotoSymbol` 齐备，见[特性 7](#7-monaco-离线分发)），
静默失败同步改为状态栏明确提示。

**3. 差异文件里引用 / 定义 / hover 全空；行内差异标记不显示（v0.4.1 修复）**

根因：**路径形态不一致**——差异记录 `rec.path` 取自工具参数 `file_path`
（**绝对路径**），而 LSP 文档键与 `server.sync()` 拼 `file://` URI 的口径都是
**工作区相对路径**，不归一化时绝对路径会被拼成 `<root>/<root>/Assets/...` 畸形
URI，服务器视其为不存在的文档。实测同一文件：相对路径 `references=3 /
symbols=37`，绝对路径 `0 / 0`。修复：新增 `toWorkspacePath()`（`src/lsp/uri.ts`）
并在 `edrv.lsp.*` **入口统一归一化**（放入口而非 server 内，否则同一文件会因
形态不同产生两条 tracker 记录、引用计数翻倍），`server.sync` 另加防御性兜底。
行内差异标记改为经 `relativeOf` 归一后比较。

**4. Ctrl+点击多结果直接跳走、不给选择（v0.4.2 修复）**

根因：插件**自研的 Ctrl+点击路径**在「0 条其它引用」时降级为「查定义 → 跳
`defs[0]`」，遇到**有多个定义但无其它引用**的标识符（实测 `IsReady` 有 2 个
定义）就硬跳第一个；且与原生 `gotoDefinitionAtPosition` 互相竞争。修复：**统一
委托原生**——`Ctrl+点击` / `F12` / `Shift+F12` 全部走 Monaco 原生命令
（`editor.action.revealDefinition` / `editor.action.referenceSearch.trigger`），
多结果弹 Peek 让用户选，取不到定义按 `alternativeDefinitionCommand` 自动降级
「转到引用」；自研鼠标监听（`bindLspEditor`）与相关死代码已删除。

**5. 冲突差异可看不可点，按钮置灰（v0.4.3 修复）**

根因：pending hunk 的 `newText` 已被后续修改覆盖（定位失败）时 host 标记
`conflict` 并保留供复核，但单文件 Keep / Undo 原先只认「可定位」差异，而全局
Keep All / Undo All 却是亮的。修复：单文件 Keep / Undo 覆盖冲突差异——Keep
记账后归档；Undo 对已不在文件中的差异不改动文件、直接按不采纳归档（状态栏提示
「其中 N 处已不存在于文件，未改动」）。

**6. 快捷引用 / 部分命令被静默隐藏（v0.3.1 修复）**

根因：编辑器可用性探测选择器 `textarea.inputarea` 被 Monaco 的 **EditContext**
输入通道取代（有该 API 的浏览器下 Monaco 不再创建 textarea），导致本命令与其它
12 条 `needsModel` 命令被静默隐藏、按键被放行。修复：改用与输入实现无关的判据
`.edrv-editor-row .monaco-editor`。

**7. 技能被忽略（日志「缺少合法 frontmatter」）**

根因与约定：`skills/` 根目录**不要放裸 `.md` 说明文档**（如 README.md）——扁平
`.md` 会被当作单文件技能解析，缺 frontmatter 时产生告警；约定文档放 `docs/`。
技能名必须 kebab-case + `dsh-vscodemode-` 前缀（下划线非法），frontmatter 用
官方字段名（见[特性 12](#12-插件自带技能组v033)）。

**8. 远程访问时文件管理器报「DSH 拒绝了当前页面的访问」、编辑器报「Monaco loader 加载失败」**

根因：宿主的 `/edrv/*` 路由准入走 `connection.requestRejection()`，其中 **Host 围栏
（`isTrustedApiRequest`）先于任何登录态校验**——只放行 loopback / 监听 bind IP /
声明过的 `trustedHosts`。手机、平板或隧道域名访问时 `Host` 既不是 loopback 也不在
白名单，因此**登录态再有效也一律 403**（`401` 才是登录失效）。远程访问插件
（`@linxin666/dsh-remote-web-ui`）只把 `/api/`、`/sidebar/`、`/git/`、`/pet/` 改写到
它自己的 `/remote` 通道，`/edrv/` 不在其中，于是 RPC、Monaco 的 loader/AMD 模块/CSS/
字体/Worker、pdf.js、预览图片全部直连宿主被拒。

修复（**纯客户端**，宿主路由与鉴权零改动）：远程通道在 `<head>` 解析期会
安装 `window.__DSH_REMOTE_CHANNEL_BOOT__` 座位对象；检测到它时，插件把所有内部地址
（`/edrv/rpc`、`/edrv/vendor/*`、`/edrv/assets/*`）**统一前缀成 `/remote/edrv/...`**，
由远程插件的服务端 catch-all 代理回环转发——该代理带同源设备 cookie 并换用进程内凭据
重发到 `127.0.0.1`，于是我们的 Host 围栏与登录校验**照常执行且通过**；任何子资源类型
（`<link>`、CSS `url()`、`new Worker`、ESM `import`）都覆盖，不依赖主线程 fetch 补丁。
本地页面、桌面 `dsh-app://`、未装远程插件时前缀为空，行为与之前完全一致。

- 未做也不建议：把所有 `/edrv/` 硬改成 `/api/edrv/`（补丁不覆盖 `link.href`/Worker/模块
  import，会留下半成品）；公开 vendor 路由；要求手工配 `trustedHosts`。
- 诊断：加载失败会先 HEAD 探测真实状态码再给结论——403 指「宿主拒绝了当前页面」、
  401 指登录态失效、404 指资源缺失、0 指请求没到宿主；远程通道 403 若是设备未配对，
  会直接提示「远程访问设备尚未配对」。

## 更新日志

完整变更见 [GitHub Releases](https://github.com/Lenonss/DSH_VsCodeMode/releases)。

| 版本 | 要点 |
| --- | --- |
| v0.67.0 | HTML 结果页与结果页签；会话自动补挂；无会话先选工作区再建会话 |
| v0.66.0 | 集成页拆分系统集成/SVN/安装更新二级页签；计划页新增回复并执行；移除新对话默认模式设置 |
| v0.65.0 | 计划页同意执行带上页面选择；重建页面保留上次选择 |
| v0.64.1 | 窄屏模式显示差异操作栏，修复窄屏下看不到 Keep/Undo 操作栏 |
| v0.64.0 | 窄屏模式：主界面切换对话与插件；精简发布依赖与测试并行限制 |
| v0.63.0 | 一键发布工具；修复 HTML 计划页「回复」被当批准与页面未打包先弹审批 |
| v0.62.0 | Markdown 预览支持本地图片与高级语法：相对路径、绝对路径、带空格或中文名的本地图片按当前 Markdown 文件所在目录解析并通过同源 `api/file` 路由显示，点本地图片打开图片预览页签，外链图片新窗口打开；相对链接与行内代码里的文件路径按文档目录解析并保留 `#L24` / `:24` 行号跳转，外链新窗口打开；开头 YAML frontmatter 展示为可折叠字段表；官方原语已有的 GFM 表格、任务列表、删除线、脚注、KaTeX 公式、Shiki 代码高亮与 diff 围栏继续生效；新增 Mermaid 代码块渲染，按需懒加载 `client.mermaid.js`（约 2.6 MB），失败回退源码；原始 HTML 保持按文字显示。 |
| v0.61.0 | HTML 计划模式新增分工要求与目标模式：每份 PlanSpec 计划必须填写 `assignments`（角色、任务、交付物），预计读取超过 10 个文件、大段文件/长日志/全仓检索/生成大文档、跨 2 个以上模块或超过 5 个文件、或包含 2 段以上可独立推进的工作时，规则要求拆分给子 Agent 并在执行时按分工委派；生成器把分工渲染进计划页与审批 Markdown。新增 `/html-plan-goal [off\|任务]` 命令，计划批准后自动创建 DSH 目标并开始目标续行，已有未完成目标先清掉再建；宿主没有目标服务时拒绝进入，创建失败会在工具结果中说明。底部栏 chip 在目标模式下显示「HTML 计划模式 · 目标」。 |
| v0.60.0 | HTML 计划模式新增作者页打包失败自动修复：宿主把作者页源码与打包报错交给 DSH 辅助模型的「计划页修复」任务（`auxiliary-model-html-plan-repair`，可在「设置 → 模型 → 辅助模型」里选模型），默认开启、可在插件「AI 配置」页签关闭；最多修 2 次，候选页先在系统临时目录重新打包，通过后才把原页备份为 `plan.html.bak` 并写回，修复失败时计划页签自动改用标准页显示并保留「重试修复」按钮（手动重试只试一次，不受开关影响）。模型可顺带润色文案与排版，但须保留原有主张与决策。 |
| v0.59.0 | 编辑器新增 OBJ 只读 3D 模型预览（读取同目录 `mtllib` 指向的 `.mtl` 与贴图，缺 MTL 时仍显示基础几何体）和音频/视频只读播放页签（`.mp3`、`.wav`、`.ogg`、`.m4a`、`.aac`、`.flac`、`.opus` 与 `.mp4`、`.m4v`、`.mov`、`.webm`、`.ogv`，经宿主 `/edrv/media` 的 Range 分片路由流式读取，不整文件载入内存）；图片预览支持滚轮/触控板围绕指针缩放、放大后拖动、双击切换适应窗口与实际大小、工具条与键盘操作，切页签保留查看位置；文件树、SVN 变更行与提交/更新窗口补齐音频、3D 模型、`.ogv`、`.univer` 与插件支持的文本、规则、代码片段图标。 |
| v0.58.5 | 编辑器新增 GLB/FBX 只读 3D 模型预览：支持旋转、缩放、平移、重置、线框、自动旋转、动画播放和模型统计；同目录贴图与 `.bin` 经受限路由读取并拦截目录穿越与网络地址，单模型上限 256MB；查看器按需加载并正确释放画布、几何体、材质和贴图。 |
| v0.58.4 | 修复生成的 HTML 计划页直接打开时高级效果不渲染：生成器与骨架工具写入 `plan.html` 时，把 `runtime/htmlplan.css` 与 `runtime/htmlplan.js` 一并复制到 `plans/<slug>/runtime/`，流程图、交互原型、工具条与主题样式在直接打开本地 HTML 时也完整生效。同步更新技能说明与回归测试。 |
| v0.58.3 | 提升界面计划的原型生成：涉及界面、布局、交互、状态切换、拖拽、动画或面板时，默认要求 `prototype` 且 `live: true`，静态图不再算完成；PlanSpec 新增 `widths`、`fit`、`thumbnail` 与顶层 `pageScript`，可在 `DOMContentLoaded` 后调用 `HtmlPlan.ui`，并附可直接复制的界面计划示例。同步修复生成页 `doc-code` 的 `textarea.src` 载体打包兼容，以及随包 `cordis.patch.yml` 中已移除的 workflow 声明，避免 Web 端 Claude Code 预设被判无效。 |
| v0.58.2 | 快捷菜单根列顶部新增「HTML 计划」开关：点击切换当前会话的 HTML 计划模式（开启执行 `/html-plan`，关闭执行 `/html-plan off`），状态读取并订阅当前会话的 `html-plan` 投影，与输入框 chip、命令和计划审批保持同步；无活动会话或当前 DSH 不支持时禁用并说明原因，切换中忽略重复点击，命令失败或 2 秒未确认时回滚并提示，切换会话后旧会话结果不影响新会话。 |
| v0.58.1 | 修复 v0.58.0 结构化计划提交无法在计划预览打开的问题：`planState` 的实时 feed 与刷新找回除旧的 `args.plan` 外，也会从 `{ slug, spec }` 用浏览器可用的纯模块派生与宿主相同的计划 Markdown，恢复 `htmlPath` 与 `htmlPlanMode`，让其它对话里的计划页签重新进入预览。 |
| v0.58.0 | HTML 计划模式新增 PlanSpec v1 结构化生成器：AI 只传 `{ slug, spec }`，生成器校验数据路径、写出 `plan.html` 与 `plan.spec.json`、派生审批 Markdown；支持主张树、提示、代码/文案引用、流程/状态机、数据结构与受控原型块，改计划只覆盖生成页、不碰手写页。计划页改用墨白校样视觉与独立深色主题，重做收益、提示、决策卡、目录、阅读进度、SVG 图标和原型分段工具条，并接收 DSH 明暗主题不重载内容；模式规则、技能文档与 `ui-design-baseline` 同步更新。 |
| v0.57.0 | HTML 计划页新增「做完你能得到什么」收益模块，固定排在标题下方、主张树之前：标准页从 Markdown 的 `## 做完你能得到什么` 小节提取并渲染成 `<doc-gains>`，不再算作一条主张；作者页运行时新增 `doc-gains` 元素与主题化强调样式，骨架模板、规则文本与页面简报同步要求填写收益。`exit_html_plan_mode` 拒绝缺少收益小节的计划正文，`pack.mjs --lint-only` 对缺少或内容为空的 `doc-gains` 报错；旧计划页自动打包带兼容开关，不影响已生成的页面打开。 |
| v0.56.0 | 适配 DSH 0.4.0-rc.1：客户端改用 `std:timer` 服务键，关联服务键统一为冒号写法；宿主侧规则、项目片段与技能库改从工作区默认环境读取主目录，不再依赖已删除的工作区 `path`。兼容范围收紧为 `^0.4.0-rc.1`，开发与类型检查依赖同步到 rc.1；新增版本契约、客户端服务键与工作区解析回归测试。 |
| v0.55.1 | 新会话首屏的「技能」按钮并入官方工作区与模式选项行，不再占用输入卡片顶部预留空间，卡片内重复按钮自动隐藏；已有会话仍保留输入框顶部按钮，弹层搜索、键盘选择与写入草稿行为不变。 |
| v0.55.0 | Agent 配置新增 `Skill` 技能库：中央保存一份 `SKILL.md` 与资源，启用后复制到 DSH 原生全局或指定工作区技能目录，停用、移出范围或移除时清理受管副本，支持从已有原生技能复制导入与同名保护；输入框顶部新增技能按钮，读取当前会话真实可用技能并支持搜索与键盘选择，选中只把 `/名称 ` 写入草稿、不自动发送。Lua 表字段声明处查找引用在 EmmyLua 只返回自身时，用工作区 `*.lua` 候选取词并经语义确认合并结果。规则列表新增打开文件夹与移除行内操作；编辑器跳转改为保留目标选区，混合换行文件仅换行不同不再被判定为内容变化；HTML 计划页订阅会话待审批状态、修正失败恢复时的「回复并执行」文案。 |
| v0.54.2 | 规则改为中央库集中分发：每条规则保存稳定 ID、唯一正文与全局/指定工作区范围，首次升级迁移旧用户与工作区规则并保留原目录为备份；设置页顶级「MCP」改为「Agent 配置」，内置 `MCP / 规则 / AI 配置` 二级工具栏与统一规则管理界面；快捷菜单规则绑定改按稳定 ID 解析并复用新分发范围。 |
| v0.54.1 | HTML 计划模式修改计划时强制原地更新原计划文件：会话在一轮规划内记住原计划页；`html_plan_page` 遇到已有原页时把新 slug 指回原路径且不允许 `overwrite` 重建，`exit_html_plan_mode` 在提交前拒绝指向新路径或缺少页面声明的修改；只有原计划文件实际丢失后才允许生成新的计划页。规则文本、状态提示与技能文档同步更新 |
| v0.54.0 | 修好官方差异定位失败后记录被静默自动 Keep：定位失败时新增 AI 重新定位回调 `edrv.ai.relocateReview`，请任务模型确认差异块在当前文件中的位置，校验行号与原文后叠加到行内差异；只有模型逐块确认改动已不存在才允许自动结案，模型不可用、超时或不确定时记录保持待审并提示手动处理 |
| v0.53.9 | 修好作者计划页骨架打包失败、真实引用和附件不显示：骨架注释里的 `doc-code` / `doc-text` 示例标签被 `pack.mjs` 当成真实元素，匹配到后面真正的闭合标签并把中间内容吞掉。打包现在会先屏蔽 HTML 注释（保留原始代码块与行号），模板示例标签也改为转义写法 |
| v0.53.8 | HTML 计划页支持内容引用：计划正文用 `ref` 围栏、作者页用 `<doc-code>` / `<doc-text>` 只写工作区路径与行段或小节，打开计划页时由插件读取原文填入，长引用默认折叠，超限、缺失、越界或疑似凭据显示错误卡；所有计划页改由全新的页面子 Agent 生成，主 Agent 只交主张、决策与引用位置并收回短回执，子 Agent 不可用时回落到 Markdown 标准计划页 |
| v0.53.7 | 修好大工程里搜文件名只出 `.json`、`.meta` 等噪声、`.lua`/`.cs` 源码不显示：文件搜索不再在排序前截断候选，改为先收全命中再排序取前 50 条；匹配质量相同后按最终扩展名分层，`.lua`、`.cs` 等源码优先于 `.json` 等配置，`.meta`、`.prefab` 等元数据和生成物降权但仍可显式搜索；模糊匹配不再消耗扩展名段字符 |
| v0.53.6 | 内置 EmmyLua 语言服务器（随包分发 `emmylua_ls.exe 0.25.1`，不再依赖 VS Code 扩展），Lua 语言服务器可在设置页明确选择「内置 EmmyLua / 官方 Lua LSP（LuaLS）/ 自定义 Lua LSP」；自定义方案支持可执行文件路径、PATH 命令名与逐行启动参数，配置保存到用户目录并在重启后保留，切换只重启 Lua 服务器；同版纳入计划页心跳看门狗：页面无响应时自动刷新（最多连续两次），宿主动作超时恢复按钮，避免计划页回复入口卡死 |
| v0.53.5 | 修好计划页「回复」入口的两处断流：页脚没有文案为「复制答复」的按钮时不再整页跳过，改为把「回复」按钮插到页脚末尾；页面发出答复后宿主不确认时，面板与页面按钮都会在 20 秒后恢复可点，并提示答复可能已送达 |
| v0.53.4 | 修好「日志里只出现一句 `ctx.fs 写入不可用，已回落 node:fs`，而且一次都没真正走宿主通道」：宿主 writeBytes 的首参是 esolve() 产出的目标对象（{ targetKey, displayPath }），插件一直传路径字符串，宿主读到 undefined 的 displayPath 后在 startsWith 上抛 TypeError，又被写盘门面当成「沙箱拒绝」静默回落——这条通道从 0.48.0 起从未生效。现在写入统一改成 writeBytes(await resolve(path), bytes)，缺 esolve 的宿主按「没有这条通道」直接走 
ode:fs；同版纳入在做的自动思考强度（低/中/高三档逐模型映射 + 评分调度 + 可选任务模型首轮评估，设置页与快捷菜单即时开关）、HTML 计划附件清单写进系统提示且参考图随消息送达、测试验收读附件时先绑定 store 接收者 |
| v0.53.3 | 修好「点对话里的文件链接，编辑区报『文件已在磁盘删除』」：会话文件链接经官方 `dsh-resource://file/**` 地址解析后可能带着 `/D:/Work/...` 这种拼写（盘符前多一个斜杠），而工作区 cwd 是 `D:/Work/...`，页签归一用字符串前缀比对，拼写对不上就把绝对路径原样写进页签，Host 解析不到该路径，面板落进缺失终态，同一文件还会多出一个页签。现在 `relativeOf` / `absoluteOf` 先做一次拼写归一（反斜杠归正斜杠、折叠重复分隔符、去掉盘符前多余的前导斜杠），UNC 与 POSIX 根不受影响；已存下来的坏页签下次加载会自动归一并与同文件的相对页签合并 |
| v0.53.2 | 修好「新建会话只报一句 `tool-document (@deepseek-ai/dsh-tool-office): never started`」：本包预设声明本身没问题（用的是改名后的 `dsh-tool-document`），是用户 profile 里一份从旧宿主抄来的 `preset-claude-code` 覆盖块把 office 行写回了旧包名，而覆盖是整段替换 `config`。现在插件装配期会只读自检这份覆盖：引用的 Office 包名与本包随宿主声明的那一代不一致时，用 `ctx.logger.warn` 打一条中文告警，点名「profile 用户层覆盖了 bundle 自带预设」并给出「删掉该 entry 后重启」的修法（绝不改用户配置）；同时验证并排除了「`name: !!js` 探针自适应」这条路——loader 的 `validateOptions` 只允许 `disabled` 写表达式，`name` 必须是字面字符串 |
| v0.53.1 | 修好「DSH 0.3.0-rc.1 装不上 0.53.0」：`engines.dsh` 原来写着上界 `<0.3.0-0`，框架闸门与插件管理器版本页读同一份声明，于是新宿主被判不兼容、显示「新版本需要更新 DSH」并把安装挡掉。现在只保留下限 `>=0.2.3-alpha.3`，0.3 起的预发布与正式版都放行；`tests/peerDeps.test.ts` 同步断言「不含上限」 |
| v0.53.0 | 计划模式决策就地完成、可交互原型与交互式流程图（详见 Release 说明） |
| v0.52.1 | 修好「复制一行粘到下一行，落下来是一句 `@路径 L141`」：编辑器复制以前会把整个剪贴板改写成引用文本，只要选区是整行或跨行就不再是原文，而整行选中恰恰是复制一行的常见操作。现在剪贴板永远写选区原文，引用只记在内存里（60 秒内、文本一致），只有粘进对话输入框才换成引用 chip；多光标、半行、空选区一概不接管，交还原生复制 |
| v0.52.0 | 计划审批卡片点「要求修改」不再关掉 HTML 计划模式（它其实是把提问 reject 成 `ASK_CANCELLED`，旧实现当成「用户要自己打字接管」去执行 `/html-plan off`，于是下一条修改意见成了普通消息、模型直接开工），只结束本轮、模式保持开启；计划页的「回复」在无待审卡片时也不再顺带关模式；引导文本把「交计划页」与「提交计划」分开说清，重进模式必须调 `exit_html_plan_mode` 真正提交；计划模式状态旁车登记进 `CACHE_SCHEMAS` 并改成读旧文件合并后落盘，重启不再被清扫删掉、两个宿主进程不再互相覆盖 |
| v0.51.1 | 修好「拖外部文件进来，界面卡在全屏拖拽遮罩上」：引用接入为了不让浏览器把文件当页面打开，在捕获阶段截断了 `drop`，而 DSH 的拖拽遮罩只在它自己收到 `drop` / `dragend` 时才收起，于是遮罩一直盖着；现在接管后补发一次 `dragend`，遮罩落点即收。顺带把外部文件改走原生附件：以前拖进来的文件会被按文件名拿去工作区猜路径转引用，猜不中只在状态栏留一句提示，输入框里什么都没有；现在系统文件管理器拖入的文件（含图片）一律作为附件出现，只有从插件自己的文件树拖出的才转引用 |
| v0.51.0 | 计划页的交互原型：`doc-mock` 新增 `proto / theme / widths / fit / thumbnail`——写属性就有「主题 · 宽度 · 1:1 检视 · 重置」工具条，模板用 `:host([data-theme=…])` 接主题；放大改为把**活的节点**搬进弹层（旧实现 `cloneNode` 使副本点不动，且计划页签 iframe 没有 fullscreen），支持缩放 / 拖动平移 / `Esc` 还原，并接给 flow / seq / machine / tree / shot；新增 `window.HtmlPlan.ui`（`mock / on / state / drag / scrub / inspect`，跨 shadow 事件委托、拖动位移已按缩放归一化）；标准页可用 ```ui 围栏直接贴界面 HTML 渲染成原型（含 `<script>` / `on*=` / `javascript:` 净化，其它语言仍是代码块）；SKILL §2.2、blocks.md 与示例页同步 |
| v0.50.1 | 插件自建会话不再掉进「未分组」（主体在 0.50.0 生效，本版补自检与说明）：DSH 的 `session/create` 里 `workspaceId` 与 `cwd` 互斥，插件三处新建会话（AI 深度分析旁路、快捷菜单、SVN 面板）原来只传 `cwd`，会话不进任何工作区的 `sessionIds`，侧栏只能落到「未分组」且没有补挂接口、不会自愈；现在按 `normalizeWsPath` 口径反查已注册工作区，命中就改传 `workspaceId`，主路径 / legacy / wire 三条通道共用一份载荷，`cwd` 只是工作区子目录时不硬挂（避免把工作目录抬到工作区根）。本版在建成后回读一次工作区成员，没挂上就打一条 `[dsh-vscode-mode] 会话未挂进工作区`，下次再漏不用等侧栏发现。已经漏登记的历史会话不会追溯处理 |
| v0.47.0 | 官方 MCP 接入与按版本分线：DSH `>= 0.2.3-alpha.3` 起不再装配项目 MCP 运行时、隔离层与 `discover_project_mcp`（`src/officialMcp.ts` 单一闸门，客户端经 `mcp.official` 读同一结论，探测不到版本按旧版走）；设置「MCP」页签换成官方连接器映射（打开插件页按钮 + `mcpManager` 只读状态）；会话行标记与悬浮详情改读官方台账（全局健康摘要，只有失败或连接中才出现）；技能按版本二选一（新增 `dsh-vscodemode-mcp-connectors`，旧的只在旧版可见，闸门落定后 `control.invalidate()`）。代价：这条线上不再读项目 `.mcp.json`，要保留的服务器改到连接器里配 |
| v0.39.0 | 差异检测改为「AI 追踪窗口」：只有 `edit` / `write` / `apply_patch` / `str_replace_editor` / `ops_*` 写工具确认改动的文件才开窗，基线取写前磁盘内容；窗口内 Unity、脚本、编辑器保存的改动全部并进同一条差异；Keep / Undo 处理完或内容回到基线即关窗，之后的改动不再生成记录。外部跟随器不再为任何新路径建档（Unity 重写 `index.json`、生成 `.meta` 不再变成待审）；官方 `workspaceChanges` 快照按追踪集合过滤，未开窗文件不落库；关窗路径的覆盖集压住官方旧行与旧工具记录。迁移 v7 一次性清空旧待审、官方快照与旧工具活跃行（不做同步备份），归档批次保留；设置页「实时跟随 / 定期校准」，审查面板按钮改为「校准一次」。取舍：bash / 代码生成器 / MCP 直接写盘不追踪 |
| v0.37.0 | 计划页「回复并执行」改为先把答复 steer 进 agent 当前回合、再结算审批，批准与答复落在同一次模型请求里（不再出现「agent 先跑、答复下一回合才到」）；steer 失败不结算审批、批准失败重试不重复发答复。幽灵待审记录治理：`edrv.pending.purge` 按通道 + 基线可信度 + 时间窗清理（已判定过的条目一律保留，dryRun 只报数，删后按需 VACUUM）；采集侧拿不到版本库状态时，首次见到的路径必须有「确实刚被写过」的 mtime 证据才建档，读文件不再被误认成改文件，版本库状态不可用的原因按工作区节流写进缺口。归档库每日清理：启动时按保留期 30 天 + 每文件 20 批 + 撤销栈 10 步回收（未判完的整批跳过，真删前留一份 `.before-purge.bak`），另有 `edrv.archive.purge` 手动 dryRun/真删入口 |
| v0.36.0 | 审查捕获补上「非工具写盘」：`fs.watch` 实时采集 + 版本库补扫（启动 / 版本库写命令后 / 手动按钮 / 每 10 分钟）把 bash 里的 `node -e`、prettier、生成器等写盘也记进待审面板；记录新增来源字段（`edit`/`write`/`remote_ssh_write`/`watch`/`scan`/`vcs`）与归属（`agent`/`editor`/`vcs`/`external`），修改前内容按「已知→不存在→版本库基线→未知」降级、拿不到就禁撤销；按「路径 + 内容哈希」去重，撤销只对 agent 来源直接可用（其余需确认）；设置页可关。MCP 托管后端会话卡片补真实计时（挂载时刻 + 官方 `connectedAt`），`reconnecting`/`waiting-credentials`/`waiting-authorization` 不再显示成 idle |
| v0.34.0 | SVN 行图标按判型区分文件/目录（`svn status`/`svn update` 输出不带 kind：先用子项关系白拿，剩下的按上限查盘，失败回落文件图标）；变更面板、提交对话框、更新窗口三处统一；对话输入框崩溃兜底（槽被替换成空占位时给「恢复输入框」，不再只能手动刷新） |
| v0.33.1 | 旧宿主兼容修复：`connection.requestRejection` 恢复以服务实例为接收者调用（v0.33.0 裸调导致 DSH 0.2.2 桌面端 `/edrv/rpc` 全量 503）；客户端样式补守卫式自注入（旧宿主不认 `meta.stylesheets`，缺了会让悬浮按钮鲸鱼按原始尺寸铺满屏幕），注入按文本指纹判重 |
| v0.33.0 | DSH 0.2.3 适配（路由授权交框架、运行时版本探测、文件链接宿主探测、cordis 根上下文）；项目 MCP 交官方 `mcpManager` 托管（注册名 = 工作区哈希，状态/重启/授权走官方）；官方变更视图行级注解；非 UTF-8 文件兼容（GB18030 判定、只读预览、转码修复与撤销）；SVN 提交对话框右键菜单与 Ctrl/Shift 多选批量；`/html-plan` 改一条 `plan.mjs` 打包命令并支持缺口现生成；侧栏正文错误边界 |
| v0.31.0 | SVN agent 工具（19 个 `svn_*`：只读门禁、路径白名单、无损 JSON）+ 原生提交（勾选清单、单块提交、中文日志、不自动 resolve）+ AI 提交信息（只分析勾选范围、只产草稿）+ 提交对话框；HTML 网页预览转接官方渲染器（一键预览 / 链接让位 / 旧版回退，不新增路由）；HTML 计划模式（`/html-plan <任务>`、`--delegate` 可委派写页，单文件计划页 + 官方审批/退出 + 答复「回复并执行」）；上游 html-plan 按 MIT vendor |
| v0.30.0 | 模板语言高亮（EJS/ERB/Nunjucks/Jinja2/Blade/Haml/Slim）+ 语言映射审计；搜索面板全局替换（预览确认、落盘前置、逐文件版本守卫、CRLF/BOM 保真）；会话引用接入（拖文件/复制行引用/粘贴文件，多义不瞎插）；设置新增「交互」开关 |
| v0.29.2 | 设置界面优化：轻量分组、字段说明与控件对齐、官方输入原语及状态提示；MCP 加载/失败不再遮挡其他分类 |
| v0.29.1 | 待审行差异引擎精准化：唯一行锚点切分 + 小窗口 LCS，千行文件不再整段替换；修正多 hunk 行号偏移 |
| v0.29.0 | Excel 引擎与编解码改为按需分块（根包 930 KB，打开表格才加载 11.4 MB 引擎）；调试 hover / 侧栏拖拽 / 快捷菜单测量性能优化；官方文件侧栏 CSS 运行时兼容 |
| v0.28.0 | dsh-ops 写工具纳入待审差异采集：ops_edit_file / ops_write_file / ops_remove / ops_copy / ops_move 可查看差异、Keep、Undo；ops_replace 按候选预读 + 回执对齐尽力采集 |
| v0.27.2 | 当前编辑文件 Tab 自动滚入可见区域；分组独立定位，适配宽度变化，不抢编辑焦点 |
| v0.27.1 | 修复仅 LF/CRLF 或 BOM 差异造成的空待审与差异栏残留；统一累计待审路径路由并过滤已归档历史记录 |
| v0.27.0 | DSH alpha.3 官方菜单/Forge 导航/设置图标与能力诊断；多目标 patch 字节采集；回滚版本与会话策略守卫；工作区共享差异基线；隐藏轮询门控与导航隔离 |
| v0.26.0 | Keep All 改为单次批量（不再因单条过期/冷端条目整批中止，2N+1 次往返降到 2 次）；差异审查旧通道遗留清理：待审接管的旧记录自动结案、守卫改会话作用域、失败原因不再被通用文案吞掉 |
| v0.25.1 | 下载到本机支持选择保存文件夹（目录选择器），按工作区相对路径写入 |
| v0.25.0 | 资源管理器右键「下载到本机」：远程访问时把工作区文件拉回浏览器所在机器 |
| v0.24.0 | 经第三方远程访问插件时，文件管理器与 Monaco 恢复可用；加载失败提示按状态区分 |
| v0.23.5 | 同一文件不再算成两条差异；新建文件按整文件新增渲染 |
| v0.23.4 | 计划卡「查看全文」直通编辑器，不再闪一下再关 |
| v0.23.3 | 已删除文件的差异条目不再卡死；重启后不再成串「采集不完整」 |
| v0.23.2 | 桌面端 Keep 点了没反应的问题修复 |
| v0.23.1 | Keep All / Undo All 在待审超过一页时不再中止 |
| v0.23.0 | 快捷菜单：可拖动悬浮按钮 + 自定义菜单树 |

- **v0.38.0**：差异审查改成「合并式」并治卡顿。①同一路径永远只有一条差异：待审投影本来
  就把多次写入折成一条（基线留最早、内容取最新），官方审查线改成按 identity 原地合并
  （未判定的旧行继承块判定后更新，已判定的旧行直接丢弃），不再一轮一条留档；撤销栈从
  「每次决定一行整份前后文」改成「每条路径一行 baseline/content」，旧库在打开时自动迁移折叠。
  ②卡顿根因是宿主事件循环被同步大活堵住：归档库清理由进程内 `VACUUM INTO` + `VACUUM`
  （180–653 MB 库、480–658 MB WAL，实测把文件读 RPC 拖到 11–15 秒）改为先删行、再把备份与
  VACUUM 交给独立子进程，并按天打戳避免桌面端与 Web 端一天各扫一遍；新增 `slowLog` 记录
  >300ms 的操作与 >500ms 的事件循环阻塞，RPC 分发统一埋点。③Undo All 从「逐条取详情再逐条
  判定」（N 条 = 2N 次往返）改成一次 `edrv.review.undoAll`，单事务、遇冲突即停、非本会话工具
  来源先要一次确认。④块身份从行号坐标改成内容指纹（`hunkIndex:指纹:序号`），上游行号飘动不再
  让同一个块换名；旧坐标 id 仍按行号兜底匹配，升级前落库的块判定不必重做。⑤列表的增删行数与
  块状态按「revision + 两侧长度」缓存，5 秒一轮的列表刷新不再对每条记录重算整文件差异。
  验证：typecheck 0 error；受影响的 12 个测试文件 154/154（含新增 `tests/mergeDiff.test.ts`
  5 例：改三次仍一条、Keep 后继续累积、撤销行一条路径一行、块指纹跨行号稳定、v5→v6 迁移折叠）；
  `npm run build` 双 bundle 通过。桌面端未自动部署，升级后需重启宿主并刷新页面。

<details>
<summary>完整版本记录（v0.37.0 → v0.1.5x，点击展开）</summary>

- **v0.37.0**：计划页答复与批准同一步送达——「回复并执行」先把答复 steer 进 agent 当前回合
  （`session/prompt` 的 `steer` 模式），再结算官方审批，两者落在同一次模型请求里，不再出现
  「agent 先开始执行、答复等这一轮跑完才送到」；steer 失败就保持审批待处理（可重试），
  批准失败时明确提示「答复已送达」，同 callId 同正文不重复发送。幽灵待审记录治理：新增
  `edrv.pending.purge`（采集通道 + 基线可信度 + 时间窗筛选，dryRun 只报数，已判定过的条目一律保留，
  删后可选 VACUUM）；采集侧拿不到版本库状态时，首次见到的路径必须有「确实刚被写过」的 mtime 证据
  才建档（否则只记缺口），版本库状态不可用的原因按工作区 5 分钟节流写进缺口。归档库治理：启动时
  每日清理（保留期 30 天 / 每文件 20 批 / 每条目 10 步撤销栈，未判完的整批跳过，真删前留一份
  `.before-purge.bak`），另提供 `edrv.archive.purge` 手动入口。详见
  [0.37.0 发布说明](docs/release-0.37.0.md)。

- **v0.36.0**：审查捕获补上「非工具写盘」——工作区递归监听 300ms 合并，把 agent 用 `ops_bash` 跑的
  `node -e`、prettier / eslint --fix、生成器、python / sed 写盘补进待审投影；版本库补扫覆盖启动对齐、
  版本库写命令之后、面板「补扫一次」按钮与每 10 分钟定时，一条 `status` 出候选、超预算/超时写缺口。
  记录带采集通道（`edit`/`write`/`remote_ssh_write`/`watch`/`scan`/`vcs`）与归属
  （`agent`/`editor`/`vcs`/`external`）：修改前内容按「已知内容 → 当时不存在 → 版本库基线 → 未知」
  四级降级，未知只标注、禁撤销；编辑器保存只推进基线不建行；按「路径 + 内容哈希」去重，
  插件自己的写回（撤销、远端镜像写穿、编辑器保存）不算外部改动。撤销白名单：agent 来源直接可用，
  其它来源需确认。待审库 v3 → v4 只加三列带默认值。设置页新增「改动捕获」两个开关可关。
  MCP 托管后端会话卡片补真实计时（挂载时刻 + 官方 `connectedAt`），四种「正在起来」状态不再显示成 idle。
  详见 [0.36.0 发布说明](docs/release-0.36.0.md)。

- **v0.35.0**：HTML 计划页支持附件——`/html-plan` 声明 `attachments`，把 composer 的图片/文件复制到
  `plans/<slug>/assets/`，并把固定 slug 与清单写进指令；页面新增 `<doc-attach>` / `<doc-file>`，
  图片出缩略图、文件出卡片（大小 + 下载），`pack.mjs` 内联成 data URI（单文件 >4 MB 不内联、全页
  >12 MB 警告），`plan.mjs --check` 拒绝仍有未内联附件的页面；打包成功后附件目录默认删除，
  重打包加 `--keep-assets`。详见 [0.35.0 发布说明](docs/release-0.35.0.md)。

- **v0.34.0**：SVN 窗口行图标按判型区分文件与目录——`svn status --xml` 与 `svn update` 的输出都不带
  kind，只能查盘：先用「某条目是另一条目的上级目录」白拿一批目录，剩下的按 200/批查 host 新增的
  `svn.pathKinds`，失败或超上限按文件图标回落，`missing` 不当目录。变更面板、提交对话框、更新窗口
  三处共用同一个钩子（更新窗口流式输出用 400ms 合并窗，只查工作区内路径）。另修：对话输入框被官方槽
  替换成空占位后不自愈的问题，现在输入区给「恢复输入框」，走插件已有的受保护刷新。详见
  [0.34.0 发布说明](docs/release-0.34.0.md)。

- **v0.33.1**：修两个只在旧宿主上现形的 0.33.0 回归——① `httpGuard` 取出
  `connection.requestRejection` 后裸调，`this` 丢失 → 0.2.2 桌面端每个 `/edrv/rpc` 都 503
  （改回以服务实例为接收者调用，异常只报一次并留日志）；② 客户端样式只走 `meta.stylesheets`
  （0.2.3+ 才有），旧宿主上插件 CSS 全丢 → 悬浮按钮鲸鱼铺满屏幕、设置弹窗无样式；现在每个产物
  在 factory 体里多一段守卫式自注入，按样式文本指纹判重，宿主已装就跳过。详见
  [0.33.1 发布说明](docs/release-0.33.1.md)。

- **v0.33.0**：DSH 0.2.3 适配——路由授权交回框架（`auth: 'required'`）、运行时版本探测、
  文件链接宿主从 `workspaces` 迁到 `remote.session`（探测不到就不接管）、cordis 根上下文改用
  `Symbol.for('cordis.root')`；项目 MCP 交官方 `mcpManager` 托管（注册名带工作区哈希前缀，
  状态/重启/授权走官方通道），MCP 表单新增「工具加载」开关且默认值不落盘；官方变更视图接行级
  注解（新增/修改落新侧、纯删除落旧侧）；非 UTF-8 文件兼容（GB18030 严格判定、只读预览、
  推荐方式转码修复与撤销、坏字节不写盘）；SVN 提交对话框补右键菜单、Ctrl/Shift 多选与批量勾选；
  `/html-plan` 改一条 `plan.mjs`（复制运行时 + 打包 + 校验），计划页缺口可由面板直接让 agent 现生成；
  侧栏正文加错误边界。详见 [0.33.0 发布说明](docs/release-0.33.0.md)。

- **v0.31.0**：SVN 侧新增 19 个 agent 工具与原生提交链路（提交计划、勾选清单、UTF-8 日志、
  AI 提交信息草稿、提交对话框；冲突不自动 resolve、超限不分块），详见第 16 节；
  HTML 侧新增网页预览（委托官方渲染器，路径栏 / Ctrl+Alt+V）与 HTML 计划模式
  （`/html-plan`，`--delegate` 可选委派写页，计划页答复「回复并执行」），
  详见 [0.31.0 发布说明](docs/release-0.31.0.md)。

- **v0.30.0**：新增模板语言高亮（EJS/Eta、ERB、Nunjucks、Jinja2、Blade、Haml、Slim 注册进
  Monaco，注册时机固定在 `editor.main` 回调内）；`langOf` 改为点文件 → 复合后缀 → 末段扩展名
  三级解析（`.blade.php`、`.eslintrc`、`.gitconfig`、`.env*` 不再落纯文本）；新增
  `tests/langMap.test.ts` 解析随包 Monaco 语言表做映射审计。搜索面板新增「全局替换」：
  dryRun 预览 → 确认弹窗 → 逐文件 `replaceIfVersion` 写入，按行替换保留 CRLF/BOM，
  拒绝空匹配正则，写盘前经 `edrv:flush-all` 落盘已打开页签（3s 上限）。新增会话引用接入：
  资源管理器拖文件、编辑器跨行/整行复制 `@路径 Lx-Ly`、粘贴系统文件三条通道落成引用 chip，
  host 新增 `edrv.resolveRef` 三级路径解析；设置新增 `refIntake` / `searchReplace` 开关。
  兼容性报告增加三条探针；新增 `docs/pitfalls.md` 与 `docs/gui-acceptance.md`。
  真机 GUI 未验收，详见 [0.30.0 发布说明](docs/release-0.30.0.md)。

- **v0.29.2**：设置页移除重复标题与厚重灰底，统一分组、间距、焦点与窄容器布局；
  编辑器字段分离名称、帮助与控件，并关联可访问标签；文件打开与安装更新独立分组。
  AI、系统集成采用官方 UI 原语和可访问状态提示，语言服务器二级导航与顶层分类区分；
  MCP 读取中或失败仅影响 MCP 分类，不再阻塞通用等页面。保留配置键、自动/显式保存及危险操作确认。
  已完成当前 Web 六分类浅色约 550px 冒烟；深色及 360/900px 未实测。

- **v0.29.1**：待审差异引擎重写——新增 `src/pending/lineDiff.ts`：先裁窗口公共前后缀，再按两侧
  唯一出现的相同行做锚点、按最长递增链切分，只在小窗口内做 LCS；单窗口 100 万单元格、单次差异
  1200 万单元格（约 80 ms）与深度 64 三层预算兜底。千行文件上的少量/分散改动不再因单元格上限
  整段替换，只有真正无锚点的区域才标 `coarse`。同版修正 `buildHunks` 每块重复计入 `head`
  导致的多 hunk 行号偏移（块 ID、行区间选块、删除行 gutter），并新增 9 例精准性/行号/重建/
  性能测试。验证：typecheck 0；全量 304 文件 3861 通过 / 22 跳过 + `node --test` 9/9；
  真实归档历史 20 个旧触发状态 20/20 精准（最坏 6,094,517 单元格从整段替换变为 -0/+76）；
  Web 3080 真机重载前后对比：旧 host `coarse=true`/+1141/−1140/1 hunk → 新 host
  `coarse=false`/+2/−1/2 hunks；构建 host 1,101,565 B、根 client 930,057 B，产物校验通过。
  见 [0.29.1 发布说明](docs/release-0.29.1.md)。

- **v0.29.0**：Excel 引擎与编解码按需分块——根包不再内联 Univer / ExcelJS / fflate / saxes，打开表格才加载 `client.excel.js`（引擎面板）与 `client.excelcodec.js`（解码/导出）；`ExcelHost` 负责加载与重试，`mountExcel` 复用同一引擎节点（切换文件不重建），`codecLoader` 单例懒加载，`lazyPanel` 扩展为通用 `loadChunk`。构建新增两个 chunk entry 并启用 minify，`check-client-artifacts` 增加逐 chunk 契约与根包 3 MB 预算 / 引擎下限，防止引擎被重新内联。同版性能修复：调试 hover 树的 MutationObserver 只处理本批次受影响 hover 并跳过 Monaco 展示层；侧栏拖拽宽度改为 rAF 合并绘制、pointerup 一次性提交；快捷菜单测量收敛到 `quickMeasure`；官方文件侧栏 CSS 以运行时补丁兼容（不改安装包）。验证：typecheck 0 error；全量 303 文件 3852 通过 / 22 跳过 + `node --test` 9/9；构建 host 1,093,961 B、根 client 930,057 B（v0.28.0 为 23,431,817 B）、client.excel.js 11,371,696 B、client.excelcodec.js 1,002,902 B，产物校验通过；Web 3080 真机冒烟：打开 xlsx 渲染 Univer 面板（canvas ×3）、侧栏拖拽 452→560 px、console 无本插件新增错误（host-bridge 404 来自 dsh-notify-me）。快捷菜单入口与调试 hover 树未做真机冒烟（入口未显示、需 DAP 会话），缺口保留。见 [0.29.0 发布说明](docs/release-0.29.0.md)。
- **v0.28.0**：把 dsh-ops 的写工具接进累计待审通道——`ops_edit_file` / `ops_write_file` / `ops_remove` / `ops_copy` / `ops_move` 执行前冻结写前基线、执行后读回真实内容，面板可查看差异、Keep 与 Undo；`ops_replace` 以替换作用域为搜索根按字面量预读候选（最多 16 个文件）、执行后用回执对齐，未预读到的文件只记缺口不伪造基线；`dryRun` 预览不采集。候选搜索直接走 `searchRipgrepContent`，不抢占用户的同根搜索。`ops_bash` 内的写盘、PTC 内联工具与非 git 工作区仍未覆盖：git 侧由官方快照列出但无字节证据，非 git 侧可走版本库导入 RPC 兜底。类型检查 0 error；全量 301 文件 3835 通过 / 22 跳过 + `node --test` 9/9；构建双面通过。Host 改动需重启 DSH 才生效，本次未安装、未重启，真实面板 Keep/Undo 冒烟缺口经维护者接受。参见 [0.28.0 发布说明](docs/release-0.28.0.md)。
- **v0.27.2**：活动文件与计划预览 Tab 按编辑分组独立保持可见；打开、切换、关闭页签及编辑区尺寸变化后做最小横向定位，已可见时不滚动，不抢键盘焦点、不带动正文。保留手动横滚，超宽 Tab 显示名称起始部分。当前 GUI 未加载新 bundle，真实交互验收缺口已由用户接受；发布不自动安装或重启。参见 [0.27.2 发布说明](docs/release-0.27.2.md)。

- **v0.27.1**：净零判定复用差异生成器的逻辑行口径，消除仅 LF/CRLF 或 BOM 不同造成的「无差异块但仍计入待审」；保留真实文本与末尾换行增删，不改原始快照和磁盘文件。累计待审详情与工具栏统一身份解析，避免误走历史改动栏；汇总与批量列表排除已归档记录。客户端空文本差异收敛保留现有能力、脏缓冲和忙状态守卫。Web Host 重启后实测三个空待审归零、差异栏消失，三个游戏文件 SHA256 不变。参见 [0.27.1 发布说明](docs/release-0.27.1.md)。

- **v0.27.0**：接入 DSH 0.2.2-alpha.3 官方共享菜单（树/页签、键盘入口、陈旧目标守卫、旧 Host 回退）、Forge 面板/本地变更导航（缺能力隐藏，不接管 PR 快照）、设置图标与能力诊断；apply_patch 多目标采集采用独立原始字节前后像，保留 BOM/行尾，不把结果 before:null 当作文件缺失。回滚使用 provider 原子版本与内容守卫，删除无直接文件系统兜底，修复累计待审入口漏传会话沙箱策略；差异按工作区共享基线及接管登记。展示轮询隐藏门控与单飞合并，LSP 旧会话结果隔离，导航补列及 owner/session 守卫。实机 write/edit → GUI Undo → 磁盘读回已通过。**已知缺口**：Undo 后当前已结算文件可能仍显示“待审”和超出总数的序号；真实 apply_patch 工具、Forge 已启用环境、真实后台请求与多会话完整矩阵尚未实测。缺口经维护者接受发布；不宣称完整端到端验收或 Console 零错误。

- **v0.26.0**：Keep All 从「逐条预检 + 逐条决策」改为**一次批量**，并且不再被单条基线问题整批阻断。原因有两层：一是往返次数与数据量——原实现先取一次快照，再为每条待审记录调一次 `edrv.review.detail`（每条带完整 diff 过桥）与一次 `edrv.review.decide`，一次 Keep All 等于 `2N + 1` 次 RPC；待审投影侧每条 detail/decide 内部又先 `loadEntries(cwd)` 把整表 old_text/new_text 全文读进内存再线性查找，N 条即 O(N²) 全文读。二是「一票否决」——预检期任一条处于冷端（会话在另一端活跃）、revision/seq 漂移、`settled`、`oversized`、有尚待核对的 Undo，或执行期任一条 decide 失败，整批立刻中止、其余一条不动。现新增宿主 RPC `edrv.review.keepAll`（只做 Keep）：一次 `BEGIN IMMEDIATE` 内逐条 CAS，写入条件取**库内当前 revision**而非客户端快照值，因此快照漂移不再等于失败；`operationId = sha256(batchId|id|seq)` 保证同批重放幂等；不能保留的条目（冷端待审、已结案、`prepared` Undo、超限文本）只写进 `skipped` 并附原因，段级异常只写 `result.error`，另一段照常完成；超过 2000 条与原分页上限一致地拒绝。待审投影侧新增 `store.keepAll`：一次 `loadEntries` + 逐条 `decide`（Keep 零写盘）+ `persist.saveDecisions` 单事务带 revision CAS 落库，落库冲突只把该条移入 skipped；`saveEntry`/`saveBlocks`/`pushHistory` 抽出 `upsertEntry`/`writeBlocks`/`insertHistory` 共用，单条路径行为不变。客户端新增 `src/client/reviewKeepAll.ts`：guard → 快照（校验失败自动重试一次，自愈分页漂移）→ 一次批量 → 再 guard，正常仅 **2 次 RPC**。界面：状态栏「Keep All：已保留 X / Y，跳过 Z 条」，跳过明细用轻提示列前 3 条（`display：原因`）并汇总余量，跳过不算错误、条目仍留在列表可逐条处理；确认弹窗补一句跳过说明并保留「不改写文件」语义。**Undo All 完全不变**（仍逐条预检能力、遇冲突立即停止、精确报告已完成项），因为它会改写磁盘。验证：typecheck 0 error；定向单测 8 文件 67 例全过（`reviewKeepAll` 新增 7、`reviewDb` 12、`pendingStore` 20、`reviewRpc` 10 及 `reviewBatch`/`reviewAllConfirm`/`reviewFeed`/`reviewFlow`）；新用例覆盖一次快照+一次批量、漂移重试一次、guard 先于快照、过期 revision 仍接受、同批重放幂等、`prepared` Undo 只挡自己、冷端官方照常完成而待审只 skip、空列表与超 2000 条拒绝。同版另一组修复针对差异审查的旧通道遗留问题（用户实报「Keep 了为什么还要被拦」与「1 处差异处理失败」）：①被待审累计基线接管的路径，其旧 sidecar 记录由 host 自动结案（`retireCovered`，归档原因「已由待审累计基线接管，旧工具记录不再单独决策」），编辑器与差异列表不再渲染这些「看得见、点不动」的旧 hunk；②`legacyBlocked` 守卫改为**会话作用域**——只有本会话可见的待审接管才拦旧写入口，别的会话持有接管时本会话放行，消除「拦得住、看不见」的死锁；③客户端不再用「1 处差异处理失败（可能已被后续修改影响）」覆盖 host 真实原因，按 `error` 原样展示，会话未激活时改为「Keep/Undo 没有执行（记录未改动），在会话里发一条消息激活后重试」；④「历史改动」通道 Keep 成功后的状态文案改为「已标记为看过（未改动文件）」。覆盖登记同步改为按会话登记 + 整集重建（`trackPendingCover(cwd,path,covered,sessionId?)`/`setPendingCovers`/`pendingCovers(cwd,path,sessionId?)`），旧 2 参调用仍走工作区集合。验证：typecheck 0 error、全量 293 文件 3754 通过 + 22 跳过（`tests/dapFakeAdapter` 首发抖动，隔离重跑 7/7 绿）、build 四 bundle 通过；现场验收：live 会话下 `edrv.accept` 与 `edrv.decideBatch` 对受管路径返回守卫文案且零写盘、重启后自动结案已产生 895 批次 / 1096 条归档、被接管文件在差异栏只剩「待审」徽标而无「历史改动」。GUI 点按验收需重启 DSH 部署本版，本次未做；真实大工作区耗时未实测，速度结论来自 RPC 次数与数据层复杂度。见 [0.26.0 发布说明](docs/release-0.26.0.md)。
- **v0.25.1**：下载到本机支持选择保存位置——点「下载」先弹系统目录选择器（File System Access API：Chrome/Edge、https 或 localhost 安全上下文），选一次目标文件夹后，文件按**工作区相对路径**逐个写入（文件夹下载自动建子目录，仍不打包）。用户取消选择则整批中止并提示「已取消下载」；Firefox/Safari、局域网 http、或目录写入权限被拒时自动回落浏览器默认下载目录，并分别提示具体原因，不静默改语义。确认框底栏按钮改为「选择位置并下载 N 个文件」并加一行说明；选择器在用户手势的同步栈内触发，不依赖额外点击。验证：typecheck 0 error；全量 288 文件、3733 通过 + 22 跳过；build 四 bundle 通过；本机冒烟覆盖 4 条分支（取消 / 拒绝授权回落 / 选中目录按 `tests/officialBackfill.test.ts` 相对路径写 4328 B / 文件夹流程写 `.codegraph/.gitignore` 229 B）。见 [0.25.1 发布说明](docs/release-0.25.1.md)。
- **v0.25.0**：新增远程下载——经远程访问插件打开 DSH 时，工作区文件原本只能到远端机器上自己下载再传回，现在资源管理器右键菜单新增「下载到本机」（仅远程访问页可见，本机回环不出现）：文件右键直接下载原文件；文件夹与根空白区弹出确认框，按需懒加载展开目录树、逐级勾选文件后逐个下载原文件（不打包）。取字节复用既有链路（`edrv.readBinary` 二进制直出，远程代理剥掉 `x-edrv-*` 时自动回落 `edrv.read` 的 base64 分支），点选的文件名与远端一致，超过 32MB 的文件在弹窗内标明并禁用、不静默失败；确认框复用 `ModalShell`（自动满足 `data-edrv-view` 浮层契约与 z-index 阶梯），目录整行可展开、点文件名也能勾选、加载失败行带重试。可见性判据与 v0.24.0 的远程通道同源（`src/shared/remoteChannel.ts` 新增 `isRemoteChannel()`，即 `channelPrefix()` 非空），非远程页面完全不出现该条目、打开菜单也不发请求。不新增 host 路由、不改鉴权、不动既有导出实现。验证：typecheck 0 error；全量 287 文件、3715 通过 + 22 跳过；`node --test tests/nativeOpen.test.mjs` 9/9；build 四 bundle 通过；本机 GUI 注入远程座位后冒烟：菜单出现且位置正确、单文件下载落盘名正确、根/文件夹弹窗展开 105 行、单选 1 / 全选已展开 82 / 清空 0、勾选 2 个文件逐个下载成功（`edrv.readBinary` ×2），干净刷新后控制台无新增报错；**真实远程设备（真插件 + 真配对）未验收，缺口保留**。见 [0.25.0 发布说明](docs/release-0.25.0.md)。

- **v0.24.0**：修复经第三方远程访问插件（如 `@linxin666/dsh-remote-web-ui`）访问 DSH Web GUI 时，文件管理器报「DSH 拒绝了当前页面的访问」、编辑器报「Monaco loader 加载失败」。根因在宿主准入顺序：`connection.requestRejection()` 先用 `isTrustedApiRequest` 判 Host/Origin，不属于回环、监听地址或 `trustedHosts` 就**直接 403**，根本不看登录态（401 才是认证失败），而本插件的 `/edrv/rpc` 与 `/edrv/vendor/**` 都不在远程插件的改写白名单里，于是 RPC、Monaco 的脚本/CSS/字体/Worker、pdf.js 模块 import 与角标图片全部直连宿主被拒。现按远程通道选路径前缀：`window.__DSH_REMOTE_CHANNEL_BOOT__` 存在（远程插件在 `<head>` 解析期安装的座位对象）时，所有插件内部路径改挂其已接管的 `/remote` catch-all（`/remote/edrv/...`），本地与桌面入口保持 `/edrv/...` 原样。新增 `src/shared/remoteChannel.ts`（`channelPrefix` / `transportPath` / `transportUrl`，仍经 `appUrl` 继承应用基址与 `dsh-app:`），RPC、二进制预览、Monaco 基址、pdf.js 基址与角标图片统一走它；**服务端零改动**，不新增路由、不取消鉴权、不读也不写任何凭据，`/remote` 门禁仍要求已配对设备。另新增 `src/client/loadFailure.ts`：加载失败先 HEAD 探测真实状态，403（Host 围栏）/401（登录失效）/404（资源或路由缺失）/0（请求未到达宿主）分别给不同提示，且只带 pathname 与状态码；设备未配对（403 `code:'unpaired'`）直接提示去配对，不再把所有 Monaco 失败都说成「检查资源是否完整」。验证：typecheck 0 error；全量 284 文件、3691 通过 + 22 跳过；`node --test tests/nativeOpen.test.mjs` 9/9；build 四 bundle 通过；本机 GUI 全链 200 并确认无 cookie 仍 401；远程通道用本地回环代理复刻转发语义后，138/138 请求落 `/remote/edrv/…`、目录/读/写/保存与 Monaco+Worker 全部通；**真机 + 真插件的配对门禁与 TLS 未验收（缺口保留）**。见 [0.24.0 发布说明](docs/release-0.24.0.md)。
- **v0.23.5**：修复差异栏把同一文件算成两条（差异文件数偏大）。待审条目存的是写入时的相对路径，官方导航用绝对身份，而 `mergedPage()` 与 `diffSummary` 的去重都只按 path 建覆盖集，相对路径的待审行压不掉绝对身份的官方行，于是同一文件同时留下待审行与官方汇总行；现两侧覆盖集都补入条目身份（与官方 identity 同源）。另修复本会话新建的文件被渲染成一堆修改块：累计基线保留「最早内容」，新建文件首次采集时磁盘已有会话自己的中间产物，基线因此非空，「新增 516 行」被切成若干 `-`/`+` 混合块，与官方整文件新增（`before=false`、`oldLines=0`）口径相反；现按每个文件在该会话内最早的官方记录判定整文件新增，命中时待审侧基线置空，列表与详情只出一块全加差异、增删计数等于整文件行数，`addedFiles()` 查询失败则回退旧口径。验证：typecheck 0 error；全量单测通过；`npm run build` 通过；本版未做 GUI 点按验收（缺口保留）。见 [0.23.5 发布说明](docs/release-0.23.5.md)。
- **v0.23.4**：修复桌面端点计划卡「查看全文」会先闪开一页官方计划预览、随即自动关闭。根因：官方卡片走 `ctx.sidebarRight.openResource(planAddress(callId))`，而本插件以 extension 优先级认领了 `dsh-resource://plan/**` 与 `dsh-resource://plan-review/**`，于是侧栏先按本插件类型建出一个页签（正文「正在打开计划预览…」），挂载后才把计划转进「文件编辑」、再把这个页签关掉——用户看到的就是这次建而即关。现由新增 `src/client/planDirect.ts` 在装配期包装 `sidebarRight.openResource`：只接管「2 段计划地址 + 会话为在屏会话」，正文依次取回顾卡片的 `params.planReview`、插件侧地址→正文缓存、可选 `resources.source()` 资源流（上限 1.5s），拿到正文后经 `requestOpen(..., { preview: true })` 直通本插件编辑器的只读计划页签，不再创建侧栏页签；非计划地址、跨会话与 subagent 5 段地址、正文不可得、编辑器 5s 未回执、以及服务对象只读导致包装赋值失败，一律回落原生 `openResource`，原「认领 + 挂载后转移」链路保留为后备。`openReceipt` 新增可选 `timeoutMs`，`planState` 新增有界（64 条）地址→正文缓存并由 live `exit_plan_mode` 写入。验证：typecheck 0 error；`tests/planDirect.test.ts`（新增 9 例）、`tests/planBridge.test.ts`（13）、`tests/planState.test.ts`（10）、`tests/openReceipt.test.ts`（9）四套 41/41；`npm run build` 双 bundle 通过（含客户端产物完整性校验）；浏览器确认新 bundle 已加载且 Console 无「计划直通装配失败」；GUI 点按由用户在本机 Web 端手动复验后发布。见 [发布说明](docs/release-0.23.4.md)。
- **v0.23.3**：修复 issue #13（已删除文件的差异条目把人卡死）与 #12（重启后成串「采集不完整」）。①文件在磁盘上被删掉时，客户端申请整文件删除预览被「已有官方审查记录」拒绝，而拒绝只是一条普通 `Error`，于是落到通用加载失败分支——「文件加载失败：…」+ 进度钉在 0%、重试同错、标签页关不掉；`edrv.review.detail` 还把 Undo 不可用解释成「缺少可验证的原始字节」，而真实原因是文件已不在。现缺失文件预览的可预期拒绝带稳定码（`official-covered` / `official-decided` / `no-records` / `no-evidence` / `too-large`），客户端据此显示「文件已在磁盘删除（· 有官方待审改动）」终态：标题 + 原因 + 重试 / 关闭标签页，不再画 0% 进度条；官方待审记录在磁盘已删除时给出「Keep 按删除结案、Undo 需要读写该文件」的准确原因（Keep 语义不变，仍只写共享审查库），记录都已结案时提示可直接关闭；`!review` 的磁盘状态抖动改为最多重读 2 次后给终态，消除缺失↔重现的无限递归。v0.22.0 起 `hasOfficial()` 已用 `typeof path !== 'string'` 守卫堵掉把不透明 FsTarget 绑进 SQL 导致的 `Unknown named parameter 'targetKey'`，本版不再复现。②官方 `workspace/changes` 的 summary 只存在宿主内存里，插件启动补采原先无条件把历史事件全部入队，重启后每一轮都必然抛「summary 已失效或尚不可用」并写成不可修复的 `gap`（面板成串「轮次 N 采集不完整」）；现补采先 `summary()` 探测再入队，失效事件只记一条汇总日志。验证：typecheck 与基线同为 37 个既有错误（`fflate/browser` 依赖缺失）、零新增；定向单测 111/111（含新增 `tests/deletedFileReview.test.ts` 5 例与 `tests/officialBackfill.test.ts` 2 例）、EditorView 相关 82/82；`npm run build` 四个 bundle 通过。见 [发布说明](docs/release-0.23.3.md)。
- **v0.23.2**：修复 Keep 在非活跃端（桌面端）点了没反应，两处成因。①`edrv.review.decide` 原先一律要求本端活跃会话，而能力位只按审查库推导，会话在另一实例时按钮亮着、点击后抛错被兜底成 HTTP 500。现按写入副作用区分：官方记录 Keep 只写共享审查库（`BEGIN IMMEDIATE` + 幂等键 + 版本 CAS），冷端放行；官方 Undo（校验证据并写回源文件）与待审投影条目（本机 JSON 无跨进程锁）仍限活跃端，返回可读跨端原因而非 500；详情新增 `capability.live`，冷端禁用 Undo 并说明、Keep 提示补「写入共享审查库，仍可执行」。②已结算待审投影的 `capability.keep` 恒为假，却因排在 `items[0]`、同路径官方待审行被历史过滤，把官方记录挤出差异栏（表现为「待审 0」+Keep 禁用+点击无反应）；现 `pendingPageOf()` 剔除已结算投影，官方记录重新成为审查目标。另详情未加载时点 Keep 不再静默失败；打开文件时若某条官方记录的改动已全部不在当前文件中（无可定位差异且缓冲区干净），自动按 Keep 结案（只标记不写盘），差异栏不再显示「本记录 N 处改动均已不在当前文件中」；官方元数据首次载入期间差异栏显示 `—` 而非按历史记录报数，重启瞬间不再闪出几十条假待审。验证：typecheck 0 error、目标单测 57/57、build 通过、真实审查库探针确认首条回到官方记录且 `capability={keep:true,undo:true,live:true}`；桌面端 GUI 点按验收因重启后恢复的是另一个会话未完成，缺口保留。发布不自动部署，升级后重启 DSH 并刷新页面。见 [发布说明](docs/release-0.23.2.md)。
- **v0.23.1**：修复 Keep All / Undo All 在待审超过一页时必定中止——批量按钮原先复用分页接口并把每页的展示用计数当全量总数校验，官方待审 150 条时先报「待审记录在分页期间变化」或最终报「待审记录数量不完整」，实际 0 项被决策。现改为一次性完整快照（`edrv.review.list` 新增 `all: true`，服务端循环取全并与历史改动投影去重，`nextCursor: null`、`pending` 为真实总数），客户端单次取快照、校验唯一且仍待审后逐项决策；超过 2000 条明确拒绝并提示分批，途中变化仍整批中止不部分写入。差异栏浏览仍走原分页接口。本版未在重启后的 GUI 点按验证，缺口保留；发布不自动部署，升级后重启 DSH 并刷新页面。见 [发布说明](docs/release-0.23.1.md)。
- **v0.23.0**：新增快捷菜单——可拖动悬浮按钮 + 自定义菜单树（组/按钮，最多 5 层），按钮携带提示词并「直接发送给 AI」或「只填入输入框」；配置存 `<DSH_HOME>/dsh-vscode-mode/data/quick-menu.json`，带 `revision` 乐观锁、冲突重拉不覆盖、损坏降级。节点可限定工作区（默认全部、子节点继承），按钮可绑定技能与规则，发送时按会话可见性校验后只拼装通过的绑定（规则支持引用/内联）。新增 `skills.list` 只读 RPC 枚举全局技能 + 当前工作区技能；配置界面工作区改下拉弹层、技能/规则改分组多选下拉并移除手输技能名，菜单设置重排四段、统一按钮盒模型并修掉「导入 JSON」下移不居中。本版 GUI 未真机验收（pnpm store 损坏、插件未部署），缺口已获用户接受；发布不自动部署，升级后重启 DSH 并刷新页面。见 [发布说明](docs/release-0.23.0.md)。
- **v0.22.0**：新增累计基线待审——同文件多次编辑折叠成一条、基线保留最早内容（A→B→C 显示 A→C、A→B→A 归零）；Keep 只推进基线不改磁盘，Revert 带版本守卫写回并读回，撤销/重做游标模型跨重启保留；补 `str_replace_editor` 预像配对、外部改动吸收与缺失生命周期、git/svn/Perforce 基线导入、旧入口服务端拒绝。差异仍在编辑器内行内展示，详情面板与批注（含「让 AI 应答」）移除。p4 仅假 shell 单测（本机无 Perforce 客户端），GUI 全流程未重启验收；发布不自动部署，升级后重启 DSH 并刷新页面。见 [发布说明](docs/release-0.22.0.md)。
- **v0.21.4**：区分任务明确受理、拒绝、不明、仅提交与取消；只有 accepted 开始等待，unknown/submitted/cancelled 不另填草稿、重试或轮询。安全降级只填实际当前会话草稿并提示手动发送，缺详细 API 明确本次未自动发送；旧 boolean 兼容但 true 不等于受理。真实开发客户端公开按钮→目标受理已验，完整 SVN 分析/方案投递因 Win32 5 未验，用户仅本批接受；Host 未重启，不自动部署。见 [发布说明](docs/release-0.21.4.md)。
- **v0.21.3**：MCP 初始化失败时分离调用者结果与安全收尾，已进入 startup 的调用者及时收到失败；旧 work/close 未完成仍占槽并阻止同 key 重建，清理失败不开放替代连接，收尾完成才开始冷却。不宣称解决首次偶发超时、gamma 排队或整体流程有界。当前 Host/GUI 未部署未验证，用户仅本批接受替代验收；不自动部署或重启。见 [发布说明](docs/release-0.21.3.md)。
- **v0.21.2**：适配新版 DSH Session Controller 与 MCP 公开工具目录；固定目标任务发送持有会话直到完成或卸载，受理不明时不跨通道重发。范围文件引用的模型文本、剪贴板与纯文本降级保持一致。MCP 初始化失败记录阶段、耗时和脱敏错误链；迁移官方 native/PTC 执行器集成测试并增加可选真实 CodeGraph stdio 验证。当前 Web Host 真实工具调用已通过，首次连接偶发超时根因仍未证实；不自动部署或重启。见 [发布说明](docs/release-0.21.2.md)。
- **v0.21.1**：缺失历史文件读取完整快照并整文件显示删除行；Keep 保留删除，Undo 安全恢复当前展示快照，不覆盖重新出现的文件。删除预览只读，单文件和批量操作统一处理，记录变化或证据不足时停止。真实 GUI 验收缺口已获用户接受；发布不自动部署，升级后重启 DSH 并刷新页面。见 [发布说明](docs/release-0.21.1.md)。
- **v0.21.0**：新增 XLSX 基础编辑、多工作表与浏览器导出副本，原件不自动写回；不支持结构只读预览，高级应用经官方 Host 打开原件。编辑状态仅在当前页面内保留，不承诺刷新或崩溃恢复。官方差异定位统一 BOM 与 LF/CRLF/混合行尾口径，区分内容缺失与多处命中，保持原始字节及写回校验边界；不扩展 CRLF patch Undo 能力，目标官方记录 ↑/↓ 的真实点击仍未验收。升级后重启 DSH 并刷新页面；发布不自动部署当前实例。
- **v0.20.5**：**跨实例官方审查数据只读互通**——桌面端与 Web 端各自运行独立 DSH 宿主时，会话只存在于创建它的宿主内存里，插件原先一律用本进程的活跃会话解析工作区，另一端打开官方差异栏会拿到「会话不存在」并退化成历史改动栏。现在官方审查列表/详情与工作区只读接口（文件读取、原始字节、分页文本、记录桶、归档列表、目录列表、界面状态镜像）改为按持久化会话头的 cwd 解析：只要会话在共享的 `~/.dsh/sessions` 下留有会话头，其他实例即可只读访问它的官方审查数据；写入类接口（保存、回滚、采纳/拒绝、批量决策）仍要求本端活跃会话，避免两个宿主并发写同一工作区的审查库。已知限制：会话内 `cd` 过的记录只能按创建时的 cwd 冷读；桌面端本版本未重新部署，反向仍不可用。升级后重启 DSH 并刷新页面。
- **v0.20.4**：**两套差异栏不再互相冒充，内部术语退出界面**——插件本来并存官方审查栏与另一条历史记录栏（旧机制把每次改动留痕写进工作区 `.dsh-edit-review.json`），过去两者外观相同、无任何标识，容易被误认为插件未升级。现在非官方栏使用与官方栏同一套版式，但角标改为「历史改动」并在悬浮说明里讲清：这些改动没有进入官方审查列表，Keep 只标记看过、不改文件，Undo 会校验后写回，两者都不影响官方审查；设置页的「侧车摘要」一并对齐为日常说法。官方元数据通道失败（`edrv.review.list` 报错，如 `会话不存在`，或宿主未提供官方文件导航）时，在栏上方给出可读原因与重试按钮，不再静默降级；其中「会话没在当前端激活」由红色告警改为中性说明并存原始详情，真正的磁盘/回滚冲突错误仍保持红色。仅调整展示层，未改动数据库结构、决策语义与回退校验。
- **v0.20.3**：**差异栏失效态可读化**——官方记录的改动已被后续编辑覆盖（当前文件中处处无法唯一定位）时，差异栏位置显示「无可跳转」并说明「本记录 N 处改动均已不在当前文件中」，上下差异箭头补上禁用原因悬浮提示，Keep 提示只标记已采纳、不改写磁盘；「待审」计数与可跳转差异数不再混为一谈，位置显示按块数而非记录数。内容载入期间不再误报失效，同一读取链路成功后自动清除上一次失败提示；`会话不存在` 等宿主错误改为可读说明并指引在其他 DSH 实例继续审查。仅调整展示层，未改动数据库结构、审查决策语义与失效判定。升级后重启 DSH 并刷新页面。
- **v0.20.2**：区分项目 MCP 的等待查询、查询暂停与暂不可用状态；过期观测不再让所有会话显示警告，悬浮详情保留上次观测时间并冻结历史耗时，只有新鲜的初始化错误继续告警。页面恢复可见后串行恢复查询，避免取消中的请求重叠。Keep All / Undo All 改用随 DSH 主题的原生确认弹窗，默认聚焦取消；确认前校验打开弹窗的会话生命周期，取消不执行批量修改。
- **v0.20.1**：恢复官方差异文件内增删、差异导航和块级/文件级 Keep / Undo；Undo 仅在可信原始字节、差异覆盖及文件版本校验通过时写回，无证据或冲突不覆盖。恢复工作区差异文件总数及跨分页、跨轮次 Keep All / Undo All，批量撤销先检查能力、遇冲突停止并报告部分完成。工具栏明确区分全局与当前文件；相同元数据轮询不再重复发布，同文件刷新保留差异直到新详情就绪，消除五秒闪动。升级后需重启 DSH 并刷新页面。
- **v0.20.0**：**官方净差异持久化与现有审查入口整合**——采集官方轮次摘要及差异块，SQLite 保存并保留跨轮次 pending；复用现有列表、角标和文件导航，不新增独立审查栏。支持标记已审和编辑当前文件，保存不自动已审；没有可信历史全文及原始字节时禁止拒绝写回。修复路径身份和冷启动历史补采，无法恢复的旧摘要明确显示缺口；修正浅色主题操作栏文字对比度。详见 [0.20.0 发布说明](docs/release-0.20.0.md)。

- **v0.19.2**：**资源管理器缺失目录自愈**——无可用缓存的子目录返回「目录不存在」时，移除其历史展开记录并经现有防抖持久化，避免红条常驻及跟随刷新重复请求；保留根目录缺失和权限错误，子目录错误显示相对路径。不修改请求 token，确保加载态正常清理，目录重建后可手动展开。有缓存时保持原有降级行为。本次真实 GUI 尚未验收，用户接受该发布缺口；不自动安装或重启当前实例。详见 [0.19.2 发布说明](docs/release-0.19.2.md)。

- **v0.19.1**：**浏览器兼容与编辑器默认值修复**——外部打开与编辑器回执优先使用 `crypto.randomUUID()`，不可用或抛错时回落安全的 `getRandomValues()` UUID；无安全随机源时停用对应能力，不拖垮插件启动。界面状态镜像卸载时清理定时器、存储包装与页面监听，阻止迟到水合回填及卸载后重试。补全 Verilog/SystemVerilog 与 Tcl/FPGA 约束扩展名映射和片段语言目录。焦点与被动编辑器创建时统一读取宿主正文字号，非法或不可用时回退 16px，行高保持原比例；不实时修改已创建实例。已在当前本地 Web 验证受影响入口，真实 pocket/LAN 环境仍未验收。升级须重启 DSH Host 并强制刷新页面；发布不自动安装或重启当前实例。

- **v0.19.0**：**侧栏可靠性与大工作区读取**——扩展面板渲染、图标、可见性及徽标异常隔离；规则与调试面板按需加载并复用根模块单例。目录树采用完整逻辑索引与窗口化 DOM，缓存采用独立 LRU 和不续期的 60 秒硬 TTL，修正不完整持久化快照的命中；修复侧栏拖动清理及 SVN 配对请求过期结果。超出整读限制的文本可显式进入只读 UTF-8 分页，通过官方 `readByteRange/stat` 能力读取，不创建可保存的部分文档；旧宿主能力缺失时明确提示不支持。按需加载要求宿主提供 `require.async`。真实 GUI、HTTP 资源及浏览器滚动验收尚未完成，用户接受该发布缺口；发布不自动安装或重启当前实例。详见 [扩展与读取契约](docs/sidebar-extension-contract.md)。

- **v0.18.0**：**项目 MCP 按需启动与会话状态**——默认按需连接，不再等待服务握手才完成新会话创建；通过 `discover_project_mcp` 获取目录并连接后使用真实工具 schema，保留原工具执行及作用域隔离。支持显式后台预热、逐会话隔离或工作区共享连接（共享服务内部状态须自行确认），冷启动并发上限为 2，共享调用串行、最后租约释放后保温 60 秒。会话列表新增项目 MCP 初始化阶段与耗时详情，状态轮询只读内存，不激活历史会话；初始化完成不代表连接健康已验证。**编辑器**：计划预览页签并入分组页签行，工具固定在行尾，关闭计划恢复先前磁盘页签；单一定义返回前尝试预热目标 Monaco model，减少 Ctrl+hover 定义预览的 `Model not found` 异常。升级须重启 DSH Host 并强制刷新页面；发布本身不更新运行实例。

- **v0.17.0**：**DSH 0.2.1 吸收与运行期优化**——① 修复插件元数据一直失效：`locale/*.json` 改 `{"meta":{...}}` 结构并导出 `./locale/*.json`，插件管理器标题与描述不再回退 `package.json.name`；② 新增 `engines.dsh: ">=0.1.0-rc.1 <0.3.0-0"` 显式声明支持区间（此前仅靠官方 `includePrerelease` 宽容）；③ 跟随会话内 `cd`：13 处 `header.cwd` 直读改走 `workingDirectory` 投影，服务缺失/抛错时回落原始目录；④ 轮询收敛：差异角标 / 输入区 dock / 编辑器 / 体积角标原本各自 5s 拉一次 `edrv.list`，改为会话级共享订阅（单轮询 + 退订到 0 才释放）；⑤ 界面壳层接入 `ctx.locale` 中英双语（slot 名与官方页签标题随语言切换）；⑥ 新增插件管理器详情页「VSCodeMode」状态段。详见 [0.17.0 发布说明](docs/release-0.17.0.md)。
- **v0.16.0**：**C# 智能体体验增强**——C# provider DotRush 优先于 ms-Roslyn（自带 sln 加载与反编译跳转；Roslyn 无 C# Dev Kit 时不加载项目）；csharp 握手后自动找工作区根 `.sln` 发 Roslyn 专有 `solution/open`，元数据符号（Unity 引擎/NuGet 程序集）可跳转与 hover；DAP 调试支持 `runtime='dotnet'` 适配器（DotRush monodbg 形态），按 dll runtimeconfig 要求的运行时大版本选择 dotnet。
- **v0.15.9**：**插件自我更新与可用更新提醒**——设置页「文件与安装」新增更新行：显示当前版本，一键检查 npm 上的最新版本，发现新版后可确认执行自我更新（host 端先卸载再安装插件包，安装失败自动恢复 profile package.json/pnpm-lock.yaml，更新期间页面会短暂断开）。客户端启动后延迟探测新版本，发现可用更新时弹 toast 提醒（每个版本只提醒一次），devForm 开发形态不提醒。详见 [0.15.9 发布说明](docs/release-0.15.9.md)。
- **v0.15.8**：**跨端「会话不存在」兼容**——桌面端与 Web 端各自运行独立 DSH 实例、会话列表互通但会话仅在一端激活时，另一端文件编辑器不再卡在「文件加载失败：会话不存在 0%」：中央区显示「会话在当前端不可用」终态提示（说明成因、保留重试），资源管理器红条同样替换为友好文案。host 三处会话前置错误文案收敛为 shared 常量，client 按常量识别归类。详见 [0.15.8 发布说明](docs/release-0.15.8.md)。
- **v0.15.7**：**Lua 成员链跳转与枚举引用**——规避 EmmyLua 标识符词边界解析问题，从引用结果推导跨文件声明；Lua 表字面量枚举键 Ctrl+点击打开引用 Peek，使用处仍按原生定义跳转。真实 GUI 点击尚未完成验收，用户接受此缺口；发布不自动安装或重启当前实例，详见 [0.15.7 发布说明](docs/release-0.15.7.md)。
- **v0.15.6**：**统一 SVN 项目更新入口**——资源管理器顶部 ↓ 与 SVN 变更页全局 ↓ 均打开插件自带 SVN 更新窗口，目标为当前项目根目录；非 SVN、能力未知或 CLI 不可用时不显示虚假的 SVN 读取提示。保留只读远端检查与本地刷新；本次真实 GUI 未验证，用户已接受此发布缺口，不自动安装或重启，详见 [0.15.6 发布说明](docs/release-0.15.6.md)。

- **v0.15.5**：**浮窗性能与客户端适配**——拖动/缩放改为逐帧直写几何、结束单次提交，多窗口共享视口监听；SVN 日志行表 memo 与选中集优化，冲突状态读取按批 4 并发。LSP 去抖发送前惰性读取全文，隐藏页面心跳目标周期降为 15 秒；兼容性摘要按版本、安装事实与用户选择显示适用诊断，补充搜索刷新回归。保留 0.15.4 全部功能；本次真实 GUI 未重测，用户已接受此发布缺口，未安装/重启当前实例，详见 [0.15.5 发布说明](docs/release-0.15.5.md)。

- **v0.15.4**：**SVN 非模态浮窗与独立文件对比**——更新、日志、统计、补丁、目录对比及智能整理采用与文件编辑相同的页面内浮窗，支持移动、调整尺寸、点击置顶与后台 DSH 交互。文件对比不再占据主编辑区，保留二进制/编码提示和来源任务返回逻辑；确认类弹窗保持模态。真实 GUI 交互尚未验收，用户已接受此发布缺口；资源管理器“目录不存在”原因未定位，本版不宣称修复该提示。

- **v0.15.3**：**搜索结果强制刷新**——目标文件内容被改动后，工作区搜索不再残留过期匹配：内容变更（编辑器保存、外部改动或结构变更）会自动重新执行当前查询，同关键词重搜不再命中 60 秒结果缓存（`edrv.searchContent` 新增 `force` 选项，仅本次调用跳过缓存读取、仍写入新结果）。更新后需重启 DSH Host；真实 GUI 现场重测尚未执行，发布不代表现场验收完成，详见 [0.15.3 发布说明](docs/release-0.15.3.md)。

- **v0.15.2**：**SVN 更新窗口排序与冲突操作**——操作、路径、类型列支持升降序切换；存在冲突时右下角显示跳转按钮，按当前排序循环定位未解决项。冲突项右键提供使用对方/自身完整文件解决、标记解决与还原，操作前确认、操作后重读 SVN 状态；属性与树冲突按实际支持能力提供操作，避免误用文本冲突策略。覆盖排序、DOM 交互与真实 SVN 冲突回归。真实 GUI 尚未验收；发布不代表当前实例已升级。

- **v0.15.0**：**文件页签拖拽与多编辑组**——拖拽重排、跨组移动、四向分屏、页面内可移动浮窗，以及拖入当前 DSH 输入框添加文件引用（不自动发送）。保留编辑缓冲与视图状态，关闭浮窗将文件归回主组；拖拽落点预览跟随主题、25% 不透明度、无描边。保留 v0.14.13 的资源管理器跟随功能，详见 [0.15.0 发布说明](docs/release-0.15.0.md)。

- **v0.14.13**：**资源管理器跟随活动文件**——打开或切换编辑文件时自动展开祖先并滚动定位；资源管理器隐藏期间保留最新活动文件，切回后定位。慢目录加载不再受短重试窗口限制，仅滚动资源树、不抢输入焦点，保留手动定位。用户已确认本地功能验收通过，详见 [0.14.13 发布说明](docs/release-0.14.13.md)。

- **v0.14.12**：**搜索框全选与模糊文件搜索**——工作区搜索打开/再次聚焦时在输入更新后全选旧词或编辑器选区种子，便于直接改写；Ctrl+P 支持大小写不敏感的文件名有序非连续匹配（如 `bn` → `BaseNavigationManager.cs`、`ISTSD` → `ISTaskSystemData.lua`），保留带目录的连续路径查询与 DAP 文件定位规则。更新后需重启 DSH Host；真实 GUI 行为、主题/滚动和 Console 尚未验收，发布不代表现场验收完成。

- **v0.14.11**：**编辑快捷键文案与动作验证**——注释菜单不再写死默认键位，避免自定义绑定后显示误导；明确编辑器本地 Ctrl+D 向下复制、不使用剪贴板；加强原生动作转发与幂等清理断言。默认键位与编辑算法不变，详见 [0.14.11 发布说明](docs/release-0.14.11.md)。
- **v0.14.10**：**简化 DSH 版本政策**——六项 DSH peer 统一为 `*`，取消逐版白名单、上界和仅因版本较新的告警，保留实际能力与冲突诊断；开发依赖固定原版本，避免自动解析漂移。npm 默认预发布语义和验收边界见 [0.14.10 发布说明](docs/release-0.14.10.md)。
- **v0.14.9**：**编辑快捷键与桌面安全刷新**——`Ctrl+/` 保留官方快捷键入口，行注释改为 `Ctrl+Alt+/`（Web Linux 默认不绑定）；编辑器本地 `Ctrl+D` 调用 Monaco 原生向下复制行，块注释不变。桌面 `Ctrl+Shift+R` 刷新当前界面、不重启 Host；未保存代码/PDF、待保存、保存中或外部冲突时拒绝刷新，界面状态镜像失败/超时也不刷新。真实 GUI 按键和状态恢复尚未验收，详见 [0.14.9 发布说明](docs/release-0.14.9.md)。
- **v0.14.8**：**Unity 打开目标选择与桌面端打开修复**——Unity 外部脚本编辑器 `com.dsh.editor` 0.3.1 新增「打开目标」选择（自动/DSH Web/DSH 桌面端），桌面端按 profile bridge 定位、缺失明确报错；桌面 profile 开机自动准备独立 bridge，无需先注册 OS 菜单。修复桌面端 sessions 服务面缺 `.open`/`.create` 导致的「编辑器打开失败或取消」（改走 `materializeScope → manager.select` 多面切换与 `newDraftSession` 回落）。验证范围与真实 GUI 验收缺口见 [0.14.8 发布说明](docs/release-0.14.8.md)。
- **v0.14.7**：**SVN 资源管理器状态图标与编辑过程自抵消自动归档**——文件树叠加 SVN 状态图标（含目录子树聚合、远程状态、冲突/缺失等标记与矢量叠加），有界快照单飞投影、流式状态解析与写操作后定向刷新；新增后再还原的编辑过程自抵消记录自动归档跳过审查，先保存再独立归档、事务失败回滚内存标志。修复 DAP 帧源码路径按语言过滤候选、不回落错误语言文件；刷新事件携带 scope/paths 细化。验证范围与真实 GUI 验收缺口见 [0.14.7 发布说明](docs/release-0.14.7.md)。
- **v0.14.6**：**对话切换位置保持与共享查找**——同工作区切换对话时，在编辑器释放前保存实际模型的滚动、光标和选区等视图状态；只在模型重新绑定时恢复，显式行号导航仍优先。跨文件共享 Ctrl+F 查询、大小写/全词/正则与开关状态，不共享选区搜索范围或匹配序号，不抢焦点；工作区隔离并释放监听。验证范围与真实 GUI 验收缺口见 [0.14.6 发布说明](docs/release-0.14.6.md)。
- **v0.14.5**：**计划模式接入与行内差异显示修复**——计划文件默认预览，当前会话新生成计划自动打开；官方计划及待审批计划可转入只读虚拟页签，审批仍由官方控件完成。行内增删与 Monaco diff 共用明暗色盘，删除代码按当前语言着色，旧行号仅在快照可验证时显示；修复纯删除的 BOM/CRLF 定位，清理过期异步结果与监听。验证及真实 GUI 冒烟边界见 [0.14.5 发布说明](docs/release-0.14.5.md)。
- **v0.14.4**：**Desktop rc.2 兼容与 MCP 管理修复**——六项 DSH peer 精确纳入 `0.2.0-rc.2`；MCP 状态不再把配置启用或 ACTIVE 当成在线证据，只读快照轮询避免重复配置扫描，配置修改串行防止丢更新，跨全局/项目拒绝工具命名空间交叠并安全隐藏历史歧义工具。编辑器在没有待处理差异时隐藏底部操作条，其他文件的差异和冲突入口保留。验证范围、升级及回退注意事项见 [0.14.4 发布说明](docs/release-0.14.4.md)。
- **v0.14.3**：**差异审查性能与持久化**——差异定位/行号与多块应用避免重复全文扫描/复制；归档从全量 JSON 改为每工作区 SQLite 事务追加，活跃记录由整份重写改为逐条更新，同库原子提交决策及 Undo 意图；归档列表按页加载、详情按批次读取。Web 实测单块 Keep RPC 17/22ms（样本值），旧归档 JSON 与迁移前活跃 JSON 保留；侧栏编辑器内的差异栏改为居中悬浮 banner。升级和回退注意事项见 [0.14.3 发布说明](docs/release-0.14.3.md)。
- **v0.14.2**：**全局搜索选项行为修复**——未勾选「区分大小写」时显式使用内容搜索 `--ignore-case`，大写查询仍命中小写内容，不改变文件 glob 的大小写规则；「仅当前文件」无活动文件时不再误搜整个工作区，切换活动文件时自动重搜。大小写、全词、正则与包含/排除开关补充定向测试；详见 [0.14.2 发布说明](docs/release-0.14.2.md)。
- **v0.14.1**：**DSH Web 0.2.0-rc.1 安装兼容**——六项 DSH peer 精确加入
  `=0.2.0-rc.1`，保留已有 0.1.x 范围，继续拒绝其他未经适配的 0.2 版本；
  版本线报告单列 rc.1。已完成 Web 安装、挂载与编辑器基础冒烟，完整功能和
  Desktop 等其他平台尚未逐项验收。详见 [0.14.1 适配与发布说明](docs/release-0.14.1.md)。
- **v0.14.0**：**界面状态跨 DSH 重启恢复**——DSH 每次启动端口随机，origin 一变
  `localStorage` 就换了一份空的，插件的页签、光标、侧栏、编辑 Tab 等全部界面状态都
  随之丢失。本版把界面状态镜像到 DSH home（`cache/workspace/<hash>/ui.v1.json` 与
  `cache/user/ui-globals.v1.json`，写前合并），新增 RPC `edrv.uiState.get/set`，客户端
  包装 `localStorage` 写口去抖推送、启动回填并广播 `edrv:ui-state-ready`；同时补上
  官方编辑 Tab 激活态、Markdown 预览态与导航历史三项记忆。发布前两轮现场复盘修掉两个
  并存根因：水合冷启动失败即永久放弃（现为 8×800ms 有界重试 + 重试耗尽也广播就绪）、
  界面在回填前写空初值把存档覆盖掉（现为「水合结束前不写存档 + 迟到回填后重跑恢复」）。
  详见 [0.14.0 发布说明](docs/release-0.14.0.md)。
- **v0.13.1**：**快捷键入口收敛到官方弹窗**——移除插件自建的独立「快捷键」设置页
  （含行内录键编辑器与共享录制模块 `shortcutRecorder.ts`），改在 VSCodeMode → 通用页
  提供「打开官方快捷键配置」一键跳转（`openOfficialShortcuts()`；官方入口不可用时
  就地给出手动打开方式）。键位查看、录键、冲突校验与恢复默认全部由 DSH 官方弹窗承担，
  避免同一套录键逻辑两处维护；0.13.0 的绑定转换修复与 Web 三修饰符默认值不变。
- **v0.13.0**：**Host 鉴权与 Desktop 适配、项目 MCP 三面隔离、外部打开回执**——
  `/edrv` 路由接入官方认证与有界请求体读取，URL 保留应用子路径并支持 `dsh-app:`；
  项目 MCP 改为每 agent 挂载，隔离工具/资源/指令，新增配置态、未验证状态与实例数；
  开发形态切换使用实际 `profileContext` 并支持失败恢复；子进程环境清理与进程树
  回收收敛；在 **0.12 已有官方快捷键接管**上修复 normalized 绑定、录制收尾及
  按会话 scope 首开。C#/PowerShell/Bash launcher 与 Unity 0.3.1 共用私有
  OPEN/lease ACK 链路，真正加载目标 model/预览后才确认；Unity 首装自动配置
  profile bridge，无需注册 OS 菜单；外部工具面板可选打开目标（自动/DSH Web/DSH
   桌面端），桌面 profile 开机自动准备独立 bridge。迁移、部署、回滚和验证边界见
  [0.13.0 发布说明](docs/release-0.13.0.md)。
- **v0.12.0**：**用户规则双目录兼容 + 官方快捷键接管**——用户规则同时读取
  `DSH_HOME/rules/` 和 `~/.dsh/rules/`，同名以当前目录为准，旧规则原地管理，
  列表与提示词注入采用同一优先级；快捷键迁移到 DSH 官方 shortcuts 目录及独立设置页，
  支持跨平台默认键位、录制、冲突校验和旧配置迁移；插件 QuickOpen 改用
  桌面 `Ctrl+Alt+P` / Web Windows/macOS `Ctrl+Alt+Shift+P`（官方占用 `Ctrl+P`）。恢复插件键位只处理插件命令，
  旧键位配置为跨平台回退始终保留，多候选不做部分导入；没有官方服务的旧版 DSH
  仍使用原有键位派发。
- **v0.11.0**：**原生 SVN 更新窗口（逐文件实时反馈）+ LSP 补全增强 + 设置文件就地打开**——① 「SVN 更新」
  从窄结果条升级为**插件内更新窗口**（`SvnUpdateDialog` + `svnUpdateJob`）：任务启动窗口即出现，实时
  逐文件列表（虚拟化 + 仅贴近底部时自动跟随）、动作着色（A/U/D/G/C/E/R）、完成后汇总版本号 / 计数 /
  耗时 / 截断告警；命令栏、文件树、页签、Monaco 右键四个入口一致，并按右键目标做**路径作用域**
  （只更新该子目录）；② 运行中任务按工作副本根去重、可**重挂附着**（刷新或重开弹窗接续同一任务，
  不重复启动），取消走 `svn.updateCancel`；被中断的 svn 操作会锁住工作副本——失败终态识别
  `E155037` 并给出**橙字锁定提示 + 「执行清理」按钮**（确认后调 `svn.cleanup`，绝不自动重跑更新）；
  ③ 新增 RPC `svn.updateStart / updatePoll / updateCancel / updateActive`（保留 `svn.update` 兼容），
  宿主先以只读 `svn --version --quiet` 探测通过才真启动，输出按行分页并有界缓存；
  ④ **LSP 补全增强**：补齐 Lua 保留字与 `---@type` 注解基础类型补全（运行中
  `quickSuggestions.comments` 为 `off` 时也能自动弹出）、Emmylua 成员列表的**回退补全**
  （注解缺失时给可用成员），并按适配器能力位决定是否请求补全候选；
  ⑤ **设置配置文件就地打开**：设置页「打开配置文件」不再调系统文本编辑器，改由插件从 host
  settings service 取文档路径、经插件 RPC 路由到内置编辑器；
  ⑥ **SVN 日志弹窗视觉重做**（信息层级、修订序列签名元素、动作语义色归位；过滤/排序/多选/键盘/
  右键/拖拽行为不变）。
- **v0.10.0**：**SVN AI 深度分析发送链路重构**——① 发送主路径切换为**官方 composer
  链路**（`inputFor` setDraft + submit，即 UI「发送」内部路径，带 scope 铸造时延 3 次
  重试），`remote.session` 具名槽 RPC（`{args:{request:{rpcId,payload}}}`，gateway
  `invoke` 铁证形态）多形态容错为兜底、HTTP wire 直调降为最后兜底；② 新会话创建
  主路径改为 **client store manager 面**（`sessions.create`，官方 connectWorkspace
  同链路，create 自带 store upsert → `open` 切换可用），wire 直调虽能建会话但 store
  无感故只作兜底；③ 新会话**主动铸造 scope + 命名「AI 深度分析 · \<目录\>」**
  （`materializeScope` + `manager.rename`），会话列表一眼可见、点击即入；
  ④ SvnPanel 通知文案同步更新，34 个 svnAiPlan 用例对齐新形态。
- **v0.9.0**：**远端工作区差异审查（issue #7）+ SVN 变更 AI 智能分组**——① 支持
  ssh remote 插件打开的**远端项目**做交互式差异审查：按工作区根 `.remote-ssh.json`
  识别镜像根（向上 ≤8 层，与官方 findMirrorRoot 同判据），agent 写远端后以 `node:fs`
  **写穿本机镜像**（不走 ctx.fs 写桥，避免相同内容再推回远端的重复 SSH 往返），
  展示/决策链路对齐本地工作区；② **SVN 变更列表 AI 智能分组**：AI 对变更文件自动
  分组归类 + 方案弹窗（`SvnAiPlanDialog`）、单组条目预算防超长（`svnListBudget`）、
  对话内变更自动分组入列（`svnTriage`），SvnPanel/状态链路与徽标同步增强；
  ③ **适配 DSH 0.1.7-alpha.2**：Config 全字段 `.volatile()`（否则设置页 entry 不下发、
  写入抛 `has no volatile fields`）+ `@deepseek-ai/schemastery` 移入 dependencies 钉
  `~3.18.4` + 配置读点解引用 volatile 引用 + 兼容页「Config volatile 字段」行与告警；
  ④ **修复 Ctrl+点击首开不定位（第三次回归）**：根因=并行改码触发 client HMR 热重载、
  EditorView 重挂载销毁挂载级 pendingFocus → 新增 `window.__edrvPendingNav__`
  跨挂载交接槽（TTL 30s、落点才清）+ 落点前模型身份守卫；首开/交接注入/同文件/
  搜索入口四轮现场复测通过。
- **v0.8.0**：**DSH 0.1.7 兼容适配 + 文件树原生打开**——P0×3 修复（0.1.7 移除
  `settingsScope` 致整客户端停等 → 设置桥四级探测 + 15×2s 晚到重试；`installSection`
  移除 → `forms` 策略 + `export const Config` 与 section schema 同源；0.1.7 图标改名
  `Icon<Name>16→Regular` 致侧栏图标全灭 → `icons.ts` 跨版本出口 + 占位兜底）；新能力：
  文件树原生打开（`nativeOpenExts` 可配置范围，默认=让位清单，claim `canOpen` 同步让位）、
  插件管理页 icon + `locale/` 双语声明、图片缩放（适应宽度默认/±10%/每页签记忆）与
  PDF 百分比指示、perf 面板官方归档/置顶徽标、`edrv.readBinary` 二进制预览通道
  （octet-stream + base64 自动回退）。设置体系迁移：settings.yaml 一次性导入 profile
  Config，读写统一 `sectionOf/updateSection`（冲突重读重试）。
- **v0.7.0**：**资源管理器右键菜单**——区分文件 / 文件夹 / 根空白区三套菜单：打开方式…
  （已注册打开器选择）、在文件资源管理器中显示、添加引用到对话、新建文件/文件夹
  （支持 `a/b.c` 嵌套）、在文件夹中查找（搜索面板目录过滤）、剪切·复制·粘贴（应用内
  文件剪贴板，语义对齐 VS Code）、复制路径/相对路径、重命名/删除/移动（写操作走
  `edrv.fs*` 边界校验，删除带确认，与开着页签自动同步）、SVN 组。
- **v0.6.0**：**编辑器内断点调试（DAP）+ SVN 补丁/汇总/导出**——① DAP 桥通用化
  （适配器由扩展清单 `contributes.debuggers` 驱动，Lua 链路复用 emmylua 适配器、零游戏侧
  改动）：行首点击/`F9` 断点（悬停预览红点、禁用灰点、跨刷新持久化）、断点右键菜单与
  **整宽行内编辑浮层**（表达式/命中次数/日志消息/等待断点，模式内容独立记忆）、
  `.dsh/launch.json` 启动配置（`F5` 启动/继续、`emmylua_attach` 按进程名自动附加与多候选
  选择）、命中暂停跳转（chunkname 反向映射工作区文件）、活动栏**四段调试面板**
  （调用堆栈/变量/监视/断点 + 调试控制台 REPL）；② SVN 增强：补丁对话框、汇总对话框、
  导出（`svnExport`）。
- **v0.5.3**：**编辑器四项体验增强**——① `Ctrl+Shift+F` 时编辑器有选中则把选中文本
  自动填入搜索框并立即搜索（多行选区取首行；侧栏原本收起也生效）；② 页签数量上限
  （通用设置 `maxOpenEditors`，默认 10，**0 = 不限制**），超限自动关闭**最久未使用**的
  页签，固定页签与活动页签受保护、脏页签关闭前静默落盘；③ 页签栏溢出时鼠标滚轮即可
  横向滚动（`Shift+滚轮` 沿用浏览器原生横滚，不溢出时不接管）；④ **Markdown 预览**：
  `.md` / `.markdown` 经工具栏按钮、`Ctrl+Shift+V` 或命令栏切换 GFM 渲染（标题/列表/
  表格/代码块/KaTeX），复用官方 `MarkdownText` 原语，零新增依赖、自动跟随 DSH 主题。
- **v0.5.2**：**修复 macOS / npm 安装形态的兼容问题**——① schema 库按候选链解析
  （官方已把 vendored schemastery 改名为 `@deepseek-ai/schemastery`，安装树里没有裸
  `schemastery`），且 `@deepseek-ai/dsh-settings` 缺失不再拖垮整体 → 修复从 npm 安装时
  「设置 section 尚未装配 / 设置持久化未安装」（开发形态因有 devDependency 副本而不复现）；
  ② VSIX 解包保留归档自带 Unix 执行位并按入口名兜底补 0o755 → 修复 macOS/Linux 上语言
  服务器 spawn `EACCES` 起不来；③ 删除新建文件按平台分派删除命令（macOS/Linux 不再先试
  PowerShell 再回落）。
- **v0.5.1**：**适配 DSH 0.1.6-alpha.2**——会话作用域三级取值链（`uiSession.current`
  优先，兼容旧版 `sessions.list.current`；修复官方移除 `current` 后 Monaco 预热 / LSP
  同步 / 编辑 Tab 恢复 / 文件链接静默失效）；Office 与官方「不可预览」后缀让位官方
  查看器；页签路径统一为工作区相对路径（差异栏跳转与资源管理器显示形态一致，并修复
  连带的「在资源管理器视图中显示」失效与重复页签）；插件重载时注销 Monaco provider
  防止重复注册；peer 依赖清理与预发布区间修正。
- **v0.5.0**：**SVN 集成**——侧栏变更面板与状态徽标、自研日志弹窗（过滤 / 排序 /
  多选比较 / 区间 / Stop on copy / Include merged revisions / Statistics）、
  并排差异（基线 / 版本间 / 与工作副本）、诊断日志查看器。
- **v0.4.x**：LSP 与 Monaco 系列修复（见[常见问题](#常见问题)）；外部改动自动
  同步（v0.4.4）。
- **v0.3.x**：命令栏（v0.2.0）→ 代码片段 / 快捷引用（v0.3.0）→ 插件技能组
  （v0.3.3）。
- **v0.1.5x**：官方侧边栏形态（v0.1.60 推荐）、PDF 浏览编辑（v0.1.55）、
  系统集成（v0.1.53）、规则管理（v0.1.49 / 50）。

</details>
