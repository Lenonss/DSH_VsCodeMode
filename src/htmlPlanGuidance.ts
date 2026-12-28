/**
 * dsh-vscode-mode host — HTML 计划模式的规则文本（纯函数，无 IO）。
 *
 * 对齐官方 `dsh-plan-mode` 的 `plan:policy` / `plan:status`：规则段落首次进入后常驻，
 * 开头一句限定「只在模式活跃时适用」；状态段落每个请求按活跃状态给一句话。
 * 文案拆成纯函数，便于单测三种状态（未进入 / 活跃 / 已退出）。
 * @author ddj 2026年11月25号
 */

//region 常量

/** 规则段落首句：与官方 plan:policy 同款的范围限定。 */
export const HTML_PLAN_POLICY_SCOPE = 'The following instructions apply only while HTML plan mode is active.'

/** 模式活跃时的状态句（对齐官方 plan:status；每个请求都会出现，所以把唯一提交方式写在里面）。 */
export const HTML_PLAN_STATUS_ACTIVE = 'HTML plan mode is active. Submit the plan with exit_html_plan_mode; '
  + 'writing or presenting plans/<slug>/plan.html is not a submission.'

/** 模式退出后的状态句（对齐官方 plan:status）。 */
export const HTML_PLAN_STATUS_INACTIVE = 'HTML plan mode is inactive. The html-plan instructions no longer apply.'

/**
 * 附件清单句：只写进系统提示，用户界面上看不到。
 * @author ddj 2026年12月14号
 * @param files 已落盘附件的相对路径
 * @returns 一行文本；没有附件时为空串
 */
export function htmlPlanFilesText(files: readonly string[] | undefined): string {
  if (!files || !files.length) return ''
  return ' Attachments saved for this plan (reference these paths, do not copy the files): ' + files.join(', ') + '.'
}

/**
 * 原计划文件提示句：修改计划期间始终告诉模型该沿用哪一页。
 * @author ddj 2026年12月17号
 * @param page 原计划文件（相对工作区）
 * @returns 一行文本；没有登记时为空串
 */
export function htmlPlanPageText(page: string | undefined): string {
  const value = String(page ?? '').trim()
  if (!value) return ''
  return ' Original plan page for revisions (edit this file in place while it exists; a new page is allowed only after it is lost): ' + value + '.'
}

//endregion

//region 规则正文

/**
 * HTML 计划模式的规则正文（不含首句范围限定）。
 * @author ddj 2026年11月25号
 * @author ddj 2026年11月26号（默认路径改为「只交 Markdown」，弱模型也能拿到同样的计划页）
 * @author ddj 2026年12月2号（钉死唯一提交方式：写页/交文件不算提交；「要求修改」后模式保持开启）
 * @author ddj 2026年12月16号（所有计划页委派全新子 Agent；已有代码/文案只写引用位置）
 * @author ddj 2026年12月17号（原计划文件存在时必须原地修改，丢失才允许新建）
 * @author ddj 2026年12月28号（每份计划必须写「做完你能得到什么」收益小节）
 * @returns 多行规则文本
 */
