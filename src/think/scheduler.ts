/**
 * dsh-vscode-mode host — 自动思考强度的会话状态折叠。
 *
 * 每个 agent 一份状态：本轮 prompt、最近若干次工具调用、轮次与失败标记、评分与 AI
 * 评估结果。事件取自 `agent.ctx.on('session/event')`，与 agent-loop 自身的回收观察
 * 同一通道；折叠过程只读，不写会话、不发事件。
 *
 * 与旧版差别：不再从「第一条工具还没跑」推断档位，也不在轮内固定下限；样本里保留
 * 参数原文（截断），让评分能看见文件、技能与 MCP。
 * @author ddj 2026年12月14号
 */
import type { ThinkTier, ToolSample } from '../shared/thinkingLevel.js'

// #region 形态与常量

/** 一个 agent 的调度状态。 */
export interface ThinkState {
  /** 本轮最近的工具调用（旧 → 新，上限 SAMPLE_WINDOW）。 */
  samples: ToolSample[]
  /** 本轮用户 prompt（截断后保留，供评分与 AI 评估）。 */
  prompt: string
  /** 当前轮次（首轮为 1）。 */
  turn: number
  /** 本轮最终分数（轮结束时转成 prevScore）。 */
  lastScore: number
  /** 上一轮最终分数（跨轮继承用）。 */
  prevScore: number
  /** 上一轮以 error/aborted 收尾。 */
  prevEndedBad: boolean
  /** 上一次判决之后出现过工具失败（读取即清）。 */
  failedSinceStep: boolean
  /** 本轮 AI 评估给的档位（未评估为 null）。 */
  judgeTier: ThinkTier | null
  /** 已评估过的轮次（同一轮只评一次）。 */
  judgeTurn: number
  /** 最近一次写出去的 wire 档位（区分自己写与用户手选）。 */
  lastWrite: string
  /** 本轮被用户手选过的 wire 档位（空 = 未手选）。 */
  manualWire: string
  /** 本轮已用到的最高档（轮内只升不降）。 */
  riseTier: ThinkTier
  /** 最近一次请求的输入 token 数（上下文压力用）。 */
  inputTokens: number
}

/** 采样窗口长度。 */
export const SAMPLE_WINDOW = 12

/** 参数原文保留上限。 */
const ARGS_KEEP = 4000

/** prompt 保留上限。 */
const PROMPT_KEEP = 2000

/** 事件 data 的宽松读取口径。 */
function dataOf(event: unknown): Record<string, unknown> {
  if (typeof event !== 'object' || event === null) return {}
  const data = (event as { data?: unknown }).data
  return typeof data === 'object' && data !== null ? data as Record<string, unknown> : {}
}

// #endregion

// #region 事件字段读取

/** 事件类型（非字符串返回空串）。 */
function typeOf(event: unknown): string {
  if (typeof event !== 'object' || event === null) return ''
  const type = (event as { type?: unknown }).type
  return typeof type === 'string' ? type : ''
}

/**
 * 参数字节数：字符串取长度，其余尝试序列化，失败记 0。
 * @author ddj 2026年12月14号
 * @param value 工具参数原值
 * @returns 近似的参数字符数
 */
export function argsSizeOf(value: unknown): number {
  if (typeof value === 'string') return value.length
  if (value === undefined || value === null) return 0
  try {
    const text = JSON.stringify(value)
    return typeof text === 'string' ? text.length : 0
  } catch {
    return 0
  }
}

/**
 * 参数原文（截断保留，供特征抽路径与技能名）。
 * @author ddj 2026年12月14号
 * @param value 工具参数原值
 * @returns 参数文本
 */
function argsTextOf(value: unknown): string {
  if (typeof value === 'string') return value.slice(0, ARGS_KEEP)
  if (value === undefined || value === null) return ''
  try {
    const text = JSON.stringify(value)
    return typeof text === 'string' ? text.slice(0, ARGS_KEEP) : ''
  } catch {
    return ''
  }
}

/**
 * 工具结果是否失败（兼容几种宿主形状）。
 * @author ddj 2026年12月14号
 * @param data 结果事件 data
 * @returns 判定为失败时 true
 */
function resultFailed(data: Record<string, unknown>): boolean {
  if (data.isError === true) return true
  if (data.error !== undefined && data.error !== null && data.error !== false) return true
  if (data.status === 'error') return true
  const result = data.result
  if (typeof result === 'object' && result !== null) {
    const nested = result as Record<string, unknown>
    return nested.error !== undefined && nested.error !== null && nested.error !== false
  }
  return false
}

/**
 * 轮结束的失败判定。
 * @author ddj 2026年12月14号
 * @param data turn/end 的 data
 * @returns error/aborted 收尾时 true
 */
function turnEndedBad(data: Record<string, unknown>): boolean {
  const reason = typeof data.reason === 'object' && data.reason !== null
    ? data.reason as Record<string, unknown>
    : {}
  const kind = reason.kind ?? data.kind
  return kind === 'error' || kind === 'aborted'
}

/**
 * 取事件里的输入 token 数（没有用量返回 0）。
 * @author ddj 2026年12月14号
 * @param data 事件 data
 * @returns 输入 token 数
 */
