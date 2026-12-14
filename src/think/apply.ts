/**
 * dsh-vscode-mode host — 自动思考强度的注入点。
 *
 * 为什么不用 `agent/request`：0.2.2 起宿主在 step 准备阶段就固定 provider/model/
 * reasoningEffort，`agent/request` 里改动会被直接抛错；官方给的替代是
 * `agent.model.select()`。因此这里在 `agent/created` 后给 agent 挂 pre-step 监听，
 * 先尝试把档位写回本步的 `modelSelection`（同一对象，宿主未冻结即本步生效），
 * 写不动再退回 `model.select()`（下一步生效）。
 *
 * 判决是评分制：本轮 prompt + 工具样本折算成 0–100 分 → 低/中/高，首轮可叠加任务
 * 模型的 AI 评估；轮内只升不降，跨轮只继承上一轮最终分的一部分。
 * @author ddj 2026年12月14号
 */
import type { Ctx } from '../store.js'
import { log } from '../log.js'
import type { PluginThinkSettings } from '../fileOpenSettings.js'
import type { AiConfigView } from '../shared/ai.js'
import { llmOf } from '../ai/inline.js'
import { featuresOf } from '../shared/thinkFeatures.js'
import {
  inheritScore, scoreFeatures, tierOfScore, type ScoreKey,
} from '../shared/thinkScore.js'
import {
  mapKeyOf, maxTier, wireOf, type ThinkTier,
} from '../shared/thinkingLevel.js'
import { resolveThink, type ThinkResolved } from './config.js'
import { judgeTaskTier } from './judge.js'
import {
  beginStep, contextRatioOf, createThinkState, floorOf, foldThinkEvent,
  markWrite, rememberScore, setJudge, takeFailed, type ThinkState,
} from './scheduler.js'

// #region 形态

/** 装配依赖。 */
export interface ThinkApplyDeps {
  /** 读取自动思考强度设置。 */
  config: () => PluginThinkSettings
  /** 读取 AI 配置（评估用；缺失时跳过 AI 评估）。 */
  ai?: () => AiConfigView
}

/** 最近一次判决（供 RPC 与设置页预览，不参与调度）。 */
export interface ThinkTrace {
  provider: string
  model: string
  /** 最终档位。 */
  tier: ThinkTier
  /** 轮级下限。 */
  floor: ThinkTier
  /** 实际写入的 wire 档位。 */
  wire: string
  /** 本轮分数（含跨轮继承）。 */
  score: number
  /** 分项分数。 */
  parts: Record<ScoreKey, number>
  /** 档位来源：score / judge / floor / failure。 */
  src: string
  /** 写入位置：step（本步）/ next（下一步）/ none。 */
  applied: string
  /** 判定时间（毫秒时间戳）。 */
  at: number
}

/** 一次 pre-step 的判决结果。 */
interface Verdict {
  tier: ThinkTier
  score: number
  parts: Record<ScoreKey, number>
  src: string
}

/** 本次步骤的元信息。 */
interface StepMeta {
  turn: number
  step: number
  prompt: string
}

/** pre-step 载荷里用到的部分。 */
interface StepPayload {
  modelSelection?: { provider?: unknown; model?: unknown; reasoningEffort?: unknown }
  messages?: unknown[]
  turn?: unknown
  step?: unknown
}

/** agent 的最小结构面。 */
interface AgentLike {
  session?: { id?: unknown }
  ctx?: {
    on(event: 'session/event', handler: (session: unknown, event: unknown) => void): unknown
    on(event: 'agent/pre-step', handler: (payload: unknown, next: () => Promise<unknown>) => Promise<unknown>): unknown
  }
  model?: { select?: (selection: unknown) => void }
}

/** 模型档位缓存条目。 */
interface Capability {
  ids: string[]
  window: number
}

/** 档位缓存有效期（元数据，5 分钟足够）。 */
const EFFORT_TTL_MS = 5 * 60 * 1000

/** provider/model → 档位与上下文窗口（进程级）。 */
const effortCache = new Map<string, { at: number; value: Capability }>()

/** 最近一次判决。 */
let lastTrace: ThinkTrace | null = null

// #endregion

// #region 读取辅助

/**
 * 读最近一次判决（未发生判决时为 null）。
 * @author ddj 2026年12月14号
 * @returns 判决详情
 */
export function lastThinkTrace(): ThinkTrace | null {
  return lastTrace
}

