/**
 * dsh-vscode-mode host — 作者页打包失败后的辅助模型修复。
 *
 * 流程：读取原页与打包报错 → 用 DSH 辅助模型任务 `html-plan-repair` 改写页面 →
 * 候选页只在系统临时目录试打包 → 通过后备份原页为 `<原页>.bak` 再写回。
 * 最多尝试 2 次（手动重试 1 次）；任何失败都不改动工作区里的原页。
 * @author ddj 2026年12月29号
 */
import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, relative, sep } from 'node:path'
import type { Ctx } from './store.js'
import type { StreamChunk } from './ai/llmTypes.js'
import { loadHostModule } from './hostImport.js'
import { log } from './log.js'
import { clearPlanPagePackCache, packHtmlText, resolvePackTarget } from './planPagePack.js'

//region 常量

/** 辅助模型任务 ID（偏好行 id 为 auxiliary-model-html-plan-repair）。 */
export const PLAN_REPAIR_TASK_ID = 'html-plan-repair'

/** 自动修复最多尝试次数。 */
export const PLAN_REPAIR_MAX_ATTEMPTS = 2

/** 单次修复调用超时（毫秒）。 */
export const PLAN_REPAIR_TIMEOUT_MS = 120_000

/** 单次修复输出上限（token）。 */
export const PLAN_REPAIR_MAX_TOKENS = 32_000

/** 送去修复的页面源码上限（字符；过大的页面不自动修复）。 */
export const PLAN_REPAIR_MAX_CHARS = 300_000

const PLAN_REPAIR_SYSTEM = [
  '你是 HTML 计划页修复助手。用户会给你一个计划页作者页的 HTML 源码和打包报错。',
  '请修改这份 HTML，使它可以通过打包脚本的校验。',
  '要求：保留页面原有的计划结构（doc-plan、doc-claim、doc-gains 等）和核心内容，不得编造或删除计划里的主张与决策；',
  '可以顺带润色页面文案和排版；不要引入新的外部资源；只输出完整的 HTML 文档（从 <!DOCTYPE html> 开始），不要输出任何解释。',
].join('\n')

//endregion

//region 类型

/** 辅助模型槽位（AuxiliarySlot 的最小使用面）。 */
export interface RepairSlotLike {
  resolve(primary?: RepairRoute, signal?: AbortSignal): Promise<RepairSelection>
}

/** 模型路由。 */
export interface RepairRoute {
  provider: string
  model: string
}

/** 槽位解析结果。 */
export interface RepairSelection {
  route: RepairRoute
  configure?: (controls: Record<string, unknown>, info: { reasoning?: { efforts?: readonly { id: string }[] } }) => Record<string, unknown>
}

/** 已准备的模型调用。 */
interface RepairCall {
  config: Record<string, unknown>
  stream(options: Record<string, unknown>): AsyncIterable<StreamChunk>
}

/** 模型调用运行时（ctx.llm 的最小使用面）。 */
export interface RepairLlmLike {
  prepareCall(config: Record<string, unknown>, signal?: AbortSignal, configure?: RepairSelection['configure']): Promise<RepairCall>
}

/** 修复调用参数。 */
export interface RepairOptions {
  cwd: string
  pagePath: string
  error: string
  slot: RepairSlotLike
  llm: RepairLlmLike
  primary?: RepairRoute
  maxAttempts?: number
  signal?: AbortSignal
  sessionId?: string
}

/** 修复结果。 */
export type RepairOutcome =
  | { ok: true; html: string; backup: string }
  | { ok: false; error: string }

/** 一次模型调用的参数。 */
interface RepairRequest {
  slot: RepairSlotLike
  llm: RepairLlmLike
  primary?: RepairRoute
  sessionId?: string
  signal?: AbortSignal
  attempt: number
  candidate: string
  feedback: string
}

//endregion

//region 辅助函数

/**
 * 取异常的展示文案。
 * @author ddj 2026年12月29号
 * @param error 捕获值
 * @returns 可读文本
 */
function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error ?? '未知错误')
}

/**
 * 从模型输出中提取完整 HTML 文档（去掉代码围栏与前后解释）。
 * @author ddj 2026年12月29号
 * @param text 模型输出文本
 * @returns 提取后的 HTML（空串表示没有可用内容）
 */
