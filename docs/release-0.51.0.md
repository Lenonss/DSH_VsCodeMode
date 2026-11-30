# dsh-vscode-mode v0.51.0 — 计划页的交互原型

日期：2026-11-30　上一版：v0.50.1

## 背景

HTML 计划页做界面方案时，`doc-mock` 只能给静态图：读者看不出三栏怎么分配、点按钮会怎样。
用户在 `advance-animation-native` 那份计划里用约 150 行手写脚本做出了可操作原型（主题、宽度、
分隔条、时间轴、全屏），效果认可，但那 150 行里绝大多数是每个页面都要重写一遍的样板：
shadow 挂载守卫、缩放比例换算、`setPointerCapture`、`requestFullscreen` 的降级。

本版把这些做成运行时能力：作者写属性就有工具条，复杂交互用 `window.HtmlPlan.ui` 几行接完；
标准页（只交 Markdown）也能贴一张能点的原型。

## 一、`doc-mock` 原型模式：工具条由运行时补

| 属性 | 作用 |
| --- | --- |
| `proto` | 注入工具条：主题、宽度、`⤢ 1:1` 检视、`↺` 重置 |
| `theme="dark light"` | 主题预设；工具条切换写 `data-theme` 到 shadow host，模板用 `:host([data-theme="light"])` 接 |
| `widths="1180 1392"` | 宽度预设；切换后自动重新适配列宽 |
| `fit="width\|natural"` | 默认按列宽缩放；`natural` 保持 1:1 并横向滚动 |
| `thumbnail` | 宽图也常显 `⤢`，缩略状态下明确「点开有东西」 |

不写 `proto` 的 `doc-mock` 行为和以前完全一致。

## 二、检视器：搬活的节点，不再克隆

旧实现把 DOM `cloneNode` 进弹层，监听器留在原节点，副本点了没反应；而且计划页签是 sandbox iframe
（`allow-scripts allow-forms allow-popups allow-downloads`，没有 same-origin、没有 fullscreen），
`requestFullscreen` 在那里只会抛错。

新实现把**原来的节点**搬进弹层，原位置留占位符撑住布局：

- 弹层里缩放（−/+/1:1、Ctrl+滚轮）、拖动平移、`Esc` 关闭；
- 关闭时节点搬回原位、占位符移除；
- 指针移动超过 4px 才接管为平移，否则会把原型内部的点击一起吞掉。

同一套入口接给了 `doc-mock`、`doc-shot`、`doc-flow`、`doc-seq`、`doc-machine`、`doc-tree`。

## 三、`window.HtmlPlan.ui`：页面级 API

| 调用 | 作用 |
| --- | --- |
| `ui.mock(el)` | 原型句柄：`root`、`frame`、`setWidth`、`setTheme`、`fit`、`reset`、`inspect`、`state`、`on`、`emit` |
| `ui.on(root, sel, type, fn)` | 跨 shadow 的事件委托（`composedPath`），模板里的 `data-action` 能收到 |
| `ui.state(target, init)` | 页内状态：字符串键全页共享、句柄私有；沙箱里没有 localStorage，用内存 |
| `ui.drag(handle, {axis, onMove})` | 拖动位移已按当前缩放归一化，作者不用再算 `getBoundingClientRect()/offsetWidth` |
| `ui.scrub(el, {from, to, onSeek, accept})` | 横向拖出一条时间轴 / 滑杆 |
| `ui.inspect(title, target)` | 对任意节点打开检视器 |

`ui.mock()` 会把 `root` / `frame` 缓存住：检视器把 frame 搬走时，重复取用不会拿到 `null`。

## 四、标准页也能贴原型：```ui 围栏

