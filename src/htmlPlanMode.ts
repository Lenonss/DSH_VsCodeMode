/**
 * dsh-vscode-mode host — HTML 计划模式（独立模式，结构对齐官方 `@deepseek-ai/dsh-plan-mode`）。
 *
 * 四件套：
 * 1. `sessionProjections` 注册 `html-plan` 投影：折叠 `/html-plan` 命令事件，得到 `{ active, entered }`；
 *    `entered` 粘性，用来让规则段落「首次进入后常驻」（与官方 plan:policy 一致）。
 * 2. 两条系统提示 section：`html-plan:policy`（常驻规则，首句限定只在活跃时适用）与
 *    `html-plan:status`（每个请求按 active 输出一句话）。
 * 3. `/html-plan [off|任务]` 命令：只切换模式并把任务作为普通用户消息送进会话。
 * 4. `exit_html_plan_mode` 工具：从首次进入起常驻准入（对齐官方渐进式披露），执行时再校验活跃；
 *    审批走官方 `userQuestions` 的 `plan-review` intent，批准后执行 `/html-plan off` 收尾；
 *    用户关掉审批卡片改为发言（`ASK_CANCELLED`，官方卡片的「要求修改」就是这条路）时只结束本轮，
 *    模式保持开启——那条消息是修改意见，改完还要再提交一次；退掉模式会让模型直接开始执行。
 *
 * 官方 `plan/mode` 状态、`/plan`、`exit_plan_mode` 一律不碰；本模式与官方计划模式互斥：
 * 任意一次成功的 `/plan` 命令都会把本模式折回 inactive。
 * @author ddj 2026年11月25号
 */
import { z } from 'zod'
import { log } from './log.js'
import { loadHostModule } from './hostImport.js'
import { htmlPlanCommandDefinition, type AttachmentPrep, type HtmlPlanInvocation } from './htmlPlanCommand.js'
import { htmlPlanPolicyText, htmlPlanStatusText } from './htmlPlanGuidance.js'
import { htmlPlanStateOf, loadHtmlPlanState, sessionIdOf, setHtmlPlanActive, setHtmlPlanApproved } from './htmlPlanState.js'
import { HTML_PLAN_COMMANDS, HTML_PLAN_EXIT_TOOL, HTML_PLAN_GOAL_COMMAND, HTML_PLAN_MODE_KEY, HTML_PLAN_OFF_LINE, planPagePathOf } from './shared/htmlPlanMode.js'
import { claimPlanPage } from './htmlPlanPageGuard.js'
import { packPlanPage } from './planPagePack.js'
import { generateSubmission } from './planGenerator.js'
import { hasGainsSection } from './planAutoPage.js'
import { cwdOfSession, type Ctx } from './store.js'

//region 结构面

/** 投影状态（只描述模式本身；官方计划状态仍由官方 plan 投影负责）。 */
export interface HtmlPlanModeState {
  /** 模式当前是否活跃。 */
  active: boolean
  /** 是否进入过模式（粘性；规则段落据此常驻）。 */
  entered: boolean
  /** 是否处于目标模式（批准后自动创建 DSH 目标）。 */
  goal: boolean
  /** 尚未结算的命令事件（run 与 done 配对用）。 */
  running: { commandId: string; off: boolean; goal: boolean } | null
}

/** 投影初始状态。 */
export const HTML_PLAN_MODE_INITIAL: HtmlPlanModeState = { active: false, entered: false, goal: false, running: null }

/** 投影定义里运行时的最小结构面（stateOf 一次折叠到当前游标）。 */
interface ProjectionHandleLike {
  stateOf: (session: unknown) => unknown
}

/** 会话投影服务最小结构面。 */
interface ProjectionsLike {
  register?: (definition: unknown) => Promise<ProjectionHandleLike>
  /** 变更订阅（只在真实事件上触发，重启恢复不会触发）。 */
  onChanged?: (listener: (session: unknown, key: string, value: unknown) => void) => unknown
}

/** 系统提示服务最小结构面。 */
interface SystemPromptLike {
  section?: (spec: unknown) => unknown
  getSectionOrder?: (name: string) => number
}

/** 工具服务最小结构面。 */
interface ToolsLike {
  register?: (definition: unknown, options?: { when?: (context: { agent: { session: unknown } }) => boolean }) => unknown
}

/** 命令服务最小结构面。 */
interface CommandsLike {
  register?: (definition: unknown) => unknown
  execute?: (agent: unknown, line: string, attachments: readonly unknown[], signal?: AbortSignal) => Promise<{ result?: { kind?: string; text?: string } } | undefined>
}

/** 用户问答服务最小结构面。 */
interface UserQuestionsLike {
  ask?: (request: unknown) => Promise<{ answers?: Array<{ id?: string; selected?: string[]; custom?: string }> }>
}

/** 目标服务最小结构面（dsh-goal 的 ctx.goals）。 */
interface GoalsLike {
  get?: (agent: unknown) => { id?: unknown; revision?: unknown; phase?: unknown } | undefined
  clear?: (agent: unknown, ref: { id: unknown; revision: unknown }) => unknown
  create?: (agent: unknown, request: { objective: string }) => unknown
}

