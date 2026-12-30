/**
 * client narrowMode 纯函数与控制器测试（不触 DOM/窗口事件，调度器手动触发）。
 * 作者 ddj 2026-12-30
 */
import { describe, expect, it } from 'vitest'
import {
  canUseNarrowMode,
  createNarrowMode,
  createScopeSource,
  flushSucceeded,
  NARROW_LAYOUT,
  NARROW_QUERY,
  type NarrowModeOptions,
  type NarrowOpenDetail,
  type NarrowScope,
} from '../src/client/narrowMode.js'

/** 记录派发、调度器回调与日志的测试替身。 */
function createHarness() {
  const dispatched: NarrowOpenDetail[] = []
  const scheduled: Array<() => void> = []
  const logs: string[] = []
  const options: NarrowModeOptions = {
    dispatchOpen: (detail) => { dispatched.push(detail) },
    schedule: (fn) => { scheduled.push(fn) },
    log: (message) => { logs.push(message) },
  }
  return {
    dispatched,
    scheduled,
    logs,
    options,
    flush() {
      while (scheduled.length > 0) {
        const run = scheduled.shift()
        run?.()
      }
    },
  }
}

describe('常量与纯函数', () => {
  it('NARROW_QUERY 与 NARROW_LAYOUT 常量稳定', () => {
    expect(NARROW_QUERY).toBe('(max-width: 767px)')
    expect(NARROW_LAYOUT).toBe('narrow')
  })

  it('canUseNarrowMode 需要三个条件同时满足', () => {
    expect(canUseNarrowMode(true, true, true)).toBe(true)
    expect(canUseNarrowMode(false, true, true)).toBe(false)
    expect(canUseNarrowMode(true, false, true)).toBe(false)
    expect(canUseNarrowMode(true, true, false)).toBe(false)
    expect(canUseNarrowMode(false, false, false)).toBe(false)
  })

  it('flushSucceeded 判断失败列表与超时', () => {
    expect(flushSucceeded({ failures: [], timedOut: false })).toBe(true)
    expect(flushSucceeded({ failures: ['a.ts'], timedOut: false })).toBe(false)
    expect(flushSucceeded({ failures: [], timedOut: true })).toBe(false)
    expect(flushSucceeded({ failures: ['a.ts'], timedOut: true })).toBe(false)
  })
})

describe('createNarrowMode 初始与启停', () => {
  it('初始状态全部收敛且快照与 getState 一致', () => {
    const mode = createNarrowMode(createHarness().options)
    expect(mode.getState()).toEqual({
      enabled: false,
      shellVisible: false,
      page: 'conversation',
      pluginMounted: false,
      pluginVisible: false,
    })
    expect(mode.source.getSnapshot()).toBe(mode.getState())
  })

  it('未启用时 selectPage/openEditor 不生效', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    const before = mode.getState()
    mode.selectPage('plugin')
    expect(mode.getState()).toBe(before)
    expect(mode.getState().page).toBe('conversation')
    expect(mode.openEditor({ path: 'a.ts' })).toBe(false)
    mode.markEditorShown()
    h.flush()
    expect(h.dispatched).toEqual([])
    expect(mode.getState().page).toBe('conversation')
  })

  it('setEnabled(true) 从对话页开始', () => {
    const mode = createNarrowMode(createHarness().options)
    mode.setEnabled(true)
    expect(mode.getState()).toEqual({
      enabled: true,
      shellVisible: true,
      page: 'conversation',
      pluginMounted: false,
      pluginVisible: false,
    })
  })

  it('setEnabled(true, {page, pluginMounted}) 进入插件页', () => {
    const mode = createNarrowMode(createHarness().options)
    mode.setEnabled(true, { page: 'plugin', pluginMounted: true })
    expect(mode.getState()).toEqual({
      enabled: true,
      shellVisible: true,
      page: 'plugin',
      pluginMounted: true,
      pluginVisible: true,
    })
  })

  it('插件页但未挂载时 pluginVisible 应为 false', () => {
    const mode = createNarrowMode(createHarness().options)
    mode.setEnabled(true, { page: 'plugin', pluginMounted: false })
    expect(mode.getState().page).toBe('plugin')
    expect(mode.getState().pluginMounted).toBe(false)
    expect(mode.getState().pluginVisible).toBe(false)
  })

  it('setEnabled(false) 重置页面、挂载与队列', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    mode.setEnabled(true)
    mode.openEditor({ path: 'a.ts' })
    expect(mode.getState().page).toBe('plugin')
    expect(mode.getState().pluginMounted).toBe(true)
    mode.setEnabled(false)
    expect(mode.getState()).toEqual({
      enabled: false,
      shellVisible: false,
      page: 'conversation',
      pluginMounted: false,
      pluginVisible: false,
    })
    mode.setEnabled(true, { page: 'plugin', pluginMounted: true })
    mode.markEditorShown()
    h.flush()
    expect(h.dispatched).toEqual([])
  })

  it('状态实际变化时才更换快照引用', () => {
    const mode = createNarrowMode(createHarness().options)
    const initial = mode.source.getSnapshot()
    mode.setEnabled(true)
    const enabled = mode.source.getSnapshot()
    expect(enabled).not.toBe(initial)
    mode.setEnabled(true)
    expect(mode.source.getSnapshot()).toBe(enabled)
    mode.setPanelActive(true)
    const hidden = mode.source.getSnapshot()
    expect(hidden).not.toBe(enabled)
    expect(hidden.shellVisible).toBe(false)
    mode.setPanelActive(true)
    expect(mode.source.getSnapshot()).toBe(hidden)
    mode.selectPage('conversation')
    expect(mode.source.getSnapshot()).toBe(hidden)
  })
})

