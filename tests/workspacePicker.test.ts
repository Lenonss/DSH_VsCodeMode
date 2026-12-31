/**
 * 无当前会话时的工作区选择编排测试：
 * 快照就绪判定、选项归一、轮询等待（注入时钟不真等）、ensureDraft 分支（无工作区/取消/成功/已有会话）。
 * 作者 ddj 2026-12-31
 */
import { describe, expect, it, vi } from 'vitest'
import { ensureDraft, isWsReady, waitWsReady, wsOptionsOf } from '../src/client/workspacePicker.js'
import type { WsOption } from '../src/client/workspacePicker.js'

const OPTIONS: WsOption[] = [
  { workspaceId: 'ws-a', path: 'D:/Work/A', title: '工作区 A' },
  { workspaceId: 'ws-b', path: 'D:/Work/B', title: '工作区 B' },
]

describe('isWsReady', () => {
  it('phase 缺省视为就绪（兼容旧宿主/旧 mock），显式 pending 未就绪', () => {
    expect(isWsReady(undefined)).toBe(true)
    expect(isWsReady({})).toBe(true)
    expect(isWsReady({ phase: 'ready' })).toBe(true)
    expect(isWsReady({ phase: 'pending' })).toBe(false)
  })
})

describe('wsOptionsOf', () => {
  it('过滤非法项，title 缺失回落路径', () => {
    const options = wsOptionsOf({
      items: [
        { workspaceId: 'ws-a', path: 'D:/Work/A', title: 'A' },
        { workspaceId: '', path: 'D:/Work/B' },
        { workspaceId: 'ws-c' },
        { workspaceId: 'ws-d', path: 'D:/Work/D' },
      ],
    })
    expect(options).toEqual([
      { workspaceId: 'ws-a', path: 'D:/Work/A', title: 'A' },
      { workspaceId: 'ws-d', path: 'D:/Work/D', title: 'D:/Work/D' },
    ])
  })
})

describe('waitWsReady', () => {
  it('pending→ready：按间隔轮询到就绪即返回', async () => {
    let time = 0
    const sleeps: number[] = []
    let reads = 0
    const read = () => {
      reads += 1
      if (reads === 1) return { phase: 'pending', items: [] }
      return { phase: 'ready', items: [{ workspaceId: 'ws-a', path: 'D:/Work/A' }] }
    }
    const snapshot = await waitWsReady(read, {
      timeoutMs: 300,
      tickMs: 50,
      now: () => time,
      sleep: async (ms) => { sleeps.push(ms); time += ms },
    })
    expect(snapshot.phase).toBe('ready')
    expect(sleeps).toEqual([50])
    expect(reads).toBe(2)
  })

  it('一直 pending：到达超时返回最后快照，不抛错', async () => {
    let time = 0
    const sleeps: number[] = []
    const snapshot = await waitWsReady(() => ({ phase: 'pending', items: [] }), {
      timeoutMs: 300,
      tickMs: 100,
      now: () => time,
      sleep: async (ms) => { sleeps.push(ms); time += ms },
    })
    expect(snapshot.phase).toBe('pending')
    expect(sleeps).toEqual([100, 100, 100])
  })

  it('phase 缺省：立即返回，不进入轮询', async () => {
    const sleep = vi.fn(async () => {})
    const snapshot = await waitWsReady(() => ({ items: [{ workspaceId: 'ws-a', path: 'D:/Work/A' }] }), { sleep })
    expect(snapshot.items).toHaveLength(1)
    expect(sleep).not.toHaveBeenCalled()
  })
})

describe('ensureDraft', () => {
  it('已有当前会话：直接返回，不读工作区也不弹窗', async () => {
    const loadWorkspaces = vi.fn(async () => OPTIONS)
    const pickWorkspace = vi.fn(async () => 'ws-a')
    const createSession = vi.fn(async () => ({ ok: true, id: 's-new' }))
    const result = await ensureDraft({
      readScope: () => ({ sessionId: 's-cur', cwd: 'D:/Work/A' }),
      loadWorkspaces,
      pickWorkspace,
      createSession,
    })
    expect(result).toEqual({ id: 's-cur' })
    expect(loadWorkspaces).not.toHaveBeenCalled()
    expect(pickWorkspace).not.toHaveBeenCalled()
    expect(createSession).not.toHaveBeenCalled()
  })

  it('没有工作区：返回明确错误，不弹窗、不建会话', async () => {
    const pickWorkspace = vi.fn(async () => 'ws-a')
    const createSession = vi.fn(async () => ({ ok: true, id: 's-new' }))
    const result = await ensureDraft({
      readScope: () => ({ cwd: 'D:/Work/A' }),
      loadWorkspaces: async () => [],
      pickWorkspace,
      createSession,
    })
    expect(result).toEqual({ error: expect.stringContaining('没有已注册的工作区') })
    expect(pickWorkspace).not.toHaveBeenCalled()
    expect(createSession).not.toHaveBeenCalled()
  })

  it('弹窗列出工作区，选中后带 workspaceId 建会话', async () => {
    const picked: WsOption[][] = []
    const created: Array<{ cwd?: string; workspaceId: string }> = []
    const result = await ensureDraft({
      readScope: () => ({ cwd: 'D:/Work/B' }),
      loadWorkspaces: async () => OPTIONS,
      pickWorkspace: async (items) => { picked.push(items); return 'ws-b' },
      createSession: async (cwd, workspaceId) => { created.push({ cwd, workspaceId }); return { ok: true, id: 's-b' } },
    })
    expect(result).toEqual({ id: 's-b' })
    expect(picked).toEqual([OPTIONS])
    expect(created).toEqual([{ cwd: 'D:/Work/B', workspaceId: 'ws-b' }])
  })

  it('用户取消选择：返回中止错误，不建会话', async () => {
    const createSession = vi.fn(async () => ({ ok: true, id: 's-new' }))
    const result = await ensureDraft({
      readScope: () => ({ cwd: 'D:/Work/A' }),
      loadWorkspaces: async () => OPTIONS,
      pickWorkspace: async () => null,
      createSession,
    })
    expect(result).toEqual({ error: expect.stringContaining('取消') })
    expect(createSession).not.toHaveBeenCalled()
  })

  it('建会话失败：返回明确错误', async () => {
    const result = await ensureDraft({
      readScope: () => ({ cwd: 'D:/Work/A' }),
      loadWorkspaces: async () => OPTIONS,
      pickWorkspace: async () => 'ws-a',
      createSession: async () => ({ ok: false }),
    })
    expect(result).toEqual({ error: expect.stringContaining('新建会话失败') })
  })
})