function inputTokensOf(data: Record<string, unknown>): number {
  const usage = data.usage
  if (typeof usage !== 'object' || usage === null) return 0
  const value = (usage as Record<string, unknown>).inputTokens
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

// #endregion

// #region 折叠

/**
 * 新建一份空状态。
 * @author ddj 2026年12月14号
 * @returns 初始状态
 */
export function createThinkState(): ThinkState {
  return {
    samples: [], prompt: '', turn: 0, lastScore: 0, prevScore: 0,
    prevEndedBad: false, failedSinceStep: false, judgeTier: null, judgeTurn: 0,
    lastWrite: '', manualWire: '', riseTier: 'low', inputTokens: 0,
  }
}

/**
 * 折入一个会话事件（未知类型直接忽略）。
 * @author ddj 2026年12月14号
 * @param state 当前状态（就地更新）
 * @param event 会话事件
 * @returns 无
 */
export function foldThinkEvent(state: ThinkState, event: unknown): void {
  const type = typeOf(event)
  const data = dataOf(event)
  if (type === 'turn/start') {
    resetTurn(state, data)
    return
  }
  if (type === 'turn/end') {
    state.prevScore = state.lastScore
    state.prevEndedBad = turnEndedBad(data)
    return
  }
  if (type === 'tool/call') {
    pushSample(state, data)
    return
  }
  if (type === 'tool/result') {
    if (resultFailed(data)) state.failedSinceStep = true
    return
  }
  if (type === 'assistant/message') {
    state.inputTokens = inputTokensOf(data)
    return
  }
  if (type === 'model/selection') {
    trackManual(state, data)
  }
}

/**
 * 开新一轮：清工具样本与评估结果，保留上一轮分数。
 * @author ddj 2026年12月14号
 * @param state 当前状态
 * @param data turn/start 的 data
 * @returns 无
 */
function resetTurn(state: ThinkState, data: Record<string, unknown>): void {
  const turn = typeof data.turn === 'number' ? data.turn : state.turn + 1
  state.turn = turn
  state.samples = []
  state.prompt = ''
  state.failedSinceStep = false
  state.judgeTier = null
  state.judgeTurn = 0
  state.manualWire = ''
  state.riseTier = 'low'
  state.lastScore = 0
}

/**
 * 记一次工具调用（超窗口丢最旧）。
 * @author ddj 2026年12月14号
 * @param state 当前状态
 * @param data tool/call 的 data
 * @returns 无
 */
function pushSample(state: ThinkState, data: Record<string, unknown>): void {
  const name = typeof data.name === 'string' && data.name !== '' ? data.name : 'tool'
  state.samples.push({ name, argsSize: argsSizeOf(data.arguments), args: argsTextOf(data.arguments) })
  if (state.samples.length > SAMPLE_WINDOW) state.samples.splice(0, state.samples.length - SAMPLE_WINDOW)
}

/**
 * 记用户手选：与本插件最近一次写入不同才认定为手选。
 * @author ddj 2026年12月14号
 * @param state 当前状态
 * @param data model/selection 的 data
 * @returns 无
 */
function trackManual(state: ThinkState, data: Record<string, unknown>): void {
  const wire = typeof data.reasoningEffort === 'string' ? data.reasoningEffort : ''
  if (wire !== '' && wire !== state.lastWrite) state.manualWire = wire
}

// #endregion

// #region 读取

/**
 * 步进前同步本轮上下文（换了轮次就清样本）。
 * @author ddj 2026年12月14号
 * @param state 当前状态
 * @param turn 当前轮次
 * @param prompt 本轮 prompt（可为空）
 * @returns 无
 */
export function beginStep(state: ThinkState, turn: number, prompt: string): void {
  if (turn > state.turn) {
    state.turn = turn
    state.samples = []
    state.failedSinceStep = false
    state.judgeTier = null
    state.judgeTurn = 0
    state.manualWire = ''
    state.riseTier = 'low'
    state.lastScore = 0
    state.prompt = ''
  }
  if (prompt !== '') state.prompt = prompt.slice(0, PROMPT_KEEP)
}

/**
 * 轮级下限：上一轮失败给高档，其余不设限。
 * @author ddj 2026年12月14号
 * @param state 当前状态
 * @returns 轮级下限
 */
export function floorOf(state: ThinkState): ThinkTier {
  return state.prevEndedBad ? 'high' : 'low'
}

/**
 * 读取并清除「刚刚失败过」的标记（一次判决只消费一次）。
 * @author ddj 2026年12月14号
 * @param state 当前状态
 * @returns 上次判决之后是否出现过失败
 */
export function takeFailed(state: ThinkState): boolean {
  const failed = state.failedSinceStep
  state.failedSinceStep = false
  return failed
}

/**
 * 记录本轮最终分数（轮结束时转成跨轮继承值）。
 * @author ddj 2026年12月14号
 * @param state 当前状态
 * @param score 本轮分数
 * @returns 无
 */
export function rememberScore(state: ThinkState, score: number): void {
  state.lastScore = Number.isFinite(score) ? score : state.lastScore
}

/**
 * 记录本插件写出的 wire 档位。
 * @author ddj 2026年12月14号
 * @param state 当前状态
 * @param wire 档位
 * @returns 无
 */
export function markWrite(state: ThinkState, wire: string): void {
  state.lastWrite = wire
}

/**
 * 记录/读取本轮 AI 评估（同一轮只评一次）。
 * @author ddj 2026年12月14号
 * @param state 当前状态
 * @param turn 轮次
 * @param tier 评估档位
 * @returns 无
 */
export function setJudge(state: ThinkState, turn: number, tier: ThinkTier | null): void {
  state.judgeTurn = turn
  state.judgeTier = tier
}

/**
 * 上下文占用（最近用量 / 窗口；未知为 0）。
 * @author ddj 2026年12月14号
 * @param state 当前状态
 * @param window 上下文窗口
 * @returns 0–1
 */
export function contextRatioOf(state: ThinkState, window: number): number {
  if (state.inputTokens <= 0 || window <= 0) return 0
  return Math.min(1, state.inputTokens / window)
}

// #endregion
