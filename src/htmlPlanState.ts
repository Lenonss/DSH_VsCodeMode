/**
 * dsh-vscode-mode host — HTML 计划模式的会话状态旁车（进程内缓存 + 用户级落盘）。
 *
 * 为什么不拿会话投影当唯一真相：宿主重启后投影是先用「当前加载到的日志片段」折叠的，
 * 历史分页时可能只折到「进入」没折到「退出」，于是折出「还在活跃」；随后日志出现缺口，
 * 折叠抛错又落回初始态。模式状态直接决定系统提示里的规则段落与退出工具准入，不能这么飘，
 * 所以按会话 id 自己记一份；投影仍保留，只负责客户端 chip 的显示。
 * 桌面端与 Web 端是两个宿主进程、共用同一份文件，所以落盘一律「读旧文件 → 合并 → 写」。
 * @author ddj 2026年11月27号
 */
import { mkdir, readFile } from 'node:fs/promises'
import { writeFile } from './hostWrite.js'
import { dirname } from 'node:path'
import { htmlPlanModeFile } from './paths.js'
import { log } from './log.js'

//region 结构面

/** 单个会话的模式状态。 */
export interface HtmlPlanRecord {
  /** 模式是否活跃。 */
  active: boolean
  /** 进入过就为真（规则段落据此常驻）。 */
  entered: boolean
  /** 最近一次进入模式时落盘的附件（注入给模型，不进用户可见消息）。 */
  files?: string[]
  /** 本轮计划已提交的原作者页（相对工作区）；原文件存在时，后续修改必须沿用。 */
  page?: string
  /** 是否处于目标模式：批准后自动创建 DSH 目标。 */
  goal?: boolean
  /** 最近一次计划是否已获批准。 */
  approved?: boolean
  /** 已批准计划的页面路径（相对工作区）。 */
  approvedPage?: string
}

/** 记录的扩展字段（page/goal/approved/approvedPage）。 */
interface RecordExtra {
  page?: string
  goal?: boolean
  approved?: boolean
  approvedPage?: string
}

/** 落盘文件结构。 */
interface StateFile {
  /** schema 版本。 */
  version: number
  /** 会话 id → 状态。 */
  sessions: Record<string, HtmlPlanRecord>
}

//endregion

//region 进程内状态

/** 会话 id → 状态（唯一真相；读路径全同步）。 */
const records = new Map<string, HtmlPlanRecord>()
/** 是否已尝试加载过落盘文件（失败也算尝试完，避免每次读都重试）。 */
let loaded = false
/** 写盘串行链，避免并发写互相覆盖。 */
let writing: Promise<void> = Promise.resolve()
/** 最多保留的会话条数（按插入顺序丢最旧的）。 */
const SESSION_CAP = 200

//endregion

//region 读写

/**
 * 取异常的展示文案。
 * @author ddj 2026年11月27号
 * @param error 捕获值
 * @returns 可读文本
 */
function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error ?? '未知错误')
}

/**
 * 归一化附件清单：只保留非空字符串路径。
 * @author ddj 2026年12月14号
 * @param value 落盘或外部传入的值
 * @returns 路径数组
 */
function filesOf(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0)
}

/**
 * 组装一条会话记录：值为假的扩展键不写，旧记录的落盘形状保持不变。
 * @author ddj 2026年12月17号
 * @author ddj 2026年12月30号（扩展 goal、approved、approvedPage）
 * @param active 模式是否活跃
 * @param entered 是否进入过模式
 * @param files 附件路径
 * @param extra 扩展字段
 * @returns 会话记录
 */
function recordOf(active: boolean, entered: boolean, files: string[], extra: RecordExtra = {}): HtmlPlanRecord {
  const record: HtmlPlanRecord = { active, entered, files }
  if (extra.page) record.page = extra.page
  if (extra.goal === true) record.goal = true
  if (extra.approved === true) record.approved = true
  if (extra.approvedPage) record.approvedPage = extra.approvedPage
  return record
}

/**
 * 比较两条记录是否等价（避免无变化的写盘）。
 * @author ddj 2026年12月30号
 * @param a 记录 A
 * @param b 记录 B
 * @returns 是否等价
 */
function sameRecord(a: HtmlPlanRecord, b: HtmlPlanRecord): boolean {
  return a.active === b.active
    && a.entered === b.entered
    && a.page === b.page
    && a.goal === b.goal
    && a.approved === b.approved
    && a.approvedPage === b.approvedPage
    && (a.files ?? []).length === (b.files ?? []).length
    && (a.files ?? []).every((file, index) => file === (b.files ?? [])[index])
}