export function extractModelHtml(text: string): string {
  let raw = String(text ?? '').trim()
  const fence = raw.match(/^```(?:html)?\s*\n([\s\S]*?)\n?```\s*$/i)
  if (fence) raw = fence[1].trim()
  const start = raw.search(/<!doctype\s+html|<html[\s>]/i)
  if (start > 0) raw = raw.slice(start)
  const end = raw.toLowerCase().lastIndexOf('</html>')
  if (end >= 0) raw = raw.slice(0, end + '</html>'.length)
  return raw.trim()
}

/**
 * 拼出发给模型的修复请求文本。
 * @author ddj 2026年12月29号
 * @param request 本次尝试的上下文
 * @returns 用户消息文本
 */
function buildRepairPrompt(request: RepairRequest): string {
  const lines = [
    '请修复下面这个 HTML 计划页作者页，使它可以通过打包脚本的校验。',
    '',
    '打包报错：',
    request.feedback,
    '',
  ]
  if (request.attempt > 1) {
    lines.push('这是第 ' + String(request.attempt) + ' 次尝试：上一次修改仍未通过校验，请在上一次修改的基础上继续修正。', '')
  }
  lines.push('当前页面源码：', '```html', request.candidate, '```')
  return lines.join('\n')
}

/**
 * 调用一次辅助模型，返回它的文本输出。
 * @author ddj 2026年12月29号
 * @param request 调用参数
 * @returns 模型文本
 */
async function requestRepair(request: RepairRequest): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('修复超时')), PLAN_REPAIR_TIMEOUT_MS)
  const signal = request.signal ? AbortSignal.any([request.signal, controller.signal]) : controller.signal
  try {
    const selection = await request.slot.resolve(request.primary, signal)
    const call = await request.llm.prepareCall({ ...selection.route, maxTokens: PLAN_REPAIR_MAX_TOKENS }, signal, selection.configure)
    const messages = [{
      role: 'user',
      content: [{ type: 'text', text: buildRepairPrompt(request) }],
      source: { kind: 'user' },
    }]
    let text = ''
    let failure = ''
    for await (const chunk of call.stream({ ...call.config, messages, system: PLAN_REPAIR_SYSTEM, sessionId: request.sessionId, signal })) {
      if (chunk.type === 'text-delta') {
        text += chunk.text
      } else if (chunk.type === 'finish') {
        const kind = chunk.reason?.kind
        if (kind === 'error' || kind === 'aborted') {
          const detail = (chunk.reason as { failure?: { code?: string; message?: string } }).failure
          failure = (detail?.code ?? kind) + ': ' + (detail?.message ?? '模型调用失败')
        }
        break
      }
    }
    if (failure) throw new Error(failure)
    return text
  } finally {
    clearTimeout(timer)
  }
}

//endregion

//region 对外接口

/**
 * 绑定辅助模型任务槽位（DSH 未提供 auxiliaryModel 服务时返回 null，不改用主模型）。
 * @author ddj 2026年12月29号
 * @param ctx Host 上下文
 * @returns 槽位或 null
 */
export async function bindRepairSlot(ctx: Ctx): Promise<RepairSlotLike | null> {
  try {
    const mod = await loadHostModule('@deepseek-ai/dsh-auxiliary-model') as {
      AuxiliaryModel?: { bindSlot?: (context: Ctx, task: Record<string, unknown>) => RepairSlotLike }
    }
    const bind = mod?.AuxiliaryModel?.bindSlot
    if (typeof bind !== 'function') return null
    return bind(ctx, {
      id: PLAN_REPAIR_TASK_ID,
      label: { en: 'Plan page repair', zh: '计划页修复' },
      defaultModel: 'auxiliary',
      defaultEffort: 'inherit',
      notice: 'fullAccess',
    })
  } catch (error) {
    log.debug('[plan-repair] 绑定辅助模型任务失败：' + messageOf(error))
    return null
  }
}

/**
 * 从当前会话读取主模型路由（仅当用户在任务偏好里选「跟随主模型」时才用到）。
 * @author ddj 2026年12月29号
 * @param ctx Host 上下文
 * @param sessionId 会话 ID
 * @returns 路由或 undefined
 */
