/**
 * 快捷菜单 HTML 计划开关状态桥测试：投影读取、命令转发、失败回滚、会话切换与超时。
 * @author ddj 2026年12月28号
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installHtmlPlanActions } from '../src/client/htmlPlan/planActions.js'
import { createPlanSwitch } from '../src/client/htmlPlan/htmlPlanSwitch.js'
import type { HtmlPlanSwitchSnapshot } from '../src/client/htmlPlan/htmlPlanSwitch.js'

/** 可手动切换并通知订阅者的投影 face。 */
interface FakeFace {
  getSnapshot(): { active: boolean }
  subscribe(listener: () => void): () => void
  setActive(active: boolean): void
}

/**
 * 造一个 html-plan 投影 face。
 * @author ddj 2026年12月28号
 * @param initial 初始模式状态
 * @returns 假 face
 */
function fakeFace(initial = false): FakeFace {
  let snapshot = { active: initial }
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setActive: (active) => {
      snapshot = { active }
      for (const listener of [...listeners]) listener()
    },
  }
}

/**
 * 造一个最小可订阅快照（模拟 uiSession.current）。
 * @author ddj 2026年12月28号
 * @param initial 初始快照
 * @returns 可读取、订阅与更新的快照
 */
function fakeObservable<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: (next: T) => {
      value = next
      for (const listener of [...listeners]) listener()
    },
  }
}

/**
 * 造一个可手动完成的 Promise。
 * @author ddj 2026年12月28号
 * @returns promise 与 resolve
 */
function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

/** 测试环境选项。 */
interface EnvOptions {
  session?: string
  active?: boolean
  command?: (id: string, line: string, attachments: unknown[]) => Promise<unknown>
  omitCommands?: boolean
}

const cleanups: Array<() => void> = []

/**
 * 造一个带当前会话、投影与命令服务的开关环境。
 * @author ddj 2026年12月28号
 * @param options 初始会话、模式与命令实现
 * @returns 控制器、假服务和会话切换入口
 */
function setupSwitch(options: EnvOptions = {}) {
  const initialId = options.session === undefined ? 's1' : options.session
  const faces = new Map<string, FakeFace>()
  if (initialId) faces.set(initialId, fakeFace(options.active === true))
  const faceOf = (id: string): FakeFace => {
    let face = faces.get(id)
    if (!face) {
      face = fakeFace(false)
      faces.set(id, face)
    }
    return face
  }
  const calls: unknown[][] = []
  const current = fakeObservable<unknown>(initialId ? { key: initialId } : {})
  const ctx = {
    get(name: string): unknown {
      if (name === 'uiSession') return { current }
      if (name === 'remote:commands') {
        if (options.omitCommands) return undefined
        return {
          execute: async (...args: unknown[]) => {
            calls.push(args)
            if (options.command) return options.command(String(args[0]), String(args[1]), args[2] as unknown[])
            return { ok: true }
          },
        }
      }
      if (name === 'sessions') {
        return {
          binding: (id: string) => ({
            session: {
              projections: {
                faceOf: (key: string) => key === 'html-plan' && faces.has(id) ? faces.get(id) : undefined,
              },
            },
          }),
        }
      }
      return undefined
    },
  }
  const disposeActions = installHtmlPlanActions(ctx, {
    appendText: async () => 'ok',
    sendTask: async () => ({ status: 'accepted' }),
  })
  cleanups.push(disposeActions)
  const controller = createPlanSwitch(ctx)
  cleanups.push(() => { controller.dispose() })
  return {
    controller,
    calls,
    faces,
    faceOf,
    setSession: (id: string) => {
      if (id) faceOf(id)
      current.set(id ? { key: id } : {})
    },
  }
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  installHtmlPlanActions({ get: () => undefined })
  vi.useRealTimers()
})

describe('初始状态与外部同步', () => {
  it('从当前会话投影读初始状态', () => {
    const env = setupSwitch({ active: true })
    expect(env.controller.snapshot()).toEqual({ active: true, available: true, busy: false })
  })

  it('外部改变模式时更新快照并通知订阅者，退订后不再通知', () => {
    const env = setupSwitch()
    const seen: HtmlPlanSwitchSnapshot[] = []
    const off = env.controller.subscribe(() => { seen.push(env.controller.snapshot()) })
    env.faceOf('s1').setActive(true)
    expect(env.controller.snapshot()).toEqual({ active: true, available: true, busy: false })
    expect(seen).toHaveLength(1)
    off()
    env.faceOf('s1').setActive(false)
    expect(env.controller.snapshot().active).toBe(false)
    expect(seen).toHaveLength(1)
  })

  it('未变化的快照保持同一对象', () => {
    const env = setupSwitch()
    const first = env.controller.snapshot()
    env.faceOf('s1').setActive(false)
    expect(env.controller.snapshot()).toBe(first)
  })
})

