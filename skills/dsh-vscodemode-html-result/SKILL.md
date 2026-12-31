---
name: dsh-vscodemode-html-result
description: 把较长结果、报告、对比、清单或验收内容做成可交互的 HTML 结果页：模型只交 ResultSpec，由 html_result_page 生成 results/<slug>/result.html，页面可带确认问题并把答复发回会话。当需要输出结果、展示结果、验收确认、结果页或 HTML 报告时使用。
whenToUse: 用户要求把结果做成页面、展示一份较长报告或对比清单，或需要用户确认验收内容时。
---

# html-result — HTML 结果展示

把较长、需要细看的结论做成一张结果页。模型只写 ResultSpec 数据，页面由生成器产出。

## 1. 何时用

- 结果较长，或包含表格、代码、图示、对比清单，聊天里不好读。
- 需要用户逐项确认验收内容（用 `decisions` 出确认卡）。

## 2. 何时不用

- 一两句话能说清的结果，直接在聊天里回复。
- 计划审批仍用 `/html-plan`，不要用本技能。

## 3. 主流程

只调用 `html_result_page({ slug, title?, spec })`：

- `slug` 用短横线小写英文；同一结果修改后沿用原 slug，重新传完整 spec。
- `title` 可选；`spec` 是 ResultSpec v1，字段见 [references/result-spec.md](references/result-spec.md)。
- 生成器写出 `results/<slug>/result.html`、`results/<slug>/result.spec.json` 和同目录 `runtime/`，直接打开结果页也能完整渲染。
- 不要手写整页 HTML，也不要运行打包命令。字段报错会带数据路径（如 `spec.decisions[0].options: 至少两个选项，或留空让读者自由填写`），按错误改 spec 后重试。

## 4. 内容约定

- 聊天回复只写短摘要和结果页路径（如 `results/accept-check/result.html`），不把整页内容再贴一遍。
- 需要确认验收时用 `decisions`；问题写清，至少两个选项或留空让用户自由填写，`recommended: true` 表示默认建议。页面回复条会把选择和文字作为普通消息发回当前会话。
- 引用长文、代码或日志用 `source` 块，只写工作区路径和行号/小节，不抄正文；生成器读取原文。
- 块类型与字段见 [references/result-spec.md](references/result-spec.md) 与 [../dsh-vscodemode-html-plan/references/blocks.md](../dsh-vscodemode-html-plan/references/blocks.md)。
