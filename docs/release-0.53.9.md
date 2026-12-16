# dsh-vscode-mode v0.53.9 — 修复计划页骨架注释吞掉真实引用与附件

日期：2026-12-16　上一版：v0.53.8

## 背景

v0.53.8 给作者计划页骨架加了一条提示注释，注释里直接写了未闭合的示例标签 `<doc-code src="src/file.ts" lines="10-20">` 和 `<doc-text src="docs/spec.md" ...>`。`pack.mjs` 扫描整页时没有跳过 HTML 注释，把示例当成了真实引用，并一路匹配到页面里第一个真正的 `</doc-code>`。结果是示例 `src/file.ts` 报“找不到引用文件”，后面的真实代码引用、文案引用和截图附件被一起吞掉，还留下未闭合的 `<!--`，页面正文在浏览器里不可见。子 Agent 因此拿到打包校验失败并回落到标准计划页。

## 改动

- `skills/dsh-vscodemode-html-plan/runtime/pack.mjs`：读取页面后先把 HTML 注释替换为等长空白（保留换行与原始行号），不做标签扫描；`<script>`、`<style>`、`<textarea>`、`<title>` 原始文本块保持原样，代码引用里的 HTML 注释文本不受影响。打包产物不再包含 HTML 注释。
- `skills/dsh-vscodemode-html-plan/templates/plan.html`：骨架提示注释里的示例标签改为 `&lt;doc-code …&gt;` / `&lt;doc-text …&gt;` 转义写法。
- `tests/htmlPlanContentRef.test.ts`：新增两条回归测试，覆盖“真实骨架注释 + 真实代码引用 + 附件正常打包”和“注释里的示例标签不吞掉真实引用块、不留错误卡”。

## 验证

| 项 | 结果 |
| --- | --- |
| `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` | 0 error |
| 定向测试：`htmlPlanContentRef`、`htmlPlanPageTool`、`htmlPlanPack`、`htmlPlanPackRpc`、`planContentRef`、`htmlPlanGuidance` | 42/42 通过，4.00s |
| 全量 vitest | 378 文件通过 + 1 跳过；4607 通过 / 15 跳过；45.67s |
| `node --test tests/nativeOpen.test.mjs` | 9/9 通过，19.56s |
| `npm run build` | 通过，产物校验通过；`index.js` 1,682,633 B、`client.js` 1,157,507 B |
| 真实 Chrome 冒烟：骨架注释 + 真实代码/文案引用 + 文本附件打包页 | 打包产物 246,106 B；`src/demo.lua` 三行原文显示、`docs/refund.md` “退款规则”小节显示且不带下一节、附件内联为可下载卡片；错误卡 0，Console 无报错，注释示例不再出现在产物里 |

## 发布与验收缺口

- 真实 Chrome 冒烟验证的是插件临时打包出的独立页面，没有重启当前 DSH Host，也没有在 DSH 计划页签里端到端重跑主 Agent 委派页面子 Agent 的完整流程。
- 打包产物会去掉 HTML 注释；需要保留在页面里的说明请写成可见正文。
- 可回退到 v0.53.8；本版没有数据格式迁移或配置变更。
