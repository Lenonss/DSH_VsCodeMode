/**
 * dsh-vscode-mode client — HTML 计划页的官方动作桥（状态读取、审批、退出、回填）。
 *
 * 所有官方客户端服务都是可选探测：缺失或版本不符时返回可读错误，绝不抛、绝不伪造批准。
 * 审批仍走官方 ask_user_question 通道（remote.userQuestions.answer）；退出计划模式走
 * 官方命令（remote.commands.execute('/plan off')），与 composer 计划徽标同源。
 * @author ddj 2026年11月21号
 */
import { createAddToConversation } from '../addToConversation.js'
import { findPendingReview, reviewAnswerOf, reviewLabelsOf, type PendingReview } from './planPage.js'
import { HTML_PLAN_COMMAND, HTML_PLAN_MODE_KEY, HTML_PLAN_OFF_LINE } from '../../shared/htmlPlanMode.js'

/** 客户端上下文的最小结构面。 */
export interface PlanActionCtx {
  get: (name: string) => unknown
}

/** 动作结果（失败带可展示原因）。 */
export interface PlanActionResult {
  ok: boolean
  error?: string
  /** 成功时的补充说明（页面用它替换默认提示）。 */
  notice?: string
}

/** 已安装的动作宿主（index.ts 装配一次；未安装时所有动作返回未就绪）。 */
let host: {
  ctx: PlanActionCtx
  appendText: (sessionId: string | undefined, text: string) => Promise<string>
  sendTask: (sessionId: string | undefined, text: string) => Promise<PlanActionResult>
  steerTask: (sessionId: string | undefined, text: string) => Promise<PlanActionResult>
} | null = null
/** 取异常的展示文案。 */
function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error ?? '未知错误')
}

/** 失败结果。 */
function fail(error: string): PlanActionResult {
  return { ok: false, error }
}

/** 成功结果。 */
function ok(): PlanActionResult {
  return { ok: true }
}

/** 计划页选择缓存（按会话与页面路径记住；页面重建后回填）。 */
const pageAnswers = new Map<string, Record<string, unknown>>()

/**
 * 拼计划页选择缓存的键。
 * @author ddj 2026年12月31号
 * @param sessionId 会话 id
 * @param pagePath 计划页路径（或声明路径）
 * @returns 缓存键
 */
export function pageKeyOf(sessionId: string, pagePath: string): string {
  return String(sessionId ?? '') + '|' + String(pagePath ?? '')
}

/**
 * 记住计划页当前选择（非对象忽略；最多保留 20 页）。
 * @author ddj 2026年12月31号
 * @param key 缓存键（pageKeyOf）
 * @param answers 页面控件名到取值的映射
 * @returns 无
 */
export function rememberAnswers(key: string, answers: unknown): void {
  if (!key || !answers || typeof answers !== 'object' || Array.isArray(answers)) return
  if (!pageAnswers.has(key) && pageAnswers.size >= 20) {
    const oldest = pageAnswers.keys().next().value
    if (oldest !== undefined) pageAnswers.delete(oldest)
  }
  pageAnswers.set(key, { ...(answers as Record<string, unknown>) })
}

/**
 * 取回计划页上次的选择（页面重建后回填用）。
 * @author ddj 2026年12月31号
 * @param key 缓存键（pageKeyOf）
 * @returns 选择副本；没有时 undefined
 */
export function answersOfPage(key: string): Record<string, unknown> | undefined {
  const found = pageAnswers.get(key)
  return found ? { ...found } : undefined
}

/**
 * 可选读取：动作抛错一律按「不可用」处理。
 *
 * 本模块读的都是可选服务，且约定「绝不抛给渲染层」——计划页在侧栏 slot 里渲染，
 * 一次未捕获的异常会被 slot 宿主整片刷掉（表现为侧栏正文空白，连编辑器一起消失）。
 * DSH 0.2.3 起 root hook 属性（如 `uiSession.sessionStatus`）只有 inject 过才可读，
 * 而本插件不 inject 可选服务（旧版 DSH 无此服务，进 inject 会让入口永久停等），
 * 故嵌套属性读取必须经这里兜住。
 * @author ddj 2026年11月23号
 * @param read 读取动作
 * @returns 读取结果；抛错时 undefined
 */
function probe<T>(read: () => T): T | undefined {
  try {
    return read()
  } catch {
    return undefined
  }
}

