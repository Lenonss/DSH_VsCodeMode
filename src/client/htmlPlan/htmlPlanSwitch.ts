/**
 * dsh-vscode-mode client — 快捷菜单的 HTML 计划模式开关状态桥。
 *
 * 开关状态只认当前会话的 html-plan 投影；点击只转发 /html-plan 或 /html-plan off。
 * 这里只负责订阅、切换中的目标态、失败回滚和旧会话结果隔离，不保存模式状态。
 * @author ddj 2026年12月28号
 */
import { readSessionScope, subscribeScope } from '../sessionScope.js'
import type { QuickSendResult } from '../quickMenuHost.js'
import { readHtmlPlanMode, setHtmlPlanMode, watchHtmlPlan } from './planActions.js'
import type { PlanActionResult } from './planActions.js'

/** 命令成功后等待会话投影确认的时限（毫秒）。 */
const CONFIRM_TIMEOUT_MS = 2000

/** 等待确认的结果：投影确认 / 会话已切走 / 超时。 */
type ConfirmOutcome = 'confirmed' | 'stale' | 'timeout'

/** 开关快照（useSyncExternalStore 用，字段不变时保持原对象）。 */
export interface HtmlPlanSwitchSnapshot {
  /** 当前显示的开关状态（含切换中的目标态）。 */
  active: boolean
  /** 当前会话与宿主能力是否允许操作开关。 */
  available: boolean
  /** 是否正在等待命令或投影确认。 */
  busy: boolean
}

/** 快捷菜单拿到的开关控制面。 */
export interface HtmlPlanSwitch {
  subscribe(listener: () => void): () => void
  snapshot(): HtmlPlanSwitchSnapshot
  setEnabled(enabled: boolean): Promise<QuickSendResult>
  dispose(): void
}

/** 开关控制器需要的最小上下文。 */
interface SwitchCtx {
  get(name: string): unknown
}

/** 切换中的目标态（token 用于隔离过期的命令结果）。 */
interface PendingToggle {
  token: number
  sessionId: string
  target: boolean
}

/** 等待投影确认的挂起器。 */
interface ConfirmWaiter {
  token: number
  resolve(outcome: ConfirmOutcome): void
}

/** 会话级 HTML 计划开关控制器。 */
class HtmlPlanSwitchStore implements HtmlPlanSwitch {
  private readonly ctx: SwitchCtx
  private readonly listeners = new Set<() => void>()
  private value: HtmlPlanSwitchSnapshot = { active: false, available: false, busy: false }
  private sessionId = ''
  private offScope: (() => void) | null = null
  private offFace: (() => void) | null = null
  private pending: PendingToggle | null = null
  private waiter: ConfirmWaiter | null = null
  private nextToken = 0

  /** @author ddj 2026年12月28号 @param ctx 客户端上下文。 */
  constructor(ctx: SwitchCtx) {
    this.ctx = ctx
    this.offScope = subscribeScope(ctx, () => this.refresh())
    this.refresh()
  }

  /**
   * 订阅开关快照变化。
   * @author ddj 2026年12月28号
   * @param listener 变化回调
   * @returns 退订函数
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * 读取当前开关快照。
   * @author ddj 2026年12月28号
   * @returns 稳定快照对象
   */
  snapshot(): HtmlPlanSwitchSnapshot {
    return this.value
  }

  /**
   * 解除作用域、投影订阅并结束等待中的确认。
   * @author ddj 2026年12月28号
   */
  dispose(): void {
    this.offScope?.()
    this.offScope = null
    this.detachFace()
    this.finishPending('stale')
    this.listeners.clear()
  }

  /**
   * 切换当前会话的 HTML 计划模式；失败或超时回滚到会话投影的真实状态。
   * @author ddj 2026年12月28号
   * @param enabled 目标状态（true 开启，false 关闭）
   * @returns 成功或可展示的失败原因
   */
  async setEnabled(enabled: boolean): Promise<QuickSendResult> {
    this.refresh()
    if (this.pending) return { ok: false, message: 'HTML 计划模式正在切换，请稍候' }
    if (!this.sessionId) return { ok: false, message: '当前没有活动会话，请先打开一个会话' }
    if (!this.value.available) return { ok: false, message: '当前 DSH 暂不支持切换 HTML 计划模式' }
    if (this.value.active === enabled) return { ok: true }

    const token = ++this.nextToken
    const sessionId = this.sessionId
    this.pending = { token, sessionId, target: enabled }
    this.refresh()
    const result = await this.runToggle(sessionId, enabled)
    if (this.pending?.token !== token) return { ok: true }
    if (!result.ok) {
      this.finishPending('stale')
      this.refresh()
      return { ok: false, message: result.error ?? '切换 HTML 计划模式失败' }
    }

    const outcome = await this.waitConfirm(token)
    if (outcome !== 'timeout') return { ok: true }
    if (this.pending?.token === token) {
      this.finishPending('stale')
      this.refresh()
    }
    return { ok: false, message: enabled ? '开启 HTML 计划模式超时，请重试' : '关闭 HTML 计划模式超时，请重试' }
  }

