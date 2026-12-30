import { afterEach, describe, expect, it, vi } from 'vitest'
const hooks = vi.hoisted(() => ({ effects: [] as Array<() => void | (() => void)> }))
vi.mock('react', () => ({ default: {
  useRef: (value: unknown) => ({ current: value }), useState: (value: unknown) => [value, vi.fn()],
  useEffect: (effect: () => void) => hooks.effects.push(effect),
  createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
} }))
vi.mock('../src/client/openReceipt.js', () => ({ requestOpen: vi.fn().mockResolvedValue(true) }))
import { requestOpen } from '../src/client/openReceipt.js'
import { installPlanBridge } from '../src/client/planBridge.js'
import type { PlanWindow } from '../src/client/planState.js'
afterEach(() => { vi.clearAllMocks(); hooks.effects.length = 0 })

/** @private @author ddj 2026年10月08号 @param initial Snapshot. @returns Observable fixture with explicit synchronous publication. */
function store<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return { getSnapshot: () => value, subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } },
    publish: (next: T) => { value = next; for (const fn of [...listeners]) fn() }, listeners }
}
/** @private @author ddj 2026年10月08号 @returns Optional-service context and independent scope/event stores. */
function harness() {
  const scope = store({ key: 's' })
  const feed = store<PlanWindow>({ revision: 0, entries: [], change: { kind: 'replace' } })
  const list = store({ byId: { s: { cwd: '/work' }, other: { cwd: '/work' } } })
  let body: any
  const offType = vi.fn(), offBody = vi.fn()
  const register = vi.fn(() => offType)
  const original = vi.fn()
  const service = { openTab: vi.fn(), openResource: original }
  const services: Record<string, unknown> = {
    uiSession: { current: scope }, sessions: { list, binding: () => ({ eventSource: feed }) },
    sidebarRightTabs: { register }, sidebarRight: service,
  }
  const ctx = { get: (name: string) => services[name], slots: {
    inject: (_name: string, fn: () => unknown) => fn(),
    register: (_spec: object, render: unknown) => { body = render; return offBody },
  } }
  return { ctx, scope, feed, list, services, service, original, register, offType, offBody, body: () => body }
}
/** @private @author ddj 2026年10月08号 @param revision Revision. @param id Call id. @returns Successful live plan file write. */
function written(revision: number, id: string): PlanWindow {
  const entries = [{ type: 'event', event: { type: 'tool/call', seq: revision * 2, data: { callId: id, name: 'write', arguments: '{"file_path":"plans/a.md","content":"# Plan"}' } } },
    { type: 'event', event: { type: 'tool/result', seq: revision * 2 + 1, data: { message: { toolCallId: id, isError: false } } } }]
  return { revision, entries, change: { kind: 'append', entries } }
}

describe('plan bridge lifecycle', () => {
  it('claims only plan resources and opens live writes with preview receipts', () => {
    const h = harness()
    const off = installPlanBridge(h.ctx, vi.fn())
    const definition = h.register.mock.calls[0][0] as any
    expect(definition.kind).toBe('edrvPlan')
    expect(definition.canOpen('dsh-resource://file/session/s/README.md')).toBe(false)
    expect(definition.canOpen('dsh-resource://plan/s/c')).toBe(true)
    h.feed.publish(written(1, 'w'))
    expect(requestOpen).toHaveBeenCalledWith('plans/a.md', undefined, undefined, 's', expect.objectContaining({ preview: true, signal: expect.any(AbortSignal) }))
    off()
    expect(h.offType).toHaveBeenCalledOnce()
    expect(h.offBody).toHaveBeenCalledOnce()
    expect(h.feed.listeners.size).toBe(0)
    expect(h.scope.listeners.size).toBe(0)
  })
  it('cancels pending opens on session changes and baselines the replacement binding', () => {
    const h = harness()
    const off = installPlanBridge(h.ctx, vi.fn())
    h.feed.publish(written(1, 'w'))
    const options = vi.mocked(requestOpen).mock.calls[0][4]!
    h.scope.publish({ key: 'other' })
    expect(options.signal!.aborted).toBe(true)
    expect(requestOpen).toHaveBeenCalledTimes(1)
    h.feed.publish(written(2, 'new'))
    expect(vi.mocked(requestOpen).mock.calls[1][3]).toBe('other')
    off()
  })
  it('does not re-open hydrated writes after HMR', () => {
    const h = harness()
    const off = installPlanBridge(h.ctx, vi.fn())
    h.feed.publish(written(1, 'w'))
    off()
    const again = installPlanBridge(h.ctx, vi.fn())
    expect(requestOpen).toHaveBeenCalledTimes(1)
    again()
  })
  it('degrades when older sessions lack the binding/feed API', () => {
    const h = harness()
    h.services.sessions = { list: h.list }
    const off = installPlanBridge(h.ctx, vi.fn())
    expect(h.register).toHaveBeenCalledOnce()
    expect(h.feed.listeners.size).toBe(0)
    off()
  })

  it('has bounded optional retries and cannot register after disposal', () => {
    const h = harness()
    delete h.services.sidebarRight
    const queued: Array<() => void> = []
    const off = installPlanBridge(h.ctx, (fn) => queued.push(fn))
    for (let i = 0; i < queued.length; i++) queued[i]()
    expect(queued).toHaveLength(14)
    off()
    h.services.sidebarRight = h.service
    queued[0]()
    expect(h.register).not.toHaveBeenCalled()
  })
})