/** 结构化探测可选服务（缺失/抛错一律 undefined）。 */
function serviceOf(ctx: PlanActionCtx, name: string): unknown {
  return probe(() => ctx.get(name))
}

/** 取会话绑定（sessions.binding）；服务缺失返回 undefined。 */
function bindingOf(ctx: PlanActionCtx, sessionId: string): unknown {
  const sessions = serviceOf(ctx, 'sessions') as { binding?: (id: string) => unknown } | undefined
  if (!sessions || typeof sessions.binding !== 'function') return undefined
  try {
    return sessions.binding(sessionId)
  } catch {
    return undefined
  }
}

/** 取会话投影 face（缺失/抛错返回 undefined）。 */
function faceOf(ctx: PlanActionCtx, sessionId: string, key: string): unknown {
  const binding = bindingOf(ctx, sessionId) as { session?: { projections?: { faceOf?: (name: string) => unknown } } } | undefined
  const faceOfFn = binding?.session?.projections?.faceOf
  if (typeof faceOfFn !== 'function') return undefined
  try {
    return faceOfFn.call(binding!.session!.projections, key)
  } catch {
    return undefined
  }
}

/** 投影 face 快照（无 face 或取快照抛错返回 undefined）。 */
function faceSnapshot(face: unknown): unknown {
  const getSnapshot = (face as { getSnapshot?: () => unknown } | undefined)?.getSnapshot
  if (typeof getSnapshot !== 'function') return undefined
  return probe(() => (getSnapshot as () => unknown).call(face))
}

/** 读 plan 投影快照（{ active, pending } 或 undefined）。 */
export function readPlanProjection(sessionId: string): unknown {
  if (!host) return undefined
  const ctx = host.ctx
  return probe(() => faceSnapshot(faceOf(ctx, sessionId, 'plan')))
}

/**
 * 读 HTML 计划模式投影快照（{ active } 或 undefined）。
 * @author ddj 2026年11月25号
 * @param sessionId 会话 id
 * @returns 投影快照；取不到时 undefined
 */
export function readHtmlPlanMode(sessionId: string): unknown {
  if (!host) return undefined
  const ctx = host.ctx
  return probe(() => faceSnapshot(faceOf(ctx, sessionId, HTML_PLAN_MODE_KEY)))
}

/**
 * HTML 计划模式当前是否活跃（投影缺失按不活跃处理）。
 * @author ddj 2026年11月27号
 * @param sessionId 会话 id
 * @returns 是否活跃
 */
function htmlPlanActive(sessionId: string): boolean {
  const mode = readHtmlPlanMode(sessionId) as { active?: unknown } | undefined
  return mode?.active === true
}

/** 在线待审批的会话卡片（PendingQuestion 实例：带 answer 与 intent）。 */
interface LiveReview {
  pending: { answer: (answer: unknown) => Promise<unknown> }
  labels: { questionId: string; approveLabel: string; keepLabel: string | null }
  callId: string
}

/** 会话状态服务的读取面与订阅面（UiSessionStatus）。 */
interface StatusServiceLike {
  getSnapshot?: () => unknown
  subscribe?: (listener: () => void) => unknown
}

/**
 * 取会话状态服务（DSH 0.2.3+）：按全名 `uiSession.sessionStatus` 取服务实例。
 *
 * 该名称同时被注册成服务与 root hook 属性：服务名可 `ctx.get` 免 inject 拿到，
 * 而 `ctx.get('uiSession').sessionStatus` 这种命名空间属性读法在 0.2.3 会抛
 * 「cannot get property … without inject」。旧版 DSH 没有这个服务，按属性读仍可用。
 * @author ddj 2026年11月23号
 * @param ctx 客户端上下文
 * @returns 会话状态服务；两种取法都不可用时 undefined
 */
function statusServiceOf(ctx: PlanActionCtx): StatusServiceLike | undefined {
  const statusShape = (value: unknown): StatusServiceLike | undefined =>
    value !== null && typeof value === 'object' ? value as StatusServiceLike : undefined

  // 0.2.3+：独立服务（首选，免 inject）
  const direct = statusShape(serviceOf(ctx, 'uiSession:sessionStatus'))
  if (direct) return direct

  // 旧版：uiSession 命名空间上的普通属性（0.2.3 读这里会抛错，由 probe 兜住）
  return statusShape(probe(() => (serviceOf(ctx, 'uiSession') as { sessionStatus?: unknown } | undefined)?.sessionStatus))
}

