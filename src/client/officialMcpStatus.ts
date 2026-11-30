/**
 * dsh-vscode-mode client — 官方 MCP 状态的共享只读轮询（会话行与设置页共用一份）。
 * 数据来自 Host 的 mcp.manager.views（只读内存台账，不读配置、不建连接）。
 * 页面隐藏即停、有消费者才轮询、请求不重叠，过期响应丢弃；失败保留上次结果并标过期。
 * 作者 ddj 2026年11月30号
 */
import { rpc } from './rpc.js'
import { officialRows, type OfficialServerRow } from './mcpOfficialView.js'

/** 一次观测到的官方 MCP 状态。 */
export interface OfficialMcpSnapshot {
  /** 已整形的服务器行。 */
  rows: OfficialServerRow[]
  /** 宿主是否提供 mcpManager（旧宿主为 false）。 */
  available: boolean
  /** 观测是否已过期（查询失败或已暂停）。 */
  stale: boolean
  /** 查询本身的生命周期，不代表连接健康。 */
  reason?: 'pending' | 'paused' | 'unavailable'
  /** 浏览器收到快照的时刻（epoch 毫秒）。 */
  observedAt?: number
}

/** 轮询间隔：官方状态变化慢，5 秒足够，避免把宿主当监视器用。 */
const INTERVAL_MS = 5000
/** 单次查询截止时间。 */
const DEADLINE_MS = 10000

type FetchViews = (signal: AbortSignal) => Promise<{ available: boolean; views: unknown }>

/** 一份共享的官方 MCP 状态轮询器。 */
export class OfficialMcpState {
  private snapshot: OfficialMcpSnapshot = { rows: [], available: false, stale: true, reason: 'pending' }
  private readonly listeners = new Set<() => void>()
  private timer?: ReturnType<typeof setTimeout>
  private request?: AbortController
  private epoch = 0
  private disposed = false

  /**
   * @public @author ddj 2026年11月30号
   * @param fetchViews 只读查询
   * @param page 可见性边界（服务端测试可省略）
   */
  constructor(private readonly fetchViews: FetchViews, private readonly page?: Document) {}

  /**
   * 读当前观测。
   * @public @author ddj 2026年11月30号
   * @returns 稳定引用，直到下一次观测
   */
  get(): OfficialMcpSnapshot {
    return this.snapshot
  }

  /**
   * 订阅观测变化；最后一个消费者退订即停止轮询。
   * @public @author ddj 2026年11月30号
   * @param listener 失效回调
   * @returns 幂等退订
   */
  subscribe(listener: () => void): () => void {
    if (this.disposed) return () => undefined
    const first = this.listeners.size === 0
    this.listeners.add(listener)
    if (first) {
      this.page?.addEventListener('visibilitychange', this.visibility)
      if (this.page?.hidden) this.markStale('paused')
      else void this.poll()
    }
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) this.pause()
    }
  }

  /**
   * 永久关停（HMR 卸载用）。
   * @public @author ddj 2026年11月30号
   * @returns 无
   */
  dispose(): void {
    this.disposed = true
    this.pause()
    this.listeners.clear()
    this.snapshot = { rows: [], available: false, stale: true, reason: 'unavailable' }
  }

  /** @private @author ddj 2026年11月30号 页面隐藏就停，恢复后立刻补一次。 */
  private visibility = (): void => {
    if (this.page?.hidden) this.invalidate()
    else void this.poll()
  }

  /** @private @author ddj 2026年11月30号 作废在途响应，且不留下重叠请求。 */
  private invalidate(): void {
    this.epoch += 1
    clearTimeout(this.timer)
    this.timer = undefined
    this.request?.abort()
    this.markStale('paused')
  }

  /** @private @author ddj 2026年11月30号 退订后清理定时器与页面监听。 */
  private pause(): void {
    this.page?.removeEventListener('visibilitychange', this.visibility)
    this.invalidate()
  }

  /**
   * 收下一帧观测。
   * @private @author ddj 2026年11月30号
   * @param result 查询结果
   */
  private publish(result: { available: boolean; views: unknown }): void {
    this.snapshot = {
      rows: officialRows(result.views),
      available: result.available,
      stale: false,
      observedAt: Date.now(),
    }
    this.notify()
  }

  /**
   * 标记过期但保留上次结果，避免界面在抖动时清空。
   * @private @author ddj 2026年11月30号
   * @param reason 查询生命周期原因
   */
  private markStale(reason: NonNullable<OfficialMcpSnapshot['reason']>): void {
    if (this.snapshot.stale && this.snapshot.reason === reason) return
    this.snapshot = { ...this.snapshot, stale: true, reason }
    this.notify()
  }

  /** @private @author ddj 2026年11月30号 通知所有消费者重读。 */
  private notify(): void {
    for (const listener of this.listeners) listener()
  }

  /** @private @author ddj 2026年11月30号 查一次：10 秒截止，结算后隔一个间隔再查。 */
  private async poll(): Promise<void> {
    if (this.disposed || this.request || this.listeners.size === 0 || this.page?.hidden) return
    clearTimeout(this.timer)
    this.timer = undefined
    if (this.snapshot.reason === 'paused') this.markStale('pending')

    const request = new AbortController()
    const epoch = this.epoch
    this.request = request
    /** @author ddj 2026年11月30号 超时即作废，即便传输层不理会取消。 */
    const expire = (): void => { request.abort(); if (epoch === this.epoch) this.markStale('unavailable') }
    const deadline = setTimeout(expire, DEADLINE_MS)
    try {
      const result = await this.fetchViews(request.signal)
      if (epoch === this.epoch && !request.signal.aborted) this.publish(result)
    } catch {
      if (epoch === this.epoch) this.markStale('unavailable')
    } finally {
      clearTimeout(deadline)
      this.request = undefined
      if (!this.disposed && this.listeners.size > 0 && !this.page?.hidden) {
        const delay = epoch === this.epoch ? INTERVAL_MS : 0
        this.timer = setTimeout(() => { void this.poll() }, delay)
      }
    }
  }
}

/**
 * 建一个页面级单例轮询器。
 * @public @author ddj 2026年11月30号
 * @returns 官方 MCP 状态轮询器
 */
export function officialMcpState(): OfficialMcpState {
  /** @author ddj 2026年11月30号 @param signal 查询生命周期 @returns 宿主当前台账 @throws RPC 错误 */
  const fetchViews: FetchViews = async (signal) => {
    const result = await rpc('mcp.manager.views', {}, signal)
    if (!result.ok) throw new Error('官方 MCP 状态暂不可用')
    return { available: result.available === true, views: result.views }
  }
  return new OfficialMcpState(fetchViews, document)
}
