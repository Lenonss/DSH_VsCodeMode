/**
 * dsh-vscode-mode — 自动思考的评分与分档（纯函数）。
 *
 * 把 `thinkFeatures` 的特征折算成 0–100 分，再按阈值落到低/中/高，替代原先
 * 「每轮第一步固定中档」的粗规则。权重、阈值与跨轮继承比例都可配；解析失败一律
 * 回落默认，坏配置不会让调度停摆。
 * @author ddj 2026年12月14号
 */
import type { ThinkTier } from './thinkingLevel.js'
import type { ThinkFeatures } from './thinkFeatures.js'

// #region 形态与默认值

/** 各维权重（分值上限）。 */
export interface ThinkWeights {
  prompt: number
  tools: number
  write: number
  files: number
  skills: number
  mcp: number
  context: number
  history: number
}

/** 权重键。 */
export type ScoreKey = keyof ThinkWeights

/** 分档阈值：低于 low 判低档，达到 high 判高档。 */
export interface ThinkBands {
  low: number
  high: number
}

/** 一套完整的评分配置。 */
export interface ScoreConfig {
  weights: ThinkWeights
  bands: ThinkBands
  /** 跨轮继承比例（上一轮最终分 × 比例）。 */
  inherit: number
}

/** 一次打分的总分与分项。 */
export interface ScoreParts {
  total: number
  parts: Record<ScoreKey, number>
}

/** 默认权重：语义 15 + 工具 20 + 写 15 + 文件 15 + 技能 10 + MCP 10 + 上下文 10 + 历史 5。 */
export const DEFAULT_WEIGHTS: ThinkWeights = {
  prompt: 15, tools: 20, write: 15, files: 15, skills: 10, mcp: 10, context: 10, history: 5,
}

/** 默认阈值：纯问答落在低档，跨文件改造进入高档。 */
export const DEFAULT_BANDS: ThinkBands = { low: 20, high: 60 }

/** 默认跨轮继承比例。 */
export const DEFAULT_INHERIT = 0.3

/** 默认配置。 */
export const DEFAULT_SCORE: ScoreConfig = {
  weights: DEFAULT_WEIGHTS, bands: DEFAULT_BANDS, inherit: DEFAULT_INHERIT,
}

/** 意图的严重度（取最高一项参与语义分）。 */
const INTENT_LEVEL: Readonly<Record<string, number>> = {
  refactor: 1, design: 1, debug: 0.8, build: 0.8, review: 0.8, fix: 0.6, explain: 0.2, lookup: 0.2,
}

// #endregion

// #region 配置解析

/**
 * 读取一个 0–1 比例（缺省回落）。
 * @author ddj 2026年12月14号
 * @param value 原值
 * @param fallback 回落值
 * @returns 0–1
 */
function unitOf(value: unknown, fallback: number): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(1, Math.max(0, number))
}

/**
 * 读取一个非负权重（上限 50，避免手改出天量分）。
 * @author ddj 2026年12月14号
 * @param value 原值
 * @param fallback 回落值
 * @returns 权重
 */
function weightOf(value: unknown, fallback: number): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number) || number < 0) return fallback
  return Math.min(50, number)
}

/**
 * 读取一个分档阈值（0–100，越界回落到边界内）。
 * @author ddj 2026年12月14号
 * @param value 原值
 * @param fallback 回落值
 * @returns 阈值
 */
function bandOf(value: unknown, fallback: number): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(100, Math.max(0, number))
}

/**
 * 解析设置里的评分 JSON；任何字段缺失或非法都回落默认。
 * @author ddj 2026年12月14号
 * @param text 设置文本
 * @returns 评分配置
 */
export function parseScoreConfig(text: unknown): ScoreConfig {
  const raw = typeof text === 'string' ? text.trim() : ''
  if (raw === '') return DEFAULT_SCORE

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return DEFAULT_SCORE
  }
  if (typeof parsed !== 'object' || parsed === null) return DEFAULT_SCORE

  const record = parsed as { weights?: unknown; bands?: unknown; inherit?: unknown }
  const weights = typeof record.weights === 'object' && record.weights !== null
    ? record.weights as Record<string, unknown>
    : {}
  const bands = typeof record.bands === 'object' && record.bands !== null
    ? record.bands as Record<string, unknown>
    : {}
  const lowBand = bandOf(bands.low, DEFAULT_BANDS.low)
  const highBand = bandOf(bands.high, DEFAULT_BANDS.high)

  return {
    weights: {
      prompt: weightOf(weights.prompt, DEFAULT_WEIGHTS.prompt),
      tools: weightOf(weights.tools, DEFAULT_WEIGHTS.tools),
      write: weightOf(weights.write, DEFAULT_WEIGHTS.write),
      files: weightOf(weights.files, DEFAULT_WEIGHTS.files),
      skills: weightOf(weights.skills, DEFAULT_WEIGHTS.skills),
      mcp: weightOf(weights.mcp, DEFAULT_WEIGHTS.mcp),
      context: weightOf(weights.context, DEFAULT_WEIGHTS.context),
      history: weightOf(weights.history, DEFAULT_WEIGHTS.history),
    },
    bands: {
      low: Math.min(lowBand, highBand),
      high: Math.max(lowBand, highBand),
    },
    inherit: unitOf(record.inherit, DEFAULT_INHERIT),
  }
}

// #endregion