/**
 * 从 uiSession 的 Session 状态里取当前 plan-review 卡片。
 * 计划审批是阻塞请求，不进 userQuestions 投影；只有 pendingInteraction 带着 intent 与实时候选。
 * @author ddj 2026年11月21号
 * @param sessionId 会话 id
 * @returns 在线卡片与解析出的标签，或 null
 */
function liveReviewOf(sessionId: string): LiveReview | null {
  if (!host) return null
  const service = statusServiceOf(host.ctx)
  const snapshot = probe(() => service?.getSnapshot?.())
  const get = (snapshot as { get?: (id: string) => unknown } | undefined)?.get
  if (typeof get !== 'function') return null
  const status = probe(() => get.call(snapshot, sessionId))
  const pending = status !== null && typeof status === 'object'
    ? (status as { pendingInteraction?: unknown }).pendingInteraction
    : undefined
  if (pending === null || typeof pending !== 'object') return null
  const row = pending as { kind?: unknown; sessionId?: unknown; callId?: unknown; questions?: unknown; answer?: unknown }
  if (row.kind !== 'plan-review' || typeof row.answer !== 'function') return null
  if (row.sessionId !== undefined && String(row.sessionId) !== sessionId) return null
  const labels = reviewLabelsOf(Array.isArray(row.questions) ? row.questions[0] : undefined)
  if (!labels) return null
  const callId = typeof row.callId === 'string' ? row.callId : ''
  return { pending: pending as LiveReview['pending'], labels, callId }
}

/** 读当前待审批的 plan-review（先看在线卡片，再退回投影）。 */
export function readPendingReview(sessionId: string): PendingReview | null {
  if (!host) return null
  const ctx = host.ctx
  return probe(() => {
    const live = liveReviewOf(sessionId)
    if (live) {
      return { callId: live.callId, questionId: live.labels.questionId, approveLabel: live.labels.approveLabel, keepLabel: live.labels.keepLabel }
    }
    return findPendingReview(faceSnapshot(faceOf(ctx, sessionId, 'userQuestions')))
  }) ?? null
}

/**
 * 订阅 plan、userQuestions 投影与会话状态表变化；返回合并的退订器。
 * @author ddj 2026年12月18号（补订阅 sessionStatus：停留页签期间新到的待审批也要触发刷新）
 */
export function subscribePlanFaces(sessionId: string, listener: () => void): () => void {
  if (!host) return () => {}
  const offs: Array<() => void> = []
  for (const key of ['plan', 'userQuestions', HTML_PLAN_MODE_KEY]) {
    const face = faceOf(host.ctx, sessionId, key) as { subscribe?: (fn: () => void) => unknown } | undefined
    if (!face || typeof face.subscribe !== 'function') continue
    try {
      const off = face.subscribe(() => listener())
      if (typeof off === 'function') offs.push(off as () => void)
    } catch {
      /* 订阅失败不影响其他 face */
    }
  }
  // 计划审批只在 sessionStatus.pendingInteraction 里出现、不进 userQuestions 投影：
  // 不订阅这张状态表，计划页停留期间新到的审批不会刷新「回复」的提示。
  const status = statusServiceOf(host.ctx)
  if (typeof status?.subscribe === 'function') {
    try {
      const off = status.subscribe(() => listener())
      if (typeof off === 'function') offs.push(off as () => void)
    } catch {
      /* 订阅失败不影响其他 face */
    }
  }
  return () => {
    for (const off of offs) {
      try {
        off()
      } catch {
        /* 退订异常忽略 */
      }
    }
  }
}

/**
 * 订阅单个会话的 html-plan 投影变化。
 * @author ddj 2026年12月28号
 * @param sessionId 会话 id
 * @param listener 变化回调
 * @returns 退订函数
 */
export function watchHtmlPlan(sessionId: string, listener: () => void): () => void {
  if (!host || !sessionId) return () => {}
  const face = faceOf(host.ctx, sessionId, HTML_PLAN_MODE_KEY) as { subscribe?: (fn: () => void) => unknown } | undefined
  if (!face || typeof face.subscribe !== 'function') return () => {}
  try {
    const off = face.subscribe(() => listener())
    if (typeof off !== 'function') return () => {}
    const dispose = off as () => void
    return () => {
      try { dispose() } catch { /* 退订异常忽略 */ }
    }
  } catch {
    return () => {}
  }
}

