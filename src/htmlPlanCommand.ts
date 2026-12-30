/**
 * dsh-vscode-mode host — `/html-plan` 命令：进入/离开 HTML 计划模式。
 *
 * 与旧实现的区别：不再把一段长指令塞给官方 `/plan`，也不再要求模型写页面或跑 node；
 * 命令只负责「选模式 + 把任务作为普通用户消息送进会话」，规则由 `html-plan:policy`
 * 系统提示段落每请求提供（见 `htmlPlanMode.ts` / `htmlPlanGuidance.ts`）。
 *
 * 附件：命令声明 `input.attachments`，官方执行器把 composer 的图片/文件入库后再交给本处理器；
 * 处理器把字节复制到 `plans/<slug>/assets/`（作者页可引用），并把路径写进送给模型的任务消息。
 * @author ddj 2026年11月25号
 */
import { mkdir } from 'node:fs/promises'
import { writeFile } from './hostWrite.js'
import { dirname, join } from 'node:path'
import { cwdOfSession, type Ctx } from './store.js'
import { slugFromTask, stageAttachments } from './htmlPlanAttachments.js'
import { readChunks, rollbackFiles, toBytes } from './attachmentBytes.js'
import { sessionIdOf, setHtmlPlanActive, setHtmlPlanFiles, setHtmlPlanGoal } from './htmlPlanState.js'
import { HTML_PLAN_COMMAND, HTML_PLAN_GOAL_COMMAND } from './shared/htmlPlanMode.js'
import { log } from './log.js'

//region 命令元信息

/** 命令名（官方语法：小写字母开头，允许数字/_/-）。 */
export { HTML_PLAN_COMMAND }

/** 命令描述（出现在 / 菜单与命令目录）。 */
export const HTML_PLAN_DESCRIPTION = '进入或离开 HTML 计划模式：/html-plan [off|任务]（可附图片或文件）'

/** 目标模式命令描述。 */
export const HTML_PLAN_GOAL_DESCRIPTION = '进入或离开 HTML 计划 + 目标模式：/html-plan-goal [off|任务]（批准后自动创建 DSH 目标）'

//endregion

//region 结构面

/** 官方命令运行时最小结构面（宿主服务，鸭子类型）。 */
interface CommandsLike {
  register?: (definition: unknown) => unknown
  execute?: (agent: unknown, line: string, attachments: readonly unknown[], signal: AbortSignal) => Promise<{ result?: { kind?: string; text?: string } } | undefined>
}

/** 注入回调上下文最小结构面。 */
interface CommandCtxLike {
  commands?: CommandsLike
  effect?: (run: () => unknown, label?: string) => unknown
  get?: (name: string) => unknown
}

/** 官方命令调用（只声明本命令用到的字段）。 */
export interface HtmlPlanInvocation {
  /** 接收命令的 agent。 */
  agent?: { steer?: (message: unknown) => unknown; session?: { id?: string } }
  /** 命令名之后的原始输入。 */
  rawInput?: unknown
  /** 取消信号。 */
  signal?: AbortSignal
  /** 已入库的图片/文件块（未声明 attachments 时为空）。 */
  attachments?: readonly unknown[]
}

/** 附件准备结果（默认实现是落盘；测试可注入假的）。 */
export interface AttachmentPrep {
  /** 固定 slug；没附件时 null。 */
  slug: string | null
  /** 落盘成功的附件数量。 */
  count: number
  /** 已落盘附件的相对路径（注入给模型，不进用户可见消息）。 */
  files: string[]
  /** 已落盘附件的原始内容块（直接放进用户消息，图片因此当场可见）。 */
  blocks: readonly unknown[]
  /** 命令失败时回滚本次写入的附件。 */
  rollback: () => Promise<void>
}

/** 命令输入解析结果。 */
export interface HtmlPlanInput {
  /** off = 离开模式；enter = 进入模式（可带任务）。 */
  action: 'off' | 'enter'
  /** 剥离开关后的任务文本。 */
  task: string
}

/** 附件存储服务最小结构面。 */
interface AttachmentStoreLike {
  readImage?: (ref: unknown, signal?: AbortSignal) => Promise<{ data?: unknown }>
  readFileStream?: (ref: unknown, signal?: AbortSignal) => AsyncIterable<Uint8Array>
}