describe('selectPage', () => {
  it('切到插件页标记挂载，切回对话保留挂载但隐藏插件', () => {
    const mode = createNarrowMode(createHarness().options)
    mode.setEnabled(true)
    mode.selectPage('plugin')
    expect(mode.getState().page).toBe('plugin')
    expect(mode.getState().pluginMounted).toBe(true)
    expect(mode.getState().pluginVisible).toBe(true)
    mode.selectPage('conversation')
    expect(mode.getState().page).toBe('conversation')
    expect(mode.getState().pluginMounted).toBe(true)
    expect(mode.getState().pluginVisible).toBe(false)
    mode.selectPage('plugin')
    expect(mode.getState().pluginVisible).toBe(true)
  })

  it('主面板打开时切页保留页面但保持收起，关闭后恢复', () => {
    const mode = createNarrowMode(createHarness().options)
    mode.setEnabled(true)
    mode.setPanelActive(true)
    mode.selectPage('plugin')
    expect(mode.getState()).toEqual({
      enabled: true,
      shellVisible: false,
      page: 'plugin',
      pluginMounted: true,
      pluginVisible: false,
    })
    mode.setPanelActive(false)
    expect(mode.getState().shellVisible).toBe(true)
    expect(mode.getState().pluginVisible).toBe(true)
  })
})

describe('setPanelActive', () => {
  it('其它主面板打开时收起并保留页面与挂载状态', () => {
    const mode = createNarrowMode(createHarness().options)
    mode.setEnabled(true, { page: 'plugin', pluginMounted: true })
    mode.setPanelActive(true)
    expect(mode.getState()).toEqual({
      enabled: true,
      shellVisible: false,
      page: 'plugin',
      pluginMounted: true,
      pluginVisible: false,
    })
  })

  it('主面板关闭后按当前页面恢复可见性', () => {
    const mode = createNarrowMode(createHarness().options)
    mode.setEnabled(true)
    mode.setPanelActive(true)
    mode.setPanelActive(false)
    expect(mode.getState().shellVisible).toBe(true)
    expect(mode.getState().page).toBe('conversation')
    expect(mode.getState().pluginVisible).toBe(false)
    mode.selectPage('plugin')
    mode.setPanelActive(true)
    mode.setPanelActive(false)
    expect(mode.getState().shellVisible).toBe(true)
    expect(mode.getState().pluginVisible).toBe(true)
  })
})

