# dsh-vscode-mode v0.52.0 — 「要求修改」不再关掉计划模式，重进模式必须提交计划

日期：2026-12-02　上一版：v0.51.1

## 现象

两条都是用户实报，已在会话日志里复现：

1. 交出 HTML 计划后点审批卡片的「要求修改」，后面接着发的修改意见被当成普通消息，模型直接开始执行；
   面板上的计划状态也不再回到「待审批」。
2. 之后再执行 `/html-plan 任务`，模式确实开了，但模型只把计划页文件交了出来，没有提交计划——
   既没有计划页签，也没有审批卡片。

## 根因

- **「要求修改」等于 `ASK_CANCELLED`。** 官方审批卡片（`@deepseek-ai/dsh-client-ui-user-questions`
  的 `PlanReviewPanel`）只渲染「同意执行」和「要求修改」两个按钮，「要求修改」并不是选「继续规划」
  这个选项，而是把整个提问 reject 成 `ASK_CANCELLED`。插件的 `leaveOnTakeover` 把这个信号理解成
  「用户要自己打字接管」，于是执行 `/html-plan off` 结束模式并结束本轮。模式一关，状态句变成
  inactive，用户下一条消息就成了普通后续，模型自然开始执行。
  证据：会话 `session-2a77332b` 第 577 号事件调用 `exit_html_plan_mode`，577→578 号隔了 410 秒
  （人读完再点），随后立刻跑 `/html-plan off`，工具回执是「HTML plan mode has been left」；
  `session-4fb8da29` 同样，点击前隔了 1589 秒。
- **计划页的「回复」也顺手关模式。** `submitPlanResponse` 在没有待审批卡片时，发完消息还会执行
  `/html-plan off`（旧注释写的是「等价于批准」）。计划页只有存在待审批卡片时才把按钮标成
  「回复并执行」，没有卡片时它只是「回复」。
- **引导文本把「交文件」和「交计划」说成了一回事。** 规则段写的是「交付物：一页计划页」「页面由插件
  负责生成」，模型很容易认为写完 `plans/<slug>/plan.html` 再用 `present` 交出去就算交付完成。
  实测那一轮请求头里有 129 个工具、`exit_html_plan_mode` 在列，系统提示里也有规则，模型仍然选了
  `present`。
- **两个宿主进程整文件覆盖同一份状态文件。** `~/.dsh/dsh-vscode-mode/cache/user/html-plan-mode.v1.json`
  被桌面端和 Web 端共用，各自在内存里存一份、落盘整块覆盖；实测本会话 11:25:20 进入模式的记录
  被另一进程 11:25:35 的一次写盘清空。
- **状态文件还会被插件自己的缓存清扫删掉。** `sweepTreeCache()` 在每次启动时跑，`user/` 目录里
  未在 `CACHE_SCHEMAS` 登记的文件一律按「未知残留」删除，而 `html-plan-mode.v1.json` 恰好没登记。
  实测：11:31 文件还在，11:40:49 重启后整个文件消失。状态一丢，`entered` 就退回会话投影折叠，
  而投影在重启/历史分页时可能折出错的活跃态——这份旁车当初就是为绕开投影才写的。

## 本版改动