describe('切换命令与投影确认', () => {
  it('开启执行 /html-plan，期间显示目标态，投影确认后落定', async () => {
    const env = setupSwitch()
    const pending = env.controller.setEnabled(true)
    expect(env.calls).toEqual([['s1', '/html-plan', []]])
    expect(env.controller.snapshot()).toEqual({ active: true, available: true, busy: true })
    env.faceOf('s1').setActive(true)
    expect(await pending).toEqual({ ok: true })
    expect(env.controller.snapshot()).toEqual({ active: true, available: true, busy: false })
  })

  it('关闭执行 /html-plan off', async () => {
    const env = setupSwitch({ active: true })
    const pending = env.controller.setEnabled(false)
    expect(env.calls).toEqual([['s1', '/html-plan off', []]])
    expect(env.controller.snapshot()).toEqual({ active: false, available: true, busy: true })
    env.faceOf('s1').setActive(false)
    expect(await pending).toEqual({ ok: true })
    expect(env.controller.snapshot()).toEqual({ active: false, available: true, busy: false })
  })

  it('目标状态与当前状态一致时不执行命令', async () => {
    const env = setupSwitch()
    expect(await env.controller.setEnabled(false)).toEqual({ ok: true })
    expect(env.calls).toHaveLength(0)
  })

  it('开启失败回滚到原状态并返回原因', async () => {
    const env = setupSwitch({ command: async () => ({ ok: false, error: { message: '命令被拒绝' } }) })
    const result = await env.controller.setEnabled(true)
    expect(result).toEqual({ ok: false, message: '命令被拒绝' })
    expect(env.controller.snapshot()).toEqual({ active: false, available: true, busy: false })
  })

  it('关闭失败回滚到开启状态', async () => {
    const env = setupSwitch({ active: true, command: async () => ({ ok: false, error: { message: '关闭被拒绝' } }) })
    const result = await env.controller.setEnabled(false)
    expect(result).toEqual({ ok: false, message: '关闭被拒绝' })
    expect(env.controller.snapshot()).toEqual({ active: true, available: true, busy: false })
  })

  it('命令抛错时归一成可展示的失败原因', async () => {
    const env = setupSwitch({ command: async () => { throw new Error('网络断开') } })
    const result = await env.controller.setEnabled(true)
    expect(result.ok).toBe(false)
    expect(String(result.message)).toContain('开启 HTML 计划模式失败：网络断开')
    expect(env.controller.snapshot()).toEqual({ active: false, available: true, busy: false })
  })

  it('切换进行中忽略重复点击，不发出第二条命令', async () => {
    const deferred = createDeferred<unknown>()
    const env = setupSwitch({ command: () => deferred.promise })
    const first = env.controller.setEnabled(true)
    const second = await env.controller.setEnabled(false)
    expect(second.ok).toBe(false)
    expect(String(second.message)).toContain('正在切换')
    expect(env.calls).toHaveLength(1)
    env.faceOf('s1').setActive(true)
    deferred.resolve({ ok: true })
    expect(await first).toEqual({ ok: true })
    expect(env.controller.snapshot()).toEqual({ active: true, available: true, busy: false })
  })

  it('命令成功但投影迟迟不确认时超时回滚', async () => {
    vi.useFakeTimers()
    const env = setupSwitch()
    const pending = env.controller.setEnabled(true)
    expect(env.controller.snapshot()).toEqual({ active: true, available: true, busy: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(env.controller.snapshot()).toEqual({ active: true, available: true, busy: true })
    await vi.advanceTimersByTimeAsync(2100)
    expect(await pending).toEqual({ ok: false, message: '开启 HTML 计划模式超时，请重试' })
    expect(env.controller.snapshot()).toEqual({ active: false, available: true, busy: false })
  })
})

describe('不可用环境与会话切换', () => {
  it('没有活动会话时不可操作，也不自动新建会话', async () => {
    const env = setupSwitch({ session: '' })
    expect(env.controller.snapshot()).toEqual({ active: false, available: false, busy: false })
    const result = await env.controller.setEnabled(true)
    expect(result).toEqual({ ok: false, message: '当前没有活动会话，请先打开一个会话' })
    expect(env.calls).toHaveLength(0)
  })

  it('缺少命令服务时禁用并返回不支持说明', async () => {
    const env = setupSwitch({ omitCommands: true })
    expect(env.controller.snapshot()).toEqual({ active: false, available: false, busy: false })
    const result = await env.controller.setEnabled(true)
    expect(result).toEqual({ ok: false, message: '当前 DSH 暂不支持切换 HTML 计划模式' })
  })

  it('切换会话后立即显示新会话状态，旧会话结果不再影响显示', async () => {
    const deferred = createDeferred<unknown>()
    const env = setupSwitch({ command: () => deferred.promise })
    const first = env.controller.setEnabled(true)
    expect(env.controller.snapshot()).toEqual({ active: true, available: true, busy: true })
    env.setSession('s2')
    expect(env.controller.snapshot()).toEqual({ active: false, available: true, busy: false })
    env.faceOf('s1').setActive(true)
    expect(env.controller.snapshot().active).toBe(false)
    deferred.resolve({ ok: true })
    expect(await first).toEqual({ ok: true })
    await Promise.resolve()
    expect(env.controller.snapshot()).toEqual({ active: false, available: true, busy: false })
  })

  it('dispose 后解除投影订阅', () => {
    const env = setupSwitch()
    let fired = 0
    env.controller.subscribe(() => { fired += 1 })
    env.controller.dispose()
    env.faceOf('s1').setActive(true)
    expect(fired).toBe(0)
    expect(env.controller.snapshot().active).toBe(false)
  })
})
