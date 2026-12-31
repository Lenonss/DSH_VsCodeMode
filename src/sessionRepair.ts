/**
 * dsh-vscode-mode host — 会话自动补挂：把掉出分组的历史或新建会话挂回匹配的工作区。
 * 只在插件启动扫描与监听 session/created 时运行；不直接改 workspace.json，不搬目录。
 * 作者 ddj 2026年12月31号
 */
import { listWorkspaceRows } from './workspaceDirs.js'
import type { WorkspaceRecord } from './workspaceDirs.js'
import { registryFlags } from './perf.js'
import { log } from './log.js'
import type { Ctx } from './store.js'

type RepairOutcome = 'repaired' | 'skipped' | 'failed'

interface SessionHeaderLike {
  id?: unknown
  cwd?: unknown
  origin?: unknown
  delegationDepth?: unknown
}

interface SessionLike {
  id?: unknown
  header?: unknown
}

interface RepairState {
  stopped: boolean
  scanning: boolean
  inflight: Set<string>
}

interface RepairTargets {
  records: WorkspaceRecord[]
  archived: ReadonlySet<string>
}

interface RepairStats {
  repaired: number
  skipped: number
  failed: number
}

/**
 * 归一化用于匹配的路径：统一斜杠、去尾斜杠，Windows 盘符路径转小写。
 * @private @author ddj 2026年12月31号
 * @param value 原始路径
 * @returns 归一化路径；空白输入返回空串
 */
function normalizePath(value: string): string {
  const trimmed = value.trim().replace(/\\/g, '/')
  if (trimmed === '') return ''
  let normalized = trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed
  if (normalized === '') normalized = '/'
  if (/^[a-zA-Z]:/.test(normalized)) normalized = normalized.toLowerCase()
  return normalized
}

/**
 * 判断目标目录是否等于工作区目录或位于其子目录（前缀边界必须是 /）。
 * @private @author ddj 2026年12月31号
 * @param target 归一化后的会话目录
 * @param dir 归一化后的工作区目录
 * @returns 是否属于该工作区目录
 */
function isInsideDir(target: string, dir: string): boolean {
  if (dir.endsWith('/')) return target.startsWith(dir)
  return target === dir || target.startsWith(dir + '/')
}

/**
 * 在全部工作区中按最长目录前缀匹配会话 cwd；同一主目录对应多个工作区时跳过，
 * 避免抢在官方按 workspaceId 挂载前挂到错误工作区。
 * @private @author ddj 2026年12月31号
 * @param cwd 会话工作目录
 * @param records 全部工作区记录
 * @returns 唯一命中的工作区记录；不属于任何工作区或归属不唯一时返回 undefined
 */
function matchWorkspace(cwd: string, records: readonly WorkspaceRecord[]): WorkspaceRecord | undefined {
  const target = normalizePath(cwd)
  if (target === '') return undefined
  let matched: WorkspaceRecord | undefined
  let matchedLength = -1
  let ambiguous = false
  for (const record of records) {
    const dir = normalizePath(record.path)
    if (dir === '' || !isInsideDir(target, dir)) continue
    if (dir.length > matchedLength) {
      matched = record
      matchedLength = dir.length
      ambiguous = false
    } else if (dir.length === matchedLength && record !== matched) {
      ambiguous = true
    }
  }
  return ambiguous ? undefined : matched
}

/**
 * 判断会话头是否满足补挂前提：有 id、非子 Agent、有 cwd。
 * @private @author ddj 2026年12月31号
 * @param header 会话头
 * @returns 是否允许参与补挂
 */
function isEligible(header: SessionHeaderLike): boolean {
  if (typeof header.id !== 'string' || header.id === '') return false
  if (header.origin === 'subagent') return false
  if ((header.delegationDepth ?? 0) !== 0) return false
  return typeof header.cwd === 'string' && header.cwd.trim() !== ''
}

