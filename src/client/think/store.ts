/**
 * dsh-vscode-mode client — 自动思考强度的共享状态。
 *
 * 设置页与快捷菜单胶囊读同一份：任一处切换开关，另一处立刻同步，
 * 不需要各自轮询。写操作一律先落盘再回填（RPC 返回归一后的设置），
 * 避免本地状态与磁盘不一致。
 * @author ddj 2026年12月14号
 */
import { rpc } from '../rpc.js'
import type { AiModelEntry } from '../../shared/ai.js'
import type { ThinkTraceView } from '../../shared/rpc.js'
import { parseTierMap, serializeMap, type ModelTierMap } from '../../shared/thinkingLevel.js'

/** 界面状态。 */
export interface ThinkState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** 功能总开关。 */
  enabled: boolean
  /** 每模型三档映射。 */
  map: ModelTierMap
  /** 映射表的 JSON 文本（保存时原样回传）。 */
  mapText: string
  /** 评分配置的 JSON 文本（留空 = 默认权重与阈值）。 */
  scoreText: string
  /** 是否用任务模型做首轮 AI 评估。 */
  judge: boolean
  /** AI 评估等待预算（毫秒）。 */
  judgeWaitMs: number
  /** 模型目录（含各自声明的档位）。 */
  models: AiModelEntry[]
  /** 最近一次调度判决。 */
  last: ThinkTraceView | null
  /** 失败文案。 */
  error?: string
  /** 操作提示。 */
  notice?: string
}

/** 初始状态。 */
const EMPTY: ThinkState = {
  status: 'idle', enabled: false, map: {}, mapText: '', scoreText: '', judge: false,
  judgeWaitMs: 1500, models: [], last: null,
}

let state: ThinkState = { ...EMPTY }
let version = 0
const listeners = new Set<() => void>()

/**
 * 发布状态补丁并通知订阅者。
 * @author ddj 2026年12月14号
 * @param patch 局部更新
 * @returns 无
 */
function publish(patch: Partial<ThinkState>): void {
  state = { ...state, ...patch }
  version += 1
  for (const listener of listeners) listener()
}

/**
 * 订阅状态变化。
 * @author ddj 2026年12月14号
 * @param listener 回调
 * @returns 退订函数
 */
export function subscribeThink(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * 取当前状态（useSyncExternalStore 的快照；每次 publish 换新对象）。
 * @author ddj 2026年12月14号
 * @returns 状态快照
 */
export function thinkSnapshot(): ThinkState {
  return state
}

/**
 * 读模型目录里的全部模型条目。
 * @author ddj 2026年12月14号
 * @returns 扁平化的模型列表
 */
async function loadModels(): Promise<AiModelEntry[]> {
  const result = await rpc('edrv.ai.models', {})
  if (!result.ok) return []
  const out: AiModelEntry[] = []
  for (const provider of result.providers ?? []) {
    for (const entry of provider.models ?? []) {
      out.push({ ...entry, provider: entry.provider || provider.id })
    }
  }
  return out
}

/**
 * 拉取设置与模型目录（失败保留旧状态并给错误文案）。
 * @author ddj 2026年12月14号
 * @param withModels 是否同时刷新模型目录
 * @returns 无
 */
export async function loadThink(withModels = true): Promise<void> {
  publish({ status: 'loading', error: undefined })
  try {
    const [config, models] = await Promise.all([
      rpc('edrv.think.configGet', {}),
      withModels ? loadModels() : Promise.resolve(state.models),
    ])
    if (!config.ok) {
      publish({ status: 'error', error: config.error })
      return
    }
    publish({
      status: 'ready',
      enabled: config.enabled,
      map: config.map,
      mapText: config.mapText,
      scoreText: config.scoreText,
      judge: config.judge,
      judgeWaitMs: config.judgeWaitMs,
      models,
    })
  } catch (error) {
    publish({ status: 'error', error: String(error) })
  }
}

/**
 * 切换功能总开关（失败回滚显示）。
 * @author ddj 2026年12月14号
 * @param enabled 目标状态
 * @returns 无
 */
export async function setThinkEnabled(enabled: boolean): Promise<void> {
  const previous = state.enabled
  publish({ enabled, notice: undefined, error: undefined })
  try {
    const result = await rpc('edrv.think.configUpdate', { enabled })
    if (!result.ok) {
      publish({ enabled: previous, error: result.error })
      return
    }
    publish({ enabled: result.enabled, map: result.map, mapText: result.mapText })
  } catch (error) {
    publish({ enabled: previous, error: String(error) })
  }
}

/**
 * 写入整份映射表。
 * @author ddj 2026年12月14号
 * @param map 目标映射表
 * @returns 无
 */
export async function saveThinkMap(map: ModelTierMap): Promise<void> {
  const text = serializeMap(map)
  const previous = state.map
  publish({ map: parseTierMap(text), mapText: text, notice: undefined, error: undefined })
  try {
    const result = await rpc('edrv.think.configUpdate', { mapText: text })
    if (!result.ok) {
      publish({ map: previous, error: result.error })
      return
    }
    publish({ map: result.map, mapText: result.mapText })
  } catch (error) {
    publish({ map: previous, error: String(error) })
  }
}

/**
 * 写入评分与评估相关设置（局部补丁，失败回滚显示）。
 * @author ddj 2026年12月14号
 * @param patch 目标字段
 * @returns 无
 */
export async function saveThinkExtra(patch: {
  scoreText?: string
  judge?: boolean
  judgeWaitMs?: number
}): Promise<void> {
  const previous = { scoreText: state.scoreText, judge: state.judge, judgeWaitMs: state.judgeWaitMs }
  publish({ ...patch, notice: undefined, error: undefined })
  try {
    const result = await rpc('edrv.think.configUpdate', patch)
    if (!result.ok) {
      publish({ ...previous, error: result.error })
      return
    }
    publish({ scoreText: result.scoreText, judge: result.judge, judgeWaitMs: result.judgeWaitMs })
  } catch (error) {
    publish({ ...previous, error: String(error) })
  }
}

/**
 * 一键自动配置（按模型声明的档位切三段）。
 * @author ddj 2026年12月14号
 * @param overwrite 是否覆盖已有条目
 * @returns 无
 */
export async function autoThinkMap(overwrite: boolean): Promise<void> {
  publish({ notice: undefined, error: undefined })
  try {
    const result = await rpc('edrv.think.autoMap', { overwrite })
    if (!result.ok) {
      publish({ error: result.error })
      return
    }
    publish({
      map: result.map,
      mapText: result.text,
      enabled: result.enabled,
      notice: '已写入 ' + result.added + ' 个模型，保留 ' + result.kept + ' 个，跳过 ' + result.skipped + ' 个无档位模型。',
    })
  } catch (error) {
    publish({ error: String(error) })
  }
}

/**
 * 刷新最近一次判决（轻量，仅状态轮询时用）。
 * @author ddj 2026年12月14号
 * @returns 无
 */
export async function refreshThinkStatus(): Promise<void> {
  try {
    const result = await rpc('edrv.think.status', {})
    if (!result.ok) return
    publish({ last: result.last, enabled: result.enabled })
  } catch {
    // 状态刷新失败不影响配置编辑
  }
}