只交 Markdown 的计划，用 ```ui 围栏贴一段界面 HTML，插件渲染成 `doc-mock proto`：

````text
```ui w=1180 theme=dark,light caption="导出面板"
<div class="panel">…界面 HTML…</div>
```
````

- 信息串认 `w=`、`frame=none|browser|phone|desktop|terminal`、`theme=`（逗号分隔）、`caption=`；
- 宽度夹在 240–1920，非法主题名直接丢掉；
- 围栏内容按不可信输入净化：去掉 `<script>` / `<iframe>` / `<object>` / `<embed>` / `<link>` / `<meta>` / `<base>`、
  `on*=` 事件属性、`javascript:` 与 `data:text/html` 链接、以及会提前闭合模板的 `</template>`；
- 别的语言（```html、```tsx）仍是普通代码块，不会变成原型；原型里的文本也不会漏进「为什么」「决策清单」。

## 五、规则、文档与示例

- `skills/dsh-vscodemode-html-plan/SKILL.md` 新增 §2.2「界面稿与交互原型」，写明两条写法与三条禁止（不手写 shadow 挂载、不自己换算缩放、不用 requestFullscreen）；
- `references/blocks.md` 补 `doc-mock proto` 属性表与 `HtmlPlan.ui` 调用表，并说明每个图示都带 `⤢`；
- 注入规则（`src/htmlPlanGuidance.ts`）新增【界面稿】段，弱模型也能照着做；
- 新增 `examples/interactive-proto.html`：三栏布局 + 折叠 + 分隔条 + 时间轴，页内脚本约 25 行；
- `pack.mjs` 的主张句末标点收紧顺手改成认 `。！？…`（原来只认 `.?!`，中文主张永远被劝告）。

## 验证

- 三门：typecheck 0 error / vitest **370 文件（369 通过 + 1 跳过）、4471 用例（4456 通过 / 15 跳过）32.77s** /
  `node --test` 9/9（12.9s）/ build `index.js` 1,589,582 B + `client.js` 1,132,933 B（另有 rules/debug/excel/excelcodec）。
- 新增 `tests/htmlPlanProto.test.ts` 14 例：围栏渲染与属性、净化（script/on*/javascript:/`</template>`）、
  非法主题过滤、原型文本不泄漏、运行时 API 存在性、规则文案、pack lint 中文句号。
- 浏览器实测三条路径：作者页（示例页）、标准页（```ui 围栏生成页）、以及**与计划页签同参数**的
  sandbox iframe（`allow-scripts allow-forms allow-popups allow-downloads`，无 same-origin）：
  工具条渲染、点按钮生效、检视器内点击照旧、`+` 放大到 125%、`Esc` 关闭后节点归位且占位符清除。

未验证项：GUI 里没有可直接打开的计划页签（本次计划已批准，页签只在待审批期间常驻），
因此页签环境用同参数 iframe 复刻；检视器那一段为了脚本取坐标额外放开了 same-origin，
而检视器本身不碰 localStorage / fullscreen，这处差异不影响结论。

## 升级须知

- 既有页面零影响：不写 `proto` 的 `doc-mock`、不写 ```ui 的正文，行为与 0.50.1 一致。
- 计划页签没有全屏：放大请用 `⤢` 检视器，不要再写 `requestFullscreen`。
- 围栏只认 ```ui / ```proto；想让代码块保持原样就用别的语言标记。

## 涉及文件

| 文件 | 内容 |
| --- | --- |
| `skills/dsh-vscodemode-html-plan/runtime/htmlplan.js` | 原型工具条、检视器、`HtmlPlan.ui` |
| `skills/dsh-vscodemode-html-plan/runtime/htmlplan.css` | 工具条、检视器、图示放大按钮样式 |
| `skills/dsh-vscodemode-html-plan/runtime/pack.mjs` | 主张句末标点认中文 |
| `skills/dsh-vscodemode-html-plan/references/blocks.md` | `doc-mock proto` 与 `ui` 调用表 |
| `skills/dsh-vscodemode-html-plan/SKILL.md` | §2.2 界面稿与交互原型 |
| `skills/dsh-vscodemode-html-plan/examples/interactive-proto.html` | 新增示例页 |
| `src/planAutoPage.ts` | ```ui 围栏 → `doc-mock proto`、原型 HTML 净化 |
| `src/htmlPlanGuidance.ts` | 注入规则的【界面稿】段 |
| `tests/htmlPlanProto.test.ts` | 新增 14 例 |
| `tests/htmlPlanGuidance.test.ts` | 补界面稿规则断言 |
