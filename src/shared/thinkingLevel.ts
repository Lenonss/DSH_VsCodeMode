/**
 * dsh-vscode-mode — 自动思考强度三档（低/中/高）的纯逻辑。
 *
 * 为什么不直接用模型的 wire 档位：各模型档位集合差异很大（off/low/high/max、
 * minimal..max、只有 on/off 的开关型），逐模型记「低中高分别对应哪个 wire 值」
 * 才能让调度器只用三档说话。本模块只做纯输入输出，宿主与客户端共用，
 * 非法输入一律归一成「不介入」而不是抛错（配置来自磁盘，可能被手改坏）。
 *
 * 约定：映射表存成 JSON 字符串（`{"provider/model":{"low":"low",...}}`）；
 * `low` 显式映射到 `off` 是允许的（用户意图），但一键自动配置从不生成 `off`。
 * @author ddj 2026年12月14号
 */

// #region 类型与常量

/** 三档强度。 */
export type ThinkTier = 'low' | 'mid' | 'high'

/** 一个模型的档位映射（值是该模型的 wire 档位 id）。 */
export interface TierMap {
  low: string
  mid: string
  high: string
}

/** 全量映射表：键为 `provider/model`。 */
export type ModelTierMap = Record<string, TierMap>

/** 模型声明的档位条目（只用到 id）。 */
export interface TierEffort {
  id: string
}

/** 一键自动配置的输入：一个模型的 provider/model 与其可用档位。 */
export interface AutoTierInput {
  provider: string
  model: string
  efforts: readonly TierEffort[]
}

/** 一次工具调用的采样。 */
export interface ToolSample {
  name: string
  /** 参数字符数（非字符串参数记 0）。 */
  argsSize: number
  /** 该次调用是否失败。 */
  failed?: boolean
  /** 参数原文（截断后保留，供特征抽路径/技能名）。 */
  args?: string
}

/** 三档顺序（升序索引）。 */
export const THINK_TIERS: readonly ThinkTier[] = ['low', 'mid', 'high'] as const

/** wire 档位的强弱序（off/on 不是强度档，故意不在此表）。 */
const WIRE_RANK: Readonly<Record<string, number>> = {
  minimal: 1, low: 2, medium: 3, high: 4, xhigh: 5, max: 6,
}

/** 三档强弱序。 */
const TIER_ORDER: Readonly<Record<ThinkTier, number>> = { low: 0, mid: 1, high: 2 }

// #endregion

// #region 映射表的读写

/**
 * 取字符串候选值（非字符串或空白返回空串）。
 * @author ddj 2026年12月14号
 * @param value 任意值
 * @returns 去空白后的字符串，或空串
 */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * 把一项目映射条目归一化，缺项或空值判为无效。
 * @author ddj 2026年12月14号
 * @param value 任意值
 * @returns 合法条目或 null
 */
function entryOf(value: unknown): TierMap | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const low = textOf(record.low)
  const mid = textOf(record.mid)
  const high = textOf(record.high)
  if (low === '' || mid === '' || high === '') return null
  return { low, mid, high }
}

/**
 * 解析映射表；无法解析或条目不全的项直接丢弃。
 * @author ddj 2026年12月14号
 * @param text 设置字段里的 JSON 字符串
 * @returns 归一化后的映射表（解析失败为空表）
 */
export function parseTierMap(text: unknown): ModelTierMap {
  const raw = textOf(text)
  if (raw === '') return {}

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  if (typeof parsed !== 'object' || parsed === null) return {}

  const out: ModelTierMap = {}
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const entry = entryOf(value)
    if (entry !== null && key.includes('/')) out[key] = entry
  }
  return out
}

/**
 * 序列化映射表（键排序，保证同样内容得到同样字符串）。
 * @author ddj 2026年12月14号
 * @param map 映射表
 * @returns JSON 字符串
 */
export function serializeMap(map: ModelTierMap): string {
  const keys = Object.keys(map).sort()
  if (keys.length === 0) return ''
  const out: Record<string, TierMap> = {}
  for (const key of keys) {
    const entry = map[key]
    if (entry !== undefined) out[key] = { low: entry.low, mid: entry.mid, high: entry.high }
  }
  return JSON.stringify(out)
}

/**
 * 拼接映射表键。
 * @author ddj 2026年12月14号
 * @param provider 提供方 id
 * @param model 模型 id
 * @returns `provider/model`
 */
export function mapKeyOf(provider: string, model: string): string {
  return provider + '/' + model
}

// #endregion

// #region 一键自动配置

/**
 * 按一个模型声明的档位切出低/中/高；开关型档位（off/on）不参与。
 * @author ddj 2026年12月14号
 * @param efforts 模型声明的档位
 * @returns 三档映射；无可思考档位返回 null
 */
function levelsOf(efforts: readonly TierEffort[]): TierMap | null {
  const ids: string[] = []
  for (const effort of efforts) {
    const id = textOf(effort?.id)
    if (id === '' || id === 'off' || id === 'on') continue
    if (!ids.includes(id)) ids.push(id)
  }
  if (ids.length === 0) return null
  if (ids.length === 1) return { low: ids[0], mid: ids[0], high: ids[0] }
  // 中档取偏下的一位：两档模型（low/high）映射成 low/low/high，宁少花不多花
  return { low: ids[0], mid: ids[Math.floor((ids.length - 1) / 2)], high: ids[ids.length - 1] }
}

/**
 * 一键自动配置：为每个有思考档位的模型生成三档映射。
 * @author ddj 2026年12月14号
 * @param models 模型与其声明的档位
 * @returns 映射表（无档位模型不出现在结果里）
 */
export function autoTierMap(models: readonly AutoTierInput[]): ModelTierMap {
  const out: ModelTierMap = {}
  for (const item of models) {
    const entry = levelsOf(item.efforts)
    if (entry === null) continue
    out[mapKeyOf(item.provider, item.model)] = entry
  }
  return out
}

// #endregion

// #region 档位求解

/**
 * 把三档落到模型真正接受的 wire 值：精确命中直接用，否则向下取不超过它的最强档。
 * @author ddj 2026年12月14号
 * @param entry 该模型的映射条目（未配置传 undefined）
 * @param tier 目标档位
 * @param efforts 模型声明的 wire 档位
 * @returns 要发送的 wire 值；空串表示不发送 reasoningEffort
 */
export function wireOf(entry: TierMap | undefined, tier: ThinkTier, efforts: readonly string[]): string {
  if (entry === undefined) return ''
  const target = textOf(entry[tier])
  if (target === '') return ''
  if (efforts.includes(target)) return target

  const rank = WIRE_RANK[target]
  if (rank === undefined) return ''
  let best = ''
  let bestRank = -1
  for (const id of efforts) {
    const idRank = WIRE_RANK[id]
    if (idRank === undefined || idRank > rank || idRank <= bestRank) continue
    best = id
    bestRank = idRank
  }
  return best
}

/**
 * 取更强的档位。
 * @author ddj 2026年12月14号
 * @param left 档位一
 * @param right 档位二
 * @returns 两者中更强的一个
 */
export function maxTier(left: ThinkTier, right: ThinkTier): ThinkTier {
  return TIER_ORDER[left] >= TIER_ORDER[right] ? left : right
}

// #endregion
