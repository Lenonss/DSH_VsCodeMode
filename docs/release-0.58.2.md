# dsh-vscode-mode v0.58.2 — 快捷菜单新增 HTML 计划模式开关

日期：2026-12-28　上一版：v0.58.1

## 背景

此前开启或关闭 HTML 计划模式要手输 `/html-plan`、`/html-plan off`，或点输入框工具行里的模式 chip。快捷菜单根列顶部只有「自动思考」一个置顶开关，本次在下面增加「HTML 计划」开关，方便从菜单直接切换当前会话的模式。

## 改动

- 快捷菜单根列顶部新增「HTML 计划」置顶开关，样式对齐「自动思考」；根列高度与子列对齐偏移按两个置顶开关重新计算，并补禁用态样式。
- 开关状态读取并订阅当前会话的 `html-plan` 投影，不在 `quick-menu.json` 里保存状态；从输入框 chip、命令或计划审批改变模式时，菜单开着也会同步更新。
- 关闭变开启执行 `/html-plan`（不带任务），开启变关闭执行 `/html-plan off`，复用现有 `remote:commands` 命令通道与 HTML 计划动作桥。
- 没有活动会话或当前 DSH 不支持切换时，开关禁用并说明原因，不自动新建会话；切换进行中忽略重复点击。
- 命令成功后先显示目标状态，等会话投影确认后落定；命令失败或 2 秒未确认时回滚并提示原因；切换会话后旧会话结果不影响新会话的显示。
- 不修改 `quick-menu.json` 结构，不改 host 侧 `/html-plan` 命令、模式状态、规则或 `exit_html_plan_mode`。
- 包版本升到 `0.58.2`，README 安装示例与更新日志同步更新。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `pnpm typecheck` 通过，0 error |
| 定向回归 | 4 个测试文件、98 条全部通过（2.07s）：`htmlPlanSwitch` 15 条、`htmlPlanActions` 36 条、`quickMenu` 39 条、`quickMenuHost` 8 条 |
| 完整测试 | `pnpm test` 通过：Vitest 388 个文件通过、1 个跳过；4708 条通过、15 条跳过，34.90s；`node --test tests/nativeOpen.test.mjs` 9/9 通过，20.00s |
| 构建 | `pnpm build` 通过，退出码 0；`lib/index.js` 1,803,380 B、`lib/client.js` 1,279,920 B；产物含新开关文案与禁用态样式 |
| 发布核验 | 由 GitHub Actions Release 工作流执行；发布后独立核对 npm `gitHead`、SRI/shasum、GitHub 资产 SHA-256 与包内入口 |

## 已知缺口与回退边界

- 真实界面冒烟未完成：本机 Chrome 的电脑操作授权超时，没有在已打开页面实际点击验证；页面刷新加载 0.58.2 客户端后可见新开关。
- 兼容范围与 0.58.1 相同：DSH `0.4.0-rc.1` 及以上、`0.5.0` 以下。
- 回退到 `v0.58.1` 后快捷菜单回到只有「自动思考」置顶开关；`quick-menu.json` 无需迁移，已有按钮、组、技能和规则绑定不受影响。