// #region 各维打分

/**
 * 语义分：长度、意图严重度、并列要求。
 * @author ddj 2026年12月14号
 * @param features 特征
 * @param weight 权重
 * @returns 得分
 */
function partPrompt(features: ThinkFeatures, weight: number): number {
  const length = Math.min(1, features.promptChars / 1500) * 0.4
  const intent = features.intents.reduce((max, name) => Math.max(max, INTENT_LEVEL[name] ?? 0), 0) * 0.4
  const demands = Math.min(1, features.demands / 3) * 0.2
  return (length + intent + demands) * weight
}

/**
 * 工具分：调用量与「不是简单工具」的占比。
 * @author ddj 2026年12月14号
 * @param features 特征
 * @param weight 权重
 * @returns 得分
 */
function partTools(features: ThinkFeatures, weight: number): number {
  const volume = Math.min(1, features.toolCount / 12) * 0.5
  const weighty = (1 - Math.min(1, Math.max(0, features.simpleRatio))) * 0.5
  return (volume + weighty) * weight
}

/**
 * 写操作分：写文件与跑命令的次数。
 * @author ddj 2026年12月14号
 * @param features 特征
 * @param weight 权重
 * @returns 得分
 */
function partWrite(features: ThinkFeatures, weight: number): number {
  const writes = Math.min(1, features.writeCount / 3) * 0.6
  const commands = Math.min(1, features.cmdCount / 3) * 0.4
  return (writes + commands) * weight
}

/**
 * 文件分：扩展名种类、语言数、跨目录。
 * @author ddj 2026年12月14号
 * @param features 特征
 * @param weight 权重
 * @returns 得分
 */
function partFiles(features: ThinkFeatures, weight: number): number {
  const kinds = Math.min(1, features.fileKinds.length / 4) * 0.4
  const langs = Math.min(1, features.languages.length / 2) * 0.3
  const roots = Math.min(1, features.dirRoots.length / 2) * 0.3
  return (kinds + langs + roots) * weight
}

/**
 * MCP 分：服务器种类 + 写操作型调用。
 * @author ddj 2026年12月14号
 * @param features 特征
 * @param weight 权重
 * @returns 得分
 */
function partMcp(features: ThinkFeatures, weight: number): number {
  const servers = Math.min(1, features.mcpServers.length / 3) * 0.7
  const writes = Math.min(1, features.mcpWrites / 2) * 0.3
  return (servers + writes) * weight
}

/**
 * 历史分：轮次深度与同文件重复编辑。
 * @author ddj 2026年12月14号
 * @param features 特征
 * @param weight 权重
 * @returns 得分
 */
function partHistory(features: ThinkFeatures, weight: number): number {
  const turns = Math.min(1, features.turn / 6) * 0.5
  const repeated = Math.min(1, features.repeated / 2) * 0.5
  return (turns + repeated) * weight
}

// #endregion

// #region 对外判决

/**
 * 给特征打分（分项保留一位小数，便于排查）。
 * @author ddj 2026年12月14号
 * @param features 特征
 * @param weights 权重（缺省用默认）
 * @returns 总分与分项
 */
export function scoreFeatures(features: ThinkFeatures, weights: ThinkWeights = DEFAULT_WEIGHTS): ScoreParts {
  const round = (value: number): number => Math.round(value * 10) / 10
  const parts: Record<ScoreKey, number> = {
    prompt: round(partPrompt(features, weights.prompt)),
    tools: round(partTools(features, weights.tools)),
    write: round(partWrite(features, weights.write)),
    files: round(partFiles(features, weights.files)),
    skills: round(Math.min(1, features.skills.length / 2) * weights.skills),
    mcp: round(partMcp(features, weights.mcp)),
    context: round(Math.min(1, features.contextRatio / 0.7) * weights.context),
    history: round(partHistory(features, weights.history)),
  }
  const total = Math.round(Object.values(parts).reduce((sum, value) => sum + value, 0))
  return { total, parts }
}

/**
 * 分数 → 档位。
 * @author ddj 2026年12月14号
 * @param total 总分
 * @param bands 阈值（缺省用默认）
 * @returns 档位
 */
export function tierOfScore(total: number, bands: ThinkBands = DEFAULT_BANDS): ThinkTier {
  const score = Number.isFinite(total) ? total : 0
  if (score >= bands.high) return 'high'
  return score >= bands.low ? 'mid' : 'low'
}

/**
 * AI 评估的 1–5 分 → 档位（非法值返回 null）。
 * @author ddj 2026年12月14号
 * @param level 评估分
 * @returns 档位或 null
 */
export function judgeTierOf(level: unknown): ThinkTier | null {
  const value = typeof level === 'number' ? level : Number(level)
  if (!Number.isFinite(value)) return null
  const score = Math.round(Math.min(5, Math.max(1, value)))
  if (score <= 2) return 'low'
  return score === 3 ? 'mid' : 'high'
}

/**
 * 跨轮继承：上一轮最终分按比例衰减，作为本轮起点。
 * @author ddj 2026年12月14号
 * @param prev 上一轮最终分
 * @param ratio 继承比例
 * @returns 起点分
 */
export function inheritScore(prev: number, ratio: number): number {
  const base = Number.isFinite(prev) && prev > 0 ? prev : 0
  return Math.round(base * unitOf(ratio, DEFAULT_INHERIT))
}

// #endregion