/** 安装选项（测试可替换消息构造与附件准备）。 */
export interface HtmlPlanCommandOptions {
  /** 把文本与附件块包成宿主用户消息（由模式装配层注入 createUserMessage）。 */
  buildUserMessage?: (text: string, blocks?: readonly unknown[]) => unknown
  /** 附件准备（默认落盘到 plans/<slug>/assets/）；测试可替换。 */
  prepareAttachments?: (invocation: HtmlPlanInvocation, task: string) => Promise<AttachmentPrep>
  /** 宿主上下文：取 attachments 服务与会话工作区。 */
  hostCtx?: unknown
  /** 命令名；缺省为 html-plan。 */
  name?: string
  /** 是否目标模式：进入时记 goal 标记。 */
  goal?: boolean
  /** 目标服务是否可用；返回 false 时进入失败（缺省视为可用）。 */
  goalAvailable?: () => boolean
}

//endregion

//region 输入解析

/**
 * 解析 `/html-plan` 的输入：`off` 表示离开模式；其余文本作为任务（原样保留内部换行）。
 * @author ddj 2026年11月25号
 * @param rawInput 官方命令的 rawInput
 * @returns 动作与任务文本
 */
export function parseHtmlPlanInput(rawInput: unknown): HtmlPlanInput {
  const text = String(rawInput ?? '').trim()
  if (/^off$/i.test(text)) return { action: 'off', task: '' }
  return { action: 'enter', task: text }
}

//endregion

//region 附件落盘

/**
 * 取异常的展示文案。
 * @author ddj 2026年11月25号
 * @param error 捕获值
 * @returns 可读文案
 */
function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error ?? '未知错误')
}


/**
 * 默认附件准备：把 composer 的图片/文件复制到 plans/<slug>/assets/。
 *
 * 任何失败（服务缺失、读字节失败、写盘失败）都降级成说明行，不阻断进入模式；
 * 只有命令最终失败时才会回滚本次写入。
 * @author ddj 2026年11月25号
 * @param hostCtx 宿主上下文
 * @param invocation 官方命令调用
 * @param task 任务文本（派生 slug）
 * @returns 附件准备结果
 */
export async function stagePlanFiles(
  hostCtx: unknown,
  invocation: HtmlPlanInvocation,
  task: string,
): Promise<AttachmentPrep> {
  const empty: AttachmentPrep = { slug: null, count: 0, files: [], blocks: [], rollback: async () => {} }
  const blocks = Array.isArray(invocation?.attachments) ? invocation.attachments.filter(Boolean) : []
  if (!blocks.length) return empty

  const ctx = hostCtx as { get?: (name: string) => unknown } | undefined
  const session = (invocation?.agent as { session?: unknown } | undefined)?.session
  const workspace = typeof ctx?.get === 'function' ? cwdOfSession(ctx, session) : null
  const store = typeof ctx?.get === 'function' ? ctx.get('attachments') as AttachmentStoreLike | undefined : undefined
  // 宿主 attachment store 是 class 实例，方法内部读 this.root；取出后必须绑定接收者再调用。
  const readImage = store?.readImage?.bind(store)
  const readFileStream = store?.readFileStream?.bind(store)
  if (!workspace || typeof readImage !== 'function' || typeof readFileStream !== 'function') {
    return {
      slug: null,
      count: 0,
      files: [],
      blocks: [],
      rollback: async () => {},
    }
  }

  const slug = slugFromTask(task)
  try {
    const stage = await stageAttachments({
      blocks,
      slug,
      signal: invocation.signal,
      readImage: async (ref, signal) => toBytes((await readImage(ref, signal)).data),
      readFile: async (ref, signal) => readChunks(readFileStream(ref, signal)),
      write: async (relativePath, bytes) => {
        const absolute = join(workspace, relativePath)
        await mkdir(dirname(absolute), { recursive: true })
        await writeFile(absolute, bytes)
      },
    })
    return {
      slug,
      count: stage.files.length,
      files: stage.files.map((file) => file.relativePath),
      blocks: stage.files.flatMap((file) => (file.source ? [file.source] : [])),
      rollback: () => rollbackFiles(workspace, stage),
    }
  } catch (error) {
    log.warn('/html-plan 附件准备失败：' + messageOf(error))
    return { slug: null, count: 0, files: [], blocks: [], rollback: async () => {} }
  }
}