describe('openEditor 队列与派发', () => {
  it('插件页未显示时只排队，markEditorShown 后按顺序派发', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    mode.setEnabled(true)
    expect(mode.openEditor({ path: 'a.ts' })).toBe(true)
    expect(mode.getState().page).toBe('plugin')
    expect(mode.getState().pluginMounted).toBe(true)
    expect(h.scheduled).toHaveLength(0)
    expect(mode.openEditor({ path: 'b.ts' })).toBe(true)
    expect(h.scheduled).toHaveLength(0)
    expect(h.dispatched).toEqual([])
    mode.markEditorShown()
    expect(h.scheduled).toHaveLength(1)
    expect(h.dispatched).toEqual([])
    h.flush()
    expect(h.dispatched).toEqual([{ path: 'a.ts' }, { path: 'b.ts' }])
  })

  it('对话页调用 markEditorShown 不派发也不调度', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    mode.setEnabled(true)
    mode.markEditorShown()
    expect(h.scheduled).toHaveLength(0)
    expect(h.dispatched).toEqual([])
  })

  it('主面板打开时 markEditorShown 不派发，关闭恢复后才派发', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    mode.setEnabled(true)
    mode.openEditor({ path: 'a.ts' })
    mode.setPanelActive(true)
    mode.markEditorShown()
    h.flush()
    expect(h.dispatched).toEqual([])
    mode.setPanelActive(false)
    expect(mode.getState().pluginVisible).toBe(true)
    mode.markEditorShown()
    expect(h.scheduled).toHaveLength(1)
    h.flush()
    expect(h.dispatched).toEqual([{ path: 'a.ts' }])
  })

  it('markEditorHidden 后调度器回调不派发，重新 shown 后派发', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    mode.setEnabled(true)
    mode.openEditor({ path: 'a.ts' })
    mode.markEditorShown()
    expect(h.scheduled).toHaveLength(1)
    mode.markEditorHidden()
    h.flush()
    expect(h.dispatched).toEqual([])
    mode.markEditorShown()
    expect(h.scheduled).toHaveLength(1)
    h.flush()
    expect(h.dispatched).toEqual([{ path: 'a.ts' }])
  })

  it('已有可见编辑页时 openEditor 再排队并等调度器', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    mode.setEnabled(true, { page: 'plugin', pluginMounted: true })
    mode.markEditorShown()
    expect(h.scheduled).toHaveLength(0)
    expect(mode.openEditor({ path: 'a.ts' })).toBe(true)
    expect(h.dispatched).toEqual([])
    expect(h.scheduled).toHaveLength(1)
    h.flush()
    expect(h.dispatched).toEqual([{ path: 'a.ts' }])
  })

  it('多次 openEditor 合并为一次调度并保持顺序', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    mode.setEnabled(true, { page: 'plugin', pluginMounted: true })
    mode.markEditorShown()
    mode.openEditor({ path: '1.ts' })
    mode.openEditor({ path: '2.ts' })
    mode.openEditor({ path: '3.ts' })
    expect(h.scheduled).toHaveLength(1)
    expect(h.dispatched).toEqual([])
    h.flush()
    expect(h.dispatched.map((detail) => detail.path)).toEqual(['1.ts', '2.ts', '3.ts'])
  })

  it('openEditor 浅拷贝透传全部字段', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    mode.setEnabled(true)
    const detail: NarrowOpenDetail = {
      path: 'src/a.ts',
      line: 12,
      column: 3,
      preview: true,
      sessionId: 's-1',
      focusDiff: true,
    }
    expect(mode.openEditor(detail)).toBe(true)
    detail.path = 'src/changed.ts'
    detail.line = 99
    mode.markEditorShown()
    h.flush()
    expect(h.dispatched).toHaveLength(1)
    expect(h.dispatched[0]).toEqual({
      path: 'src/a.ts',
      line: 12,
      column: 3,
      preview: true,
      sessionId: 's-1',
      focusDiff: true,
    })
    expect(h.dispatched[0]).not.toBe(detail)
  })

  it('禁用后清空队列，重新启用不派发旧请求', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    mode.setEnabled(true)
    mode.openEditor({ path: 'a.ts' })
    mode.setEnabled(false)
    mode.setEnabled(true, { page: 'plugin', pluginMounted: true })
    mode.markEditorShown()
    h.flush()
    expect(h.dispatched).toEqual([])
  })

  it('dispose 后清空队列且已排期回调不派发', () => {
    const h = createHarness()
    const mode = createNarrowMode(h.options)
    mode.setEnabled(true)
    mode.openEditor({ path: 'a.ts' })
    mode.markEditorShown()
    expect(h.scheduled).toHaveLength(1)
    mode.dispose()
    h.flush()
    expect(h.dispatched).toEqual([])
  })

  it('单个请求派发异常不阻断后续请求并记录日志', () => {
    const dispatched: string[] = []
    const scheduled: Array<() => void> = []
    const logs: string[] = []
    const mode = createNarrowMode({
      dispatchOpen: (detail) => {
        if (detail.path === 'bad.ts') throw new Error('boom')
        dispatched.push(detail.path ?? '')
      },
      schedule: (fn) => { scheduled.push(fn) },
      log: (message) => { logs.push(message) },
    })
    mode.setEnabled(true)
    mode.openEditor({ path: 'bad.ts' })
    mode.openEditor({ path: 'good.ts' })
    mode.markEditorShown()
    const run = scheduled.shift()
    run?.()
    expect(dispatched).toEqual(['good.ts'])
    expect(logs).toHaveLength(1)
    expect(logs[0]).toContain('boom')
  })
})