/** 退出工具的调用上下文最小结构面。 */
interface ExitToolExec {
  agent?: { session?: unknown } | undefined
  signal?: AbortSignal
  callId?: unknown
  concludeTurn?: () => void
}

/** 安装选项（测试可替换宿主模块加载与消息构造）。 */
export interface HtmlPlanModeOptions {
  /** 把纯文本包成宿主用户消息；缺省从 `@deepseek-ai/dsh-llm` 取 createUserMessage。 */
  buildUserMessage?: (text: string) => unknown
  /** 附件准备（默认落盘到 plans/<slug>/assets/）；测试可替换。 */
  prepareAttachments?: (invocation: HtmlPlanInvocation, task: string) => Promise<AttachmentPrep>
  /** 宿主模块加载（测试可注入假的）。 */
  loadModule?: (specifier: string) => Promise<unknown>
}

//endregion

//region 投影折叠（纯）

/**
 * 折叠一条会话事件到模式状态。
 *
 * 只认两件事：`command/run`（`html-plan` 与官方 `plan`）与配对的 `command/done`。
 * 成功才提交：`off` → inactive；`html-plan` → active 且 entered 置真；官方 `plan` → 关闭本模式（互斥）。
 * @author ddj 2026年11月25号
 * @param state 上一状态
 * @param event 会话事件（只读 type/data）
 * @returns 新状态；不关心的事件返回原引用
 */
export function foldHtmlPlanMode(state: HtmlPlanModeState, event: unknown): HtmlPlanModeState {
  const row = event !== null && typeof event === 'object' ? event as { type?: unknown; data?: unknown } : {}
  const type = typeof row.type === 'string' ? row.type : ''
  const data = row.data !== null && typeof row.data === 'object' ? row.data as Record<string, unknown> : {}

  if (type === 'command/run') {
    const name = typeof data.name === 'string' ? data.name : ''
    if (!HTML_PLAN_COMMANDS.includes(name) && name !== 'plan') return state
    const args = typeof data.args === 'string' ? data.args : ''
    const commandId = typeof data.commandId === 'string' ? data.commandId : ''
    // 官方 /plan 的任意成功动作都关闭本模式；html-plan 只有 off 才关。
    const off = name === 'plan' ? true : args.trim().toLowerCase() === 'off'
    const goal = name === HTML_PLAN_GOAL_COMMAND
    return { ...state, running: { commandId, off, goal } }
  }

  if (type === 'command/done') {
    const running = state.running
    if (!running) return state
    if (String(data.commandId ?? '') !== running.commandId) return state
    if (data.kind !== 'success') return { ...state, running: null }
    const active = !running.off
    return { active, entered: state.entered || active, goal: active && running.goal === true, running: null }
  }

  return state
}

/** 投影定义（key/版本/校验/折叠/wire 视图）。 */
export const htmlPlanProjectionDefinition = {
  key: HTML_PLAN_MODE_KEY,
  stateVersion: 2,
  stateSchema: z.object({
    active: z.boolean(),
    entered: z.boolean(),
    goal: z.boolean(),
    running: z.object({ commandId: z.string(), off: z.boolean(), goal: z.boolean() }).strict().nullable(),
  }).strict(),
  init: (): HtmlPlanModeState => HTML_PLAN_MODE_INITIAL,
  apply: (state: HtmlPlanModeState, event: unknown): HtmlPlanModeState => foldHtmlPlanMode(state, event),
  wire: {
    viewSchema: z.object({ active: z.boolean(), goal: z.boolean() }).strict(),
    view: (state: HtmlPlanModeState) => ({ active: state.active, goal: state.goal }),
  },
}

//endregion

//region 退出工具

/** 官方计划审批问题的 id（客户端按它识别 plan-review）。 */
const REVIEW_ID = 'plan-review'

/** 批准标签（与官方 plan-review 一致）。 */
const APPROVE_LABEL = 'Approve'

/** 继续规划标签（与官方 plan-review 一致）。 */
const KEEP_PLANNING_LABEL = 'Keep planning'

/** 退出命令的尝试次数：命令事件偶发失败时不该把模式留在开着状态。 */
const EXIT_ATTEMPTS = 2

/** 退出工具的返回（`approved` 为真时 `exited` 必为真）。 */
export interface ExitHtmlPlanResult {
  /** 用户是否批准了计划。 */
  approved: boolean
  /** 模式是否已经退出（只有批准时才会退出；用户改发言时保持开启）。 */
  exited?: boolean
  /** 目标模式下是否成功创建了 DSH 目标。 */
  goalCreated?: boolean
  /** 目标模式下创建目标失败的原因。 */
  goalError?: string
}

/** plan-review 的单条答案（只声明用到的字段）。 */
interface ReviewItem {
  /** 用户勾选的标签。 */
  selected?: string[]
  /** 用户填的自定义内容。 */
  custom?: string
}

/**
 * 取计划正文第一个标题，用作工具卡标题。
 * @author ddj 2026年11月25号
 * @param plan 计划 markdown
 * @returns 标题文本；没有标题时 undefined
 */