/** 官方 Typert 结果解包：{ ok, value } / { ok:false, error } / 裸值。 */
function unwrap(result: unknown): PlanActionResult {
  if (result === null || typeof result !== 'object') return result === false ? fail('官方服务拒绝了本次操作') : ok()
  const row = result as { ok?: unknown; error?: unknown }
  if (row.ok === false) {
    const detail = row.error as { message?: unknown } | string | undefined
    const message = typeof detail === 'string' ? detail : (typeof detail?.message === 'string' ? detail.message : '官方服务拒绝了本次操作')
    return fail(message)
  }
  return ok()
}

/**
 * 安装选项（appendText / sendTask / steerTask 可注入，便于单测；生产缺省用会话输入门面）。
 * @author ddj 2026年11月21号
 * @author ddj 2026年11月24号（新增 steerTask）
 */
export interface HtmlPlanActionOptions {
  appendText?: (sessionId: string | undefined, text: string) => Promise<string>
  sendTask?: (sessionId: string | undefined, text: string) => Promise<unknown>
  /** 送进 agent 当前回合（steer）：答复先到、审批后结算，两者才落在同一次请求里。 */
  steerTask?: (sessionId: string | undefined, text: string) => Promise<unknown>
}

/**
 * 把会话投递结果归一成动作结果：只有 accepted/submitted 视为成功。
 * @author ddj 2026年11月21号
 * @param raw TaskSendResult 或布尔裸值
 * @returns 动作结果
 */
function sendResultOf(raw: unknown): PlanActionResult {
  if (raw === true) return ok()
  if (raw === false) return fail('会话拒绝接收答复')
  if (raw === null || typeof raw !== 'object') return fail('发送结果未知')
  const row = raw as { status?: unknown; message?: unknown; ok?: unknown }
  if (row.ok === true) return ok()
  if (row.ok === false) return fail(typeof row.message === 'string' ? row.message : '发送失败')
  const status = typeof row.status === 'string' ? row.status : ''
  if (status === 'accepted' || status === 'submitted') return ok()
  const detail = typeof row.message === 'string' && row.message ? '：' + row.message : ''
  if (status === 'rejected') return fail('会话拒绝接收答复' + detail)
  if (status === 'unavailable') return fail('对话输入不可用' + detail)
  if (status === 'cancelled') return fail('发送已取消' + detail)
  return fail('发送结果未知' + detail)
}

/**
 * 安装动作宿主（index.ts 装配一次）。
 * @author ddj 2026年11月21号
 * @param ctx 客户端上下文
 * @returns 幂等卸载器
 */
export function installHtmlPlanActions(ctx: PlanActionCtx, options: HtmlPlanActionOptions = {}): () => void {
  const injectedAppend = options.appendText
  const injectedSend = options.sendTask
  const injectedSteer = options.steerTask
  const addToConversation = injectedAppend && injectedSend ? null : createAddToConversation(ctx as never)
  const sendInjected = injectedSend
  const steerInjected = injectedSteer
  const conversations = addToConversation

  /** 走会话投递门面的详细回执（sendTaskResult 缺失时给可读失败）。 */
  const sendViaResults = async (
    sessionId: string | undefined,
    text: string,
    mode: 'queue' | 'steer',
  ): Promise<PlanActionResult> => {
    const send = conversations?.sendTaskResult
    if (typeof send !== 'function') return fail('当前 DSH 不支持直接发送，请用「填入对话输入框」')
    return sendResultOf(await send.call(conversations, sessionId, text, mode))
  }

  host = {
    ctx,
    appendText: injectedAppend ?? ((sessionId, text) => conversations!.appendText(sessionId, text)),
    sendTask: typeof sendInjected === 'function'
      ? async (sessionId, text) => sendResultOf(await sendInjected(sessionId, text))
      : (sessionId, text) => sendViaResults(sessionId, text, 'queue'),
    steerTask: typeof steerInjected === 'function'
      ? async (sessionId, text) => sendResultOf(await steerInjected(sessionId, text))
      : (sessionId, text) => sendViaResults(sessionId, text, 'steer'),
  }
  return () => {
    host = null
  }
}

