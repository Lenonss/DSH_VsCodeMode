# 页面子 Agent 简报与回执

主 Agent 用全新的 `subagent` 启动页面子 Agent（不用 `subagent_fork`），把下面的简报填实后作为任务发过去。简报只含计划要点和定位信息，不附源码正文、文案全文、探索过程或已有 HTML。

```json
{
  "role": "你是页面子 Agent，只负责生成 HTML 计划页并做只读校验，不实现计划、不改源码、不调用计划退出工具。",
  "skill": "dsh-vscodemode-html-plan",
  "slug": "order-refund-rule",
  "pagePath": "plans/order-refund-rule/plan.html",
  "title": "订单退款规则调整",
  "gains": [
    "退款失败不必再找客服手动改单。",
    "每次退款走哪条路，在订单里一眼看得到。"
  ],
  "claims": [
    "退款改为原路退回。",
    "规则由配置控制。"
  ],
  "decisions": [
    { "id": "refund-path", "question": "退款路径", "options": ["原路退回", "退到余额"], "default": "原路退回" }
  ],
  "refs": [
    { "src": "src/order.ts", "lines": "42-61", "hl": "48-50", "caption": "状态判断改在这里" },
    { "src": "docs/refund.md", "section": "退款规则", "caption": "现有规则原文" }
  ],
  "exhibits": ["doc-plan 主张树", "doc-ask 决策", "doc-code / doc-text 引用块"],
  "constraints": [
    "只写 plans/order-refund-rule/plan.html；需要附件时只写同目录 assets/",
    "修改已有计划且原计划文件还在时：slug 与 pagePath 必须沿用原值，直接编辑原文件，不新建目录或文件，不传 overwrite",
    "用 html_plan_page 取骨架，不改外壳，不自造布局 CSS",
    "标题下方、doc-plan 之前用 <doc-gains><ul><li>…</li></ul></doc-gains> 写收益条目，只写结果，样式由运行时提供",
    "正文用 doc-plan / doc-claim，现有代码和文案只用 doc-code / doc-text 引用，不抄正文",
    "写完后运行 pack.mjs --lint-only（--root 为工作区）；不要跑 plan.mjs，不要写 plan.packed.html"
  ],
  "receipt": "只回 JSON：ok、pagePath、claims、decisions、unresolved（路径与一句原因）、warnings。不要回传 HTML、完整日志、源码或文案正文。"
}
```

修改已有计划时，简报里的 `slug` 与 `pagePath` 必须沿用原值（只要原计划文件还在）；原计划文件确实丢失时才允许换新路径。

父级只检查回执与 `pagePath` 是否存在，不读页面全文。子级报失败时父级直接提交 Markdown，由插件渲染标准页兜底，不自己补写 HTML。