describe('official plan resource transfer', () => {
  it.each([false, true])('closes the transfer tab only after editor readiness=%s', async (ok) => {
    vi.mocked(requestOpen).mockResolvedValueOnce(ok)
    const h = harness(), close = vi.fn()
    const off = installPlanBridge(h.ctx, vi.fn())
    h.body()({ sessionId: 's', useTabInfo: () => ({ tab: { navigation: { address: 'dsh-resource://plan/s/c', revision: 1 }, actions: { close } } }),
      useResource: () => ({ status: 'live', value: { markdown: '# 计划\n正文' } }) })
    const cleanup = hooks.effects[0]()
    await Promise.resolve()
    expect(close).toHaveBeenCalledTimes(ok ? 1 : 0)
    expect(requestOpen).toHaveBeenCalledWith(null, undefined, undefined, 's', expect.objectContaining({ preview: true, plan: { address: 'dsh-resource://plan/s/c', markdown: '# 计划\n正文', title: '计划' } }))
    if (typeof cleanup === 'function') cleanup()
    off()
  })
  it('reads transient review params and explicitly falls back to native kind without re-claiming', () => {
    const h = harness(), close = vi.fn()
    const off = installPlanBridge(h.ctx, vi.fn())
    const params = { planReview: { markdown: '# 待审批\n完整计划' } }
    const tree = h.body()({ sessionId: 's', useTabInfo: () => ({ tab: { navigation: { address: 'dsh-resource://plan-review/s/r', revision: 1, params }, actions: { close } } }), useResource: () => ({ status: 'none' }) })
    const cleanup = hooks.effects[0]()
    expect(vi.mocked(requestOpen).mock.calls[0][4]!.plan!.title).toBe('待审批')
    tree.children[1].props.onClick()
    expect(h.original).toHaveBeenCalledWith('dsh-resource://plan-review/s/r', { kind: 'plan', params })
    expect(close).toHaveBeenCalledOnce()
    if (typeof cleanup === 'function') cleanup()
    off()
  })
  it('cancels hidden transfers when their session leaves or the plugin unloads', async () => {
    let complete!: (ok: boolean) => void
    vi.mocked(requestOpen).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
    const h = harness(), close = vi.fn()
    const off = installPlanBridge(h.ctx, vi.fn())
    h.body()({ sessionId: 's', useTabInfo: () => ({ tab: { navigation: { address: 'dsh-resource://plan/s/c', revision: 1 }, actions: { close } } }), useResource: () => ({ status: 'live', value: { markdown: '# Plan' } }) })
    hooks.effects[0]()
    const signal = vi.mocked(requestOpen).mock.calls[0][4]!.signal!
    h.list.publish(h.list.getSnapshot())
    expect(signal.aborted).toBe(false)
    h.scope.publish({ key: 'other' })
    expect(signal.aborted).toBe(true)
    complete(true)
    await Promise.resolve()
    expect(close).not.toHaveBeenCalled()
    off()
  })

  it('keeps a cold-mount transfer alive when the editor hides its source tab', async () => {
    let complete!: (ok: boolean) => void
    vi.mocked(requestOpen).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
    const h = harness(), close = vi.fn()
    const off = installPlanBridge(h.ctx, vi.fn())
    h.body()({ sessionId: 's', useTabInfo: () => ({ tab: { navigation: { address: 'dsh-resource://plan/s/c', revision: 1 }, actions: { close } } }), useResource: () => ({ status: 'live', value: { markdown: '# Plan' } }) })
    const cleanup = hooks.effects[0]()
    if (typeof cleanup === 'function') cleanup()
    complete(true)
    await Promise.resolve()
    expect(close).toHaveBeenCalledOnce()
    off()
  })
})

