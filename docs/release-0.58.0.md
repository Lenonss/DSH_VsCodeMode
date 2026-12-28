# dsh-vscode-mode v0.58.0 — HTML 计划生成器与墨白页面

日期：2026-12-28　上一版：v0.57.0

## 背景

HTML 计划模式原先主要靠页面子 Agent 手写整页 HTML，版式、交互与无障碍规则分散在提示里，改计划也要重新改页面。这个版本把生成方式改为「AI 只交结构化 PlanSpec，生成器产出计划页」，同时按 dsh-ui-design 的知识库重做页面视觉与交互。

## 改动

- 新增 PlanSpec v1 生成器核心 `skills/dsh-vscodemode-html-plan/runtime/generate-plan.mjs` 与宿主包装 `src/planGenerator.ts`：校验版本、标题、收益、主张层数与字段路径，支持段落、列表、提示、代码、工作区源码/文案引用、表格、流程、状态机、调用树、数据结构和受控 `prototype.html`。
- `exit_html_plan_mode` 支持直接传 `{ slug, spec }`：校验后写出 `plans/<slug>/plan.html` 与 `plan.spec.json`，自动派生审批 Markdown 并继续走官方 plan-review；校验失败不写文件、不弹审批。`html_plan_page({ slug, spec })` 用于预览与单独生成。
- 生成页带固定标记，只覆盖生成页，不覆盖手写计划页；旧 `plan` Markdown 与手写 `doc-*` 作者页继续可用，现有自动页解析成 PlanSpec 后走同一渲染路径。
- 计划页样式改为墨白校样体系：浅色纸面与独立深色配色、强调蓝只标操作和待决定；重做收益清单、提示块、决策卡、目录、底部操作条与原型分段工具条，补充阅读进度条、SVG 图标、键盘焦点、触屏命中区与窄屏安全区。
- 计划页 iframe 通过现有消息通道接收 DSH 当前明暗主题，设置根节点 `data-theme`，切换主题不重载内容；未收到宿主主题时跟随系统偏好。
- 新增 `references/plan-spec.md` 与 `references/ui-design-baseline.md`，更新技能说明与模式规则；设计基线整理自 philomelcc/dsh-ui-design（MIT），不要求运行时安装该插件或联网。
- 修复宿主工具 schema：对象参数显式声明 `additionalProperties: true`，避免 `defineTool` 在真实宿主上拒绝新参数。
- 包版本升到 `0.58.0`，README 安装示例、特性说明与更新日志同步更新。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `npm run typecheck` 通过，0 error |
| 定向回归 | 10 个受影响测试文件、163 条全部通过；新增生成器测试、工具真实 `defineTool` schema 编译检查与渲染运行时基线断言 |
| Vitest 全量 | 386 个文件通过、1 个跳过；4686 条通过、15 条跳过，48–49s。两次本地全量各有一条与本批无关的计时超时（`tests/svnActions.test.ts` 与 `tests/integrationMigration.test.ts`），隔离重跑分别为 26/26、3/3 通过 |
| Node 原生测试 | `node --test tests/nativeOpen.test.mjs` 9/9 通过，约 30s |
| 构建 | `npm run build` 通过，退出码 0 |
| 浏览器冒烟 | 生成的临时样例经 `pack.mjs` 打包后用无头 Chrome 检查浅色、深色与 500px 窄屏：收益清单、流程、决策卡、提示、目录和底部操作条布局正常；临时目录已删除 |

## 已知缺口与回退边界

- 本次只提交、打标并发布到 GitHub / npm，没有把 `0.58.0` 安装或部署到当前运行的 DSH profile；运行中的实例在刷新/重启并加载新产物后才会启用新工具入口。
- 真实 DSH 计划签中的端到端点击验收（生成 `spec` 页面、切主题、选择决策并回复）未在本轮执行，只有自动化测试与无头浏览器样例检查。
- 特殊界面仍需在 `prototype.html` 中写受控 HTML；生成器不会把任意整页 HTML 当作数据字段接收。
- 回退到 `v0.57.0` 后，已生成的新格式 `plan.html` 仍可按普通作者页打开，但不再支持 `spec` 参数和新的主题跟随；`plan.spec.json` 可作为源数据保留，不会被旧版本删除。
