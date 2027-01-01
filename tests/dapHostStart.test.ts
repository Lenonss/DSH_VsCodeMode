/** edrv.dap.start 宿主侧附着进程解析测试：unity attach 不应被进程枚举拦截。 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  start: vi.fn(),
  dispose: vi.fn(),
  resolveAdapterSpec: vi.fn(),
  listProcesses: vi.fn(),
}))

vi.mock('../src/dap/manager.js', () => ({
  DapSession: class {
    start = mocks.start
    dispose = mocks.dispose
  },
}))

vi.mock('../src/dap/provider.js', () => ({ resolveAdapterSpec: mocks.resolveAdapterSpec }))

vi.mock('../src/dap/processList.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/dap/processList.js')>()
  return { ...actual, listProcesses: mocks.listProcesses }
})

import { createDapRpc } from '../src/dap/rpc.js'

const SPEC = { type: 'test', command: 'adapter', args: [], extensionPath: '/extension', extensionId: 'test.adapter', exts: [], detail: 'test' }
let start: (args: any) => Promise<any>

beforeEach(() => {
  vi.clearAllMocks()
  mocks.resolveAdapterSpec.mockReturnValue(SPEC)
  const { handlers, dispose } = createDapRpc({} as any)
  dispose()
  start = handlers['edrv.dap.start'] as (args: any) => Promise<any>
})

describe('edrv.dap.start 附着解析', () => {
  it('unity attach 无 pid/processId 时不枚举进程，直接启动会话', async () => {
    const config = { name: 'Unity', type: 'unity', request: 'attach', raw: {} }
    const result = await start({ config, workspacePath: '/workspace' })
    expect(result).toEqual({ ok: true, phase: 'starting' })
    expect(mocks.listProcesses).not.toHaveBeenCalled()
    expect(mocks.start).toHaveBeenCalledTimes(1)
    expect(mocks.start).toHaveBeenCalledWith(SPEC, config, '/workspace', undefined)
  })

  it('非 unity attach 无 pid 时仍解析进程，0 命中返回错误且不启动会话', async () => {
    const config = { name: 'Lua Attach', type: 'emmylua_attach', request: 'attach', raw: {} }
    mocks.listProcesses.mockResolvedValue([])
    const result = await start({ config, workspacePath: '/workspace' })
    expect(result).toEqual({ ok: false, error: '未找到匹配进程：(空)' })
    expect(mocks.listProcesses).toHaveBeenCalledTimes(1)
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('非 unity attach 唯一命中时把解析到的 pid 传给会话', async () => {
    const config = { name: 'Lua Attach', type: 'emmylua_attach', request: 'attach', raw: {}, processName: 'Unity' }
    mocks.listProcesses.mockResolvedValue([{ pid: 4321, title: 'Unity - Game', path: 'C:/Unity/Unity.exe', name: 'Unity.exe' }])
    const result = await start({ config, workspacePath: '/workspace' })
    expect(result).toEqual({ ok: true, phase: 'starting' })
    expect(mocks.start).toHaveBeenCalledWith(SPEC, config, '/workspace', 4321)
  })
})
