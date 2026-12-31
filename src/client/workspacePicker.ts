/**
 * dsh-vscode-mode client — 新建会话前的工作区就绪等待与选择编排。
 * 纯逻辑不依赖 React / DOM，node 可直接单测；弹窗与 ctx 读取由调用方注入。
 * 作者 ddj 2026-12-31
 */

/** 工作区选项（选择弹窗展示标题 + 路径）。 */
export interface WsOption {
  workspaceId: string
  path: string
  title: string
}

/** 工作区列表快照最小形状（ctx.workspaces.list.getSnapshot()）。 */
export interface WsSnapshot {
  items?: ReadonlyArray<{ workspaceId?: unknown; path?: unknown; title?: unknown }>
  phase?: unknown
}

/** 轮询等待参数（测试可注入时钟与 sleep，避免真等）。 */
export interface WaitOptions {
  timeoutMs?: number
  tickMs?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

/** 默认等待上限 3 秒、轮询间隔 150ms。 */
const WAIT_TIMEOUT_MS = 3000
const WAIT_TICK_MS = 150

/**
 * 快照是否已就绪：phase 缺省视为就绪（兼容旧宿主与旧 mock），显式非 ready 才继续等。
 * @author ddj 2026年12月31号
 * @param snapshot 工作区列表快照
 * @returns 是否已就绪
 */
export function isWsReady(snapshot: WsSnapshot | undefined): boolean {
  const phase = snapshot?.phase
  return phase === undefined || phase === null || phase === 'ready'
}

/**
 * 把快照条目归一为工作区选项（丢弃缺 workspaceId/path 的项；title 缺失回落路径）。
 * @author ddj 2026年12月31号
 * @param snapshot 工作区列表快照
 * @returns 归一后的工作区选项
 */
export function wsOptionsOf(snapshot: WsSnapshot | undefined): WsOption[] {
  const items = Array.isArray(snapshot?.items) ? snapshot.items : []
  const options: WsOption[] = []
  for (const item of items) {
    const workspaceId = item?.workspaceId
    const path = item?.path
    if (typeof workspaceId !== 'string' || !workspaceId) continue
    if (typeof path !== 'string' || !path) continue
    const title = typeof item?.title === 'string' && item.title ? item.title : path
    options.push({ workspaceId, path, title })
  }
  return options
}

/** 默认定时等待（真实 setTimeout）。 */
function realSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 等工作区列表就绪：未就绪时按间隔轮询，超时返回最后一次快照（不抛错，由调用方兜底）。
 * @author ddj 2026年12月31号
 * @param read 读取当前工作区快照
 * @param options 超时 / 间隔 / 时钟 / 等待函数注入
 * @returns 就绪或超时时的快照
 */
export async function waitWsReady(
  read: () => WsSnapshot | undefined,
  options: WaitOptions = {},
): Promise<WsSnapshot> {
  const timeoutMs = options.timeoutMs ?? WAIT_TIMEOUT_MS
  const tickMs = options.tickMs ?? WAIT_TICK_MS
  const now = options.now ?? (() => Date.now())
  const sleep = options.sleep ?? realSleep
  const started = now()
  let snapshot: WsSnapshot = read() ?? {}
  while (!isWsReady(snapshot) && now() - started < timeoutMs) {
    await sleep(tickMs)
    snapshot = read() ?? {}
  }
  return snapshot
}

/** 新建会话结果最小形状（与 DraftSessionResult 结构一致）。 */
export interface DraftOutcome {
  ok: boolean
  id?: string
}

/** 无会话时确保可写会话的依赖（全部注入，便于单测）。 */
export interface DraftDeps {
  /** 读当前会话作用域（sessionId / cwd）。 */
  readScope: () => { sessionId?: string; cwd?: string }
  /** 等工作区列表就绪并返回工作区选项。 */
  loadWorkspaces: () => Promise<WsOption[]>
  /** 弹窗选工作区；返回选中的 workspaceId，取消返回 null。 */
  pickWorkspace: (items: WsOption[]) => Promise<string | null>
  /** 带 workspaceId 新建会话。 */
  createSession: (cwd: string | undefined, workspaceId: string) => Promise<DraftOutcome>
}

/**
 * 确保存在可写入会话：有当前会话直接用；否则等工作区列表、弹窗让用户选工作区、带 workspaceId 建会话。
 * 没有工作区或用户取消时返回明确错误，不自动挑最近工作区、不创建未分组会话。
 * @author ddj 2026年12月31号
 * @param deps 注入依赖
 * @returns 会话 id 或错误文案
 */
export async function ensureDraft(deps: DraftDeps): Promise<{ id: string } | { error: string }> {
  const scope = deps.readScope()
  if (scope.sessionId) return { id: scope.sessionId }
  const items = await deps.loadWorkspaces()
  if (!items.length) return { error: '当前没有已注册的工作区，请先在 DSH 中打开或新建工作区' }
  const workspaceId = await deps.pickWorkspace(items)
  if (!workspaceId) return { error: '未选择工作区，已取消新建会话' }
  const draft = await deps.createSession(scope.cwd, workspaceId)
  if (!draft.ok || !draft.id) return { error: '新建会话失败，请稍后重试' }
  return { id: draft.id }
}