function firstHeading(plan: unknown): string | undefined {
  for (const line of String(plan ?? '').split('\n')) {
    const match = /^#{1,6}\s+(.+?)\s*$/.exec(line)
    if (match) return match[1]
  }
  return undefined
}

/**
 * 取异常的文案。
 * @author ddj 2026年11月25号
 * @param error 捕获值
 * @returns 可读文本
 */
function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error ?? '未知错误')
}

/**
 * 造一条「附件块在前、任务文本在后」的用户消息：引用的图和文件当场可见。
 * @author ddj 2026年12月14号
 * @param create 宿主的 createUserMessage
 * @returns 消息构造函数
 */
function buildWithBlocks(create: (input: unknown) => unknown): (text: string, blocks?: readonly unknown[]) => unknown {
  return (text, blocks = []) => {
    const content = [...blocks, ...(text ? [{ type: 'text', text }] : [])]
    return create({ content, source: { kind: 'user' } })
  }
}

/** 退出工具依赖。 */
export interface ExitHtmlPlanToolDeps {
  /** 模式是否活跃。 */
  activeOf: (session: unknown) => boolean
  /** 取出用户问答服务（每次调用时探测）。 */
  questions: () => UserQuestionsLike | undefined
  /** 执行 `/html-plan off` 并返回成败。 */
  exitMode: (agent: unknown, signal?: AbortSignal) => Promise<{ ok: boolean; error?: string }>
  /** 原计划文件守卫：校验并登记本次提交的页面；缺省时不校验（纯单测）。 */
  guardPage?: (session: unknown, plan: string) => Promise<void> | void
  /** 审批前确认计划页已经能完整打包：失败时抛错，不弹出确认卡片。 */
  readyPage?: (session: unknown, plan: string) => Promise<void> | void
  /** Structured PlanSpec submission: generate the page and derived Markdown before review. */
  generateSpec?: (session: unknown, spec: unknown, slug: unknown) => Promise<{ ok: boolean; plan?: string; error?: string }>
  /** 当前会话是否目标模式（批准后建目标）；缺省视为否。 */
  goalOf?: (session: unknown) => boolean
  /** 登记已批准计划页，供执行期状态句使用。 */
  markApproved?: (session: unknown, page: string | undefined) => void
  /** 创建 DSH 目标（已有未完成目标时先清掉再建）；缺省表示没有目标服务。 */
  createGoal?: (agent: unknown, objective: string) => { ok: boolean; error?: string }
}

/** Arguments accepted by exit_html_plan_mode. */
interface ExitPlanArgs {
  plan?: unknown
  spec?: unknown
  slug?: unknown
}

/**
 * 取并校验计划正文：必须以一级标题开头，并写明「做完你能得到什么」。
 * @author ddj 2026年11月27号
 * @author ddj 2026年12月28号（收益小节缺失时拒绝提交）
 * @param args 工具参数
 * @returns 计划正文
 */
