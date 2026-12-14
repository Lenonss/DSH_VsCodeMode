/**
 * dsh-vscode-mode host — 首轮任务强度的 AI 评估。
 *
 * 用任务模型（设置里的 aiTaskProvider/aiTaskModel/aiTaskEffort，通常是高档思考）
 * 读一遍用户这轮说的话，给 1–5 的任务强度分；失败、超时、模型不支持都不算错，
 * 只是回落到启发式评分。输入只发 prompt 摘要，不发文件内容，也不发历史消息。
 * @author ddj 2026年12月14号
 */
import type { Ctx } from '../store.js'
import type { AiConfigView } from '../shared/ai.js'
import { judgeTierOf } from '../shared/thinkScore.js'
import type { ThinkTier } from '../shared/thinkingLevel.js'
import { runJsonTask } from '../ai/llmTask.js'
import { log } from '../log.js'

// #region 形态与常量

/** 一次评估请求。 */
export interface JudgeInput {
  /** 用户本轮 prompt。 */
  prompt: string
  /** 超时（毫秒）。 */
  timeoutMs: number
  /** 会话身份（部分 provider 的路由头需要）。 */
  sessionId?: string
}

/** 一次评估结果。 */
export interface JudgeResult {
  /** 折算后的档位。 */
  tier: ThinkTier
  /** 模型给的 1–5 分。 */
  level: number
  /** 一句话理由（可能为空）。 */
  why: string
}

/** 发给模型的 prompt 上限。 */
const BRIEF_CHARS = 2000

/** 评估的输出 token 上限（只要一个数字与一句理由）。 */
const JUDGE_MAX_TOKENS = 64

/** 评估指令：只判任务形态，不执行任务。 */
const JUDGE_SYSTEM = [
  '你是任务复杂度评估器，只判断「这次请求需要多深的推理」，不执行请求、不回答请求。',
  '只输出一个 JSON 对象：{"level": 1-5, "why": "一句话理由"}。不要 Markdown、不要代码块。',
  '分档口径：',
  '1 = 一句话问答、算术、确认、闲聊；',
  '2 = 单文件小改、查一个符号、跑一条命令；',
  '3 = 多文件实现或排查、需要读几处代码才能动手；',
  '4 = 跨模块重构、架构设计、协议/数据模型改动；',
  '5 = 大规模迁移、长期多阶段任务、涉及多个仓库或系统。',
  '拿不准时向上取一档，不要因为描述短就判低。',
].join('\n')

// #endregion

// #region 输入整理

/**
 * 取 prompt 摘要（去首尾空白，超长截断）。
 * @author ddj 2026年12月14号
 * @param prompt 用户 prompt
 * @returns 摘要文本
 */
export function briefOf(prompt: string): string {
  const text = typeof prompt === 'string' ? prompt.trim() : ''
  return text.length > BRIEF_CHARS ? text.slice(0, BRIEF_CHARS) : text
}

/**
 * 解析模型输出里的 level 与 why（结构不对返回 null）。
 * @author ddj 2026年12月14号
 * @param raw runJsonTask 的解析结果
 * @returns 评估结果或 null
 */
function resultOf(raw: unknown): JudgeResult | null {
  if (typeof raw !== 'object' || raw === null) return null
  const record = raw as { level?: unknown; why?: unknown }
  const tier = judgeTierOf(record.level)
  if (tier === null) return null
  const level = Math.round(Math.min(5, Math.max(1, Number(record.level))))
  return { tier, level, why: typeof record.why === 'string' ? record.why.slice(0, 200) : '' }
}

// #endregion

// #region 对外入口

/**
 * 评估本轮任务强度（失败返回 null，调用方回落评分）。
 * @author ddj 2026年12月14号
 * @param ctx DSH 上下文
 * @param ai AI 配置（任务模型优先）
 * @param input 评估请求
 * @returns 评估结果或 null
 */
export async function judgeTaskTier(ctx: Ctx, ai: AiConfigView, input: JudgeInput): Promise<JudgeResult | null> {
  const prompt = briefOf(input.prompt)
  if (prompt === '') return null

  const outcome = await runJsonTask(ctx, ai, {
    system: JUDGE_SYSTEM,
    prompt,
    timeoutMs: input.timeoutMs,
    maxTokens: JUDGE_MAX_TOKENS,
    temperature: 0,
    ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
  })
  if (!outcome.ok) {
    log.debug('[thinking] judge 跳过：' + outcome.code + ' ' + outcome.error)
    return null
  }

  const result = resultOf(outcome.raw)
  if (result === null) log.debug('[thinking] judge 输出没有 level：' + outcome.text.slice(0, 120))
  return result
}

// #endregion