describe('direct plan routing', () => {
  it('wraps the official resource entry and restores it on disposal', () => {
    const h = harness()
    const off = installPlanBridge(h.ctx, vi.fn())
    expect(h.service.openResource).not.toBe(h.original)
    off()
    expect(h.service.openResource).toBe(h.original)
  })
  it('opens review plans in the editor without creating a sidebar tab', () => {
    const h = harness()
    const off = installPlanBridge(h.ctx, vi.fn())
    h.service.openResource('dsh-resource://plan-review/s/r', { kind: 'plan', params: { planReview: { markdown: '# 待审批\n正文' } } })
    expect(h.original).not.toHaveBeenCalled()
    expect(h.service.openTab).not.toHaveBeenCalled()
    expect(requestOpen).toHaveBeenCalledWith(null, undefined, undefined, 's',
      expect.objectContaining({ preview: true, plan: expect.objectContaining({ address: 'dsh-resource://plan-review/s/r', title: '待审批' }) }))
    off()
  })
  it('keeps the manual native fallback outside the wrapper', () => {
    const h = harness(), close = vi.fn()
    const off = installPlanBridge(h.ctx, vi.fn())
    const params = { planReview: { markdown: '# 待审批\n完整计划' } }
    const tree = h.body()({ sessionId: 's', useTabInfo: () => ({ tab: { navigation: { address: 'dsh-resource://plan-review/s/r', revision: 1, params }, actions: { close } } }), useResource: () => ({ status: 'none' }) })
    hooks.effects[0]()
    tree.children[1].props.onClick()
    expect(h.original).toHaveBeenCalledOnce()
    off()
  })
})

describe('HTML 计划模式提交的计划仍能转进编辑器', () => {
  /** 造一条 exit_html_plan_mode 的 tool/call 窗口。 */
  function htmlPlanWindow(revision: number, callId: string, markdown: string): PlanWindow {
    const entries = [{ type: 'event', event: { type: 'tool/call', seq: revision, data: { callId, name: 'exit_html_plan_mode', arguments: JSON.stringify({ plan: markdown }) } } }]
    return { revision, entries, change: { kind: 'append', entries } }
  }

  it('结构化提交也转进编辑器并带上生成页路径', async () => {
    const h = harness()
    const off = installPlanBridge(h.ctx, vi.fn())
    const spec = { version: 1, title: '结构化计划', gains: ['能直接看计划。'], assignments: [{ role: '主 Agent', task: '写计划。', deliverable: '计划页。' }], claims: [{ claim: '结构化提交能打开。', blocks: [{ type: 'paragraph', text: '依据。' }] }] }
    const entries = [{ type: 'event', event: { type: 'tool/call', seq: 1, data: { callId: 'hs', name: 'exit_html_plan_mode', arguments: JSON.stringify({ slug: 'spec-plan', spec }) } } }]
    h.feed.publish({ revision: 1, entries, change: { kind: 'append', entries } })
    expect(requestOpen).toHaveBeenCalledWith(null, undefined, undefined, 's', expect.objectContaining({
      preview: true,
      plan: expect.objectContaining({ title: '计划：结构化计划', htmlPath: 'plans/spec-plan/plan.html', htmlPlanMode: true }),
    }))
    off()
  })

  it('官方资源读不到时，用会话窗口里的提交补出计划并转进编辑器', async () => {
    const h = harness()
    const off = installPlanBridge(h.ctx, vi.fn())
    h.feed.publish(htmlPlanWindow(10, 'hp', '# 计划：HTML\n正文'))
    vi.mocked(requestOpen).mockClear()

    const close = vi.fn()
    const address = 'dsh-resource://plan/s/hp'
    h.body()({
      sessionId: 's',
      useTabInfo: () => ({ tab: { navigation: { address, revision: 1 }, actions: { close } } }),
      // 官方资源提供方只认 exit_plan_mode：这里模拟 not-found。
      useResource: () => ({ status: 'failed' }),
    })
    const cleanup = hooks.effects[0]()
    await Promise.resolve()
    expect(requestOpen).toHaveBeenCalledWith(null, undefined, undefined, 's', expect.objectContaining({
      preview: true,
      plan: expect.objectContaining({ address, markdown: '# 计划：HTML\n正文', title: '计划：HTML', htmlPlanMode: true }),
    }))
    expect(close).toHaveBeenCalledOnce()
    if (typeof cleanup === 'function') cleanup()
    off()
  })
})