function primaryRouteOf(ctx: Ctx, sessionId?: string): RepairRoute | undefined {
  if (!sessionId) return undefined
  try {
    const sessions = ctx.get('sessions') as { list?: () => Array<{ id?: string; requestHeader?: () => { config?: { provider?: string; model?: string } } | undefined }> } | undefined
    const session = sessions?.list?.().find((item) => item?.id === sessionId)
    const config = session?.requestHeader?.()?.config
    if (config?.provider && config?.model) return { provider: config.provider, model: config.model }
  } catch {
    /* 读不到主模型时按未提供处理，槽位会走辅助模型或报不可用 */
  }
  return undefined
}

/**
 * 创建绑定到当前 Host 的修复服务（惰性绑定槽位，首次修复时加载）。
 * @author ddj 2026年12月29号
 * @param ctx Host 上下文
 * @returns 修复服务
 */
export function createRepairer(ctx: Ctx): {
  repair: (args: { cwd: string; pagePath: string; error: string; sessionId?: string; manual?: boolean; signal?: AbortSignal }) => Promise<RepairOutcome>
} {
  let slotPromise: Promise<RepairSlotLike | null> | null = null
  return {
    async repair(args) {
      if (!slotPromise) slotPromise = bindRepairSlot(ctx)
      const slot = await slotPromise
      if (!slot) return { ok: false, error: '辅助模型服务不可用' }
      const llm = ctx.get('llm') as unknown as RepairLlmLike | undefined
      if (!llm || typeof llm.prepareCall !== 'function') return { ok: false, error: '模型调用服务不可用' }
      return repairPlanPage({
        cwd: args.cwd,
        pagePath: args.pagePath,
        error: args.error,
        slot,
        llm,
        primary: primaryRouteOf(ctx, args.sessionId),
        sessionId: args.sessionId,
        signal: args.signal,
        maxAttempts: args.manual === true ? 1 : PLAN_REPAIR_MAX_ATTEMPTS,
      })
    },
  }
}

/**
 * 修复作者页：最多尝试 maxAttempts 次，候选页在临时目录通过打包校验后才备份并写回原页。
 * @author ddj 2026年12月29号
 * @param options 修复参数
 * @returns 修复结果（成功带打包后的 HTML 与备份相对路径）
 */
export async function repairPlanPage(options: RepairOptions): Promise<RepairOutcome> {
  let target
  try {
    target = await resolvePackTarget(options.cwd, options.pagePath)
  } catch (error) {
    return { ok: false, error: messageOf(error) }
  }

  const original = await readFile(target.absolute, 'utf8').catch(() => null)
  if (original === null) return { ok: false, error: '计划页读取失败' }
  if (original.length > PLAN_REPAIR_MAX_CHARS) return { ok: false, error: '页面过大，未自动修复' }
  if (!String(options.error ?? '').trim()) return { ok: false, error: '缺少打包报错信息' }

  const maxAttempts = Math.max(1, Math.min(PLAN_REPAIR_MAX_ATTEMPTS, options.maxAttempts ?? PLAN_REPAIR_MAX_ATTEMPTS))
  const pageDir = dirname(target.absolute)
  let candidate = original
  let feedback = String(options.error).slice(-4000)
  let lastError = ''

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let raw = ''
    try {
      raw = await requestRepair({
        slot: options.slot, llm: options.llm, primary: options.primary,
        sessionId: options.sessionId, signal: options.signal, attempt, candidate, feedback,
      })
    } catch (error) {
      lastError = messageOf(error)
      break
    }

    const next = extractModelHtml(raw)
    if (!next) {
      lastError = '模型返回空内容'
      feedback = lastError
      continue
    }
    if (next.trim() === candidate.trim()) {
      lastError = '模型返回内容与原文一致，未改动'
      feedback = lastError
      continue
    }

    try {
      const packed = await packHtmlText(target.workspace, pageDir, next)
      const backupAbs = target.absolute + '.bak'
      await writeFile(backupAbs, original, 'utf8')
      await writeFile(target.absolute, next, 'utf8')
      clearPlanPagePackCache()
      return { ok: true, html: packed, backup: relative(target.workspace, backupAbs).split(sep).join('/') || basename(backupAbs) }
    } catch (error) {
      lastError = messageOf(error)
      feedback = lastError.slice(-4000)
      candidate = next
    }
  }

  return { ok: false, error: lastError || '自动修复失败' }
}

//endregion
