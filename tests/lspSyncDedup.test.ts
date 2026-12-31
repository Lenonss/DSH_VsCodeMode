/** LSP 文档同步：同文本去重、同文件串行与缓存失效测试。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const rpcMock = vi.hoisted(() => vi.fn())
vi.mock('../src/client/rpc.js', () => ({ rpc: rpcMock, dbg: vi.fn() }))

import { closeDoc, refreshStatus, setLspSession, syncDoc } from '../src/client/monaco/lsp/lspClient.js'

const READY = [{ languageId: 'csharp', phase: 'ready' }]

/** 提取本轮 edrv.lsp.sync 调用。 */
function syncCalls() {
  return rpcMock.mock.calls.filter(([method]) => method === 'edrv.lsp.sync')
}

/** 提取本轮 edrv.lsp.sync 载荷。 */
function syncPayloads() {
  return syncCalls().map(([, payload]) => payload as { text: string; version: number })
}

/** 等待已完成 RPC 的后续微任务（串行队列恢复）。 */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
}

beforeEach(async () => {
  rpcMock.mockReset()
  rpcMock.mockImplementation(async (method: string) => {
    if (method === 'edrv.lsp.status') return { ok: true, servers: READY }
    return { ok: true }
  })
  setLspSession('dedup-test-' + Math.random())
  await refreshStatus(true)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('edrv.lsp.sync 去重与串行', () => {
  it('同一文本重复立即同步直接短路，不重复发 RPC 也不递增版本', async () => {
    await syncDoc('a.cs', 'same', true)
    await syncDoc('a.cs', 'same', true)
    expect(syncCalls()).toHaveLength(1)
    await syncDoc('a.cs', 'changed', true)
    expect(syncPayloads().map((p) => p.version)).toEqual([1, 2])
  })

  it('去抖合并后内容与已同步文本相同则跳过发送', async () => {
    vi.useFakeTimers()
    await syncDoc('a.cs', 'same', true)
    await syncDoc('a.cs', 'same')
    await vi.advanceTimersByTimeAsync(250)
    expect(syncCalls()).toHaveLength(1)
    await syncDoc('a.cs', 'next')
    await vi.advanceTimersByTimeAsync(250)
    expect(syncPayloads().map((p) => p.version)).toEqual([1, 2])
  })

  it('同文件并发同步串行排队，前一次未落地时后一次等待后再决定是否发送', async () => {
    const gates: Array<() => void> = []
    rpcMock.mockImplementation((method: string) => {
      if (method === 'edrv.lsp.status') return Promise.resolve({ ok: true, servers: READY })
      if (method === 'edrv.lsp.sync') {
        return new Promise((resolve) => { gates.push(() => resolve({ ok: true })) })
      }
      return Promise.resolve({ ok: true })
    })
    const first = syncDoc('a.cs', 'v1', true)
    const second = syncDoc('a.cs', 'v2', true)
    const duplicate = syncDoc('a.cs', 'v2', true)
    expect(syncCalls()).toHaveLength(1)
    expect(gates).toHaveLength(1)
    gates[0]!()
    await flushMicrotasks()
    expect(syncCalls()).toHaveLength(2)
    expect(syncPayloads().map((p) => p.version)).toEqual([1, 2])
    expect(gates).toHaveLength(2)
    gates[1]!()
    await Promise.all([first, second, duplicate])
    expect(syncCalls()).toHaveLength(2)
  })

  it('同步被拒后清掉去重缓存，同一文本下一次仍会重发', async () => {
    let reject = true
    rpcMock.mockImplementation(async (method: string) => {
      if (method === 'edrv.lsp.status') return { ok: true, servers: READY }
      if (method === 'edrv.lsp.sync') return reject ? { ok: false } : { ok: true }
      return { ok: true }
    })
    await syncDoc('a.cs', 'same', true)
    reject = false
    await syncDoc('a.cs', 'same', true)
    expect(syncPayloads().map((p) => p.version)).toEqual([1, 2])
  })

  it('同步 RPC 抛错同样清掉去重缓存，后续重试可送达', async () => {
    let fail = true
    rpcMock.mockImplementation(async (method: string) => {
      if (method === 'edrv.lsp.status') return { ok: true, servers: READY }
      if (method === 'edrv.lsp.sync') {
        if (fail) throw new Error('host offline')
        return { ok: true }
      }
      return { ok: true }
    })
    await syncDoc('a.cs', 'same', true)
    fail = false
    await syncDoc('a.cs', 'same', true)
    expect(syncPayloads().map((p) => p.version)).toEqual([1, 2])
  })
})

describe('去重缓存失效', () => {
  it('closeDoc 清掉该文件缓存，重开后同一文本会重新同步', async () => {
    await syncDoc('a.cs', 'same', true)
    closeDoc('a.cs')
    await syncDoc('a.cs', 'same', true)
    expect(syncPayloads().map((p) => p.version)).toEqual([1, 1])
  })

  it('切换 LSP 会话后同一文本重新同步，不沿用旧会话缓存', async () => {
    await syncDoc('a.cs', 'same', true)
    setLspSession('dedup-next-' + Math.random())
    await refreshStatus(true)
    await syncDoc('a.cs', 'same', true)
    expect(syncPayloads().map((p) => p.version)).toEqual([1, 1])
  })

  it('refreshStatus 见非 ready 服务器时清空缓存，全部 ready 时保留', async () => {
    await syncDoc('a.cs', 'same', true)
    let servers: Array<{ languageId: string; phase: string }> = READY
    rpcMock.mockImplementation(async (method: string) => {
      if (method === 'edrv.lsp.status') return { ok: true, servers }
      return { ok: true }
    })
    await refreshStatus(true)
    await syncDoc('a.cs', 'same', true)
    expect(syncCalls()).toHaveLength(1)
    servers = [{ languageId: 'csharp', phase: 'starting' }]
    await refreshStatus(true)
    await syncDoc('a.cs', 'same', true)
    expect(syncPayloads().map((p) => p.version)).toEqual([1, 2])
  })
})
