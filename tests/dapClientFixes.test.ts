/** DAP 客户端 store 修复测试：unity attach 跳过进程枚举、调用栈帧自动选中。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const timers: Array<{ fn: () => void; ms: number }> = []
const rpcMock = vi.hoisted(() => vi.fn())
vi.mock('../src/client/rpc.js', () => ({ rpc: rpcMock }))

/** 最小浏览器环境桩（轮询定时器与事件派发）。 */
function stubBrowserEnv(): void {
  ;(globalThis as unknown as { window: unknown }).window = {
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  globalThis.setInterval = ((fn: () => void, ms: number) => {
    timers.push({ fn, ms })
    return timers.length
  }) as unknown as typeof setInterval
  globalThis.clearInterval = (() => {}) as unknown as typeof clearInterval
}

async function loadStore(): Promise<typeof import('../src/client/dap/store.js')['dapStore']> {
  return (await import('../src/client/dap/store.js')).dapStore
}

beforeEach(() => {
  vi.resetModules()
  rpcMock.mockReset()
  timers.length = 0
  stubBrowserEnv()
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('dapStore.start 附着配置', () => {
  it('unity attach 跳过 edrv.dap.processes，启动载荷不携带 pid', async () => {
    const unityConfig = { name: 'Unity', type: 'unity', request: 'attach', raw: {} }
    rpcMock.mockImplementation(async (method: string) => {
      if (method === 'edrv.dap.configs') return { ok: true, configs: [unityConfig], adapters: [] }
      if (method === 'edrv.dap.start') return { ok: true, phase: 'starting' }
      if (method === 'edrv.dap.poll') return { ok: true, state: { phase: 'starting', topFrame: null }, events: [], nextSeq: 1 }
      return { ok: true }
    })
    const dapStore = await loadStore()
    dapStore.setWorkspace('/workspace')
    await dapStore.ensureConfigs()
    await dapStore.start()
    expect(rpcMock.mock.calls.some(([method]) => method === 'edrv.dap.processes')).toBe(false)
    const startCall = rpcMock.mock.calls.find(([method]) => method === 'edrv.dap.start')
    expect(startCall?.[1]).toEqual({ config: unityConfig, workspacePath: '/workspace', pid: undefined })
    expect(dapStore.getSnapshot().phase).toBe('starting')
  })

  it('非 unity attach 无可用进程时保持 idle 并展示错误，不调用 edrv.dap.start', async () => {
    const attachConfig = { name: 'Lua Attach', type: 'emmylua_attach', request: 'attach', raw: {} }
    rpcMock.mockImplementation(async (method: string) => {
      if (method === 'edrv.dap.configs') return { ok: true, configs: [attachConfig], adapters: [] }
      if (method === 'edrv.dap.processes') return { ok: true, items: [] }
      return { ok: true }
    })
    const dapStore = await loadStore()
    dapStore.setWorkspace('/workspace')
    await dapStore.ensureConfigs()
    await dapStore.start()
    expect(rpcMock.mock.calls.some(([method]) => method === 'edrv.dap.processes')).toBe(true)
    expect(rpcMock.mock.calls.some(([method]) => method === 'edrv.dap.start')).toBe(false)
    const snap = dapStore.getSnapshot()
    expect(snap.phase).toBe('idle')
    expect(snap.error).toContain('未找到匹配进程')
  })
})

describe('dapStore.stackTrace 帧选中', () => {
  it('没有选中帧或选中帧不在新调用栈中时，自动选中首帧并通知订阅者', async () => {
    let frames: Array<{ id: number }> = [{ id: 2 }, { id: 5 }]
    rpcMock.mockImplementation(async (method: string) => method === 'edrv.dap.stackTrace' ? { ok: true, frames } : { ok: true })
    const dapStore = await loadStore()
    const versions: number[] = []
    dapStore.subscribe(() => versions.push(dapStore.getSnapshot().version))
    await dapStore.stackTrace()
    expect(dapStore.getSnapshot().selectedFrameId).toBe(2)
    expect(versions).toHaveLength(1)
    frames = [{ id: 5 }, { id: 2 }]
    await dapStore.stackTrace()
    expect(dapStore.getSnapshot().selectedFrameId).toBe(2)
    expect(versions).toHaveLength(1)
    frames = [{ id: 7 }, { id: 9 }]
    await dapStore.stackTrace()
    expect(dapStore.getSnapshot().selectedFrameId).toBe(7)
    expect(versions).toHaveLength(2)
  })

  it('选中帧仍存在时保持选中与顺序不变且不重复 emit；空表/失败不清空选中', async () => {
    let frames: Array<{ id: number }> = [{ id: 3 }, { id: 2 }]
    let fail = false
    rpcMock.mockImplementation(async (method: string) => {
      if (method !== 'edrv.dap.stackTrace') return { ok: true }
      if (fail) return { ok: false, error: 'not paused' }
      return { ok: true, frames }
    })
    const dapStore = await loadStore()
    await dapStore.stackTrace()
    expect(dapStore.getSnapshot().selectedFrameId).toBe(3)
    const afterFirst = dapStore.getSnapshot().version
    frames = [{ id: 2 }, { id: 3 }]
    const reordered = await dapStore.stackTrace()
    expect(reordered.map((f) => f.id)).toEqual([2, 3])
    expect(dapStore.getSnapshot().selectedFrameId).toBe(3)
    expect(dapStore.getSnapshot().version).toBe(afterFirst)
    frames = []
    expect(await dapStore.stackTrace()).toEqual([])
    expect(dapStore.getSnapshot().selectedFrameId).toBe(3)
    expect(dapStore.getSnapshot().version).toBe(afterFirst)
    fail = true
    expect(await dapStore.stackTrace()).toEqual([])
    expect(dapStore.getSnapshot().selectedFrameId).toBe(3)
  })
})
