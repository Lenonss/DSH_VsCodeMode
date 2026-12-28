---
name: dsh-vscodemode-html-plan
description: 把实施计划写成一份单文件交互式 HTML 计划页（标题下方先给「做完你能得到什么」收益模块，再是主张树：为什么 › 能做什么 › 怎么做 › 在哪；每条主张配一个图示；需要用户拍板的决策挂在它影响的主张上），用于 DSH 的 HTML 计划模式（独立模式，规则由插件每请求注入，页面由插件打包或兜底渲染）。
whenToUse: 用户输入 /html-plan；或处于 HTML 计划模式；或计划里有 2~5 个必须用户拍板的岔口、用户想要可逐项作答的 HTML 计划/方案/设计稿/RFC 时。
---

# html-plan（DSH 版）

本技能包含上游 anthropics/claude-plugins-community 的 html-plan 运行时与规则（MIT，作者 Thariq Shihipar），
按 DSH 的 HTML 计划模式改写：模式由 dsh-vscode-mode 提供（独立投影 + 系统提示规则 + 退出工具 + 底部栏 chip），
页面在计划签里渲染；审批与退出走官方 `userQuestions` 的 `plan-review` 通道。

## 0. 快捷入口

- `/html-plan <任务>`：进入 **HTML 计划模式**，任务作为普通用户消息送进会话；规则由插件注入。
- `/html-plan`：只进入模式；没有任务时先用一句话问清要规划什么。
- `/html-plan off` 或批准计划：离开模式；底部栏 chip 与这里等价。
- `/plan`：切回官方计划模式（两个模式互斥）。

## 1. 何时用

- 当前处于 HTML 计划模式，或用户明确要求「先出计划/方案/设计稿/RFC」。
- 计划里存在必须用户拍板的岔口（2~5 个）：范围、取舍、默认值。

## 2. 产出约定（DSH 特有，必读）

**主 Agent 不手写 HTML。** 每个计划页都交给一个全新的页面子 Agent 生成，标准页和带界面稿、流程图的页都走这条路。
主 Agent 先定稿计划要点，用 `subagent`（全新子 Agent，不用 `subagent_fork`）把固定简报交给页面子 Agent，
只收回短回执；简报与回执格式见 §7。用户已在本模式授权为写计划页启动这一个子 Agent。

主 Agent 自己只写交给 `exit_html_plan_mode` 的 Markdown 计划：
- 第一行 `# 计划：<标题>`，紧跟 1~3 行摘要；
- 写 `## 做完你能得到什么`，只写读者做完计划能得到的结果（能做什么、少做什么、看到什么变化），
  不写实现步骤、文件清单或测试项；缺这一节时 `exit_html_plan_mode` 会拒绝提交；
- 每条主张一个 `## <一句话主张>`，依据写在下面；
- 决策挂在它改变的那条主张下：该主张里写 `### 决策：<问题>`，下一行 `问题 | 选项A | 选项B`；
  只有跨主张的决策才写 `## 决策清单`；
- `## 为什么` 写用户诉求；`## 不改什么` 写这次明确不动的东西。

子 Agent 失败或不可用时，主 Agent 不补写 HTML，直接提交 Markdown，插件会用正文渲染标准计划页兜底。

**修改已有计划：只要原计划文件还存在，就必须原地修改那一份。** 沿用原 slug 与页面路径，主 Agent 在简报里给出原 `pagePath`，页面子 Agent 直接编辑原文件的 `<main>`；不得换 slug、不得新建目录或文件，也不传 `overwrite` 重建。只有原计划文件确实丢失，才允许生成新的计划页。当前原路径见状态段落的 `Original plan page`；`html_plan_page` 收到新 slug 时只会返回原路径，`exit_html_plan_mode` 会拒绝指向新路径或缺少页面声明的提交。

**页面子 Agent 写页。** 它只写 `plans/<slug>/plan.html`（需要时写同目录 `assets/`），不改其他文件，不调用退出工具。

1. 先调 `html_plan_page(slug)` 拿骨架，只改 `<main>` 里的 doc-\* 内容；外壳由插件统一套用，
   你写的 `<html>/<head>/<body>` 会被忽略。位置固定为 `plans/<slug>/plan.html`。
