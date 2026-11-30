# dsh-vscode-mode v0.46.0 — 设置页六页签重构 + 新对话默认模式 + 内置 Claude Code 预设

日期：2026-11-30　上一版：v0.45.0

## 背景

三件事收口：设置页此前一屏平铺六类卡片，找东西靠滚动；「新对话用哪种模式」只能去 DSH 官方设置里改；
Claude Code 预设依赖第三方包，而 DSH 0.2.3-alpha.2 改了 Office 工具包名，那条声明整条加载失败，
预设从选择器里消失、会话里也切不过去。

## 一、设置页：六个页签 + 统一分组

```
通用     新对话默认模式 / 文件链接工具 / 快捷键
编辑器   侧栏宽度、页签上限 / 原生预览后缀 / 引用接入 / 搜索替换
集成     SVN / 系统集成 / 开发形态与插件更新
MCP      我的 MCP / 项目 MCP / MCP 市场
语言与 AI 语言服务器（LSP）/ AI 内联补全
诊断     会话盘点与归档 / 压缩调优 / 兼容性报告 / Univer 缓存
```

- 顶层页签等宽图标条，`aria-current="page"` 标当前页；页签按钮的 `aria-controls` 指向内容区 `vsm-settings-content`。
- 页签图标改为本地线性 SVG（`icons.ts` 的 `tabIcon`），不依赖宿主图标命名——DSH 换图标集不会让设置页变空。
- `SettingsUi` 新增 `SettingGroup`（组标题 + 一句说明）与 `SettingRow.kind`（`numeric` / `switch` / `long` 三档列宽）；
  全页只用一种标题层级。
- MCP 管理收进「MCP」页签，内含三个子页签；快照轮询只在 MCP 页签开启，切走或页面隐藏即停。

## 二、新对话默认模式

- 「通用」页新增下拉框：读写 DSH 官方 `agent-preset-registry` 设置的 `selectedDefault`，
  与官方「新任务默认值」共用同一份状态，本插件不存第二份。
- 新增 host 模块 `src/presetDefault.ts` 与 RPC `vscode.presetDefaultGet` / `vscode.presetDefaultSet`：
  写入前先确认 id 在预设表里，按 `revision` 做乐观并发；旧宿主没有 `agentPresets` 服务时返回可读原因而不是静默失败。
- 选项来自宿主 `agentPresets.list()`：装配失败的预设置灰保留（不假装可选），保存失败回滚到旧值并就地报错。

## 三、内置 Claude Code 预设（不再依赖第三方包）

- 提示词、13 项工具描述、9 段式压缩后端与预设插件本体收录进本包（`src/claudePreset*.ts`，MIT，
  出处与改动见 `THIRD-PARTY-NOTICE.md`），构建为 `lib/claude-preset.js` 与 `lib/claude-preset-compaction.js`。
- bundle patch 自行声明 `preset-claude-code`，子插件行指向 `dsh-vscode-mode/claude-preset`；
  preset id 仍是 `claude-code`，已保存的默认值与历史会话继续有效。
- Office 工具行改用 `@deepseek-ai/dsh-tool-document`（`dsh-tool-office` 在 DSH 0.2.3-alpha.2 改名）——
  这正是此前整条预设被判「加载失败」的原因。
- 装了本包就不要再装第三方 `dsh-claude-preset`：同一 preset id 会重复注册，只能留一个。

## 验证

- `npm run typecheck`：0 error
- `npm run test`：vitest 378 文件（376 通过 + 2 跳过）、4647 通过 / 22 跳过，51.5s；`node --test` 9/9
- `npm run build`：`lib/index.js` 1,704,182 B、`lib/client.js` 1,397,052 B、
  `lib/claude-preset.js` 56 KB、`lib/claude-preset-compaction.js` 11 KB
- 设置页重构后的测试契约同步：`tests/mcpSettings.test.ts` 的页签断言按新六页签与 `[图标, 文案]` 结构重写；
  `mcpSettings` / `mcpIsolation` 的官方原语桩补齐 `icons.ts` 在模块加载期探测的图标名
- 本机实测（DSH 0.2.3-alpha.3）：设置 →「Agent 预设」里 Claude Code 不再显示「加载失败」；
  VSCodeMode 设置的下拉里该项从置灰变为可选
