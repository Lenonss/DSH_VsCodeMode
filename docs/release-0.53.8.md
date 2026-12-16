# dsh-vscode-mode v0.53.8 — 计划页内容引用与页面子 Agent

日期：2026-12-16　上一版：v0.53.7

## 背景

HTML 计划页过去要把已有代码和文案整段抄进页面或模型上下文，长文既拖慢生成，也容易和源码不一致。同时主 Agent 手写页面会占掉大量上下文。本版让计划页只写引用位置，打开时由插件读原文；页面统一交给全新的页面子 Agent 生成。

## 改动

- `skills/dsh-vscodemode-html-plan/runtime/content-ref.mjs`（新增）：按工作区相对路径解析代码行段或 Markdown 小节。小节包含子小节，到下一个同级或更高级标题前停止，代码块里的假标题不参与。拒绝绝对路径、越出工作区（含符号链接）、二进制、密钥文件名和疑似凭据正文；单条上限 200 行或 64 KB，整页引用合计 256 KB，超限返回原因不截断。
- `src/planAutoPage.ts`：标准计划页支持空的 `ref` 围栏，渲染为带原文的 `<doc-code>` / `<doc-text>`；无法读取或超限显示错误卡，保留主张。超过 40 行或 1200 字符默认折叠，可用 `collapsed` / `open` 覆盖。
- `src/rpc.ts`：`edrv.planPage.render` 按会话工作区填充引用。
- `skills/dsh-vscodemode-html-plan/runtime/pack.mjs`、`htmlplan.js`、`htmlplan.css`、`templates/plan.html`、`plan.mjs`：作者页支持 `<doc-code src=… lines=…>` 与 `<doc-text src=… section=…>`，打包时从工作区填入；文案只做安全的阅读排版，原始 HTML 和脚本按文本显示；长文案可折叠展开；`plan.mjs` 同步分发 `content-ref.mjs`。
- `src/planPagePack.ts`：带内容引用的作者页不走缓存，被引用文件改动后重新打包可拿到新内容。
- `src/htmlPlanGuidance.ts`、`src/htmlPlanPageTool.ts`、技能文档与简报模板：所有计划页改由全新子 Agent（`subagent`，不用 `subagent_fork`）生成；主 Agent 只交主张、决策和引用位置，收回短回执后提交；子 Agent 不可用时直接提交 Markdown，由插件渲染标准页兜底。
- 新增 `tests/planContentRef.test.ts` 与 `tests/htmlPlanContentRef.test.ts`，补充 `tests/htmlPlanGuidance.test.ts`。

## 验证

| 项 | 结果 |
| --- | --- |
| `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` | 0 error |
| 定向测试：`planContentRef`、`htmlPlanContentRef`、`htmlPlanGuidance` | 26/26 通过，2.78s |
| 全量 vitest | 378 文件通过 + 1 跳过；4605 通过 / 15 跳过；38.19s |
| `node --test tests/nativeOpen.test.mjs` | 9/9 通过 |
| `npm run build` | 通过，产物校验通过；`index.js` 1,682,633 B、`client.js` 1,157,507 B |
| 真实 Chrome 冒烟：临时打包页 | 打包产物 246,987 B；代码引用 2 处（长引用初始折叠、点标题展开可见末行）、文案引用 1 处（子小节正常，`<script>` 按文本显示未执行）、缺失文件错误卡 1 处；Console 无报错 |

## 发布与验收缺口

- 真实 Chrome 冒烟用的是插件临时打包出的独立页面，验证了 `htmlplan.js` / `htmlplan.css` 的引用渲染、折叠展开和错误卡；没有重启当前 DSH Host，也没有在 DSH 计划页签里端到端运行「主 Agent 委派页面子 Agent」流程。
- 引用只在打开计划页时读取一次，打开期间被引用文件变化不会自动刷新，重新打开即可。
- 可回退到 v0.53.7；本版没有数据格式迁移或配置变更。
