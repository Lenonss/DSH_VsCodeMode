# dsh-vscode-mode v0.48.0 — 跟进 DSH 0.2.3-alpha.3：工具注册表换代、React 19、写盘收口

日期：2026-11-30　上一版：v0.47.0

## 背景

DSH `0.2.3-alpha.3` 改了四件会打到插件的事：工具注册表换代（`register()` 不再接受 `when`，
工具提示词段并入 `ToolDefinition.guidance`）、客户端运行 React 19、`ctx.fs` 新增 `writeBytes`、
插件指引要求长任务显示进度条。v0.47.0 只处理了 MCP 那一块，这一版补齐其余。

**贯穿原则：版本隔离。** 每个新能力都先探测（`src/hostCapabilities.ts`），探测不到就按旧能力
运行；`peerDependencies` 与 `engines` 只放宽、不缩小，旧宿主照装照跑。

## 一、Claude 预设：门禁与提示词段按宿主换代走两条路

- **门禁**：旧宿主靠 `register(def, { when })` 隐藏 `web_fetch` / `web_search`。alpha.3 的
  `register(tool)` 只剩一个参数，`when` 被静默忽略——影子注册反而把官方已隐藏的 web 工具
  重新暴露给模型。新宿主改由 `webRouteReady()` 读 `agent.model.current().provider` 自行判定：
  路由不可用就不登记（已登记的先撤掉），与官方"路由就绪才显示"的语义一致。
- **提示词段**：alpha.3 把段文本交给 `ToolDefinition.guidance`，且"最近作用域的注册"决定段文本。
  影子定义用 `...baseDef` 会带上原 guidance，等于把刚清空的 `tool:*` 段又装回去。新宿主改为
  在影子定义里把 `guidance.text` 置空，并跳过旧的"注册空段"写法；旧宿主仍走旧写法。

## 二、React 19：只动清单与类型，不动逻辑

Web 与 Desktop 客户端在 alpha.3 起跑 React 19，插件从宿主模块表拿到的是 React 19.3。

- devDependencies：`react` / `react-dom` 升 `19.3.1`，`@types/react` / `@types/react-dom` 升 `~19.3`。
- peerDependencies：改为 `^18.2.0 || ^19.0.0`。**不缩成单边 ^19**——旧宿主还是 React 18，
  缩了会拦住安装；`peerDeps.test.ts` 同时断言 18.3 与 19.3 都在区间内。
- 代码侧预先扫过 React 19 移除的 API（`ReactDOM.render`、`findDOMNode`、
  `unmountComponentAtNode`、`propTypes`、`defaultProps`、`JSX.Element`、无参 `useRef`），0 命中。
  实际只有 3 处类型错：`QuickMenuPickers` 的 ref 类型在 19 下可为 null、`SettingsUi` 的
  children 形状过窄、`ModeSettings` 的返回注解。
- 测试侧：React 19 的元素标记是 `react.transitional.element`，`officialReview` 的元素断言
  改为同时认 18 与 19 两个标记。

## 三、写盘收进 `ctx.fs.writeBytes`

alpha.3 的 `ctx.fs.writeBytes` 在本地、沙箱、SSH 下都按字节原样落盘，正好补上插件此前
"绕开 ctx.fs 直写 node:fs"的那个旁路（`src/capture.ts` 曾为避开 SSH 写桥重复推送而刻意绕开）。

- 新增 `src/hostWrite.ts`：`writeFile(target, data, options?)` 先试 `ctx.fs.writeBytes`，
  不可用或失败回落 node:fs；插件 `apply()` 里 `bindHostFs(ctx.fs)` 绑一次。
- 22 个 host 模块改为从它导入 `writeFile`，调用点写法不变。
- **两条硬约束**：带 `flag` / `mode` 的调用（`wx`、权限位）不进 `ctx.fs`——文件系统服务没有
  等价物，换了会静默丢掉约束；`ctx.fs` 拒绝（工作区外、沙箱边界）时回落 node:fs，写入不丢。
- `src/capture.ts` 的写穿镜像同步取消旁路，注释改为按新规则说明。

## 四、长任务进度条

插件指引新增"用户等待或持续关注的耗时操作要显示进度条"。新增
`src/client/ui/progressBar.ts`：算得出百分比给确定态，算不出给不确定态（仍带
`role="progressbar"` 与 aria 值），并遵守 `prefers-reduced-motion`。

首个落点是 SVN 面板的整棵工作副本扫描——那是面板里最久的一次等待，原本只有一行
"读取变更中…"。其余面板按同一组件逐步接入。

## 五、核对但不改的部分

- 官方审阅四个扩展位（`forge.changes.toolbar`、`forge.changes.file.menu`、
  `forge.diff.line.annotation`、`forge.diff.comment.actions`）与 `ctx.forgeChanges.registerAnnotations`
  在 alpha.3 安装树里仍在，签名未变。
- 本插件不消费 `forgePanel.diffBases` / `localCommits` / `reviewLists` / `ChangeRequestSummary`，
  它们的新签名不影响我们。
- 会话面板角标、通用设置分组、`contextMenu.button` 的 className 变更：本插件没有注册这些 slot。
- 客户端包 import 维持包根写法（不换 `<包名>/client`）：新宿主两种写法等价，旧宿主只认包根。

## 验证

- `pnpm typecheck`：0 error（React 19 类型下）
- 定向单测：`npx vitest run tests/hostCapabilities.test.ts tests/hostWrite.test.ts
  tests/claudePreset.test.ts tests/peerDeps.test.ts tests/compat.test.ts
  tests/officialReview.test.ts tests/filesCssCompat.test.ts` → 7 文件 183 passed
- `pnpm build`：host + 5 个 chunk 产出正常，`check-client-artifacts` 通过
- 重启后待手验（本机 DSH `0.2.3-alpha.3`）：
  1. Claude Code 预设会话里 `web_fetch` / `web_search` 只在路由可用时出现；提示词里不再有两套工具说明；
  2. 侧栏「SVN 变更」首次扫描出现进度条；
  3. 任一文件保存后内容与保存前字节一致（BOM/CRLF 不变）；
  4. 浏览器控制台无 React 19 相关报错。

## 回滚

代码回退到 v0.47.0 即可；本版没有改动 profile 配置、`cordis.patch.yml` 与任何持久化格式。
`lib/` 为构建产物，回退后重新 `pnpm build`。