/**
 * 已送进当前回合、但审批结算还没成功的答复：同一 callId 与同一正文不重复送。
 *
 * 批准这一步可能失败（网络、审批已被别处结算），用户会再点一次；没有这张表，
 * 同一份答复会被送两遍给模型。
 */
const steeredReplies = new Map<string, { callId: string; text: string }>()

/**
 * 把一段正文送进 agent 当前回合（steer），让它和审批结果落在同一次模型请求里。
 *
 * 顺序只能是「先 steer 正文，再结算审批」。反过来时，审批一结算宿主立刻把工具结果
 * 交给模型并开始下一步，而排队投递（queue）的消息属于下一回合，于是表现为
 * 「agent 直接开始执行，我填的答复等这一轮跑完才送到」。
 * @author ddj 2026年11月24号
 * @param sessionId 会话 id
 * @param callId 待审批调用的 id（同一份答复的去重键）
 * @param body 正文
 * @returns 动作结果
 */
async function steerIntoRun(sessionId: string, callId: string, body: string): Promise<PlanActionResult> {
  const previous = steeredReplies.get(sessionId)
  if (previous && previous.callId === callId && previous.text === body) return ok()
  if (!host) return fail('计划动作桥未就绪')
  let result: PlanActionResult
  try {
    result = await host.steerTask(sessionId, body)
  } catch (error) {
    return fail('送进当前回合失败：' + messageOf(error))
  }
  if (result.ok) steeredReplies.set(sessionId, { callId, text: body })
  return result
}

/**
 * 没有待审批卡片时的「批准」：计划早就交付过，退掉还开着的 HTML 计划模式。
 *
 * 审批被取消（用户直接打字接管）之后，计划页上的「同意执行」仍可点，但官方已经
 * 没有可作答的卡片；旧实现直接报「没有待审批的计划」，模式就一直开着，
 * 用户看到的正是「批准了却还挂着标识」。这里把批准的效果补齐：关掉模式。
 * @author ddj 2026年11月27号
 * @param sessionId 会话 id
 * @param approve 是否批准
 * @returns 动作结果（退出成功时带说明）
 */
async function approveNoReview(sessionId: string, approve: boolean): Promise<PlanActionResult> {
  const noReview = '没有待审批的计划（可能已在别处审批）'
  if (!approve || !htmlPlanActive(sessionId)) return fail(noReview)
  const exited = await exitHtmlPlanMode(sessionId)
  if (!exited.ok) return fail('没有待审批卡片，退出 HTML 计划模式也失败：' + String(exited.error ?? '未知原因'))
  return { ok: true, notice: '计划已批准：HTML 计划模式已关闭（审批卡片已不在，这里直接退出了模式）' }
}

/**
 * 回答官方 plan-review：批准 = 选批准标签；不批准 = 选继续规划标签（若官方提供）。
 *
 * 没有待审批卡片时：批准分支退掉仍开着的 HTML 计划模式（见 {@link approveNoReview}），
 * 其余情况保持原行为（报「没有待审批的计划」）。
 * @author ddj 2026年11月21号
 * @author ddj 2026年11月27号（无卡片时批准自动退出 HTML 计划模式）
 * @param sessionId 会话 id
 * @param approve 是否批准
 * @returns 动作结果
 */
export async function answerPlanReview(sessionId: string, approve: boolean): Promise<PlanActionResult> {
  if (!host) return fail('计划动作桥未就绪，请在对话审批卡片中操作')
  if (!sessionId) return fail('当前没有活动会话')
  const live = liveReviewOf(sessionId)
  if (live) {
    const label = approve ? live.labels.approveLabel : live.labels.keepLabel
    if (!label) return fail(approve ? '该审批没有可用的批准选项' : '官方审批没有「继续规划」选项，请在对话中要求修改')
    try {
      await live.pending.answer({ answers: [{ id: live.labels.questionId, selected: [label] }] })
      steeredReplies.delete(sessionId)
      return ok()
    } catch (error) {
      return fail('提交审批失败：' + messageOf(error))
    }
  }
  const review = readPendingReview(sessionId)
  if (!review) return await approveNoReview(sessionId, approve)
  const answer = reviewAnswerOf(review, approve)
  if (!answer) return fail(approve ? '该审批没有可用的批准选项' : '官方审批没有「继续规划」选项，请在对话中要求修改')
  const questions = serviceOf(host.ctx, 'remote:userQuestions') as { answer?: (id: string, callId: string, value: unknown) => Promise<unknown> } | undefined
  if (!questions || typeof questions.answer !== 'function') {
    return fail('当前 DSH 不支持在插件内作答，请在对话审批卡片中操作')
  }
  try {
    const result = unwrap(await questions.answer(sessionId, review.callId, answer))
    if (result.ok) steeredReplies.delete(sessionId)
    return result
  } catch (error) {
    return fail('提交审批失败：' + messageOf(error))
  }
}