  /**
   * 调用计划动作桥执行切换命令，异常统一成失败结果。
   * @author ddj 2026年12月28号
   * @param sessionId 目标会话
   * @param enabled 目标状态
   * @returns 命令执行结果
   */
  private async runToggle(sessionId: string, enabled: boolean): Promise<PlanActionResult> {
    try {
      return await setHtmlPlanMode(sessionId, enabled)
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  /**
   * 按当前会话、投影与待确认目标态重算快照并通知订阅者。
   * @author ddj 2026年12月28号
   */
  private refresh(): void {
    const nextId = readSessionScope(this.ctx).sessionId ?? ''
    if (nextId !== this.sessionId) {
      this.sessionId = nextId
      this.attachFace()
      this.finishPending('stale')
    }

    const mode = this.sessionId ? readHtmlPlanMode(this.sessionId) : undefined
    const projected = (mode as { active?: unknown } | undefined)?.active === true
    if (this.pending && (mode === undefined || projected === this.pending.target)) {
      this.finishPending(projected === this.pending.target ? 'confirmed' : 'stale')
    }
    const busy = this.pending !== null
    const active = busy && this.pending ? this.pending.target : projected
    const available = this.sessionId !== '' && mode !== undefined && this.commandReady()
    this.emit({ active, available, busy })
  }

  /**
   * 切换当前会话的 html-plan 投影订阅。
   * @author ddj 2026年12月28号
   */
  private attachFace(): void {
    this.detachFace()
    if (!this.sessionId) return
    this.offFace = watchHtmlPlan(this.sessionId, () => this.refresh())
  }

  /**
   * 取消当前会话的投影订阅。
   * @author ddj 2026年12月28号
   */
  private detachFace(): void {
    this.offFace?.()
    this.offFace = null
  }

  /**
   * 判断宿主是否提供插件执行命令的能力。
   * @author ddj 2026年12月28号
   * @returns remote:commands.execute 是否可用
   */
  private commandReady(): boolean {
    try {
      const commands = this.ctx.get('remote:commands') as { execute?: unknown } | undefined
      return typeof commands?.execute === 'function'
    } catch {
      return false
    }
  }

  /**
   * 等待投影确认或超时。
   * @author ddj 2026年12月28号
   * @param token 本次切换的令牌
   * @returns 确认结果
   */
  private waitConfirm(token: number): Promise<ConfirmOutcome> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.waiter?.token === token) this.waiter = null
        resolve('timeout')
      }, CONFIRM_TIMEOUT_MS)
      this.waiter = {
        token,
        resolve: (outcome) => {
          clearTimeout(timer)
          resolve(outcome)
        },
      }
    })
  }

  /**
   * 结束待确认目标态并唤醒等待中的调用方。
   * @author ddj 2026年12月28号
   * @param outcome 结束原因
   */
  private finishPending(outcome: ConfirmOutcome): void {
    this.pending = null
    const waiter = this.waiter
    if (!waiter) return
    this.waiter = null
    waiter.resolve(outcome)
  }

  /**
   * 快照有变化时才替换并通知订阅者。
   * @author ddj 2026年12月28号
   * @param next 新快照
   */
  private emit(next: HtmlPlanSwitchSnapshot): void {
    const prev = this.value
    if (prev.active === next.active && prev.available === next.available && prev.busy === next.busy) return
    this.value = next
    for (const listener of [...this.listeners]) listener()
  }
}

/**
 * 创建快捷菜单的 HTML 计划模式开关控制器。
 * @author ddj 2026年12月28号
 * @param ctx 客户端上下文
 * @returns 开关控制面
 */
export function createPlanSwitch(ctx: SwitchCtx): HtmlPlanSwitch {
  return new HtmlPlanSwitchStore(ctx)
}
