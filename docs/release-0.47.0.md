# dsh-vscode-mode v0.47.0 — 接入官方 MCP，按版本让出插件自己的 MCP

日期：2026-11-30　上一版：v0.46.0

## 背景

DSH `0.2.3-alpha.3` 起自带 MCP 管理：Host 端是 `@deepseek-ai/dsh-mcp-manager`，浏览器端是插件页的
「连接器」标签（官方连接器 + 自定义 MCP 服务器）。本插件此前仍保留整套自己的 MCP 界面（我的 MCP /
项目 MCP / MCP 市场），与官方入口并存，用户要在两处判断该用哪个。这次收口：官方有 MCP 的版本上，
插件整套让位；旧版本行为一行不改。

## 一、一个闸门决定走哪条路

- 新增 host 模块 `src/officialMcp.ts`：用 `detectVersionLive()`（运行时版本优先）判定
  `>= 0.2.3-alpha.3`，进程内缓存。版本探测不到（空串）按旧版处理——宁可不切，也不误删用户正在用的
  MCP 配置。
- 新增 RPC `mcp.official` 返回 `{ version, official }`；客户端只读这一份结论，不在前端重算版本，
  两边判断不会分叉。
- 启动日志写明走哪条路，重启后一眼可查。

## 二、官方模式下不再装配插件的 MCP

`src/index.ts` 的 `installIsolation` + `installMcpRuntime` 改为条件执行，官方模式直接跳过。
连带停用：项目 `.mcp.json` 读取、私有 scope 隔离、`discover_project_mcp` 工具、`mcp.sessionSnapshot`
数据源。`mcp.*` RPC 形状未改、旧代码未删——旧版宿主照原样跑。

**代价（明说）**：官方 MCP 只有 profile / 组合层配置，没有项目级 `.mcp.json`，所以这条线上项目级
MCP 能力随之停用。要保留的服务器改到「插件 → 连接器 → 自定义 MCP 服务器」，凭据重新填。

## 三、设置页「MCP」页签 = 官方连接器映射

- 官方模式渲染新面板 `src/client/ui/OfficialMcpPanel.ts`：现状说明 + 「打开插件页的「连接器」」按钮 +
  官方 `mcpManager` 的服务器状态只读列表（名称 / 状态 / 错误），没有新增、编辑、启停、删除。
- 按钮先调设置区自己给的 `close()` 关掉设置页，再走 `ctx.get('pluginNavigation').openList()`；
  宿主没有该导航服务时退化成文字路径「左侧栏 → 插件 → 连接器」。
- 状态复用已有 RPC `mcp.manager.views`，不新增数据通道；共享轮询器 `src/client/officialMcpStatus.ts`
  在页面隐藏时停、有消费者才查、请求不重叠、过期响应丢弃。
- 官方标签页不能内嵌：`ConnectorsTab` 需要插件页私有的 `plugins.tab` props（`openPackage` /
  `openPage` / `page`）与 store face，外部注册方拿不到，所以只做「跳转 + 只读镜像」。

## 四、会话行标记与悬浮详情改读官方台账

原来显示的是插件自己管项目 MCP 的初始化进度；官方 manager 没有会话维度，因此换成全局健康摘要：
「共 N 台 · 已连接 / 连接中 / 失败 / 已关闭」，每台带状态与错误，超过 8 台截断。
行首标记只在有失败（⚠）或连接中（◌）时出现，平稳状态不占位，与旧行为一致。
文案明确写「全局范围，与会话无关」，不冒充本会话的连接状态。

## 五、技能按版本二选一

- 新增 `skills/dsh-vscodemode-mcp-connectors/SKILL.md`：官方 MCP 的入口（连接器页 / 自定义服务器 /
  `@deepseek-ai/dsh-mcp-manager/server` YAML 行）、自定义服务器字段与认证、**一个服务器顶多个仓库**
  （工具带 `projectPath` 一类参数时只建一条，`--path` / `cwd` 只能各定一个默认项目）、
  工具名 `mcp__<server>__<tool>` 与按需加载 `mcp__<server>__load_tools`、资源读取、状态与排错表、
  `.mcp.json` 迁移，以及界面上的两个坑（服务器行不能原地改名，改名等于删了重建；改配置等于换实例）。
- 旧技能 `skills/dsh-vscodemode-mcp/SKILL.md` 只在旧版出现。
- 实现：`src/skills.ts` 加 `SKILL_GENERATIONS` 表 + `skillVisibleIn` 过滤；闸门解析完成后调一次
  `control.invalidate()`，当前会话的技能目录立即刷新，不用重开会话。

## 验证

- `npm run typecheck`：0 error
- 最小范围单测：`npx vitest run tests/officialMcp.test.ts tests/skills.test.ts tests/mcpSettings.test.ts tests/mcpOfficialStatus.test.ts`
  - `officialMcp`：闸门边界（`0.2.3-alpha.2` / `alpha.3` / `rc.1` / `0.2.2` / 空串）+ 探测缓存
  - `skills`：两代 MCP 技能互斥、官方技能正文关键面、`skillVisibleIn` 纯函数
  - `mcpSettings`：官方模式换成映射面板且不再轮询 `mcp.snapshot` / `mcp.list`；旧版仍是原管理面板；
    缺状态通道时不留白屏
  - `mcpOfficialStatus`：状态映射、计数摘要、行标记只在失败或连接中出现、悬浮摘要与截断
- `npm run build`：`lib/index.js`、`lib/client.js` 等产物正常
- 本机（DSH `0.2.3-alpha.3`）重启后手验：设置 → VSCodeMode →「MCP」只剩官方映射与状态；
  会话行悬浮显示官方 MCP 摘要；技能目录只剩 `dsh-vscodemode-mcp-connectors`
