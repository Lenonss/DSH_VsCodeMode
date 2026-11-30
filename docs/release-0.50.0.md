# dsh-vscode-mode v0.50.0 — 删掉旧 MCP 栈与构建期样式回退

日期：2026-11-30　上一版：v0.49.0

## 背景

0.49.0 把 `engines.dsh` 下限定到 `0.2.3-alpha.3` 之后，插件里"旧宿主专用"的两块代码已经没有执行
路径：插件自己那套 MCP 管理（运行时 / 连接池 / 项目 MCP / 管理面板）和构建期的旧宿主样式自注入。
这一版把它们删掉，代码量与产物一起缩小。

## 一、旧 MCP 栈整体下线

官方 `mcpManager` 从 0.2.3-alpha.3 起接管 MCP，插件的整套自管实现不可达。删除：

| 位置 | 删除内容 |
| --- | --- |
| host | `mcp.ts`、`mcpRuntime.ts`(599)、`mcpPool.ts`(264)、`mcpBridge.ts`、`mcpDiscover.ts`、`mcpIsolation.ts`、`mcpProject.ts` |
| host 装配 | `installProjectMcp` / `installIsolation` / `installMcpRuntime` 三个入口，改为一条启动日志 |
| RPC | `mcp.list` / `mcp.snapshot` / `mcp.sessionSnapshot` / `mcp.save` / `mcp.remove` / `mcp.toggle` / `mcp.refresh` / `mcp.projects` / `mcp.projectConnect` / `mcp.projectSave` / `mcp.projectRemove` / `mcp.projectToggle` / `mcp.projectRefresh`（13 条），以及 `shared/rpc` 里对应的请求/响应类型 |
| client | `mcpState.ts`、`mcpSessionState.ts`、`ui/McpSessionStatus.ts`、`mcpForm.ts`；`McpSettings` 的三个子页签与整套表单/动作（`McpManagePanel`、`ServerCard`、`ProjectGroup`、`McpForm`、`cardActions`、`saveDraft`、`useMcpState`） |
| client 装配 | 会话行标记只保留官方台账摘要（`OfficialMcpIcon` / `OfficialMcpDetail`），不再按版本二选一 |

保留：`officialMcp`（`mcp.official` 判定）、`mcpManagerBridge` / `mcpManaged`（官方 manager 端口）、
`mcp.manager.*` 控制 RPC、`OfficialMcpPanel`、`shared/mcp.ts` 里官方路径仍在用的类型。

## 二、构建期旧宿主样式自注入删除

`tsdown.config.ts` 不再生成 `/*dsh-style-fallback*/` 片段：0.2.3-alpha.3 起宿主一定按
`meta.stylesheets` 装样式，那段自注入只剩噪声。同步删除的还有：

- `scripts/check-client-artifacts.mjs` 的 `verifyStyleFallback` / `fakeDocument` 与三条对应断言；
- `tests/clientArtifacts.test.ts` 里构造回退块的 fixture 与两条"回退缺失/回退错误"用例。

## 三、接管判定不再比版本，旧 MCP 技能一并下线

`engines.dsh` 已经把下限定在 0.2.3-alpha.3，`officialMcp` 那层"版本比较 + 恒真判断"只剩样板：

- `src/officialMcp.ts` 缩成 `officialMcpInfo()`：返回 `{ version, official: true }`，版本只用于界面展示；
  `isOfficialMcp`、`officialMcpGate`、缓存与复位全部删除，`src/shared/officialMcp.ts` 一并删除。
- `src/skills.ts` 删掉代际机制（`SKILL_GENERATIONS`、`SkillGeneration`、`skillVisibleIn`、
  `currentGeneration`、`listSkills` 的 generation 参数与装配期切换缓存那一段）。
- `skills/dsh-vscodemode-mcp/`（旧版自管 MCP 的技能）删除，只留 `dsh-vscodemode-mcp-connectors`。

## 四、插件自建会话不再掉进「未分组」