/**
 * 判断会话是否已挂到任意工作区：命中 sessionIds 或 accounts(id) 即视为已挂。
 * @private @author ddj 2026年12月31号
 * @param records 全部工作区记录
 * @param id 会话 id
 * @returns 是否已在工作区账下
 */
function isAttached(records: readonly WorkspaceRecord[], id: string): boolean {
  for (const record of records) {
    if (record.sessionIds.includes(id)) return true
    try {
      if (record.accounts?.(id) === true) return true
    } catch { /* 归属查询失败按未命中继续检查其他工作区 */ }
  }
  return false
}

/** @private @author ddj 2026年12月31号 @param header 会话头 @param fallbackId 会话对象上的 id @returns 补齐 id 的会话头。 */
function withSessionId(header: SessionHeaderLike, fallbackId: unknown): SessionHeaderLike {
  if (typeof header.id === 'string' && header.id !== '') return header
  if (typeof fallbackId !== 'string' || fallbackId === '') return header
  return { ...header, id: fallbackId }
}

/**
 * 从 session/created 的会话对象取头：带 header 直接用，否则按 id 从 sessions 服务取。
 * @private @author ddj 2026年12月31号
 * @param ctx DSH 宿主上下文
 * @param session 新建会话对象
 * @returns 可用的会话头；无法取得时返回 undefined
 */
function headerFor(ctx: Ctx, session: SessionLike | undefined): SessionHeaderLike | undefined {
  const direct = session?.header
  if (direct && typeof direct === 'object') return withSessionId(direct as SessionHeaderLike, session?.id)
  const id = session?.id
  if (typeof id !== 'string' || id === '') return undefined
  const sessions = ctx?.get?.('sessions')
  if (!sessions || typeof sessions.get !== 'function') return undefined
  try {
    const header = sessions.get(id)?.header
    if (header && typeof header === 'object') return withSessionId(header as SessionHeaderLike, id)
  } catch (error) {
    log.debug('按 id 读取会话头失败：' + String(error))
  }
  return undefined
}

/** @private @author ddj 2026年12月31号 @param values 原始头数组 @returns 仅保留对象型会话头。 */
function headersFrom(values: unknown[]): SessionHeaderLike[] {
  return values.filter((value): value is SessionHeaderLike => value !== null && typeof value === 'object')
}

/**
 * 读取全部已存会话头：优先 sessionPersistence.list()，缺失或失败时回落 sessions.list()。
 * @private @author ddj 2026年12月31号
 * @param ctx DSH 宿主上下文
 * @returns 会话头列表；服务均不可用时返回空列表
 */
async function readHeaders(ctx: Ctx): Promise<SessionHeaderLike[]> {
  const persistence = ctx?.get?.('sessionPersistence')
  if (persistence && typeof persistence.list === 'function') {
    try {
      const snapshots = await persistence.list()
      if (Array.isArray(snapshots)) return headersFrom(snapshots.map((snapshot) => snapshot?.header))
    } catch (error) {
      log.debug('读取已存会话头失败，回落实时会话：' + String(error))
    }
  }
  const sessions = ctx?.get?.('sessions')
  if (sessions && typeof sessions.list === 'function') {
    try {
      const live = sessions.list()
      if (Array.isArray(live)) return headersFrom(live.map((session) => session?.header))
    } catch (error) {
      log.debug('读取实时会话头失败：' + String(error))
    }
  }
  return []
}

/**
 * 读取当前工作区记录与官方归档 id 集合。
 * @private @author ddj 2026年12月31号
 * @param ctx DSH 宿主上下文
 * @returns 补挂所需的目标快照
 */
function readTargets(ctx: Ctx): RepairTargets {
  return { records: listWorkspaceRows(ctx), archived: registryFlags(ctx).archived }
}

/** @private @author ddj 2026年12月31号 @param error 异常 @returns 无；异常只写告警日志。 */
function reportFailure(error: unknown): void {
  log.warn('会话自动补挂异常：' + String(error))
}

