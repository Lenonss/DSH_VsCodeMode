# dsh-vscode-mode v0.58.3 — 界面计划默认可点原型与兼容修复

日期：2026-12-28　上一版：v0.58.2

## 背景

新 PlanSpec 之前把 `prototype` 定位为字段覆盖不到时的兜底，AI 更倾向用静态图或流程图交差，而且结构化页面还不能声明多宽度预设和 `HtmlPlan.ui` 页面脚本。本版本把界面/交互计划改成默认必须提供可点原型，同时补齐相关字段、示例和打包兼容修复。

## 改动

- 模式规则和技能说明改为默认硬要求：涉及界面、布局、按钮、表单、弹窗、状态切换、拖拽、动画、编辑器或面板时，必须至少有一个 `prototype` 且 `live: true`；静态 `doc-mock`、流程图或文字不能代替，只有用户明确不要视觉预览时才豁免。
- PlanSpec 的 `prototype` 新增 `widths`（最多 8 个 240–4000 的宽度）、`fit`（`width|natural`）、`thumbnail`；顶层新增 `pageScript`（字符串或数组，最多 64 KB），生成页在 `DOMContentLoaded` 后执行，可直接调用 `window.HtmlPlan.ui` 的 `mock / on / state / drag / scrub / inspect`。脚本中的 `</script` 会被转义，仍运行在计划页沙箱 iframe 内。
- 更新模式规则、技能说明、PlanSpec 文档与设计基线，新增可直接复制的示例 `examples/ui-prototype-plan.spec.json`，并在文档中提供界面计划片段、反例和自检清单。
- 同步纳入工作区已有的兼容修复：`pack.mjs` 接受 `textarea.src` 作为 `doc-code` / `doc-text` 的源码载体，并在 `--quiet` 下保留错误详情，确保生成页的代码块能正常打包；`cordis.patch.yml` 移除 DSH 已删除的 workflow 声明，避免 Web 端 Claude Code 预设被判无效；`docs/version-adaptation.md` 补充适配记录。
- 包版本升到 `0.58.3`，README 安装示例与更新日志同步更新。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `npm run typecheck` 通过，0 error |
| 定向回归 | 受影响测试 10 个文件、163 条全部通过：计划生成/规则/原型/预览恢复与 Claude 预设、打包兼容测试 |
| 示例检查 | `examples/ui-prototype-plan.spec.json` 通过 `validatePlanSpec`，可生成 `doc-mock proto live`、多宽度与 `pageScript` |
| 构建 | `npm run build` 通过，退出码 0；`lib/index.js` 1,806,540 B、`lib/client.js` 1,280,737 B |
| 发布核验 | 由 GitHub Actions Release 工作流执行；发布后独立核对 npm `gitHead`、SRI/shasum、GitHub 资产 SHA-256 与包内入口 |

## 已知缺口与回退边界

- 本版本没有自动把新版本安装到当前运行的 DSH profile；刷新/重启并加载新产物后生效。
- `pageScript` 只能运行在计划页沙箱内，不能访问父 DSH 页面；涉及文件读写或跨窗口通信的原型仍受 iframe 沙箱限制。
- 回退到 `v0.58.2` 后，已生成的新格式页面仍可打开，但新规则、`widths / fit / thumbnail / pageScript` 支持与打包兼容修复会失效。
