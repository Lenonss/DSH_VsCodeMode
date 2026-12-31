# html-plan（DSH 版）

本技能包含上游 anthropics/claude-plugins-community 的 html-plan 运行时与规则（MIT，作者 Thariq Shihipar），
按 DSH 的 HTML 计划模式改写：模式由 dsh-vscode-mode 提供（独立投影 + 系统提示规则 + 退出工具 + 底部栏 chip），
页面在计划签里渲染；审批与退出走官方 `userQuestions` 的 `plan-review` 通道。

## 0. 快捷入口

- `/html-plan <任务>`：进入 **HTML 计划模式**，任务作为普通用户消息送进会话；规则由插件注入。
- `/html-plan-goal <任务>`：进入 **HTML 计划 + 目标模式**，计划批准后自动创建 DSH 目标并开始目标续行。
- `/html-plan`：只进入模式；没有任务时先用一句话问清要规划什么。
- `/html-plan off` 或批准计划：离开模式；底部栏 chip 与这里等价。
- `/plan`：切回官方计划模式（两个模式互斥）。

## 1. 何时用

- 当前处于 HTML 计划模式，或用户明确要求「先出计划/方案/设计稿/RFC」。
- 计划里存在必须用户拍板的岔口（2~5 个）：范围、取舍、默认值。

## 2. 主流程：AI 只交 PlanSpec，生成器产出页面

**不再手写整页 HTML。** 主 Agent 把计划写成 PlanSpec v1（JSON 对象），交给固定生成器：

- 直接提交：`exit_html_plan_mode({ slug, spec })`。生成器校验字段、写出 `plans/<slug>/plan.html`、`plan.spec.json` 和 `runtime/htmlplan.css`、`runtime/htmlplan.js`，自动派生审批 Markdown，再走官方 plan-review。运行时文件随计划放在同目录，直接打开 `plan.html` 也能完整渲染。
- 提交前会先跑一遍打包校验；计划页打包失败时不弹审批确认卡片，而是把错误退回给模型修好页面后重新提交。
- 先预览：`html_plan_page({ slug, spec })`。只生成页面；确认后再调用退出工具。修改计划沿用原 slug，重新传完整 spec；生成器只覆盖带生成标记的页面。
- 旧的 `exit_html_plan_mode({ plan: markdown })` 和手写 `plan.html` 继续可用，走兼容路径。

字段错误会返回具体数据路径（如 `spec.claims[0].blocks[2].src: 引用块缺少 src`）；按错误修正 spec，不写半页。

### 2.1 PlanSpec 字段

```json
{
  "version": 1,
  "title": "计划标题",
  "lang": "zh-CN",
  "summary": "1~3 行摘要，可选",
  "why": ["用户原话，可选"],
  "changes": { "new": 2, "changed": 3 },
  "gains": ["做完能得到的结果，写结果不写步骤"],
  "assignments": [{ "role": "主 Agent", "task": "做什么", "deliverable": "交付物" }],
  "claims": [
    {
      "id": "one-source",
      "claim": "一句可真可假的主张。",
      "blocks": [{ "type": "paragraph", "text": "依据。" }],
      "decisions": [
        {
          "id": "scope",
          "question": "需要拍板的问题？",
          "options": [
            { "label": "推荐做法", "detail": "一句说明", "recommended": true },
            { "label": "其他做法", "detail": "一句说明" }
          ]
        }
      ],
      "children": []
    }
  ],
  "shared": { "claim": "共用记录", "blocks": [] },
  "scope": { "claim": "不改什么", "blocks": [] }
}
```

规则：

- `gains` 必填且非空，只写读者能做什么、少做什么、看到什么变化；页面放在标题下方、主张树之前。
- `assignments` 必填且非空：每项 `{ role, task, deliverable, scope?, dependsOn? }`。小任务写一条「主 Agent 自己完成」；预计要读超过 10 个文件、大段文件/长日志/全仓检索/生成大文档、跨 2 个以上模块或超过 5 个文件、或包含 2 段以上可独立推进的工作时，必须写主 Agent 加至少一个子 Agent 的分工，执行时按分工用 subagent 或 subagent_fork 委派。
- 主张最多 3 层，每层最多 5 个孩子；一条主张只配一个主要依据。按行为拆，不按文件、层或工作顺序拆。
- 决策挂在它改变的主张下；`recommended: true` 是默认勾选，没有标时第一项默认勾选。选项少于两个或留空时显示自由填写框。
- `source` 引用只写位置，不抄正文；生成器读取工作区原文并沿用路径、密钥、单条/整页大小围栏。

### 2.2 可用块

