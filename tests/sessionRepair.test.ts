/**
 * 会话自动补挂测试：启动扫描、目录匹配、跳过规则、失败隔离与 session/created 监听。
 * 作者 ddj 2026年12月31号
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installRepair } from '../src/sessionRepair.js'
import { log } from '../src/log.js'

vi.mock('../src/log.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() } }))

interface FakeWorkspaceRow {
  id: string
  path: string
  title?: string
  sessionIds?: string[]
  accounts?: string[]
  failAttach?: boolean
}

interface FakeSession {
  id: string
  header?: unknown
}

/**
 * 构造工作区注册表替身：记录 attach 调用，支持模拟已挂列表与 attach 失败。
 * @author ddj 2026年12月31号
 * @param rows 工作区配置
 * @param archived 官方归档会话 id
 * @returns 可交给 listWorkspaceRows 与 registryFlags 的注册表
 */
function makeRegistry(rows: FakeWorkspaceRow[], archived: string[] = []) {
  const directories = new Map<string, string>()
  const workspaces = rows.map((row) => {
    const environmentId = 'env-' + row.id
    directories.set(environmentId, row.path)
    const sessionIds = [...(row.sessionIds ?? [])]
    const accounts = new Set(row.accounts ?? [])
    const attached: string[] = []
    return {
      id: row.id,
      title: row.title ?? '',
      defaultEnvironmentId: environmentId,
      get sessionIds() { return sessionIds },
      attached,
      accounts: (id: string) => accounts.has(id) || sessionIds.includes(id),
      async attachSession(id: string) {
        attached.push(id)
        if (row.failAttach) throw new Error('attach failed')
        if (!sessionIds.includes(id)) sessionIds.unshift(id)
      },
    }
  })
  return {
    archivedSessionIds: archived,
    workspaces,
    list: () => workspaces,
    environments: { mainDirectory: (id: string) => directories.get(id) },
  }
}

interface CtxInput {
  registry?: unknown
  headers?: unknown[]
  persistenceError?: boolean
  live?: FakeSession[]
}

/**
 * 构造最小宿主上下文：提供按名取服务与 session/created 事件钩子。
 * @author ddj 2026年12月31号
 * @param input 服务替身配置
 * @returns 上下文、事件钩子表与触发函数
 */
function makeCtx(input: CtxInput = {}) {
  const hooks = new Map<string, (...args: any[]) => void>()
  const services: Record<string, unknown> = {}
  if (input.registry !== undefined) services.workspaceRegistry = input.registry
  if (input.headers !== undefined || input.persistenceError) {
    services.sessionPersistence = {
      list: async () => {
        if (input.persistenceError) throw new Error('persistence down')
        return (input.headers ?? []).map((header) => ({ header }))
      },
    }
  }
  const live = input.live ?? []
  if (input.live !== undefined) {
    services.sessions = {
      list: () => live,
      get: (id: string) => live.find((session) => session.id === id),
    }
  }
  const ctx = {
    get: (name: string) => services[name],
    on: (name: string, callback: (...args: any[]) => void) => {
      hooks.set(name, callback)
      return () => hooks.delete(name)
    },
  }
  return { ctx, hooks, emit: (name: string, ...args: unknown[]) => hooks.get(name)?.(...args) }
}

/** @author ddj 2026年12月31号 @param id 会话 id @param cwd 会话目录 @param extra 额外头字段 @returns 会话头。 */
function header(id: string, cwd?: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const value: Record<string, unknown> = { id, ...extra }
  if (cwd !== undefined) value.cwd = cwd
  return value
}

/** @author ddj 2026年12月31号 @returns 无；等待启动扫描输出汇总日志。 */
async function waitScan(): Promise<void> {
  await vi.waitFor(() => expect(vi.mocked(log.info)).toHaveBeenCalled())
}