2. 页面引用相对路径的运行时：
   <link rel="stylesheet" href="runtime/htmlplan.css">
   <script src="runtime/htmlplan.js" defer></script>
   **只用 doc-\* 元素排版，不要自带布局 CSS、不要自己画卡片**：自造样式会把计划树挤成卡片堆。
   没有 `doc-plan` / `doc-claim` 的页面，计划签会当成文档页并默认改用标准页。
3. 现有代码和文案用引用块（§2.4），只写位置，不抄正文，也不为排版读整个文件。
4. 在标题下方、`<doc-plan>` 之前写收益模块：`<doc-gains><ul><li>…</li></ul></doc-gains>`，
   内容取简报里的 `gains` 条目；只写结果，不写步骤。样式由运行时提供，不自造卡片。
   没有 `doc-gains` 或内容为空时 `pack.mjs --lint-only` 会报错。
5. 写完后运行只读校验：
   `node <本技能目录>/runtime/pack.mjs plans/<slug>/plan.html --root <工作区绝对路径> --lint-only`
   有 error 或引用警告就修；不要跑 `plan.mjs`，不要写 `plan.packed.html`。插件打开计划签时会自动打包。
6. 回执只回 `ok`、`pagePath`、主张数、决策数、未解析引用（路径加一句原因）、必要警告。
   不回传 HTML、完整 lint 日志、源码或文案正文。页面最终写不出来时明确报失败原因，由主 Agent 走标准页兜底。

**提交（主 Agent）**：调用 **exit_html_plan_mode**；plan 正文第一行必须是「# 计划：<标题>」，页面生成成功后单独一行：

HTML 计划页：plans/<slug>/plan.html

（页面缺失或打包失败时插件用正文渲染标准页。官方 `/plan` 模式调用 `exit_plan_mode`，写法相同。）
不要调用另一个模式的退出工具：HTML 计划模式里不要用 `exit_plan_mode`，普通计划模式里不要用 `exit_html_plan_mode`。
正文同时写 3~6 行摘要与决策清单：官方审批卡片只显示标题与两行纯文本摘要，正文是「查看全文」与历史卡片的内容来源。
顺序：定稿要点 → 启动页面子 Agent → 收到短回执并确认路径 → 调对应退出工具。计划签的「重新解析 / ⟳」只重新解析，不会再让 agent 写页。

### 2.1 附件（图片与文件）

用户把图片/文件拖进对话输入框、连 `/html-plan <任务>` 一起发时，命令会先把它们复制到
`plans/<slug>/assets/`，并把固定 slug 与文件清单写进送给你的任务消息：

- slug 已由命令定好：页面写到 `plans/<slug>/plan.html`，不要另起目录。
- 图片先用 `read_image` 看清内容再写主张；文档、日志用 `read` 读原文。
- 页面里用附件块引用（`src` 相对页面目录）：

  ```html
  <doc-attach label="随附材料" caption="打包后内联，离线也能看">
    <doc-file src="assets/login-mock.png">登录页设计稿</doc-file>
    <doc-file src="assets/api-v3.pdf">接口文档 v3</doc-file>
  </doc-attach>
  ```

- 插件自动打包时把每个 `doc-file` 内联成 data URI，并补 `data-mime` / `data-bytes`；
  图片出缩略图（点开看原图），文件出卡片（带下载）。单文件 >4 MB 不内联，
  卡片显示「未内联」；全页附件 >12 MB 会警告——大文件先裁小或改成文字引用。
- 自动打包**不会删除** `plans/<slug>/assets/`；旧的手动 `plan.mjs` 流程打包成功后会删除该目录。
- 页面只引用工作区里的文件：打包时只读工作区与页面目录，围栏与密钥过滤对附件同样生效。


### 2.2 界面稿与交互原型

涉及界面、交互、编辑器布局这类主张时，图示优先做成**能点的原型**，不要只画一张静态框。
两条路都不用自己造样式、不用挂 shadow：

