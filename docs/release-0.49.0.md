# dsh-vscode-mode v0.49.0 — 硬门槛 0.2.3-alpha.3，下线兼容性报告与旧宿主分支

日期：2026-11-30　上一版：v0.48.0

## 背景

0.48.0 把 alpha.3 的新能力接进来时，每个能力都留了"旧宿主走原路径"的分支。这一版换一种做法：
直接用官方机制声明最低 DSH 版本，让框架挡住旧宿主，然后删掉那些分支——不再自己兜。

## 一、`engines.dsh` 下限抬到 0.2.3-alpha.3

机制在官方侧，插件只需声明：

- `@deepseek-ai/dsh-app-boot` 的 `plugin-compatibility.ts` 用 `engines.dsh` 判定；一旦声明了它，
  `peerDependencies` 不参与判定。不满足就判 incompatible，启动时跳过并记一条不兼容原因。
- 插件管理器的版本页读到同一份 `requirements`，显示「新版本需要更新 DSH · {version} 需要
  {peers}，当前 DSH 为 {runtime}」，并挡住该版本的更新入口。

现在 `engines.dsh` = `>=0.2.3-alpha.3 <0.3.0-0`。低于 0.2.3-alpha.3 的 DSH 装不了也跑不了本插件，
装之前管理器就会拦下并说明原因。

## 二、兼容性报告整块下线

门槛生效后，"报告自己和这个 DSH 兼不兼容"没有意义了（不兼容根本不会加载）。移除：

- host：`buildReport`、`detectExternal`、`detectGuards`、`versionAdapters`、`duplicateEntries`、
  `familyLabel` 的版本线对照表；RPC `compat`；启动日志改成只报激活警告。
- 客户端：设置页「其他」里的整节「兼容性」（版本适配 / 外部插件与服务 / 客户端适配 / 护栏 / 警告
  五组）、插件详情页的 `plugins.detail.section` 状态段、`clientSummary` 适配项汇总。
- 保留：`routeConflict`（路由前缀冲突护栏，仍在装配时用）、身份常量、项目 MCP 条目 id 解析、
  开发形态（devForm）读写。

## 三、Claude 预设收敛成单路径

上一版按 `toolRegistryV2()` 分新旧两条路。门槛生效后旧宿主不存在，简化为一条：

- 只调 `agent.ctx.tools.register(def)`（不再传 `when`），web 工具由 `webRouteReady()` 按当前
  路由自行登记/撤销；
- 影子定义把 `guidance.text` 置空（工具提示词段随 `guidance` 走）；
- 删掉"注册空 `tool:*` 段"的整套机制（`SHADOWED_PROMPT_SECTIONS` 的用法、`entry.sections`）。

`hostCapabilities` 从三个探测缩到只剩 `hasWriteBytes`。

## 四、这次没删的两块（下一批）

- **旧 MCP 栈**：`mcpRuntime` / `mcpPool` / `mcpBridge` / `mcpDiscover` / `mcpIsolation` /
  `mcpProject` 与客户端的管理面板、`mcpState`、以及 12 个 `mcp.list` / `mcp.snapshot` /
  `mcp.project*` RPC。它在门槛生效后已不可达，但与设置页和 RPC 契约强耦合，删它需要连带改
  `shared/rpc` 的类型表与设置页页签；放到下一批单独验证，避免在重启前动设置页。
- **tsdown 的旧宿主样式自注入**：`styleFallbackOf` 与 `check-client-artifacts.mjs` 里对应的
  断言是一对，删除需要同步改构建检查；同样留到下一批。

## 验证

- `npx tsc -p tsconfig.json --noEmit`：0 error
- 定向单测：11 个文件 218 passed / 8 skipped（`compatSummary`、`pluginDetailSection` 两个测试
  文件随代码删除；`compat.test.ts` 只留身份常量与路由护栏；`dshVersion.test.ts` 去掉版本线表）
- `pnpm build`：host + 5 个 chunk 正常，`check-client-artifacts` 通过
- 重启后手验：
  1. 插件页版本页不再出现「新版本需要更新 DSH」（本机是 alpha.3，满足门槛）；
  2. 设置 → VSCodeMode 不再有「兼容性」分组，其余分组正常；
  3. 插件详情页不再有 VSCodeMode 状态段；
  4. Claude Code 预设工具描述仍是 Claude 版，提示词里没有重复的工具说明。

## 回滚

代码回退到 v0.48.0；`engines.dsh` 一并回退才能让旧宿主重新装得上。本版没有改 profile 配置、
`cordis.patch.yml` 与任何持久化数据。