| 位置 | 内容 |
| --- | --- |
| `src/htmlPlanMode.ts` | `leaveOnTakeover` 换成 `onReviewDismissed`：`ASK_CANCELLED` 时只 `concludeTurn()`，返回 `{ approved: false, exited: false }`，不再执行 `/html-plan off`；回执与头部说明同步 |
| `src/htmlPlanGuidance.ts` | 规则段钉死「唯一提交方式是 `exit_html_plan_mode`」，写明「只写 plan.html 或用 present 交文件都不算提交」「关掉审批卡片（含要求修改）后模式保持开启」；活跃状态句改成每个请求都提醒提交方式 |
| `src/client/htmlPlan/planActions.ts` | `submitPlanResponse` 没有待审批卡片时只发消息，不再退出 HTML 计划模式 |
| `src/client/htmlPlan/HtmlPlanPanel.ts` | 计划页「回复」把「是否有待审批卡片」传下去，没有卡片时按普通消息发送 |
| `src/htmlPlanState.ts` | 落盘改为「读旧文件 → 合并其他进程的会话记录 → 写」，本进程碰过的会话仍以内存为准 |
| `src/paths.ts` | `CACHE_SCHEMAS` 登记 `html-plan-mode`，否则启动清扫把状态文件当未知残留删掉 |
| `tests/htmlPlanMode.test.ts` | 取消审批两例改为「模式保持开启、只结束本轮」，新增回执文案断言 |
| `tests/htmlPlanActions.test.ts` | 「发送后顺手退出」改为「只发消息，不退出」 |
| `tests/htmlPlanGuidance.test.ts` | 新增唯一提交方式、模式保持开启、状态句提醒三条断言 |
| `tests/htmlPlanState.test.ts` | 新增合并写盘用例：另一进程写的会话记录不被覆盖 |

## 行为变化

- 点「要求修改」后 HTML 计划模式**保持开启**：接着发的消息按修改意见处理，改完重新提交会再弹一次审批卡片。
  要放弃规划，点面板「退出计划模式」或执行 `/html-plan off`。
- 计划页的「回复」不再等于批准：没有审批卡片时它只把文字发给 agent。批准仍然只能点「同意执行」。
- 计划页文件不是交付物：写完 `plans/<slug>/plan.html` 仍必须调用 `exit_html_plan_mode` 提交。

## 产物

| 产物 | 字节 |
| --- | --- |
| `lib/index.js` | 1,591,133 |
| `lib/client.js` | 1,132,680 |
| `lib/client.rules.js` | 14,162 |
| `lib/client.debug.js` | 18,279 |
| `lib/client.excel.js` | 11,384,075 |
| `lib/client.excelcodec.js` | 1,003,048 |

## 验证

- `tsc -p tsconfig.json --noEmit`：0 error
- 最小范围用例（12 个文件、174 例全通过，2.57s）：`htmlPlanMode` / `htmlPlanActions` / `htmlPlanGuidance` /
  `htmlPlanState` / `htmlPlanPage` / `htmlPlanCommand` / `htmlPlanProto` / `htmlPlanAutoPage` /
  `htmlPlanGptCompat` / `htmlPlanPageTool` / `htmlPlanPack` / `paths`
- `tsdown` + `check-client-artifacts`：六个产物齐全，告警与上一版同源，本版未新增
- 本机单测环境说明：DSH 沙箱（workspace-write）下 node 无法 spawn 任何子进程（连 `node.exe` 都是
  EPERM），vite/vitest 起不来；本次是在放开权限后跑的用例
- 重启后实测：新宿主进程 11:40:49 起来（PID 56656），本会话系统提示里已是新规则文本
  （`唯一方式是调用 exit_html_plan_mode`），`exit_html_plan_mode` 在工具列表里；同时也正是在这次重启里
  发现状态文件被启动清扫删除

## 未覆盖

- 没做真机手验：宿主侧改动要重启 DSH 实例才生效。第一次重启（11:40:49）只带上了前四组改动，
  清扫登记这一条是重启之后才补的，要等下一次重启才生效（清扫只在启动时跑一次，所以期间不会再删）。
  手验四步：`/html-plan 任务` → 卡片出现；点「要求修改」→ 面板仍显示模式活跃；发修改意见 →
  模型重新调用 `exit_html_plan_mode`、卡片再出现；点「同意执行」→ 模式退出并开始执行。
- desktop profile 里装的是 0.46.1 的实体副本，本版按决定**只更新 Web 端**（junction 指向本仓库），
  桌面端行为仍是旧的。
- 会话投影与旁车状态在宿主重启后的一致性没有新验证：本次只改了写盘合并与清扫登记，读路径未动。

## 回滚

回退到 v0.51.1 即可。本版未改 profile 配置、`cordis.patch.yml`、持久化数据与依赖；
状态文件格式仍是 `version: 1`，新旧版本可互相读取。