function planOf(args: { plan?: unknown } | undefined): string {
  const plan = String(args?.plan ?? '').trim()
  if (!/^#\s+\S/.test(plan)) throw new Error('exit_html_plan_mode 需要以 # 标题开头的完整 markdown 计划')
  if (!hasGainsSection(plan)) {
    throw new Error('exit_html_plan_mode 的计划正文缺少收益小节：请加「## 做完你能得到什么」，写明读者做完计划能得到的结果')
  }
  return plan
}

/**
 * 构造 plan-review 的审批问题（标签与官方 plan-review 一致）。
 * @author ddj 2026年11月27号
 * @param plan 计划正文
 * @param callId 本次工具调用 id
 * @returns 问答服务接受的单条问题
 */
function reviewQuestion(plan: string, callId: unknown): Record<string, unknown> {
  return {
    id: REVIEW_ID,
    header: 'Plan review',
    question: 'Approve this plan and leave HTML plan mode?',
    detail: plan,
    options: [
      { label: APPROVE_LABEL, description: 'Leave HTML plan mode; the plan is carried out from the next step.' },
      { label: KEEP_PLANNING_LABEL, description: 'Stay in HTML plan mode; feedback goes back to the model.' },
    ],
    intent: { kind: 'plan-review', approve: APPROVE_LABEL, callId },
  }
}

/**
 * 从问答结果里取唯一一条 plan-review 答案。
 * @author ddj 2026年11月27号
 * @param answer 问答结果
 * @returns 答案项；缺失或不唯一时 undefined
 */
function reviewItemOf(answer: { answers?: ReviewItem[] } | undefined): ReviewItem | undefined {
  const items = (answer?.answers ?? []).filter((item) => (item as { id?: unknown } | undefined)?.id === REVIEW_ID)
  return items.length === 1 ? items[0] : undefined
}

/**
 * 判断答案是否为「批准」：单选批准标签，且没有填自定义内容。
 * @author ddj 2026年11月27号
 * @param item plan-review 答案
 * @returns 是否批准
 */
function isApproved(item: ReviewItem | undefined): boolean {
  if (!item || item.selected?.length !== 1) return false
  if (item.selected[0] !== APPROVE_LABEL) return false
  return !item.custom
}

/**
 * 用户关掉审批卡片改为自己发言：结束本轮，模式保持开启。
 *
 * 官方审批卡片的「要求修改」就是这条路径（它把提问 reject 成 `ASK_CANCELLED`，而不是选
 * 「继续规划」标签），所以这里绝不能退出模式：退了以后用户下一条修改意见只会被当成普通
 * 消息，模型看到状态句是 inactive 就直接开始执行。模式留着，那条消息按「改完再提交」处理；
 * 真要放弃规划由用户执行 `/html-plan off`。
 * @author ddj 2026年11月27号
 * @author ddj 2026年12月2号（退出模式改为保持模式：「要求修改」走的也是 ASK_CANCELLED）
 * @param exec 调用上下文
 * @returns 未批准、未退出
 */
function onReviewDismissed(exec: ExitToolExec): ExitHtmlPlanResult {
  if (typeof exec.concludeTurn === 'function') exec.concludeTurn()
  return { approved: false, exited: false }
}

/**
 * 取计划正文收益小节里的条目。
 * @author ddj 2026年12月30号
 * @param plan 计划 markdown
 * @returns 收益条目（最多取前几条，避免目标过长）
 */
function gainsOf(plan: string): string[] {
  const lines = String(plan ?? '').split('\n')
  const start = lines.findIndex((line) => /^##\s+.*(做完你能得到什么|收益|做完计划玩家可以得到什么)/.test(line))
  if (start < 0) return []
  const gains: string[] = []
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index].trim()
    if (/^##\s/.test(line)) break
    const match = /^[-*]\s+(.+)$/.exec(line)
    if (match) gains.push(match[1].trim().replace(/[。.；;]+$/, ''))
    if (gains.length >= 3) break
  }
  return gains
}

/**
 * 由已批准的计划生成目标内容：标题、计划页、收益要点与执行要求。
 * @author ddj 2026年12月30号
 * @param plan 计划 markdown
 * @param options slug 与是否结构化提交（决定是否附规格路径）
 * @returns 目标文本
 */
export function goalObjectiveOf(plan: string, options: { slug?: string; spec?: boolean } = {}): string {
  const title = (firstHeading(plan) ?? '计划').replace(/^计划[:：]\s*/, '')
  const page = planPagePathOf(plan) ?? (options.slug ? 'plans/' + options.slug + '/plan.html' : '')
  const gains = gainsOf(plan)
  const parts = ['完成计划《' + title + '》并验证结果。']
  if (gains.length) parts.push('要得到的结果：' + gains.join('；') + '。')
  if (page) parts.push('计划页：' + page + (options.spec === true ? '；规格：' + page.replace(/plan\.html$/i, 'plan.spec.json') : '') + '。')
  parts.push('每轮先读计划页，按计划的分工委派子 Agent，主 Agent 只做拆分、审查和整合；全部完成后调用 update_goal 把目标标为 complete。')
  return parts.join('')
}

/**
 * 构造退出工具定义（`defineTool` 的入参）。
 * @author ddj 2026年11月25号
 * @param deps 状态读取、问答通道与退出动作
 * @returns 工具定义参数
 */
export function exitHtmlPlanToolOptions(deps: ExitHtmlPlanToolDeps) {
  /**
   * 提交计划并等待审批；批准或用户打字接管后退出模式。
   * @author ddj 2026年11月25号
   * @author ddj 2026年11月27号（接管发言也退出模式）
   * @param args 工具参数
   * @param exec 调用上下文
   * @returns `{ approved, exited }`
   */
  async function execute(args: ExitPlanArgs, exec: ExitToolExec): Promise<ExitHtmlPlanResult> {
    const agent = exec?.agent
    const session = agent?.session
    if (!agent || !session) throw new Error('exit_html_plan_mode 需要调用方 agent')
    if (!deps.activeOf(session)) throw new Error('HTML 计划模式未激活：请先 /html-plan 进入模式')

    let plan = ''
    if (args?.spec !== undefined) {
      if (typeof deps.generateSpec !== 'function') throw new Error('当前环境未启用 PlanSpec 生成器；请改传 plan Markdown')
      const generated = await deps.generateSpec(session, args.spec, args.slug)
      if (!generated.ok) throw new Error(generated.error ?? 'PlanSpec 生成计划页失败')
      plan = planOf({ plan: generated.plan })
    } else {
      plan = planOf(args)
    }
    const questions = deps.questions()
    if (!questions || typeof questions.ask !== 'function') {
      throw new Error('当前宿主没有用户问答通道；请用 /html-plan off 离开模式')
    }
    if (typeof deps.guardPage === 'function') await deps.guardPage(session, plan)
    if (typeof deps.readyPage === 'function') await deps.readyPage(session, plan)

    let answer: { answers?: ReviewItem[] }
    try {
      answer = await questions.ask({
        questions: [reviewQuestion(plan, exec.callId)],
        agent,
        signal: exec.signal,
      })
    } catch (cause) {
      // 用户关掉审批改成自己发言（官方卡片的「要求修改」也在这里）：结束本轮，模式保持开启。
      if ((cause as { code?: unknown } | null)?.code === 'ASK_CANCELLED') return onReviewDismissed(exec)
      throw cause
    }

    const item = reviewItemOf(answer)
    if (!isApproved(item)) {
      const feedback = item?.custom ?? ''
      throw new Error(feedback
        ? '用户选择继续规划；反馈：' + feedback
        : '用户选择继续规划；请修订计划后重新提交')
    }

    // 目标标记在退出命令里会被清掉，必须先记下来。
    const goalMode = typeof deps.goalOf === 'function' && deps.goalOf(session) === true
    const exited = await deps.exitMode(agent, exec.signal)
    if (!exited.ok) throw new Error('批准后无法退出 HTML 计划模式：' + String(exited.error ?? '未知原因') + '；请手动执行 /html-plan off')
    const page = planPagePathOf(plan) ?? (typeof args?.slug === 'string' && args.slug.trim() ? 'plans/' + args.slug.trim() + '/plan.html' : undefined)
    if (typeof deps.markApproved === 'function') deps.markApproved(session, page)
    if (!goalMode) return { approved: true, exited: true }

    if (typeof deps.createGoal !== 'function') {
      return { approved: true, exited: true, goalCreated: false, goalError: '当前宿主没有目标服务' }
    }
    const objective = goalObjectiveOf(plan, { slug: typeof args?.slug === 'string' ? args.slug : undefined, spec: args?.spec !== undefined })
    const created = deps.createGoal(agent, objective)
    if (!created.ok) return { approved: true, exited: true, goalCreated: false, goalError: created.error ?? '未知原因' }
    return { approved: true, exited: true, goalCreated: true }
  }

  return {
    name: HTML_PLAN_EXIT_TOOL,
    description: 'Use only in HTML plan mode. Present the complete plan for the user\'s review and leave the mode on approval. '
      + 'Preferred input is slug + spec (PlanSpec v1); the generator writes the page and derives the review Markdown. Legacy Markdown in plan is still accepted.',
    parameters: {
      plan: { type: 'string', description: 'Legacy complete plan as markdown, starting with a # heading. Required when spec is absent.' },
      slug: { type: 'string', description: 'Plan slug for spec generation, e.g. html-plan-generator.' },
      spec: { type: 'object', additionalProperties: true, description: 'PlanSpec v1 structured data; generates plans/<slug>/plan.html and the approval text.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          approved: { type: 'boolean', required: true },
          exited: { type: 'boolean' },
          goalCreated: { type: 'boolean' },
          goalError: { type: 'string' },
        },
      },
      /** @author ddj 2026年11月25号 @author ddj 2026年11月27号（接管发言也说明模式状态） @author ddj 2026年12月30号（目标模式结果） @param _args 参数 @param result 执行结果 @returns 模型可见文本 */
      render: (_args: unknown, result: { approved?: boolean; exited?: boolean; goalCreated?: boolean; goalError?: string }) => [{
        type: 'text',
        text: result?.approved === true
          ? (result.goalCreated === true
              ? 'Plan approved — HTML plan mode exited; a DSH goal was created and goal rounds continue automatically. '
                + 'Start carrying out the plan now: read the plan page, delegate per its assignments, and mark the goal complete when done.'
              : (result.goalError
                  ? 'Plan approved — HTML plan mode exited, but the DSH goal could not be created: ' + result.goalError
                    + '. Carry out the plan starting with your next step; create the goal manually with /goal <objective> if needed.'
                  : 'Plan approved — HTML plan mode exited; carry out the plan starting with your next step.'))
          : 'The user closed the plan review to reply in their own words; HTML plan mode remains active. '
            + 'Treat that message as feedback on the plan, revise it, and submit it again with exit_html_plan_mode.',
      }],
    },
    /** @author ddj 2026年11月25号 @param args 参数 @returns 工具调用卡片 */
    presentCall: (args: ExitPlanArgs) => {
      const spec = args?.spec && typeof args.spec === 'object' ? args.spec as { title?: unknown } : undefined
      const title = typeof spec?.title === 'string' && spec.title.trim() ? spec.title.trim() : (firstHeading(args?.plan) ?? 'Plan')
      const text = args?.plan != null ? String(args.plan) : JSON.stringify(args?.spec ?? {}, null, 2)
      return { card: 'generic', title, kind: 'other', content: [{ type: 'text', text }] }
    },
    /** @author ddj 2026年11月25号 @param _args 参数 @param result 结果 @returns 结果卡片 */
    presentResult: (_args: unknown, result: { content?: unknown }) => ({
      card: 'generic',
      title: 'Plan review',
      content: result?.content ?? [],
    }),
    isConcurrencySafe: false,
    execute,
  }
}