/**
 * 复位进程级缓存与判决记录（测试隔离用）。
 * @author ddj 2026年12月14号
 * @returns 无
 */
export function resetThinkRuntime(): void {
  effortCache.clear()
  lastTrace = null
}

/**
 * 从 pre-step 载荷里取出当前选择的三要素。
 * @author ddj 2026年12月14号
 * @param payload pre-step 载荷
 * @returns 选择；字段不完整时 null
 */
function selectionOf(payload: unknown): { provider: string; model: string; effort: string } | null {
  if (typeof payload !== 'object' || payload === null) return null
  const selection = (payload as StepPayload).modelSelection
  if (typeof selection !== 'object' || selection === null) return null
  const provider = selection.provider
  const model = selection.model
  if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') return null
  const effort = typeof selection.reasoningEffort === 'string' ? selection.reasoningEffort : ''
  return { provider, model, effort }
}

/**
 * 抽一条消息里的文本（未知形状返回空串）。
 * @author ddj 2026年12月14号
 * @param message 消息
 * @returns 文本
 */
function textOfMessage(message: unknown): string {
  if (typeof message !== 'object' || message === null) return ''
  const content = (message as { content?: unknown }).content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (typeof block !== 'object' || block === null) continue
    const text = (block as { text?: unknown }).text
    if ((block as { type?: unknown }).type === 'text' && typeof text === 'string') parts.push(text)
  }
  return parts.join('\n')
}

/**
 * 从 pre-step 载荷取轮次、步号与本轮 prompt。
 * @author ddj 2026年12月14号
 * @param payload pre-step 载荷
 * @returns 步骤元信息
 */
function stepMetaOf(payload: unknown): StepMeta {
  const record = typeof payload === 'object' && payload !== null ? payload as StepPayload : {}
  const turn = typeof record.turn === 'number' && record.turn > 0 ? record.turn : 0
  const step = typeof record.step === 'number' && record.step > 0 ? record.step : 1
  const messages = Array.isArray(record.messages) ? record.messages : []
  const prompt = messages.map(textOfMessage).filter((text) => text !== '').join('\n')
  return { turn, step, prompt }
}

/**
 * 取模型声明的 wire 档位与上下文窗口（带进程级缓存）。
 * @author ddj 2026年12月14号
 * @param ctx host 上下文
 * @param provider 提供方
 * @param model 模型
 * @returns 能力快照
 */
async function capabilityOf(ctx: Ctx, provider: string, model: string): Promise<Capability> {
  const key = mapKeyOf(provider, model)
  const hit = effortCache.get(key)
  if (hit !== undefined && Date.now() - hit.at < EFFORT_TTL_MS) return hit.value

  const llm = llmOf(ctx)
  let value: Capability = { ids: [], window: 0 }
  if (llm !== null) {
    try {
      const info = await llm.resolveModelInfo(provider, model)
      const efforts = info?.reasoning?.efforts ?? []
      const ids = efforts
        .map((effort: { id: string }) => effort.id)
        .filter((id: string) => typeof id === 'string' && id !== '')
      const window = Number(info?.context?.contextWindow ?? 0)
      value = { ids, window: Number.isFinite(window) && window > 0 ? window : 0 }
    } catch {
      value = { ids: [], window: 0 }
    }
  }
  effortCache.set(key, { at: Date.now(), value })
  return value
}

/**
 * 写入档位：先写本步的选择对象，写不动再让 `model.select()` 管下一步。
 * @author ddj 2026年12月14号
 * @param agent 目标 agent
 * @param payload pre-step 载荷
 * @param selection 当前选择
 * @param wire wire 档位
 * @returns 写入位置
 */
function writeWire(agent: AgentLike, payload: unknown, selection: { provider: string; model: string }, wire: string): string {
  const target = typeof payload === 'object' && payload !== null
    ? (payload as StepPayload).modelSelection
    : undefined
  if (typeof target === 'object' && target !== null) {
    try {
      target.reasoningEffort = wire
      if (target.reasoningEffort === wire) return 'step'
    } catch {
      // 冻结的选择对象：退回 select，下一步生效
    }
  }
  const controller = agent.model
  const select = controller?.select
  if (typeof select !== 'function') return 'none'
  try {
    select.call(controller, { provider: selection.provider, model: selection.model, reasoningEffort: wire })
    return 'next'
  } catch (error) {
    log.warn('[thinking] model.select 失败：' + String(error))
    return 'none'
  }
}

// #endregion

// #region 判决