/** @private @author ddj 2026年12月31号 @param stats 扫描统计 @returns 无；汇总一条日志记录 repaired/skipped/failed。 */
function reportStats(stats: RepairStats): void {
  log.info('会话自动补挂：补挂 ' + stats.repaired + '，跳过 ' + stats.skipped + '，失败 ' + stats.failed)
}

/**
 * 对单条会话执行补挂：不满足条件跳过，attach 失败只记日志。
 * @private @author ddj 2026年12月31号
 * @param state 本轮补挂的运行状态
 * @param header 会话头
 * @param targets 工作区与归档快照
 * @returns 本条结果：已补挂、跳过或失败
 */
async function repairHeader(state: RepairState, header: SessionHeaderLike, targets: RepairTargets): Promise<RepairOutcome> {
  if (state.stopped || !isEligible(header)) return 'skipped'
  const id = header.id as string
  if (targets.archived.has(id) || state.inflight.has(id)) return 'skipped'
  if (isAttached(targets.records, id)) return 'skipped'
  const target = matchWorkspace(header.cwd as string, targets.records)
  if (!target) return 'skipped'

  state.inflight.add(id)
  try {
    await target.attachSession(id)
    return 'repaired'
  } catch (error) {
    log.warn('会话自动补挂失败 ' + id + '：' + String(error))
    return 'failed'
  } finally {
    state.inflight.delete(id)
  }
}

/**
 * 启动扫描：逐条补挂已存会话并汇总数量；并发扫描不重复进入。
 * @private @author ddj 2026年12月31号
 * @param ctx DSH 宿主上下文
 * @param state 本轮补挂的运行状态
 * @returns 扫描完成即 resolve，任何异常只记日志
 */
async function scanAll(ctx: Ctx, state: RepairState): Promise<void> {
  if (state.scanning || state.stopped) return
  state.scanning = true
  try {
    const targets = readTargets(ctx)
    if (targets.records.length === 0) {
      log.debug('会话自动补挂跳过：没有可用的工作区记录')
      return
    }
    const headers = await readHeaders(ctx)
    const stats: RepairStats = { repaired: 0, skipped: 0, failed: 0 }
    for (const header of headers) {
      if (state.stopped) break
      const outcome = await repairHeader(state, header, targets)
      stats[outcome] += 1
    }
    reportStats(stats)
  } catch (error) {
    reportFailure(error)
  } finally {
    state.scanning = false
  }
}

/**
 * 处理 session/created：按单条会话做补挂，异常不外抛。
 * @private @author ddj 2026年12月31号
 * @param ctx DSH 宿主上下文
 * @param state 本轮补挂的运行状态
 * @param session 新建会话对象
 * @returns 无；异步补挂结果只写日志
 */
function handleCreated(ctx: Ctx, state: RepairState, session: SessionLike | undefined): void {
  if (state.stopped) return
  try {
    const header = headerFor(ctx, session)
    if (!header) return
    const targets = readTargets(ctx)
    if (targets.records.length === 0) return
    void repairHeader(state, header, targets).catch(reportFailure)
  } catch (error) {
    reportFailure(error)
  }
}

/**
 * 安装会话自动补挂：监听 session/created 并异步扫描一次历史会话，不阻塞插件启动。
 * @public @author ddj 2026年12月31号
 * @param ctx DSH 宿主上下文
 * @returns 清理函数：停止后续补挂并取消事件监听
 */
export function installRepair(ctx: Ctx): () => void {
  const state: RepairState = { stopped: false, scanning: false, inflight: new Set() }
  /** @private @author ddj 2026年12月31号 @param session 新建会话对象 @returns 无；委托给单条补挂处理。 */
  function onCreated(session: SessionLike | undefined): void {
    handleCreated(ctx, state, session)
  }
  const off = typeof ctx?.on === 'function' ? ctx.on('session/created', onCreated) : undefined
  void scanAll(ctx, state)
  /** @private @author ddj 2026年12月31号 @returns 无；停止扫描并取消事件监听。 */
  function dispose(): void {
    state.stopped = true
    if (typeof off === 'function') off()
  }
  return dispose
}
