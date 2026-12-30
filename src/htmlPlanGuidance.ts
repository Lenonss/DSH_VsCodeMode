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

/** 目标模式的状态句：批准后会自动创建 DSH 目标。 */
export const HTML_PLAN_STATUS_GOAL = ' Goal mode: approving this plan creates a DSH goal automatically and continues with goal rounds.'

/** 计划批准后的状态句：继续要求按计划分工委派。 */
export const HTML_PLAN_STATUS_APPROVED = 'HTML plan mode is inactive; the plan is approved. Carry out its assignments: '
  + 'delegate each workstream to its assigned subagent and keep only splitting, review and integration for the main agent.'

/**
 * 已批准计划页的提示句。
 * @author ddj 2026年12月30号
 * @param page 已批准计划页（相对工作区）
 * @returns 一行文本；没有登记时为空串
 */
export function htmlApprovedPageText(page: string | undefined): string {
  const value = String(page ?? '').trim()
  if (!value) return ''
  return ' Approved plan page: ' + value + '.'
}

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
    '交付物：一页由结构化数据生成的计划页。主 Agent 只写 PlanSpec 数据，生成器负责 HTML、版式和交互；不再手写整页 HTML。生成的页面由运行时统一呈现。',
    '',
    '【生成器主流程】把计划组织成 PlanSpec v1 对象，直接调用 exit_html_plan_mode({ slug, spec })：',
    '  - 生成器校验 spec，写出 plans/<slug>/plan.html 与 plan.spec.json，并自动派生审批用的 Markdown；不需要再单独写 Markdown 或 HTML。',
    '  - 需要先看页面时，可调用 html_plan_page({ slug, spec })；改计划时沿用原 slug 重传完整 spec，只覆盖带生成标记的页面。',
    '  - 字段错误会带数据路径返回；按错误修正 spec 再提交，坏数据不会写出半页。',
    '  - 旧的 plan Markdown 与手写 plan.html 仍然可用；只有改旧手写页时才需要沿用原来的方式，不覆盖用户手写页面。',
    '',
    '【PlanSpec 字段】version: 1、title、lang?、summary?、why?、changes?、gains、assignments、claims；可选 shared、scope 与 pageScript。',
    '  - gains 是字符串数组：只写读者做完计划能得到的结果（能做什么、少做什么、看到什么变化），不写步骤、文件或测试项。',
    '  - assignments 是必填的分工数组，每项含 role（角色）、task（做什么）、deliverable（交付物），可选 scope（范围）与 dependsOn（依赖的角色）。',
    '  - claims 每项含 claim（一句可真可假的话）、blocks、decisions、children；主张最多 3 层、每层最多 5 个孩子。',
    '  - decisions 每项含 id?、question、options（[{ label, detail?, recommended? }] 或字符串）；推荐项标 recommended: true；一项至少两个选项，留空则为自由填写。',
    '  - 主张走行为，不按文件或层拆；一条主张只配一个主要依据。可以默认展开一层，也可以按需要设置 open。',
    '',
    '【分工与多 Agent】每份计划必须写 assignments：谁来做、做什么、交付什么。',
    '  - 小任务（1~2 个文件、单点修改、只读少量内容就能定案）写一条「主 Agent 自己完成」即可。',
    '  - 达到以下任一条件时，必须写主 Agent 加至少一个子 Agent 的分工，并写明子 Agent 负责哪块：预计要读超过 10 个文件；要读大段文件、长日志、全仓检索或生成大文档等明显占用上下文的内容；改动跨 2 个以上模块或超过 5 个文件；包含 2 段以上可独立推进的工作；单次探索或验证要反复翻查大量输出。',
    '  - 执行时按分工委派：主 Agent 只做拆分、派活、审查和整合，用 subagent 或 subagent_fork 把分出去的工作交给子 Agent，不自己包揽；子 Agent 只回结论和改动位置，不把大段原文带回主上下文。',
    '  - 分工是软约束：用户在计划页点「同意执行」即视为批准了这份分工与子 Agent 使用。',
    '',
    '【可用块】blocks 用 type 选择：paragraph、list、table、rule、note、quote、code、source、flow、machine、schema、calls、prototype、attachments。',
    '  - source: { as: "code|text", src, lines?, section?, hl?, caption?, collapsed? }：展示已有代码或文案只写引用位置，不抄正文；插件读取并做路径/密钥围栏。',
    '  - flow/machine: 传 nodes/states + edges/transitions（或 dsl），生成器输出可交互图；说明写在 caption，节点和边尽量短。',
    '  - prototype: { html, live?, frame?, width?, widths?, fit?, thumbnail?, theme?, caption? }：可运行 HTML/CSS/JS 原型，放在受控沙箱里；不要写整页布局、attachShadow 或 requestFullscreen。',
    '  - pageScript（顶层，字符串或字符串数组）：在 DOMContentLoaded 后执行，可用 window.HtmlPlan.ui 的 mock / on / state / drag / scrub / inspect。',
    '  - 新代码、草图、diff、用户原话和很短的界面文案可直接内联；其余长文走 source。',
    '',
    '【界面与交互原型：默认必须可点】只要计划涉及界面、布局、按钮、表单、弹窗、状态切换、拖拽、动画、编辑器或面板，必须至少放一个 prototype 且 live: true；静态 doc-mock、流程图或文字不能代替。只有用户明确说不要视觉预览时才豁免。',
    '  - 默认写 theme: "dark light"，按需要写 widths（多宽度预设）、fit（width|natural）、thumbnail 与 caption；caption 写清“可以点什么、会看到什么变化”。',
    '  - 在 prototype.html 里放可运行 HTML/CSS/JS，写出 2~3 个核心可点交互（按钮、切换、输入、拖拽或滑杆）；复杂拖拽、共享状态和检视用顶层 pageScript 调用 window.HtmlPlan.ui，不要自己写 attachShadow、pointer capture 或 requestFullscreen。',
    '  - 提交前自检：计划里有没有一个可点原型？读者能否在原型里验证关键交互？没有就补，不能只用静态图交差。',
    '',
    '【视觉与设计基线】页面运行时统一使用墨白校样样式：浅色纸面与深色主题共用语义 token，强调蓝只标操作与待决定；收益、提示和决策已由运行时统一渲染，模型不要覆盖运行时 CSS。',
    '  - 写 prototype.html 时结合随技能发布的 ui-design-baseline；如果当前会话可用 ui_design 工具，先 search/get 查合适的样式与适用场景，再按主题 token 实现；没有该工具就用内置基线。',
    '  - 原型使用语义色和主题变量，图标用 SVG，不用字符对勾，不做左侧粗色条堆叠，检查明暗、浅色边框和窄屏。',
    '',
    '【参考图】消息里附带的图片就是需求方的参考设计稿：',
    '  - 先看清图里的界面结构、控件与文案，把它当作要还原或延续的设计，再写计划。',
    '  - 图已落盘（路径见状态段落）时用 attachments 块或旧版 doc-attach 引用原图，不要另存或重画。',
    '',
    '提交：优先调用 exit_html_plan_mode({ slug, spec })；兼容方式 exit_html_plan_mode({ plan }) 的 plan 正文第一行必须是「# 计划：<标题>」且含「## 做完你能得到什么」。',
    '只写 plans/<slug>/plan.html、或用 present 把文件交出去，都不算提交：用户看不到计划页签，也看不到审批卡片。',
    '用户关掉审批卡片直接打字（含「要求修改」）时模式保持开启：把那条消息当修改意见，修订 spec 后再提交。',
    '只有用户点「同意执行」或自己执行 /html-plan off，模式才会结束。',
    '主 Agent 不要运行打包命令；不要为页面退出模式，不要调用 exit_plan_mode（那是另一个模式的工具）。',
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
 * 状态段落正文：未进入过模式时为空；进入过则按活跃、批准、退出给对应状态句。
 * @author ddj 2026年11月25号
 * @author ddj 2026年12月14号（活跃时附带附件落盘路径）
 * @author ddj 2026年12月30号（目标模式提示与批准后的执行期分工提示）
 * @param entered 是否进入过 HTML 计划模式
 * @param active 当前是否活跃
 * @param files 已落盘附件的相对路径
 * @param page 本轮已登记的原计划文件（可空）
 * @param extra 目标模式与批准状态
 * @returns 一行状态文本；未进入时为空串
 */
export function htmlPlanStatusText(
  entered: boolean,
  active: boolean,
  files?: readonly string[],
  page?: string,
  extra: { goal?: boolean; approved?: boolean; approvedPage?: string } = {},
): string {
  if (!entered) return ''
  if (!active) {
    if (extra.approved === true) return HTML_PLAN_STATUS_APPROVED + htmlApprovedPageText(extra.approvedPage)
    return HTML_PLAN_STATUS_INACTIVE
  }
  const goal = extra.goal === true ? HTML_PLAN_STATUS_GOAL : ''
  return HTML_PLAN_STATUS_ACTIVE + htmlPlanFilesText(files) + htmlPlanPageText(page) + goal
}

//endregion