describe('sessionRepair', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('精确目录命中：去尾斜杠与盘符大小写归一化', async () => {
    const registry = makeRegistry([{ id: 'ws-a', path: 'D:/ws/A/' }])
    const { ctx } = makeCtx({ registry, headers: [header('s-exact', 'd:/ws/a')] })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual(['s-exact'])
    dispose()
  })

  it('子目录命中：反斜杠与多级子目录', async () => {
    const registry = makeRegistry([{ id: 'ws-a', path: 'D:/ws/A' }])
    const { ctx } = makeCtx({ registry, headers: [header('s-sub', 'D:\\ws\\A\\packages\\x')] })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual(['s-sub'])
    dispose()
  })

  it('嵌套工作区取最长目录前缀', async () => {
    const registry = makeRegistry([
      { id: 'ws-root', path: 'D:/ws' },
      { id: 'ws-nested', path: 'D:/ws/A/sub' },
    ])
    const { ctx } = makeCtx({
      registry,
      headers: [
        header('s-other', 'D:/ws/A/other'),
        header('s-deep', 'D:/ws/A/sub/file'),
      ],
    })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual(['s-other'])
    expect(registry.workspaces[1].attached).toEqual(['s-deep'])
    dispose()
  })

  it('多个工作区共享同一主目录：归属不唯一时跳过，不抢挂', async () => {
    const registry = makeRegistry([
      { id: 'ws-a', path: 'D:/ws/A' },
      { id: 'ws-b', path: 'D:/ws/A' },
    ])
    const { ctx } = makeCtx({ registry, headers: [header('s-dup', 'D:/ws/A')] })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual([])
    expect(registry.workspaces[1].attached).toEqual([])
    dispose()
  })

  it('归档会话跳过', async () => {
    const registry = makeRegistry([{ id: 'ws-a', path: 'D:/ws/A' }], ['s-arch'])
    const { ctx } = makeCtx({ registry, headers: [header('s-arch', 'D:/ws/A')] })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual([])
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('跳过 1'))
    dispose()
  })

  it('子 Agent 会话跳过', async () => {
    const registry = makeRegistry([{ id: 'ws-a', path: 'D:/ws/A' }])
    const { ctx } = makeCtx({
      registry,
      headers: [
        header('s-origin', 'D:/ws/A', { origin: 'subagent' }),
        header('s-depth', 'D:/ws/A', { delegationDepth: 1 }),
        header('s-ok', 'D:/ws/A', { delegationDepth: 0 }),
      ],
    })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual(['s-ok'])
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('跳过 2'))
    dispose()
  })

  it('无 cwd 会话跳过', async () => {
    const registry = makeRegistry([{ id: 'ws-a', path: 'D:/ws/A' }])
    const { ctx } = makeCtx({
      registry,
      headers: [header('s-none'), header('s-blank', '  ')],
    })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual([])
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('跳过 2'))
    dispose()
  })

  it('无关目录与相似前缀跳过', async () => {
    const registry = makeRegistry([{ id: 'ws-a', path: 'D:/ws/A' }])
    const { ctx } = makeCtx({
      registry,
      headers: [
        header('s-sibling', 'D:/ws/AB'),
        header('s-other-drive', 'E:/other'),
        header('s-other', 'D:/ws/A2/x'),
      ],
    })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual([])
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('跳过 3'))
    dispose()
  })

  it('已挂会话跳过（sessionIds 与 accounts）', async () => {
    const registry = makeRegistry([
      { id: 'ws-a', path: 'D:/ws/A', sessionIds: ['s-list'], accounts: ['s-account'] },
    ])
    const { ctx } = makeCtx({
      registry,
      headers: [header('s-list', 'D:/ws/A'), header('s-account', 'D:/ws/A')],
    })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual([])
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('跳过 2'))
    dispose()
  })

  it('attach 失败只记日志且不影响其他会话', async () => {
    const registry = makeRegistry([
      { id: 'ws-bad', path: 'D:/bad', failAttach: true },
      { id: 'ws-ok', path: 'D:/ok' },
    ])
    const { ctx } = makeCtx({
      registry,
      headers: [header('s-bad', 'D:/bad'), header('s-ok', 'D:/ok')],
    })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual(['s-bad'])
    expect(registry.workspaces[1].attached).toEqual(['s-ok'])
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('会话自动补挂失败'))
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('失败 1'))
    expect(() => dispose()).not.toThrow()
  })

  it('session/created 直接使用会话头补挂', async () => {
    const registry = makeRegistry([{ id: 'ws-a', path: 'D:/ws/A' }])
    const { ctx, emit } = makeCtx({ registry, headers: [] })
    const dispose = installRepair(ctx)
    await waitScan()
    emit('session/created', { id: 's-new', header: header('s-new', 'D:/ws/A') })
    await vi.waitFor(() => expect(registry.workspaces[0].attached).toEqual(['s-new']))
    dispose()
    emit('session/created', { id: 's-after', header: header('s-after', 'D:/ws/A') })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(registry.workspaces[0].attached).toEqual(['s-new'])
  })

  it('session/created 无 header 时按 id 从 sessions 服务取', async () => {
    const registry = makeRegistry([{ id: 'ws-a', path: 'D:/ws/A' }])
    const live: FakeSession[] = []
    const { ctx, emit } = makeCtx({ registry, live })
    const dispose = installRepair(ctx)
    await waitScan()
    live.push({ id: 's-live', header: header('s-live', 'D:/ws/A') })
    emit('session/created', { id: 's-live' })
    await vi.waitFor(() => expect(registry.workspaces[0].attached).toEqual(['s-live']))
    dispose()
  })

  it('持久化列表失败时回落到 sessions 列表', async () => {
    const registry = makeRegistry([{ id: 'ws-a', path: 'D:/ws/A' }])
    const { ctx } = makeCtx({
      registry,
      persistenceError: true,
      live: [{ id: 's-fallback', header: header('s-fallback', 'D:/ws/A') }],
    })
    const dispose = installRepair(ctx)
    await waitScan()
    expect(registry.workspaces[0].attached).toEqual(['s-fallback'])
    dispose()
  })

  it('服务缺失时安全返回且不抛错', async () => {
    const ctx = { get: () => undefined }
    let dispose: () => void = () => {}
    expect(() => { dispose = installRepair(ctx) }).not.toThrow()
    await Promise.resolve()
    expect(() => dispose()).not.toThrow()
  })

  it('同一会话补挂进行中不重复 attach', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    const calls: string[] = []
    const sessionIds: string[] = []
    const workspace = {
      id: 'ws-a',
      title: 'A',
      defaultEnvironmentId: 'env-a',
      sessionIds,
      accounts: () => false,
      attachSession: async (id: string) => {
        calls.push(id)
        await gate
        sessionIds.push(id)
      },
    }
    const registry = {
      archivedSessionIds: [],
      list: () => [workspace],
      environments: { mainDirectory: () => 'D:/ws/A' },
    }
    const { ctx, emit } = makeCtx({ registry, headers: [header('s-slow', 'D:/ws/A')] })
    const dispose = installRepair(ctx)
    await vi.waitFor(() => expect(calls).toEqual(['s-slow']))
    emit('session/created', { id: 's-slow', header: header('s-slow', 'D:/ws/A') })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls).toEqual(['s-slow'])
    release()
    await waitScan()
    dispose()
  })
})