//endregion

//region 装配

/**
 * 装配 HTML 计划模式：用 `ctx.inject` 等齐四项宿主服务后再注册。
 *
 * 服务齐了才装配（缺任何一项都不做半截模式）；旧宿主没有 `sessionProjections` 时
 * 调用会一直等待、不报错——`/html-plan` 命令自然不可用，普通 `/plan` 不受影响。
 * @author ddj 2026年11月25号
 * @param ctx 宿主上下文
 * @param options 安装选项
 * @returns 是否已调度装配
 */
export function installHtmlPlanMode(ctx: Ctx, options: HtmlPlanModeOptions = {}): boolean {
  if (typeof ctx?.inject !== 'function') {
    log.warn('/html-plan 未装配：DSH 未提供 ctx.inject')
    return false
  }
  try {
    ctx.inject(
      ['sessionProjections', 'systemPrompt', 'tools', 'commands'],
      (sctx: unknown) => {
        void setupHtmlPlanMode(sctx, options).catch((error: unknown) => {
          log.warn('/html-plan 装配失败：' + messageOf(error))
        })
      },
    )
    return true
  } catch (error) {
    log.warn('/html-plan 装配调度失败：' + messageOf(error))
    return false
  }
}

//region 服务读取

/**
 * 从（注入作用域的）宿主上下文取服务：优先 `ctx.get`，退回同名属性。
 * @author ddj 2026年11月25号
 * @param ctx 宿主上下文
 * @param name 服务名
 * @returns 服务实例或 undefined
 */
