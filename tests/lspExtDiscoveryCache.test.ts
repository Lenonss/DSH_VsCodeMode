/** 扩展管理成功后同步失效 DAP 适配器发现缓存测试。 */
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  clearDiscoveryCache: vi.fn(),
  installVsixFile: vi.fn(),
  installFromMarket: vi.fn(),
  listInstalled: vi.fn(),
  uninstall: vi.fn(),
  updateExtension: vi.fn(),
}))

vi.mock('../src/dap/discovery.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/dap/discovery.js')>()
  return { ...actual, clearDiscoveryCache: mocks.clearDiscoveryCache }
})

vi.mock('../src/lsp/extmgr.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lsp/extmgr.js')>()
  return {
    ...actual,
    installVsixFile: mocks.installVsixFile,
    installFromMarket: mocks.installFromMarket,
    listInstalled: mocks.listInstalled,
    uninstall: mocks.uninstall,
    updateExtension: mocks.updateExtension,
  }
})

import { createLspRpc } from '../src/lsp/rpc.js'

type ExtHandler = (args: any) => Promise<any>
let handlers: Record<string, ExtHandler>

function call(name: string, args: Record<string, unknown> = {}): Promise<any> {
  return handlers[name]!(args)
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.listInstalled.mockReturnValue([])
  const rpc = createLspRpc({
    ctx: {} as any,
    pluginConfig: {},
    manager: {} as any,
    home: join(tmpdir(), 'dsh-vscodemode-ext-cache-test'),
  })
  handlers = rpc.handlers as Record<string, ExtHandler>
})

describe('edrv.lsp.ext.* 清空适配器发现缓存', () => {
  it('安装/卸载/更新成功都会调用 clearDiscoveryCache', async () => {
    mocks.installVsixFile.mockResolvedValue({ id: 'x.adapter-1.0.0' })
    expect(await call('edrv.lsp.ext.install', { vsixPath: 'fixture.vsix' })).toEqual({ ok: true, extension: { id: 'x.adapter-1.0.0' } })
    expect(mocks.clearDiscoveryCache).toHaveBeenCalledTimes(1)

    mocks.installFromMarket.mockResolvedValue({ id: 'x.adapter-1.1.0' })
    expect(await call('edrv.lsp.ext.install', { namespace: 'x', name: 'adapter', version: '1.1.0' })).toEqual({ ok: true, extension: { id: 'x.adapter-1.1.0' } })
    expect(mocks.clearDiscoveryCache).toHaveBeenCalledTimes(2)

    mocks.uninstall.mockReturnValue(true)
    expect(await call('edrv.lsp.ext.uninstall', { id: 'x.adapter-1.0.0' })).toEqual({ ok: true })
    expect(mocks.clearDiscoveryCache).toHaveBeenCalledTimes(3)

    mocks.updateExtension.mockResolvedValue({ id: 'x.adapter-1.2.0' })
    expect(await call('edrv.lsp.ext.update', { id: 'x.adapter-1.0.0' })).toEqual({ ok: true, extension: { id: 'x.adapter-1.2.0' }, updated: true })
    expect(mocks.clearDiscoveryCache).toHaveBeenCalledTimes(4)
  })

  it('安装失败或缺少安装源、卸载未命中、更新为最新/未安装/失败时不清缓存', async () => {
    expect(await call('edrv.lsp.ext.install', {})).toMatchObject({ ok: false })
    mocks.installVsixFile.mockRejectedValue(new Error('bad vsix'))
    expect(await call('edrv.lsp.ext.install', { vsixPath: 'bad.vsix' })).toMatchObject({ ok: false })
    mocks.installFromMarket.mockRejectedValue(new Error('network'))
    expect(await call('edrv.lsp.ext.install', { namespace: 'x', name: 'adapter' })).toMatchObject({ ok: false })

    mocks.uninstall.mockReturnValue(false)
    expect(await call('edrv.lsp.ext.uninstall', { id: 'missing' })).toMatchObject({ ok: false })

    mocks.updateExtension.mockResolvedValue(null)
    mocks.listInstalled.mockReturnValue([{ id: 'x.adapter-1.0.0' }])
    expect(await call('edrv.lsp.ext.update', { id: 'x.adapter-1.0.0' })).toMatchObject({ ok: true, updated: false })
    mocks.listInstalled.mockReturnValue([])
    expect(await call('edrv.lsp.ext.update', { id: 'missing' })).toMatchObject({ ok: false })
    mocks.updateExtension.mockRejectedValue(new Error('offline'))
    expect(await call('edrv.lsp.ext.update', { id: 'x.adapter-1.0.0' })).toMatchObject({ ok: false })

    expect(mocks.clearDiscoveryCache).not.toHaveBeenCalled()
  })
})