| type | 用途与关键字段 |
|---|---|
| `paragraph` / `quote` / `rule` | 短段落、引用、分隔线 |
| `list` | `items` 可嵌套；`ordered` 控制有序/无序 |
| `note` | `tone: info\|warn\|risk\|ok\|idea`、`title?`、`text` |
| `code` | `lang?`、`code`、`caption?`；新代码、草图、diff |
| `source` | `as: code\|text`、`src`、`lines?`、`section?`、`hl?`、`caption?`、`collapsed?` |
| `table` | `head?`、`rows` |
| `flow` | `caption?`、`nodes`、`edges`、`grid?`，也接受 `dsl` |
| `machine` | `states`、`transitions`、`initial?`、`grid?`，也接受 `dsl` |
| `calls` | `rows`（mark/depth/text/loc/note）或 `dsl`；可配 `caption` |
| `schema` | `lang?`、`source`、`title?`、`caption?`、`diff?` |
| `prototype` | `html`、`live?`、`frame?`、`width?`、`widths?`、`fit?`、`thumbnail?`、`theme?`、`caption?`；可点界面原型 |
| `attachments` | `files: [{ src, name? }]`、`label?`、`caption?` |

顶层可选 `pageScript`（字符串或字符串数组），在 `DOMContentLoaded` 后执行，可直接调用 `window.HtmlPlan.ui` 的 `mock / on / state / drag / scrub / inspect`。流程图与状态机优先用结构化 nodes/edges/states/transitions，最多约 12 个节点。

### 2.3 界面与交互原型默认必须可点

只要计划涉及界面、布局、按钮、表单、弹窗、状态切换、拖拽、动画、编辑器或面板，**默认必须放至少一个 `prototype` 且 `live: true`**；静态 `doc-mock`、流程图或文字只能补充，不能代替可点原型。只有用户明确说不要视觉预览时才豁免。

- 默认写 `theme: "dark light"`，按需要写 `widths`（多宽度预设）、`fit`（`width|natural`）、`thumbnail` 与 `caption`；caption 写清可以点什么、会看到什么变化。
- 在 `prototype.html` 里放可运行 HTML/CSS/JS，写出 2~3 个核心可点交互。复杂拖拽、共享状态和检视用顶层 `pageScript` 调 `window.HtmlPlan.ui`，不要自己写 `attachShadow`、pointer capture 或 `requestFullscreen`。
- 可复制示例见 [examples/ui-prototype-plan.spec.json](examples/ui-prototype-plan.spec.json) 与 [references/ui-design-baseline.md](references/ui-design-baseline.md)。
- 提交前自检：计划里有没有一个可点原型？读者能否在原型里验证关键交互？没有就补，不能只放静态图或流程图。

写 `prototype.html` 前，先看随技能发布的 [references/ui-design-baseline.md](references/ui-design-baseline.md)。其内容取自 [philomelcc/dsh-ui-design](https://github.com/philomelcc/dsh-ui-design)（MIT），覆盖墨白配色、明暗主题、提示块、决策卡、目录、进度和触屏/焦点规则。

如果当前会话装了 `ui_design` 工具，可以先用 `search`/`get` 查匹配的样式、demo 和适用/不适用条件，再写受控原型；没有该工具时按内置基线即可，不需要安装插件或联网。计划页主体样式由运行时统一提供，不要在 spec 字段里塞布局 CSS。

## 3. Markdown 兼容路径

旧调用 `exit_html_plan_mode({ plan })` 仍接受 Markdown：第一行 `# 计划：<标题>`，写 `## 做完你能得到什么` 收益小节，每条主张一个 `##` 标题，决策挂在该主张下的 `### 决策：…` 或页尾 `## 决策清单`，最后写 `## 不改什么`。插件会解析成 PlanSpec 后用同一生成器渲染，并保留 `HTML 计划页：plans/<slug>/plan.html` 声明。需要旧式空骨架时，`html_plan_page({ slug, title })` 不传 `spec` 仍可生成骨架。

## 4. 手写作者页（兼容）

已有手写页与高级 `doc-*` 运行时块继续工作；完整写法见 [references/blocks.md](references/blocks.md)。手写页不会生成标记，生成器不会覆盖它。页面打包仍由插件打开计划签时完成；页面子 Agent 可用只读命令检查：

`node <技能目录>/runtime/pack.mjs plans/<slug>/plan.html --root <工作区绝对路径> --lint-only`

## 5. 计划页状态与提交

- 模式状态：HTML 计划模式中 / 待审批 / 已批准 / 继续规划 / 已退出；同意执行、继续规划与退出走官方通道。
- 页面里的决策可带自定义答案；答复经桥接回传对话。有待审批时「回复」只把修改意见交回 agent 并结算为「继续规划」，计划不会执行；选好选项后点答复弹层的「回复并执行」（或页签的「同意执行」）会带上当前选择直接批准执行，页面重建后选择会保留。
- 生成页工作流不需要页面子 Agent；旧手写页确需改 HTML 时才委托页面子 Agent，且只写原路径。

## 6. 上游资产与许可

runtime/、references/blocks.md、examples/scheduled-send.html 最初来自上游 html-plan（MIT）；新增生成器 `runtime/generate-plan.mjs` 与本文件 DSH 约定同样以 MIT 提供。设计基线摘自 dsh-ui-design（MIT），详见该文件署名。