export function htmlPlanRulesText(): string {
  return [
    'HTML 计划模式已开启（与官方计划模式同级）。',
    '',
    '限制：只探索、只规划；不改源码，不运行会修改文件的命令。',
    '交付物：一页计划页。主 Agent 不手写 HTML；每个计划页都交给一个全新的页面子 Agent 生成。',
    '',
    '【委派页面】主 Agent 先把计划要点定稿，再用一次 subagent（全新子 Agent，不用 subagent_fork）交给页面子 Agent：',
    '  - 简报只写：slug、标题、收益条目（gains）、主张、决策（含推荐项）、每个引用块的 src + lines 或 section + caption/hl，以及要用的图块。',
    '    用户已授权本模式为写计划页启动这一个子 Agent；只允许它写 plans/<slug>/plan.html（需要时写同目录 assets/）。',
    '  - 简报不附大段源码、文案全文和主 Agent 的探索过程；子 Agent 只写页并做只读校验，不回传 HTML、完整日志或正文。',
    '  - 子 Agent 只回短回执：ok、pagePath、主张数、决策数、未解析引用（路径加一句原因）。主 Agent 只核对回执与页面路径，不读页面全文。',
    '  - 子 Agent 失败或不可用时，不自己补写 HTML：直接提交计划 Markdown，插件会生成标准计划页兜底。',
    '  - 【修改计划】只要原计划文件还存在（路径见状态段落的 Original plan page），简报必须沿用原页面路径与 slug，让子 Agent 直接改原文件；不得换 slug、不得新建 HTML。只有原计划文件确实丢失，才允许生成新的计划文件。',
    '',
    '【收益模块】每份计划页都必须有「做完你能得到什么」模块，放在标题下方、主张树之前：',
    '  - 主 Agent 在 Markdown 里写「## 做完你能得到什么」，用结果句子写读者做完计划能得到什么（能做什么、少做什么、看到什么变化），不写实现步骤、文件清单或测试项。',
    '  - 页面子 Agent 用 <doc-gains><ul><li>…</li></ul></doc-gains> 写在 <doc-plan> 之前，只写内容，不自造卡片样式；简报的 gains 字段带这几条。',
    '  - 缺这一节时 exit_html_plan_mode 会拒绝提交；pack.mjs --lint-only 对缺少 doc-gains 或内容为空的计划页报错。',
    '',
    '【主 Agent 提交】计划正文用 Markdown：第一行「# 计划：<标题>」，紧接着 1~3 行摘要；写「## 做完你能得到什么」收益小节；每条主张一个「## <一句话主张>」，依据写在下面。',
    '  决策挂在它改变的那条主张下：在该主张里写「### 决策：<问题>」，下一行写「问题 | 选项A | 选项B」；只有跨主张的决策才写「## 决策清单」。',
    '  「## 为什么」写用户诉求；「## 不改什么」写这次明确不动的东西。页面生成成功后，另起一行写「HTML 计划页：plans/<slug>/plan.html」。',
    '  修改计划：原计划文件存在时必须原地修改它，并在正文沿用原来的「HTML 计划页：<原路径>」；原计划文件丢失才允许生成新的计划页。html_plan_page 与 exit_html_plan_mode 会强制检查，指向新路径的提交会被拒绝。',
    '',
    '【引用块】展示工作区已有代码或文案时，只写位置，不抄正文，不把路径当正文。默认 Markdown 写空的 ref 围栏：',
    '  代码用 ```ref src="src/order.ts" lines="42-61" hl="48-50" caption="状态判断改在这里"',
    '  文案用 ```ref src="docs/refund.md" section="退款规则" caption="现有规则原文"',
    '  围栏正文留空；文件类型不明显时加 as="code|text"。插件在打开计划页时读取原文，模型不要为了展示读全文。',
    '  作者页子 Agent 写 <doc-code src="..." lines="..."> 和 <doc-text src="..." section="...">；完整写法见 dsh-vscodemode-html-plan 技能。',
    '  只有判断方案、选行或放高亮时才按需读目标片段；新代码、草图、diff、用户原话和很短文案仍可直接内联。',
    '',
    '【流程图】讲流程时用 ```flow 围栏，插件渲染成可交互流程图（点节点看进出边与说明，← → 沿流程走）：',
    '  - 节点一行一个：id = 标签 / 次要说明 [形状或色调]；边写 a -> b : 标签；网格 | a | b | 决定摆位；',
    '  - 生命周期（状态机）用 ```machine，语法同 doc-machine；节点说明写在节点行下面缩进即可。',
    '',
    '【作者页】由页面子 Agent 用 html_plan_page(slug) 取骨架，只改 <main> 里的 doc-* 内容；外壳（标题栏、运行时、答复条）由插件统一套用。',
    '  - 页面引用 runtime/htmlplan.css 与 runtime/htmlplan.js（插件会自动打包）；只用 doc-plan / doc-claim / doc-ask 等运行时元素，不自造布局 CSS。',
    '  - 没有 doc-plan / doc-claim 的页面会被当成文档页，计划签默认改用标准页。',
    '  - 主 Agent 提交时只在正文里写「HTML 计划页：plans/<slug>/plan.html」，不读页面全文、不改页面。',
    '',
    '【界面稿】涉及界面/交互时，两种写法都不用自己造样式或挂 shadow：',
    '  - 标准页（只交正文）：用 ```ui w=1180 theme=dark,light 围栏贴一段界面 HTML；围栏里有 <script> 或写了 live 时，',
    '    插件输出 doc-mock proto live，脚本在嵌套的 sandbox iframe 里真跑（拿不到计划页的数据）；没有脚本就是静态原型。',
    '  - live 原型用 :root[data-theme="light"] 写主题；主题、宽度、重置由工具条下发，检视与重置会重载原型状态。',
    '  - 作者页：写 <doc-mock proto theme="dark light" widths="1180 1392"> 包住界面，复杂交互用 window.HtmlPlan.ui',
    '    （mock / on / state / drag / scrub / inspect）；不要手写 attachShadow、缩放换算、pointer capture 或 requestFullscreen',
    '    —— 计划页签是 sandbox iframe，全屏不可用，放大走运行时检视器。',
    '',
    '【参考图】消息里附带的图片就是需求方的参考设计稿：',
    '  - 先看清图里的界面结构、控件与文案，把它当作要还原或延续的设计，再写计划；不要让用户重复描述图里已有的东西。',
    '  - 图同时已经落盘（路径见状态段落），页面要展示原图时按上面的 <doc-attach> 写法引用，不要另存或重画。',
    '',
    '提交：唯一方式是调用 exit_html_plan_mode；plan 正文第一行必须是「# 计划：<标题>」。',
    '只写 plans/<slug>/plan.html、或用 present 把文件交出去，都不算提交：用户看不到计划页签，也看不到审批卡片。',
    '用户关掉审批卡片直接打字（含「要求修改」）时模式保持开启：把那条消息当修改意见，改完再用 exit_html_plan_mode 提交。',
    '只有用户点「同意执行」或自己执行 /html-plan off，模式才会结束。',
    '主 Agent 不要运行打包命令；页面子 Agent 写完后可用 pack.mjs --lint-only 只读校验。不要为页面退出模式，不要调用 exit_plan_mode（那是另一个模式的工具）。',
    '如果用户还没有给出任务，先用一句话问清要规划什么，再开始。',
  ].join('\n')
}

/**
 * 规则段落正文：首次进入后常驻，用首句限定适用范围。
 * @author ddj 2026年11月25号
 * @returns 可直接作为 systemPrompt section 文本的多行字符串
 */
export function htmlPlanPolicyText(): string {
  return HTML_PLAN_POLICY_SCOPE + '\n\n' + htmlPlanRulesText()
}

/**
 * 状态段落正文：未进入过模式时为空；进入过则按活跃状态二选一，活跃时附带附件清单。
 * @author ddj 2026年11月25号
 * @author ddj 2026年12月14号（活跃时附带附件落盘路径）
 * @param entered 是否进入过 HTML 计划模式
 * @param active 当前是否活跃
 * @param files 已落盘附件的相对路径
 * @param page 本轮已登记的原计划文件（可空）
 * @returns 一行状态文本；未进入时为空串
 */
export function htmlPlanStatusText(entered: boolean, active: boolean, files?: readonly string[], page?: string): string {
  if (!entered) return ''
  if (!active) return HTML_PLAN_STATUS_INACTIVE
  return HTML_PLAN_STATUS_ACTIVE + htmlPlanFilesText(files) + htmlPlanPageText(page)
}

//endregion