**标准页（只交 Markdown）**：用 ```ui 围栏贴界面 HTML，插件渲染成 `doc-mock proto`。

````text
```ui w=1180 theme=dark,light caption="导出面板"
<div class="panel">…界面 HTML…</div>
```
````

- 信息串认 `w=`（设计宽度）、`frame=none|browser|phone|desktop|terminal`、`theme=`（逗号分隔）、`caption=`、裸开关 `live`。
- 运行时补工具条：主题、宽度、`⤢ 1:1` 检视、`↺` 重置；读者不用读正文就知道哪里能点。
- **要真交互就带 `<script>`**：带脚本或写了 `live` 时输出 `doc-mock proto live`，模板在嵌套的
  `sandbox="allow-scripts allow-forms"` iframe 里执行（没有 `allow-same-origin`，拿不到计划页的数据）；
  主题写 `:root[data-theme="light"]`；检视与重置会重载原型状态。没有脚本时仍走静态净化
  （`script`、`on*=`、`javascript:` 被剥掉），只有 CSS 效果。
- 别的语言（```html、```tsx）还是普通代码块，不会变成原型。

**作者页（<doc-mock proto>）**：同一套属性，另加宽高预设与页内状态。

```html
<doc-mock proto theme="dark light" widths="1180 1392" w="1180" fit="width">
  <template>…界面 HTML…</template>
</doc-mock>
```

- 模板里用 `:host([data-theme="light"])` 写主题变量，工具条切换的就是这个属性。
- 复杂交互用 `window.HtmlPlan.ui`（见 `references/blocks.md`），一行一条：

```html
<script>
const proto = HtmlPlan.ui.mock(document.querySelector('doc-mock'))
const bag = HtmlPlan.ui.state(proto, { theme: 'dark' })
HtmlPlan.ui.on(proto.root, '[data-action]', 'click', (ev, hit) => proto.emit(hit.dataset.action))
HtmlPlan.ui.drag(split, { axis: 'x', onMove: (dx) => resizePane(dx) })
HtmlPlan.ui.scrub(ruler, { from: 0, to: duration, onSeek: (sec) => setTime(sec) })
</script>
```

- **不要**手写 `attachShadow`、缩放比例换算、`setPointerCapture` 或 `requestFullscreen`：
  计划页签没有 fullscreen，放大走运行时检视器（搬活的节点，不是克隆副本）。
- 想要「点开看一眼大图」的静态图（截图、流程图）什么都不用写，运行时已经给每个图示挂了 `⤢`。

### 2.3 流程图（```flow / ```machine）

流程、链路、生命周期用图讲，不要用长段文字描述先后顺序。

````text
```flow caption="保存流程"
draft = 草稿
send  = 发送 [green]
draft -> send : 点「发送」
```
````

- 节点一行一个：`id = 标签 / 次要说明 [形状|色调]`；边写 `a -> b : 标签`；`| a | b |` 网格行决定摆位；
  节点下面缩进的行是它的说明。
- 读者能点节点看进出边与说明，`← →` 沿流程走，`Esc` 清除，`⤢` 放大。
- 生命周期用 ```machine，语法同 `doc-machine`（`state`、`from -event-> to`、`| a | b |` 摆位）。
- 作者页里也可以直接写 `<doc-flow>` / `<doc-machine>`，DSL 放进 `<script type="text/plain">`。

### 2.4 引用工作区代码与文案

展示工作区里已有的代码或文案时，只写位置，不抄正文，也不要把 `src/foo.ts:42` 当成正文。插件在打开计划页时读取原文并放进页面，模型（包括页面子 Agent）的上下文里不出现正文。

主 Agent 的 Markdown 计划（也是标准兜底页的输入）用空的 `ref` 围栏。`code` 用行段定位，可加 `hl` 高亮、`caption` 说明：

````text
```ref src="src/order.ts" lines="42-61" hl="48-50" caption="状态判断改在这里"
```
````

文案用小节标题定位，标题必须唯一；也可以改用 `lines` 或省略定位看整篇短文件：

````text
```ref src="docs/refund.md" section="退款规则" caption="现有规则原文"
```
````

- 围栏内不要写正文；文件类型不明显时加 `as="code|text"`。`.md/.markdown/.mdx/.txt/.rst/.adoc` 默认按文案展示，其余按代码。
- 页面子 Agent 在作者页写 `<doc-code src="src/order.ts" lines="42-61" hl="48-50" caption="…"></doc-code>` 或 `<doc-text src="docs/refund.md" section="退款规则" caption="…"></doc-text>`；`pack.mjs` 从工作区填入原文，不用手抄进 `<script type="text/plain">`。
- 文案按小节引用时展示该标题到下一个同级或更高级标题之前的完整内容（含子小节），按正常阅读排版。Markdown 只做安全的小范围排版，文件里的 HTML 和脚本一律当文本显示。
- 短的直接展开；超过 40 行或 1200 字符默认折叠，点标题展开，内容完整保留。写 `collapsed` 强制折叠，写 `open` 不自动折叠。
- 上限：单条 200 行或 64 KB，整页引用合计 256 KB。超限显示错误卡，提示拆到函数或小节，不截断、不生成空块。缺失文件、越界路径、敏感文件、重名或不存在的小节同样显示错误卡。
- 只能引用对话工作区里的文本文件，路径是相对工作区的路径；不执行代码，不抓网络地址。页面打开时读一次，打开期间文件变化不会自动刷新。
- 只为判断方案、选行、写 `hl` 或决定引用小节而读目标片段，不要为了排版读整个文件。新代码、草图、diff、用户原话和很短的界面文案继续直接内联。