function serviceOf(ctx: unknown, name: string): unknown {
  const scope = ctx as { get?: (key: string) => unknown } | undefined
  if (scope && typeof scope.get === 'function') {
    try {
      const value = scope.get(name)
      if (value !== undefined) return value
    } catch {
      /* 未注入的服务在旧宿主上可能抛错：退回属性读取 */
    }
  }
  return (ctx as Record<string, unknown> | undefined)?.[name]
}

/**
 * 在宿主生命期里执行一次注册：有 `effect` 就交给它托管卸载，没有就直接跑。
 * @author ddj 2026年11月25号
 * @param ctx 宿主上下文
 * @param run 注册动作
 * @param label 诊断标签
 * @returns 无
 */
function effectOf(ctx: unknown, run: () => unknown, label: string): void {
  const scope = ctx as { effect?: (action: () => unknown, label?: string) => unknown } | undefined
  if (scope && typeof scope.effect === 'function') {
    scope.effect(run, label)
    return
  }
  run()
}

//endregion

/**
 * 真正把投影、两条 section、退出工具与命令挂到宿主上。
 * @author ddj 2026年11月25号
 * @param ctx 已注入服务的宿主上下文
 * @param options 安装选项
 * @returns 是否装配成功
 */
export async function setupHtmlPlanMode(ctx: unknown, options: HtmlPlanModeOptions = {}): Promise<boolean> {
  const loadModule = typeof options.loadModule === 'function' ? options.loadModule : loadHostModule
  const projections = serviceOf(ctx, 'sessionProjections') as ProjectionsLike | undefined
  if (!projections || typeof projections.register !== 'function') {
    log.warn('/html-plan 未装配：宿主没有 sessionProjections 服务（HTML 计划模式不可用）')
    return false
  }

  // 先把旁车状态读进内存：它在重启后立刻可信，投影则可能先折出错的活跃态。
  await loadHtmlPlanState()

  let handle: ProjectionHandleLike
  try {
    handle = await projections.register(htmlPlanProjectionDefinition as unknown)
  } catch (error) {
    log.warn('/html-plan 未装配：会话投影注册失败：' + messageOf(error))
    return false
  }

  /** @author ddj 2026年11月25号 @author ddj 2026年11月27号（旁车优先，投影兜底） @author ddj 2026年12月30号（目标标记） @param session 会话 @returns 模式状态 */
  function stateOf(session: unknown): HtmlPlanModeState {
    const id = sessionIdOf(session)
    const stored = id ? htmlPlanStateOf(id) : undefined
    // 旁车有记录就以它为准：投影在重启后的第一次折叠可能只覆盖部分日志。
    if (stored) return { active: stored.active, entered: stored.entered, goal: stored.goal === true, running: null }
    if (!session) return HTML_PLAN_MODE_INITIAL
    try {
      const raw = handle.stateOf(session) as Partial<HtmlPlanModeState> | undefined
      return { active: raw?.active === true, entered: raw?.entered === true, goal: raw?.goal === true, running: raw?.running ?? null }
    } catch {
      return HTML_PLAN_MODE_INITIAL
    }
  }
  /** @author ddj 2026年11月25号 @param session 会话 @returns 是否活跃 */
  function activeOf(session: unknown): boolean {
    return stateOf(session).active === true
  }
  /** @author ddj 2026年11月25号 @param session 会话 @returns 是否进入过模式 */
  function enteredOf(session: unknown): boolean {
    return stateOf(session).entered === true
  }

  // 官方 /plan 打开时本模式让位（与投影折叠一致）。change feed 只在真实命令事件上触发，
  // 不会把重启后那次可能错误的恢复折叠喂进来。
  if (typeof projections.onChanged === 'function') {
    /** @author ddj 2026年11月27号 @param session 会话 @param key 投影键 @param value 新视图值 @returns 无 */
    const onProjectionChanged = (session: unknown, key: string, value: unknown): void => {
      if (key !== 'plan') return
      if ((value as { active?: unknown } | undefined)?.active !== true) return
      const id = sessionIdOf(session)
      if (!id || htmlPlanStateOf(id)?.active !== true) return
      setHtmlPlanActive(id, false)
    }
    effectOf(ctx, () => projections.onChanged!(onProjectionChanged), 'vscode-mode: html plan mutual exclusion')
  }

  // 两条系统提示 section（对齐官方 plan:policy / plan:status）。
  const systemPrompt = serviceOf(ctx, 'systemPrompt') as SystemPromptLike | undefined
  if (systemPrompt && typeof systemPrompt.section === 'function') {
    let baseOrder = 550
    try {
      if (typeof systemPrompt.getSectionOrder === 'function') {
        const order = systemPrompt.getSectionOrder('PLAN_POLICY')
        if (typeof order === 'number' && Number.isFinite(order)) baseOrder = order
      }
    } catch {
      /* 旧宿主没有该常量表：用回退顺序 */
    }
    const policy = {
      name: 'vscode-mode:html-plan-policy',
      retirement: 'HTML plan mode is no longer available. Its instructions no longer apply.',
      order: baseOrder + 0.5,
      /** @author ddj 2026年11月25号 @param asm 装配上下文 @returns 规则文本或空串 */
      text: (asm: { agent?: { session?: unknown } }) => enteredOf(asm?.agent?.session) ? htmlPlanPolicyText() : '',
    }
    const status = {
      name: 'vscode-mode:html-plan-status',
      replacement: '',
      order: baseOrder + 1.5,
      /** @author ddj 2026年11月25号 @param asm 装配上下文 @returns 一行状态或空串 */
      text: (asm: { agent?: { session?: unknown } }) => {
        const session = asm?.agent?.session
        if (!session) return ''
        const state = stateOf(session)
        const stored = htmlPlanStateOf(sessionIdOf(session))
        return htmlPlanStatusText(state.entered, state.active, stored?.files, stored?.page, {
          goal: state.goal,
          approved: stored?.approved === true,
          approvedPage: stored?.approvedPage,
        })
      },
    }
    effectOf(ctx, () => systemPrompt.section!(policy), 'vscode-mode: html plan policy section')
    effectOf(ctx, () => systemPrompt.section!(status), 'vscode-mode: html plan status section')
  } else {
    log.warn('/html-plan 规则未注入：宿主没有 systemPrompt.section 服务')
  }

  // 退出工具：从首次进入起常驻准入（对齐官方渐进式披露）。
  try {
    const toolsModule = await loadModule('@deepseek-ai/dsh-tools') as { defineTool?: (options: unknown) => unknown }
    if (typeof toolsModule?.defineTool === 'function') {
      const definition = toolsModule.defineTool(exitHtmlPlanToolOptions({
        activeOf,
        questions: () => serviceOf(ctx, 'userQuestions') as UserQuestionsLike | undefined,
        exitMode: (agent, signal) => runExitLine(ctx, agent, signal),
        guardPage: async (session, plan) => {
          const cwd = cwdOfSession(ctx as Ctx, session as never)
          if (!cwd) return
          await claimPlanPage(cwd, sessionIdOf(session), plan)
        },
        readyPage: async (session, plan) => {
          const cwd = cwdOfSession(ctx as Ctx, session as never)
          const page = planPagePathOf(plan)
          if (!cwd || !page) return
          try {
            await packPlanPage(cwd, page)
          } catch (error) {
            throw new Error('计划页还没有打包完成，已拒绝弹出计划确认：' + messageOf(error) + '。请先修好计划页，再重新提交')
          }
        },
        generateSpec: async (session, spec, slug) => {
          const cwd = cwdOfSession(ctx as Ctx, session as never) as string | undefined
          if (!cwd) return { ok: false, error: '没有会话工作区，无法生成计划页' }
          const slugText = typeof slug === 'string' ? slug : ''
          const generated = await generateSubmission({ cwd, slug: slugText, spec })
          if (!generated.ok) return { ok: false, error: generated.error }
          return { ok: true, plan: generated.plan }
        },
        goalOf: (session) => stateOf(session).goal === true,
        markApproved: (session, page) => setHtmlPlanApproved(sessionIdOf(session), true, page),
        createGoal: (agent, objective) => createGoalOf(serviceOf(ctx, 'goals') as GoalsLike | undefined, agent, objective),
      }))
      effectOf(ctx, () => {
        const tools = serviceOf(ctx, 'tools') as ToolsLike | undefined
        if (!tools || typeof tools.register !== 'function') {
          log.warn('exit_html_plan_mode 未注册：宿主没有 tools 服务')
          return undefined
        }
        return tools.register(definition, { when: (context) => enteredOf(context?.agent?.session) })
      }, 'vscode-mode: html plan exit tool')
    } else {
      log.warn('exit_html_plan_mode 未注册：无法从宿主加载 defineTool')
    }
  } catch (error) {
    log.warn('exit_html_plan_mode 未注册：' + messageOf(error))
  }

  // 命令：`/html-plan [off|任务]`（commands 已在注入列表里，不会缺席）。
  const llm = await safeLoad(loadModule, '@deepseek-ai/dsh-llm') as { createUserMessage?: (input: unknown) => unknown } | undefined
  const buildUserMessage = typeof options.buildUserMessage === 'function'
    ? options.buildUserMessage
    : (typeof llm?.createUserMessage === 'function'
        ? buildWithBlocks(llm.createUserMessage)
        : undefined)

  const commands = serviceOf(ctx, 'commands') as CommandsLike | undefined
  if (!commands || typeof commands.register !== 'function') {
    log.warn('/html-plan 命令未注册：commands 服务不支持 register')
    return false
  }
  try {
    const definition = htmlPlanCommandDefinition(commands, {
      buildUserMessage,
      prepareAttachments: options.prepareAttachments,
      hostCtx: ctx,
    })
    effectOf(ctx, () => commands.register!(definition), 'vscode-mode: html-plan command')
    const goalDefinition = htmlPlanCommandDefinition(commands, {
      buildUserMessage,
      prepareAttachments: options.prepareAttachments,
      hostCtx: ctx,
      name: HTML_PLAN_GOAL_COMMAND,
      goal: true,
      goalAvailable: () => {
        const goals = serviceOf(ctx, 'goals') as GoalsLike | undefined
        return typeof goals?.create === 'function'
      },
    })
    effectOf(ctx, () => commands.register!(goalDefinition), 'vscode-mode: html-plan-goal command')
    log.info('/html-plan 已注册：HTML 计划模式（投影 + 规则 + 退出工具）；/html-plan-goal 目标模式')
  } catch (error) {
    log.warn('/html-plan 注册失败：' + messageOf(error))
    return false
  }
  return true
}