/**
 * 在预算内等待一个结果；超时返回 undefined（任务继续跑，结果稍后可用）。
 * @author ddj 2026年12月14号
 * @param task 任务
 * @param ms 预算
 * @returns 结果或 undefined
 */
function withinBudget<T>(task: Promise<T | null>, ms: number): Promise<T | null | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms)
    void task.then(
      (value) => { clearTimeout(timer); resolve(value) },
      () => { clearTimeout(timer); resolve(null) },
    )
  })
}

/**
 * 首轮 AI 评估（同一轮只评一次；超预算先返回 null）。
 * @author ddj 2026年12月14号
 * @param ctx host 上下文
 * @param deps 装配依赖
 * @param agent 当前 agent
 * @param state 折叠状态
 * @param cfg 归一后的配置
 * @param meta 步骤元信息
 * @returns 评估档位或 null
 */
async function judgeTierOf(
  ctx: Ctx,
  deps: ThinkApplyDeps,
  agent: AgentLike,
  state: ThinkState,
  cfg: ThinkResolved,
  meta: StepMeta,
): Promise<ThinkTier | null> {
  if (!cfg.judge || deps.ai === undefined || meta.step !== 1) return null
  if (state.judgeTurn === meta.turn) return state.judgeTier
  if (state.prompt === '') return null

  const sessionId = typeof agent.session?.id === 'string' ? agent.session.id : undefined
  const task = judgeTaskTier(ctx, deps.ai(), {
    prompt: state.prompt,
    timeoutMs: cfg.judgeWaitMs,
    ...(sessionId !== undefined ? { sessionId } : {}),
  }).then((result) => {
    const tier = result?.tier ?? null
    setJudge(state, meta.turn, tier)
    if (tier !== null) log.debug('[thinking] judge level=' + String(result?.level) + ' ' + (result?.why ?? ''))
    return tier
  })

  const waited = await withinBudget(task, cfg.judgeWaitMs)
  return waited ?? null
}

/**
 * 合成这一步的判决：分数 → 档位，再叠加评估、地板与轮内单调性。
 * @author ddj 2026年12月14号
 * @param ctx host 上下文
 * @param deps 装配依赖
 * @param agent 当前 agent
 * @param state 折叠状态
 * @param cfg 归一后的配置
 * @param meta 步骤元信息
 * @param capability 模型能力
 * @returns 判决
 */
async function verdictOf(
  ctx: Ctx,
  deps: ThinkApplyDeps,
  agent: AgentLike,
  state: ThinkState,
  cfg: ThinkResolved,
  meta: StepMeta,
  capability: Capability,
): Promise<Verdict> {
  const failed = takeFailed(state)
  const features = featuresOf({
    prompt: state.prompt,
    samples: state.samples,
    contextRatio: contextRatioOf(state, capability.window),
    turn: meta.turn,
  })
  const { total, parts } = scoreFeatures(features, cfg.score.weights)
  const score = Math.max(total, inheritScore(state.prevScore, cfg.score.inherit))

  let tier = tierOfScore(score, cfg.score.bands)
  let src = 'score'
  const judged = await judgeTierOf(ctx, deps, agent, state, cfg, meta)
  const raised = judged === null ? tier : maxTier(tier, judged)
  if (raised !== tier) {
    tier = raised
    src = 'judge'
  }
  const floor = floorOf(state)
  if (maxTier(tier, floor) !== tier) {
    tier = floor
    src = 'floor'
  }
  if (failed && tier !== 'high') {
    tier = 'high'
    src = 'failure'
  }
  if (maxTier(tier, state.riseTier) !== tier) tier = state.riseTier
  state.riseTier = tier
  return { tier, score, parts, src }
}

/**
 * 一次 pre-step 的判决：算出档位并在变化时写入。
 * @author ddj 2026年12月14号
 * @param ctx host 上下文
 * @param deps 装配依赖
 * @param agent 当前 agent
 * @param state 该 agent 的折叠状态
 * @param payload pre-step 载荷
 * @returns 调度完成
 */