DSH 的 `session/create` 里 `workspaceId` 与 `cwd` 互斥，传哪个走哪条。插件新建会话的三处调用
（AI 深度分析旁路会话、快捷菜单 `ensureSession`、SVN 面板）原来都只传 `cwd`，网关只把会话建在
那个目录、完全不挂载工作区，会话不进任何 workspace 的 `sessionIds`，侧栏只能归到「未分组」；
而 DSH 的补登记只在首次初始化跑一次，之后没有「把已有会话加进工作区」的接口，漏了就不会自愈。

| 位置 | 改动 |
| --- | --- |
| `addToConversation.ts` | 新增 `workspaceIdOf` 按 `normalizeWsPath` 口径反查已注册工作区，命中就改传 `workspaceId`；`createPayloadOf` 保证两者只传一个 |
| `newDraftSession` | 主路径 `sessions.create`、legacy `remote.session`、wire 直调三条通道共用同一份载荷，不会出现「主路径带 workspaceId、兜底退回 cwd」 |
| `startDraftSession` | 新增可选 `workspaceId`，调用方已知就优先用它，不再按 cwd 反查 |
| 建会话后 | 回读一次工作区成员，没挂上就打 `[dsh-vscode-mode] 会话未挂进工作区`（只在快照确实给出 `sessionIds` 数组时判断，不放假警报） |
| `openFlow.ts` | `spawnInWorkspace` 的回落分支不再丢掉调用方算好的 `workspaceId` |

只认路径完全相同：传 `workspaceId` 会让网关把会话 cwd 取成工作区路径，`cwd` 只是工作区子目录时
硬挂会把工作目录抬到工作区根，副作用大于收益，故不匹配、继续只传 `cwd`。

未覆盖：已经漏登记的 31 个历史会话不会被追溯处理。补它们要先退出 DSH 再改
`~/.dsh/storages/workspace.json`（该文件只有进程内写者，运行期间手改会被内存旧状态覆盖）。

## 五、体积变化

| 产物 | 0.49.0 | 0.50.0 |
| --- | --- | --- |
| `lib/index.js` | 1,700,378 | 1,585,557 |
| `lib/client.js` | 1,401,788 | 1,132,933 |
| `lib/client.excel.js` | 11,600,224 | 11,384,075 |

host 少 115 KB，客户端主产物少 269 KB（主要是 MCP 管理面板与其样式）。

## 验证

- `npx tsc -p tsconfig.json --noEmit`：0 error
- 定向单测：`svnAiPlan`(41) / `addToConversation`(85) / `openFlow`(20) / `svnDeepTask`(16)，162 passed
  （`svnAiPlan` 里 7 个 `newDraftSession` 用例锁住新契约：命中工作区改传 `workspaceId`、已知
  `workspaceId` 优先、wire 直调同样带、子目录不硬挂、无关目录不编造、自检 warn 有/无）
- 全量 `npm test`：368 个文件通过 / 1 跳过，4441 passed / 15 skipped，退出码 0
- `npm run build`：host + 5 chunk 正常，`check-client-artifacts` 通过；`lib/client.js` 1,132,933 字节
- `clientArtifacts`(16) / `mcpSettings`(6) / `skills`(32) 等 MCP 下线相关单测同批通过
- 删除的测试：`mcpForm`、`mcpIsolation`、`mcpPool`、`mcpPoolStall`、`mcpRuntime`、`mcpStatus`
  （随被测代码一并移除）

重启后手验：

1. 设置 → VSCodeMode → MCP 页签仍是「MCP 已交给官方连接器」与官方状态列表；
2. 侧栏会话行的 MCP 角标只有官方口径（失败 ⚠ / 连接中 ◌）；
3. 设置页其余五个页签正常；
4. 插件日志不再出现 MCP 运行时装配行，改为一行「MCP 由官方连接器管理」；
5. 用 SVN 面板或快捷菜单新建一次会话，侧栏应直接出现在对应工作区分组下，不再落「未分组」；
   Console 不应出现「会话未挂进工作区」。

## 回滚

回退到 v0.49.0 的代码与 `engines.dsh`。本版未改 profile 配置、`cordis.patch.yml` 与持久化数据。