/**
 * 把文件内容解析成会话表（损坏或版本不符 → 空表）。
 * @author ddj 2026年11月27号
 * @param text 文件文本
 * @returns 会话表；无法解析时 null
 */
function parseState(text: string): Map<string, HtmlPlanRecord> | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  const file = data as Partial<StateFile> | null
  if (!file || typeof file !== 'object') return null
  if (file.version !== 1 || !file.sessions || typeof file.sessions !== 'object') return null

  const parsed = new Map<string, HtmlPlanRecord>()
  for (const [id, value] of Object.entries(file.sessions)) {
    const row = value as Partial<HtmlPlanRecord> | null
    if (!row || typeof row !== 'object') continue
    if (typeof row.active !== 'boolean' || typeof row.entered !== 'boolean') continue
    const page = typeof row.page === 'string' && row.page.trim() ? row.page.trim().replace(/\\/g, '/') : undefined
    const approvedPage = typeof row.approvedPage === 'string' && row.approvedPage.trim()
      ? row.approvedPage.trim().replace(/\\/g, '/')
      : undefined
    parsed.set(id, recordOf(row.active, row.entered, filesOf(row.files), {
      page,
      goal: row.goal === true,
      approved: row.approved === true,
      approvedPage,
    }))
  }
  return parsed
}

/**
 * 读一次落盘状态；缺失、损坏、读失败都按「没有记录」处理（不阻断装配）。
 * @author ddj 2026年11月27号
 * @returns 完成后的 Promise
 */
export async function loadHtmlPlanState(): Promise<void> {
  if (loaded) return
  loaded = true
  let text = ''
  try {
    text = await readFile(htmlPlanModeFile(), 'utf8')
  } catch {
    return
  }
  const parsed = parseState(text)
  if (parsed === null) {
    log.warn('/html-plan 状态文件无法解析，按无记录处理：' + htmlPlanModeFile())
    return
  }
  for (const [id, row] of parsed) {
    if (records.has(id)) continue
    records.set(id, row)
  }
}

/**
 * 把当前内存状态合并进落盘文件（失败只告警，不影响模式本身）。
 *
 * 桌面端与 Web 端是两个宿主进程，共用同一份文件：整文件覆盖会把对方刚写的会话记录抹掉
 * （实测本会话的进入记录就是被另一进程的一次写盘清空的）。所以写前先读一次，把本进程
 * 没碰过的记录原样带上；本进程碰过的以内存为准。
 * @author ddj 2026年11月27号
 * @author ddj 2026年12月2号（写前合并其他进程的会话记录）
 * @returns 完成后的 Promise
 */
async function persistState(): Promise<void> {
  const file = htmlPlanModeFile()
  const sessions: Record<string, HtmlPlanRecord> = {}
  try {
    const existing = parseState(await readFile(file, 'utf8'))
    if (existing) {
      for (const [id, row] of existing) {
        if (!records.has(id)) sessions[id] = recordOf(row.active, row.entered, row.files ?? [], row)
      }
    }
  } catch {
    /* 文件还不存在或读不到：只写本进程的记录 */
  }
  for (const [id, row] of records) sessions[id] = recordOf(row.active, row.entered, row.files ?? [], row)

  const body = JSON.stringify({ version: 1, sessions }, null, 2)
  try {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, body, 'utf8')
  } catch (error) {
    log.warn('/html-plan 状态落盘失败：' + messageOf(error))
  }
}

/**
 * 排一次写盘：串在写链尾部，谁最后写谁赢。
 * @author ddj 2026年11月27号
 * @returns 无
 */
function queuePersist(): void {
  writing = writing.then(persistState).catch(() => undefined)
}

/**
 * 等当前排队的写盘全部结束（单测在还原 DSH_HOME 前调用，避免写进真实 home）。
 * @author ddj 2026年11月27号
 * @returns 完成后的 Promise
 */
export async function flushHtmlPlan(): Promise<void> {
  await writing.catch(() => undefined)
}

//endregion

//region 对外接口

/**
 * 取会话 id（宿主 Session 上就是 `id`）。
 * @author ddj 2026年11月27号
 * @param session 会话
 * @returns 会话 id；取不到时空串
 */
export function sessionIdOf(session: unknown): string {
  const id = (session as { id?: unknown } | undefined)?.id
  return typeof id === 'string' ? id : ''
}

/**
 * 读某会话的模式状态。
 * @author ddj 2026年11月27号
 * @param sessionId 会话 id
 * @returns 状态；没有记录（旧会话或本次启动从未操作过）时 undefined
 */