/**
 * 回滚但不覆盖原始错误。
 * @author ddj 2026年11月25号
 * @param prep 附件准备结果（可能为空）
 * @returns 完成后的 Promise
 */
async function rollbackOf(prep: AttachmentPrep | null): Promise<void> {
  if (!prep) return
  try {
    await prep.rollback()
  } catch {
    /* 收尾失败不影响错误上报 */
  }
}

//endregion

//region 命令定义

/**
 * 构造 `/html-plan` 命令定义（导出便于单测直接调用 handler）。
 * @author ddj 2026年11月25号
 * @param commands 官方命令运行时
 * @param options 安装选项
 * @returns 官方 CommandDefinition 形状对象
 */
export function htmlPlanCommandDefinition(commands: CommandsLike, options: HtmlPlanCommandOptions = {}): unknown {
  const prepareAttachments = typeof options.prepareAttachments === 'function'
    ? options.prepareAttachments
    : (invocation: HtmlPlanInvocation, task: string) => stagePlanFiles(options.hostCtx, invocation, task)
  const isGoal = options.goal === true
  return {
    name: options.name ?? HTML_PLAN_COMMAND,
    description: isGoal ? HTML_PLAN_GOAL_DESCRIPTION : HTML_PLAN_DESCRIPTION,
    input: { hint: '[off|任务]（可附图片或文件）', attachments: true },
    /** @private @author ddj 2026年11月25号 @param invocation 官方命令调用。 @returns 成功/错误结算。 */
    handler: async (invocation: HtmlPlanInvocation) => {
      const parsed = parseHtmlPlanInput(invocation?.rawInput)
      const blocks = Array.isArray(invocation?.attachments) ? invocation.attachments.filter(Boolean) : []
      const sessionId = sessionIdOf(invocation?.agent?.session)

      if (parsed.action === 'off') {
        if (blocks.length) return { kind: 'error', text: '离开 HTML 计划模式不能附带图片或文件' }
        // 旁车先落状态：规则段落与退出工具准入都以它为准，不等命令事件被折叠。
        setHtmlPlanActive(sessionId, false)
        return { kind: 'success', text: 'HTML 计划模式已关闭。' }
      }

      if (isGoal && options.goalAvailable && !options.goalAvailable()) {
        return { kind: 'error', text: '当前宿主没有目标服务，无法进入 HTML 计划 + 目标模式；请改用 /html-plan。' }
      }

      let prep: AttachmentPrep | null = null
      try {
        prep = await prepareAttachments(invocation, parsed.task)
      } catch (error) {
        log.warn('/html-plan 附件准备失败：' + messageOf(error))
        prep = { slug: null, count: 0, files: [], blocks: [], rollback: async () => {} }
      }

      // 附件块直接进用户消息：图当场可见、模型直接看得见，不再往消息里塞一段说明文字。
      const text = parsed.task
      const saved = prep?.blocks ?? []
      if (text || saved.length) {
        const steer = invocation?.agent?.steer
        const build = options.buildUserMessage
        if (typeof steer !== 'function' || typeof build !== 'function') {
          await rollbackOf(prep)
          return { kind: 'error', text: '无法把任务送进会话：宿主缺少消息构造或 steer 能力' }
        }
        try {
          steer.call(invocation.agent, build(text, saved))
        } catch (error) {
          await rollbackOf(prep)
          return { kind: 'error', text: '无法把任务送进会话：' + messageOf(error) }
        }
      }

      setHtmlPlanActive(sessionId, true)
      setHtmlPlanGoal(sessionId, isGoal)
      setHtmlPlanFiles(sessionId, prep?.files ?? [])

      const label = isGoal ? 'HTML 计划 + 目标模式' : 'HTML 计划模式'
      const opened = parsed.task
        ? label + '已开启（离开用 ' + (isGoal ? '/html-plan-goal off' : '/html-plan off') + '）。'
        : label + '已开启：请描述要规划的任务（离开用 ' + (isGoal ? '/html-plan-goal off' : '/html-plan off') + '）。'
      const lost = blocks.length > 0 && (prep?.count ?? 0) === 0 ? '（附件没能保存，本次按无附件规划）' : ''
      return { kind: 'success', text: opened + lost }
    },
  }
}

//endregion
