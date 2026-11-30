/**
 * dsh-vscode-mode client — 官方 MCP 接管标记（浏览器侧唯一来源）。
 * 结论由 Host 的 mcp.official RPC 给出（src/officialMcp.ts 同一份闸门），前端只读不重算版本，
 * 避免宿主与浏览器各判一次、结果分叉。启动期 RPC 可能还没连上，所以带有限次退避重试；
 * 全部失败按未接管处理——宁可保留旧界面，也不把用户正在用的 MCP 功能藏掉。
 * 作者 ddj 2026年11月30号
 */
import { rpc } from './rpc.js'

/** 浏览器侧的官方 MCP 视图。 */
export interface OfficialMcpView {
  /** true = 官方接管，插件 MCP 界面与运行时都不装配。 */
  official: boolean
  /** 运行中 DSH 版本串（探测失败为空串）。 */
  version: string
  /** 还没问到宿主的结论时为 true。 */
  pending: boolean
}

/** 重试次数与间隔：宿主连接建立前 RPC 会失败，最多等 8×1.5 秒。 */
const ATTEMPTS = 8
const RETRY_MS = 1500

let view: OfficialMcpView = { official: false, version: '', pending: true }
let pending: Promise<OfficialMcpView> | undefined
const listeners = new Set<() => void>()

/**
 * 读当前视图（同步，供渲染期读取）。
 * @public @author ddj 2026年11月30号
 * @returns 视图副本
 */
export function officialMcpView(): OfficialMcpView {
  return view
}

/**
 * 订阅视图变化（启动期标记从 pending 落到终值、或重载后复位都会触发）。
 * @public @author ddj 2026年11月30号
 * @param listener 变化回调
 * @returns 幂等退订
 */
export function subscribeOfficialMcp(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * 读官方 MCP 结论：首次调用发起探测，之后复用同一份结果。
 * @public @author ddj 2026年11月30号
 * @returns 探测完成后的视图
 */
export function loadOfficialMcp(): Promise<OfficialMcpView> {
  pending ??= probeOfficialMcp()
  return pending
}

/**
 * 退避重试地向宿主问一次结论；未连上的失败不计入终值。
 * @private @author ddj 2026年11月30号
 * @returns 终值视图
 */
async function probeOfficialMcp(): Promise<OfficialMcpView> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const result = await askOfficialMcp()
    if (result) return publish(result)
    await wait(RETRY_MS)
  }
  return publish({ official: false, version: '', pending: false })
}

/**
 * 问一次宿主；RPC 报错或返回未成功都当作"还没就绪"。
 * @private @author ddj 2026年11月30号
 * @returns 结论；本轮不可用时为 undefined
 */
async function askOfficialMcp(): Promise<OfficialMcpView | undefined> {
  try {
    const result = await rpc('mcp.official', {})
    if (!result?.ok) return undefined
    return { official: result.official === true, version: String(result.version ?? ''), pending: false }
  } catch {
    return undefined
  }
}

/**
 * 落定终值并通知订阅者。
 * @private @author ddj 2026年11月30号
 * @param next 新视图
 * @returns 同一份视图
 */
function publish(next: OfficialMcpView): OfficialMcpView {
  view = next
  for (const listener of listeners) listener()
  return view
}

/**
 * 等待指定毫秒。
 * @private @author ddj 2026年11月30号
 * @param ms 毫秒
 * @returns 定时完成
 */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}

/**
 * 复位缓存（测试隔离用；页面重载会自然重来）。
 * @public @author ddj 2026年11月30号
 * @returns 无
 */
export function resetOfficialView(): void {
  view = { official: false, version: '', pending: true }
  pending = undefined
  listeners.clear()
}
