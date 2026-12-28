# dsh-vscode-mode v0.58.1 — 修复结构化计划的预览恢复

日期：2026-12-28　上一版：v0.58.0

## 背景

v0.58.0 把 HTML 计划模式改为 `exit_html_plan_mode({ slug, spec })` 结构化提交，但计划页签的实时预览与刷新恢复仍只读取旧的 `plan` 字段。结构化提交的事件参数里没有 `plan`，客户端解析不到计划正文，其它对话里的计划页签会停在“计划暂未能在文件编辑器打开”，只能回退官方查看器。

## 改动

- 新增浏览器可用的纯模块 `skills/dsh-vscodemode-html-plan/runtime/spec-markdown.mjs`：承载 PlanSpec 校验、图示 DSL 序列化、审批 Markdown 生成和 `submissionMarkdown(spec, slug)`，不引入 Node 文件系统依赖。
- `src/client/planState.ts` 在实时 `createPlanFeed` 与刷新后的 `planFromEntries` 两条路径统一解析提交：优先保留旧 `args.plan`；缺失时从 `args.slug` 与 `args.spec` 校验并派生计划正文，恢复 `HTML 计划页：plans/<slug>/plan.html`、`htmlPath` 和 `htmlPlanMode`。非法 spec、缺少 slug 或旧格式不命中时仍按原规则跳过。
- 宿主生成器 `src/planGenerator.ts` 改用同一个 `submissionMarkdown`，审批文字与计划页签使用的文字保持一致；`generate-plan.mjs` 的校验与 Markdown 函数改为从纯模块导入并复导出，页面渲染逻辑不变。
- 补回归测试：`tests/planState.test.ts` 覆盖结构化提交的实时预览、刷新找回和非法数据；`tests/planBridge.test.ts` 覆盖结构化提交带生成页路径转入预览。
- 包版本升到 `0.58.1`，README 安装示例与更新日志同步更新。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `npm run typecheck` 通过，0 error |
| 定向回归 | 6 个受影响测试文件、111 条全部通过；包含 planState 17 条、planBridge 15 条、planGenerator 11 条及 HTML 计划相关测试 |
| 真实数据检查 | 用工作区 `plans/quick-menu-html-plan-switch/plan.spec.json` 调用纯模块：校验通过，派生 Markdown 含正确标题、收益小节与 `HTML 计划页：plans/quick-menu-html-plan-switch/plan.html` |
| 构建 | `npm run build` 通过，退出码 0；`lib/index.js` 1,803,380 B、`lib/client.js` 1,275,842 B |
| 发布核验 | 由 GitHub Actions Release 工作流执行；发布后独立核对 npm `gitHead`、SRI/shasum、GitHub 资产 SHA-256 与包内入口 |

## 已知缺口与回退边界

- 本补丁只修复客户端预览恢复与共享 Markdown 派生，不改变计划生成器的页面结构、样式、主题、审批通道或手写计划页。
- 当前运行中的 DSH 实例需加载 0.58.1 客户端后才会恢复；旧对话里的计划文件与 `plan.spec.json` 不需要迁移。
- 回退到 `v0.58.0` 后，结构化提交仍会再次出现预览恢复问题；已生成的文件不受影响。