/**
 * 创建目标：已有未完成目标时先清掉，再创建并自动续行。
 * @author ddj 2026年12月30号
 * @param goals 目标服务（可空）
 * @param agent 调用方 agent
 * @param objective 目标文本
 * @returns 是否成功及失败原因
 */
export function createGoalOf(
  goals: GoalsLike | undefined,
  agent: unknown,
  objective: string,
): { ok: boolean; error?: string } {
  if (!goals || typeof goals.create !== 'function') return { ok: false, error: '当前宿主没有目标服务' }
  try {
    const existing = typeof goals.get === 'function' ? goals.get(agent) : undefined
    if (existing && existing.phase !== 'complete') {
      if (typeof goals.clear !== 'function') return { ok: false, error: '已有未完成的目标且无法清除' }
      goals.clear(agent, { id: existing.id, revision: existing.revision })
    }
    goals.create(agent, { objective })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: messageOf(error) }
  }
}

/**
 * 执行一次 `/html-plan off` 并归一成败。
 * @author ddj 2026年11月27号
 * @param commands 命令服务
 * @param agent 调用方 agent
 * @param signal 取消信号
 * @returns ok + 失败原因
 */
async function runOffOnce(
  commands: CommandsLike,
  agent: unknown,
  signal: AbortSignal,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const execution = await commands.execute!(agent, HTML_PLAN_OFF_LINE, [], signal)
    if (!execution) return { ok: false, error: '命令没有返回结果' }
    if (execution.result?.kind === 'success') return { ok: true }
    return { ok: false, error: String(execution.result?.text ?? '未知原因') }
  } catch (error) {
    return { ok: false, error: messageOf(error) }
  }
}