/**
 * 执行一条计划模式命令行并归一结果。
 * @author ddj 2026年12月28号
 * @param sessionId 会话 id
 * @param line 完整命令行
 * @param failure 失败文案前缀
 * @returns 动作结果
 */
async function runPlanLine(sessionId: string, line: string, failure: string): Promise<PlanActionResult> {
  if (!host) return fail('计划动作桥未就绪，请稍后重试')
  if (!sessionId) return fail('当前没有活动会话')
  const commands = serviceOf(host.ctx, 'remote:commands') as { execute?: (id: string, line: string, attachments: unknown[]) => Promise<unknown> } | undefined
  if (!commands || typeof commands.execute !== 'function') return fail('当前 DSH 不支持在插件内执行命令')
  try {
    return unwrap(await commands.execute(sessionId, line, []))
  } catch (error) {
    return fail(failure + '：' + messageOf(error))
  }
}

/**
 * 退出计划模式（等价 composer 计划徽标的 /plan off）。
 * @author ddj 2026年11月21号
 * @param sessionId 会话 id
 * @returns 动作结果
 */
export async function exitPlanMode(sessionId: string): Promise<PlanActionResult> {
  return runPlanLine(sessionId, '/plan off', '退出计划模式失败')
}

/**
 * 退出 HTML 计划模式（等价底部栏 chip 的 /html-plan off）。
 * @author ddj 2026年11月25号
 * @param sessionId 会话 id
 * @returns 动作结果
 */
export async function exitHtmlPlanMode(sessionId: string): Promise<PlanActionResult> {
  return runPlanLine(sessionId, HTML_PLAN_OFF_LINE, '退出 HTML 计划模式失败')
}

/**
 * 切换 HTML 计划模式（等价输入 /html-plan 或 /html-plan off）。
 * @author ddj 2026年12月28号
 * @param sessionId 会话 id
 * @param enabled 目标状态
 * @returns 动作结果
 */
export async function setHtmlPlanMode(sessionId: string, enabled: boolean): Promise<PlanActionResult> {
  const line = enabled ? '/' + HTML_PLAN_COMMAND : HTML_PLAN_OFF_LINE
  return runPlanLine(sessionId, line, enabled ? '开启 HTML 计划模式失败' : '关闭 HTML 计划模式失败')
}

/**
 * 把手填正文交给 agent：页面「回复」只作为修改意见，不批准执行。
 *
 * 有待审批卡片时：先把正文 steer 进当前回合，再结算审批为「继续规划」；只有调用方
 * 明确传 approve=true（页签的「同意执行」）才会选批准标签，计划页的「回复」默认不批准。
 * 宿主在审批一结算就把工具结果交给模型并开始下一步，
 * 所以顺序不能反——反过来时答复只能排到下一回合，表现为「agent 先执行，答复晚一步才送到」。
 * steer 失败就不动审批（保持可重试），避免出现「批了但答复没送到」的半截状态。
 * @author ddj 2026年11月21号
 * @author ddj 2026年11月24号（批准前先把正文送进当前回合；新增 approve 参数）
 * @author ddj 2026年12月2号（没有审批卡片时只发消息，不再顺手退出 HTML 计划模式）
 * @param sessionId 会话 id
 * @param text 答复 / 指令 markdown
 * @param approve 默认 false 结算为「继续规划」；只有明确传 true 才结算为「同意执行」
 * @returns 动作结果（失败带原因，正文不丢）
 */