describe('createScopeSource', () => {
  it('惰性订阅：无监听时不挂源，首个监听才订阅', () => {
    let subscribeCalls = 0
    let stopCalls = 0
    const source = createScopeSource(
      () => ({ sessionId: 's1', cwd: 'c1' }),
      () => {
        subscribeCalls += 1
        return () => { stopCalls += 1 }
      },
    )
    expect(source.getSnapshot()).toEqual({ sessionId: 's1', cwd: 'c1' })
    expect(subscribeCalls).toBe(0)
    const off = source.subscribe(() => {})
    expect(subscribeCalls).toBe(1)
    off()
    expect(stopCalls).toBe(1)
  })

  it('内容不变时 getSnapshot 保持同一对象', () => {
    const source = createScopeSource(
      () => ({ sessionId: 's1', cwd: 'c1' }),
      () => () => {},
    )
    const first = source.getSnapshot()
    const second = source.getSnapshot()
    expect(second).toBe(first)
    expect(second).toEqual({ sessionId: 's1', cwd: 'c1' })
  })

  it('内容变化时更新快照并通知监听者', () => {
    let state: NarrowScope = { sessionId: 's1', cwd: 'c1' }
    let notify: (() => void) | null = null
    const source = createScopeSource(
      () => ({ ...state }),
      (listener) => {
        notify = listener
        return () => {}
      },
    )
    const before = source.getSnapshot()
    const seen: NarrowScope[] = []
    const off = source.subscribe(() => { seen.push(source.getSnapshot()) })
    state = { sessionId: 's2', cwd: 'c1' }
    notify?.()
    expect(seen).toHaveLength(1)
    expect(seen[0]).toEqual({ sessionId: 's2', cwd: 'c1' })
    expect(seen[0]).not.toBe(before)
    expect(source.getSnapshot()).toBe(seen[0])
    off()
  })

  it('多个监听只挂一次源，全部退订才释放，可重新订阅', () => {
    let state: NarrowScope = { sessionId: 's1', cwd: 'c1' }
    let notify: (() => void) | null = null
    let subscribeCalls = 0
    let stopCalls = 0
    const source = createScopeSource(
      () => ({ ...state }),
      (listener) => {
        subscribeCalls += 1
        notify = listener
        return () => { stopCalls += 1 }
      },
    )
    const first: number[] = []
    const second: number[] = []
    const offFirst = source.subscribe(() => { first.push(1) })
    const offSecond = source.subscribe(() => { second.push(1) })
    expect(subscribeCalls).toBe(1)
    state = { ...state, sessionId: 's2' }
    notify?.()
    expect(first).toEqual([1])
    expect(second).toEqual([1])
    offFirst()
    expect(stopCalls).toBe(0)
    state = { ...state, sessionId: 's3' }
    notify?.()
    expect(first).toEqual([1])
    expect(second).toEqual([1, 1])
    offSecond()
    expect(stopCalls).toBe(1)
    const offThird = source.subscribe(() => {})
    expect(subscribeCalls).toBe(2)
    offThird()
    expect(stopCalls).toBe(2)
  })

  it('重复通知去重：内容未变不通知', () => {
    let state: NarrowScope = { sessionId: 's1', cwd: 'c1' }
    let notify: (() => void) | null = null
    const source = createScopeSource(
      () => ({ ...state }),
      (listener) => {
        notify = listener
        return () => {}
      },
    )
    let notifications = 0
    const off = source.subscribe(() => { notifications += 1 })
    notify?.()
    expect(notifications).toBe(0)
    state = { sessionId: 's2', cwd: 'c1' }
    notify?.()
    notify?.()
    expect(notifications).toBe(1)
    off()
  })

  it('空字段归一化省略，变化后快照内容干净', () => {
    let state: NarrowScope = { sessionId: 's1', cwd: 'c1' }
    let notify: (() => void) | null = null
    const source = createScopeSource(
      () => ({ ...state }),
      (listener) => {
        notify = listener
        return () => {}
      },
    )
    const off = source.subscribe(() => {})
    expect(source.getSnapshot()).toEqual({ sessionId: 's1', cwd: 'c1' })
    state = { cwd: 'c1' }
    notify?.()
    const cleared = source.getSnapshot()
    expect(cleared).toEqual({ cwd: 'c1' })
    expect('sessionId' in cleared).toBe(false)
    off()
  })
})