async function onPreStep(
  ctx: Ctx,
  deps: ThinkApplyDeps,
  agent: AgentLike,
  state: ThinkState,
  payload: unknown,
): Promise<void> {
  const resolved = resolveThink(deps.config())
  if (!resolved.enabled) return undefined

  const selection = selectionOf(payload)
  if (selection === null) return undefined
  const entry = resolved.map[mapKeyOf(selection.provider, selection.model)]
  if (entry === undefined) return undefined

  const meta = stepMetaOf(payload)
  beginStep(state, meta.turn, meta.prompt)
  if (state.manualWire !== '' && selection.effort === state.manualWire) return undefined

  const capability = await capabilityOf(ctx, selection.provider, selection.model)
  if (capability.ids.length === 0) return undefined

  const verdict = await verdictOf(ctx, deps, agent, state, resolved, meta, capability)
  const wire = wireOf(entry, verdict.tier, capability.ids)
  if (wire === '') return undefined

  const applied = wire === selection.effort ? 'unchanged' : writeWire(agent, payload, selection, wire)
  rememberScore(state, verdict.score)
  lastTrace = {
    provider: selection.provider,
    model: selection.model,
    tier: verdict.tier,
    floor: floorOf(state),
    wire,
    score: verdict.score,
    parts: verdict.parts,
    src: verdict.src,
    applied,
    at: Date.now(),
  }
  log.debug('[thinking] ' + selection.provider + '/' + selection.model + ' score=' + verdict.score
    + ' tier=' + verdict.tier + ' src=' + verdict.src + ' wire=' + wire + ' applied=' + applied)
  if (applied === 'step' || applied === 'next') {
    markWrite(state, wire)
    log.info('[thinking] ' + selection.provider + '/' + selection.model + ' → ' + wire + '（' + applied + '）')
  }
  return undefined
}

/**
 * 给一个 agent 挂事件折叠与 pre-step 监听。
 * @author ddj 2026年12月14号
 * @param ctx host 上下文
 * @param deps 装配依赖
 * @param agent 目标 agent
 * @returns 卸载函数（重复挂载由调用方去重）
 */
function bindAgent(ctx: Ctx, deps: ThinkApplyDeps, agent: AgentLike): () => void {
  const state = createThinkState()
  const offs: Array<() => void> = []
  /** @private @author ddj 2026年12月14号 @param payload pre-step 载荷 @param next 宿主后续处理 @returns 宿主的步骤判定。 */
  async function continueStep(payload: unknown, next: () => Promise<unknown>): Promise<unknown> {
    await onPreStep(ctx, deps, agent, state, payload)
    return next()
  }

  const agentCtx = agent.ctx
  if (typeof agentCtx?.on === 'function') {
    const offEvent = agentCtx.on('session/event', (session: unknown, event: unknown) => {
      if (session === agent.session) foldThinkEvent(state, event)
    })
    if (typeof offEvent === 'function') offs.push(offEvent as () => void)
    const offPre = agentCtx.on('agent/pre-step', continueStep)
    if (typeof offPre === 'function') offs.push(offPre as () => void)
  }
  return () => {
    for (const off of offs) {
      try {
        off()
      } catch {
        // 卸载期的单点失败不影响其余监听与整轮关停
      }
    }
  }
}

/**
 * 安装自动思考强度调度（幂等）。
 * @author ddj 2026年12月14号
 * @param ctx host 上下文
 * @param deps 装配依赖
 * @returns 卸载函数
 */
export function installThinkScheduler(ctx: Ctx, deps: ThinkApplyDeps): () => void {
  const bindings = new Map<object, () => void>()
  let stopped = false

  const attach = (agent: unknown): void => {
    if (stopped || typeof agent !== 'object' || agent === null) return
    const target = agent as AgentLike
    if (bindings.has(target)) return
    bindings.set(target, bindAgent(ctx, deps, target))
  }

  /** 卸载单个 agent 的监听。 */
  const detach = (agent: unknown): void => {
    if (typeof agent !== 'object' || agent === null) return
    const off = bindings.get(agent)
    if (off === undefined) return
    bindings.delete(agent)
    off()
  }

  const scope = ctx.inject?.(['agents'], (agentsCtx: Ctx) => {
    agentsCtx.on('agent/created', (payload: { agent?: unknown }) => attach(payload?.agent))
    agentsCtx.on('agent/disposed', (payload: { agent?: unknown }) => detach(payload?.agent))
    const agents = agentsCtx.agents as { list?: () => unknown[] } | undefined
    if (typeof agents?.list === 'function') {
      for (const agent of agents.list()) attach(agent)
    }
  }) as (() => void) | undefined

  return () => {
    stopped = true
    if (typeof scope === 'function') {
      try {
        scope()
      } catch {
        // 关停期失败不阻塞其余清理
      }
    }
    for (const off of bindings.values()) off()
    bindings.clear()
  }
}

// #endregion