export function htmlPlanStateOf(sessionId: string): HtmlPlanRecord | undefined {
  if (!sessionId) return undefined
  const row = records.get(sessionId)
  return row === undefined ? undefined : { ...row }
}

/**
 * 记一次模式切换：立刻更新内存，异步落盘。
 * @author ddj 2026年11月27号
 * @param sessionId 会话 id
 * @param active 目标是否活跃
 * @returns 无
 */
export function setHtmlPlanActive(sessionId: string, active: boolean): void {
  if (!sessionId) return
  const previous = records.get(sessionId)
  const entered = previous?.entered === true || active
  // 原计划文件只在一轮规划内有效：仍活跃时保留，退出或新开一轮时清空。
  const page = active && previous?.active === true ? previous.page : undefined
  // 目标标记随活跃保留；批准标记在退出或重新进入时清掉，由退出工具在退出后单独登记。
  const goal = active && previous?.goal === true
  const next = recordOf(active, entered, previous?.files ?? [], { page, goal })
  if (previous !== undefined && sameRecord(previous, next)) return

  records.delete(sessionId)
  records.set(sessionId, next)
  while (records.size > SESSION_CAP) {
    const oldest = records.keys().next()
    if (oldest.done === true) break
    records.delete(oldest.value)
  }
  queuePersist()
}

/**
 * 记一次目标标记：目标模式下计划批准后会自动创建 DSH 目标。
 * @author ddj 2026年12月30号
 * @param sessionId 会话 id
 * @param goal 是否处于目标模式
 * @returns 无
 */
export function setHtmlPlanGoal(sessionId: string, goal: boolean): void {
  if (!sessionId) return
  const previous = records.get(sessionId)
  if (!previous) return
  const next = recordOf(previous.active, previous.entered, previous.files ?? [], { ...previous, goal })
  if (sameRecord(previous, next)) return

  records.delete(sessionId)
  records.set(sessionId, next)
  queuePersist()
}

/**
 * 记一次批准标记：批准后状态句改为按分工执行，并记住已批准的计划页。
 * @author ddj 2026年12月30号
 * @param sessionId 会话 id
 * @param approved 是否已批准
 * @param page 已批准计划页（相对工作区，可空）
 * @returns 无
 */
export function setHtmlPlanApproved(sessionId: string, approved: boolean, page?: string): void {
  if (!sessionId) return
  const previous = records.get(sessionId)
  if (!previous) return
  const raw = String(page ?? '').trim().replace(/\\/g, '/')
  const approvedPage = approved ? (raw || previous.approvedPage) : undefined
  const next = recordOf(previous.active, previous.entered, previous.files ?? [], { ...previous, approved, approvedPage })
  if (sameRecord(previous, next)) return

  records.delete(sessionId)
  records.set(sessionId, next)
  queuePersist()
}

/**
 * 记一次附件落盘清单（只在系统提示里给模型看，不进用户可见消息）。
 * @author ddj 2026年12月14号
 * @param sessionId 会话 id
 * @param files 工作区相对路径列表
 * @returns 无
 */
export function setHtmlPlanFiles(sessionId: string, files: readonly string[]): void {
  if (!sessionId) return
  const previous = records.get(sessionId)
  const next = filesOf(files)
  const before = previous?.files ?? []
  if (before.length === next.length && before.every((path, index) => path === next[index])) return

  records.delete(sessionId)
  records.set(sessionId, recordOf(previous?.active === true, previous?.entered === true, next, previous ?? {}))
  queuePersist()
}

/**
 * 记一次本轮的原计划文件：原文件存在期间，修改计划必须继续用它。
 * @author ddj 2026年12月17号
 * @param sessionId 会话 id
 * @param page 相对工作区的页面路径；空值表示清除登记
 * @returns 无
 */
export function setHtmlPlanPage(sessionId: string, page: string | undefined): void {
  if (!sessionId) return
  const previous = records.get(sessionId)
  if (!previous) return
  const raw = String(page ?? '').trim().replace(/\\/g, '/')
  const next = raw || undefined
  if (previous.page === next) return

  records.delete(sessionId)
  records.set(sessionId, recordOf(previous.active, previous.entered, previous.files ?? [], { ...previous, page: next }))
  queuePersist()
}

/**
 * 清空进程内状态（单测用；不影响落盘文件）。
 * @author ddj 2026年11月27号
 * @returns 无
 */
export function resetHtmlPlanState(): void {
  records.clear()
  loaded = false
}

//endregion