export async function submitPlanResponse(sessionId: string, text: string, approve = false): Promise<PlanActionResult> {
  if (!host) return fail('计划动作桥未就绪')
  if (!sessionId) return fail('当前没有活动会话')
  const raw = String(text ?? '').trim()
  if (!raw) return fail(approve ? '答复为空：先在页面里作答再点「同意执行」' : '指令为空')
  const body = approve ? approveBodyOf(raw) : raw
  const review = readPendingReview(sessionId)
  if (!review) {
    // 没有可作答的卡片就没有「批准」这回事：计划页的「回复」只是发消息。
    // 旧逻辑在这里顺手执行 /html-plan off，用户填的修改意见会被当成批准，模型随即开始执行。
    try {
      return await host.sendTask(sessionId, body)
    } catch (error) {
      return fail('发送失败：' + messageOf(error))
    }
  }
  const bodyLabel = approve ? '答复' : '指令'
  const steered = await steerIntoRun(sessionId, review.callId, body)
  if (!steered.ok) {
    return fail(bodyLabel + '没送进当前回合，审批保持待处理：' + String(steered.error ?? '') + '。可点「填入对话输入框」手动发送')
  }
  const settled = await answerPlanReview(sessionId, approve)
  if (!settled.ok) {
    const settleLabel = approve ? '批准' : '「继续规划」'
    return fail(bodyLabel + '已送进当前回合，但' + settleLabel + '失败：' + String(settled.error ?? '')
      + '。点页签的「' + (approve ? '同意执行' : '继续规划') + '」重试即可，' + bodyLabel + '不会重复发送')
  }
  return ok()
}

/** 同意执行时附在页面答复前的说明：让模型照选择直接开工，不再重出一份计划。 */
const APPROVE_PREFIX = '用户已在计划页选好选项并点击「同意执行」，请按以下答复直接执行，不要再重新提交计划或重新生成计划文档：\n\n'

/**
 * 把页面答复包装成「已批准执行」的指令正文。
 * @author ddj 2026年12月31号
 * @param text 页面答复
 * @returns 包装后的正文；空正文原样返回
 */
export function approveBodyOf(text: string): string {
  const body = String(text ?? '').trim()
  return body ? APPROVE_PREFIX + body : body
}

/**
 * 把一条计划修复指令发给 agent：只发消息，不结算审批、不动计划状态。
 *
 * 用途：计划正文声明了 HTML 页路径但文件没生成时，面板直接让 agent 去生成；
 * 与 submitPlanResponse 不同，这条路径不会替用户点「同意执行」。
 * @author ddj 2026年11月23号
 * @param sessionId 会话 id
 * @param text 指令正文
 * @returns 动作结果
 */
export async function sendPlanMessage(sessionId: string, text: string): Promise<PlanActionResult> {
  if (!host) return fail('计划动作桥未就绪')
  if (!sessionId) return fail('当前没有活动会话')
  const body = String(text ?? '').trim()
  if (!body) return fail('指令为空')
  try {
    return await host.sendTask(sessionId, body)
  } catch (error) {
    return fail('发送失败：' + messageOf(error))
  }
}

/**
 * 打开官方审批卡片（兜底入口；能力缺失返回 false）。
 * @author ddj 2026年11月21号
 * @param sessionId 会话 id
 * @returns 是否已请求官方卡片
 */
export function revealPlanReview(sessionId: string): boolean {
  if (!host) return false
  const review = readPendingReview(sessionId)
  if (!review) return false
  const panels = serviceOf(host.ctx, 'userQuestionPanels') as { reveal?: (id: string, callId: string) => unknown } | undefined
  if (!panels || typeof panels.reveal !== 'function') return false
  try {
    return panels.reveal(sessionId, review.callId) !== false
  } catch {
    return false
  }
}

/**
 * 把页面答复填入对话输入框（复用既有引用/纯文本注入通道，不自动发送）。
 * @author ddj 2026年11月21号
 * @param sessionId 会话 id
 * @param text 答复 markdown（纯文本写入）
 * @returns 动作结果
 */
export async function fillComposer(sessionId: string, text: string): Promise<PlanActionResult> {
  if (!host) return fail('计划动作桥未就绪')
  if (!sessionId) return fail('当前没有活动会话')
  if (!String(text ?? '').trim()) return fail('没有可填入的答复：先在页面里点 Copy response')
  try {
    const outcome = await host.appendText(sessionId, String(text))
    return outcome === 'ok' || outcome === 'busy' ? ok() : fail('写入输入框失败（' + outcome + '）')
  } catch (error) {
    return fail('写入输入框失败：' + messageOf(error))
  }
}