/**
 * 执行 `/html-plan off` 并归一成败（退出工具收尾用）。
 *
 * 命令事件偶发失败（审批刚结算、命令服务短暂不可用）时重试一次，
 * 避免模式因为一次瞬时错误继续挂在开着状态。
 * @author ddj 2026年11月25号
 * @author ddj 2026年11月27号（失败重试一次；取消信号不可用时用新信号）
 * @param ctx 宿主上下文
 * @param agent 调用方 agent
 * @param signal 取消信号
 * @returns ok + 最后一次失败原因
 */
async function runExitLine(ctx: unknown, agent: unknown, signal?: AbortSignal): Promise<{ ok: boolean; error?: string }> {
  const commands = serviceOf(ctx, 'commands') as CommandsLike | undefined
  if (!commands || typeof commands.execute !== 'function') return { ok: false, error: '命令服务不可用' }

  const usable = signal !== undefined && !signal.aborted ? signal : new AbortController().signal
  let last: { ok: boolean; error?: string } = { ok: false, error: '未执行' }
  for (let attempt = 0; attempt < EXIT_ATTEMPTS; attempt += 1) {
    last = await runOffOnce(commands, agent, usable)
    if (last.ok) return last
  }
  return last
}

/**
 * 加载可选宿主模块；失败返回 undefined（不阻断装配）。
 * @author ddj 2026年11月25号
 * @param load 加载函数
 * @param specifier 模块名
 * @returns 模块命名空间或 undefined
 */
async function safeLoad(load: (specifier: string) => Promise<unknown>, specifier: string): Promise<unknown> {
  try {
    return await load(specifier)
  } catch (error) {
    log.warn('宿主模块加载失败（' + specifier + '）：' + messageOf(error))
    return undefined
  }
}

//endregion
