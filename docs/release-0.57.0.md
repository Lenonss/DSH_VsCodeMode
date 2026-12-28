# dsh-vscode-mode v0.57.0 — 计划页收益模块

日期：2026-12-28　上一版：v0.56.0

## 背景

html-plan 模式生成的计划页只说明改什么、怎么做，读者要自己从主张里推算做完能得到什么。这个版本在每张计划页的标题下方、主张树之前固定放一个「做完你能得到什么」模块，用结果句子写明计划落地后的收益。

## 改动

- 标准页（`src/planAutoPage.ts`）新增收益小节解析：`## 做完你能得到什么`（兼容收益 / 得到什么 / 好处 / 价值 / outcome / benefits 等标题）渲染成 `<doc-gains>`，排在主张树之前，不占主张编号，也不进决策清单；文档兜底页同样生效。
- 作者页运行时（`runtime/htmlplan.js`、`runtime/htmlplan.css`）新增 `doc-gains` 渲染器：固定标题「做完你能得到什么」，浅底色、左侧强调边框，沿用现有主题变量，深浅主题都可读，并登记进页面目录。
- 页面骨架模板 `templates/plan.html` 增加占位收益模块；技能文档、元素说明、页面简报模板同步说明 `gains` 字段与 `<doc-gains>` 写法。
- 规则与校验：`htmlPlanGuidance.ts` 要求主 Agent 写收益小节、页面子 Agent 用 `<doc-gains>` 写模块；`exit_html_plan_mode` 缺少收益小节时拒绝提交；`pack.mjs --lint-only` 对带 `doc-plan` 但缺少或内容为空的 `doc-gains` 报错，排在主张树之后给警告。
- 兼容旧页：打开既有计划页时的自动打包（`src/planPagePack.ts`）带 `--legacy-plan` 开关，旧作者页缺少收益模块只警告，不影响已生成页面打开；旧计划页本身未改动。
- 包版本升到 `0.57.0`，README 安装示例、特性说明与更新日志同步更新。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `npm run typecheck` 通过，0 error，退出码 0 |
| 定向回归 | 21 个 `htmlPlan*` / `plan*` 测试文件，294 条全部通过；新增收益解析、渲染、规则文本、lint 报错与旧页兼容用例 |
| Vitest 全量 | 386 个文件通过、1 个跳过，4673 条通过、15 条跳过，45.25s，退出码 0 |
| Node 原生测试 | `node --test tests/nativeOpen.test.mjs` 9/9 通过，19.20s，退出码 0 |
| 构建 | `npm run build` 通过，退出码 0；`lib/index.js` 1,758,263 B、`lib/client.js` 1,264,541 B |
| 浏览器冒烟 | 真实 Chrome 158 无头渲染打包后的 `<doc-gains>` 页面：浅色与深色主题下模块标题、强调边框、浅底色与两条收益都正常显示；两版 DOM 都生成 `.gains-title` / `.gains-body`，Console 无错误；临时包与截图已删除 |
| 计划页校验 | `plans/htmlplan-gains/plan.html` 更新为使用 `<doc-gains>` 后 `pack.mjs --lint-only` 通过 |

## 已知缺口与回退边界

- 本次只提交、打标并发布到 GitHub / npm，没有把 `0.57.0` 安装或部署到本机 DSH profile；运行中的实例仍是旧版本，插件更新并刷新页面后才会加载新版本。
- 更早生成的计划页不会自动补收益模块；它们保持原样，打开时由兼容开关照常打包显示。
- 没有数据格式或持久化状态迁移。回退到 `v0.56.0` 后页面照常显示，但不再有收益模块，也不会再拦截缺少收益小节的提交。