## 3. 主张树（沿用上游）

每一层回答一个问题，问题决定配什么图示。

| 层级 | 回答 | 主张 | 图示 |
|---|---|---|---|
| h1 | 这是什么？ | 3~7 个词的标题 | 无 |
| 收益模块 | 做完能得到什么？ | — | doc-gains：标题下方、主张树之前的结果清单 |
| details.thread | 为什么？ | — | 用户自己的话（封闭引用） |
| 1 | 用户现在能做什么/看到什么？ | 一个行为 | doc-mock（界面用 `<doc-mock proto>`，见 §2.2）；有生命周期用 doc-machine |
| 2 | 它怎么工作？ | 一个入口、规则或记录 | doc-calls、doc-schema、短 doc-code；多条路径或生命周期用 doc-flow / doc-machine（```flow / ```machine） |
| 3 | 在哪？ | file:line | doc-code |

HTML 骨架（可复制后改写）：

```html
<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<title>计划标题</title>
<link rel="stylesheet" href="runtime/htmlplan.css">
<script src="runtime/htmlplan.js" defer></script>
<body>
<header>
  <h1>计划标题（3~7 词）</h1>
  <doc-changes new="5" changed="4"></doc-changes>
  <details class="thread"><summary>为什么</summary>…doc-quote…</details>
</header>
<main>
<doc-gains>
  <ul>
    <li>发消息前可以先定好时间，不用守着点发送。</li>
    <li>待发消息在列表里看得见，也能撤回。</li>
  </ul>
</doc-gains>
<doc-plan>
  <doc-claim>
    <p>用户现在能选择发送时间。</p>
    <doc-mock frame="none" w="440">…</doc-mock>
    <doc-claim>
      <p>「稍后发送」只保存时间，不发送。</p>
      <doc-calls …>…</doc-calls>
      <doc-claim at="src/routes.ts:18">
        <p><b>routes.ts:18</b> · createScheduled()</p>
        <doc-code …>…</doc-code>
      </doc-claim>
    </doc-claim>
    <doc-claim>
      <p>每个用户最多保留 50 条待发消息。</p>
      <doc-code …>…</doc-code>
      <doc-ask id="limit">…</doc-ask>
    </doc-claim>
  </doc-claim>
  <doc-claim aux="shared"><p>共用：一张新表。</p><doc-schema lang="sql" …>…</doc-schema></doc-claim>
  <doc-claim aux="scope"><p>不改：普通发送、草稿、邮件服务商。</p><ul>…</ul></doc-claim>
</doc-plan>
</main>
</body></html>
```

规则（pack.mjs 检查 2、3、5、6、7、11；其余自查）：

0. 标题下方先放 `<doc-gains>`（标题固定渲染为「做完你能得到什么」），只写读者做完计划能得到的结果，
   不写实现步骤、文件清单或测试项；它排在 `<doc-plan>` 之前，不进主张编号。
1. 顶层按行为拆，不按文件、层或工作顺序拆。
2. 1/2 层每条主张都必须是可真可假的句子（约 12 词内）；3 层只写位置 file:line · symbol。
3. 一条主张只配一个图示；第二个图示就是第二条主张。
4. 收起状态就是摘要：只读 1 层主张，必须讲清整个改动。不要 TL;DR、不要章节、不要步骤清单。
5. 每层最多 5 个孩子，最多 3 层。
6. 决策挂在它改变的那条主张上（图示之后、子主张之前），默认勾选你会选的；
   如果某个选项会删掉一条主张，写明「主张 4 移除」。只问会改变实现的岔口，2~5 个。
7. 结尾必须有 aux="shared"（共用记录，可省略）与 aux="scope"（明确不改什么）。
8. 真实优先：已存在的代码给真实路径与行号，用 src="path" lines="a-b"；
   尚不存在的代码在标题里标注「草图」。引用用户原话，不改写。
