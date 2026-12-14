/**
 * dsh-vscode-mode host — 自动思考强度的设置读取。
 *
 * 设置值来自 `setupOpenSettings` 的内存态（settings 变更时同步），这里只做
 * 「视图 → 可用形态」的归一：开关、映射表、评分配置与 AI 评估参数。
 * 解析失败一律回落默认，插件不因手改坏的配置而报错。
 * @author ddj 2026年12月14号
 */
import type { PluginThinkSettings } from '../fileOpenSettings.js'
import { parseTierMap, type ModelTierMap } from '../shared/thinkingLevel.js'
import { parseScoreConfig, type ScoreConfig } from '../shared/thinkScore.js'

/** AI 评估等待预算的下限、上限与缺省值（毫秒）。 */
export const JUDGE_WAIT_MIN = 200
export const JUDGE_WAIT_MAX = 10000
const JUDGE_WAIT_DEFAULT = 1500

/** 归一后的自动思考强度配置。 */
export interface ThinkResolved {
  /** 功能总开关。 */
  enabled: boolean
  /** 每模型三档映射（键 provider/model）。 */
  map: ModelTierMap
  /** 评分权重、分档阈值与跨轮继承比例。 */
  score: ScoreConfig
  /** 是否用任务模型做首轮评估。 */
  judge: boolean
  /** 评估最多等多久（毫秒）。 */
  judgeWaitMs: number
}

/**
 * 夹取评估等待预算。
 * @author ddj 2026年12月14号
 * @param value 设置值
 * @returns 毫秒
 */
function waitOf(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number) || number <= 0) return JUDGE_WAIT_DEFAULT
  return Math.min(JUDGE_WAIT_MAX, Math.max(JUDGE_WAIT_MIN, Math.round(number)))
}

/**
 * 把设置视图归一成可用配置。
 * @author ddj 2026年12月14号
 * @param view 设置视图
 * @returns 开关、映射表、评分配置与评估参数
 */
export function resolveThink(view: PluginThinkSettings): ThinkResolved {
  return {
    enabled: view.enabled === true,
    map: parseTierMap(view.mapText),
    score: parseScoreConfig(view.scoreText),
    judge: view.judge === true,
    judgeWaitMs: waitOf(view.judgeWaitMs),
  }
}