9. Schema 用项目自身语言（TypeScript/SQL/protobuf），不要自造表格或符号。
10. 状态机会改变用户所见时，每个状态都要画屏幕，摆在网格上。
11. 页面以标题开头：h1 命名「改动 + 位置」，3~7 词，不是句子，上面不放任何标签行。

## 4. 写作

图示才是计划，文字只负责命名。

- 中文正文：短句；一句一个主题；主动语态；术语全文一致；「必须」表示规则，「可以」表示可能；
  不用「应该/也许」；不用缩略语与玩笑。
- 英文正文：沿用上游 ASD-STE100 简化技术英语规则；不确定的词用最常见短词。
- 标题一句话说明「注意什么」；pin 是短语；选项说明（small）不超过 12 词。
- 主张与图示之间不写解释段落；需要解释就换一个更好的图示。

## 5. 决策与答复

- 页面底部按钮「N 个待回答」跳到下一个未展开的决策；每个决策有编号（如「决策 2 / 4」）。
- 用户点 Respond 后出现一份 markdown 答复；点「回复」直接发送给 agent（等同把答复发回对话）。
- 发送失败时插件会恢复按钮并提示原因；此时可用 Copy response 或计划页签顶部「填入对话输入框」。
- 有待审批卡片时，「回复」= 先把答复送进 agent 当前回合（steer），再结算为「同意执行」：批准结果和答复落在同一次模型请求里，agent 带着答复开始执行；要改计划请先点页签「继续规划」，再回复反馈。
- 带单选或复选的决策末尾自带「自己写一条」输入框（运行时注入，不用自己写 `<textarea>`）：写了文字就清掉上面的单选，答复里是 `_(no selection)_` 加 `custom:` 行，这个决策也算已变更。
- 只有文本框、刻度或排序的决策不加这个输入框。
- 收到带 `custom:` 的答复时，把自定义内容当作读者的实际选择，按它重规划；要在某条决策上关掉输入框，给 `<doc-ask custom="off">`。

## 6. DSH 计划页签与状态

- HTML 计划模式下，计划页签显示：HTML 计划模式中 / 待审批 / 已批准（已退出模式）/ 继续规划 / 已退出模式；
  页面来源徽标会标出「作者页 / 已打包 / 自动页」。
- 「同意执行」「继续规划」等价于官方审批卡片的同名操作，走官方问答通道；
  「退出计划模式」在 HTML 计划模式下等价于 `/html-plan off`，在普通计划模式下等价于 `/plan off`；
  输入框底部工具行的「HTML 计划模式」chip 也执行 `/html-plan off`。官方审批卡片仍是权威通道。
- 任一官方客户端服务缺失时按钮降级为提示，不会伪造批准。

## 7. 页面子 Agent：每次都用全新子 Agent

- 所有计划页都交给页面子 Agent，标准页和自定义页都不例外。主 Agent 不写 `plan.html`，也不把 HTML 放进自己的回复。
- 用 `subagent` 启动全新子 Agent，不用 `subagent_fork`：fork 会继承主对话，已经积累的探索记录会跟进去。用户已在本模式授权为写计划页启动这一个子 Agent。
- 父级先定稿主张、决策和引用位置，再交固定简报（模板见 references/subagent-brief.md）。简报只包含计划要点，不附源码正文、文案全文和探索过程。
- 子级只写 `plans/<slug>/plan.html` 与同目录 `assets/`，不改源码；写页时使用 §2.4 的引用块，不为了让页面好看而读整个文件。
- 子级写完后可用 `pack.mjs --lint-only` 做只读校验；不要写 `plan.packed.html`，插件打开计划签时会自动打包并套壳。
- 子级只回短回执：`ok`、`pagePath`、主张数、决策数、未解析引用（路径加一句原因）、必要警告。不回传 HTML、完整日志、源码或文案正文；父级只核对回执与路径，不读页面全文。
- 子级失败时父级不补写 HTML：直接提交 Markdown，由插件渲染标准页兜底。

## 8. 上游资产与许可

runtime/、references/blocks.md、examples/scheduled-send.html 来自上游 html-plan
（仓库 anthropics/claude-plugins-community，MIT，作者 Thariq Shihipar），未修改。
本目录 LICENSE 保留上游许可原文；改写部分（本 SKILL.md 的 DSH 约定）同样以 MIT 提供。