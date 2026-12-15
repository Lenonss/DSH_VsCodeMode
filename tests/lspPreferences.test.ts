/**
 * LSP 用户配置持久化与 RPC 切换回归测试。
 * 覆盖：字段清洗、落盘重读、损坏/版本不符回落、并发保存顺序、写盘失败不切换、跨实例保留。
 * 作者 ddj 2026-12-15
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LSP_PREFERENCES_VERSION, lspPrefsStore, parseLspPrefs } from '../src/lsp/preferences.js'
import { mergeConfig, resolveProviderSpec, sanitizeLang } from '../src/lsp/config.js'
import { createLspRpc } from '../src/lsp/rpc.js'
import { lspConfigFile } from '../src/paths.js'

const homes: string[] = []

afterEach(() => {
  while (homes.length) rmSync(homes.pop()!, { recursive: true, force: true })
})

/** 建临时 home 并登记清理。 */
function makeHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'dsh-lsp-prefs-'))
  homes.push(home)
  return home
}

/** 在 home 里写一个假自定义服务器可执行文件。 */
function fakeServer(home: string): string {
  const exe = join(home, 'server.exe')
  writeFileSync(exe, 'fake')
  return exe
}

/** 最小 manager 桩：只记录 resetLanguage 调用，供 configUpdate 走完重检测。 */
function fakeManager(resets: string[]) {
  return {
    statusAll: () => [],
    resetLanguage: (lang: string) => { resets.push(lang) },
    reset: () => {},
    peek: () => undefined,
    acquire: () => { throw new Error('unexpected acquire') },
    release: () => {},
    releaseRoot: () => {},
    disposeAll: async () => {},
    onStatusChange: null,
  }
}

describe('lsp/config 字段清洗与合并', () => {
  it('保留合法 mode/args，丢弃非法 mode、空参数与超长参数', () => {
    const cleaned = sanitizeLang({
      enabled: true,
      mode: 'official',
      path: ' C:/x.exe ',
      args: ['--stdio', '', 42, 'a'.repeat(9000), 'b'.repeat(8192)],
    })
    expect(cleaned).toEqual({
      enabled: true,
      mode: 'official',
      path: ' C:/x.exe ',
      args: ['--stdio', 'b'.repeat(8192)],
    })
    expect(sanitizeLang({ mode: 'auto' })).toEqual({})
  })

  it('覆盖层按字段合并：覆盖 mode 不清掉组合配置里的 args', () => {
    const merged = mergeConfig(
      { lua: { mode: 'bundled', args: ['--stdio'] } },
      { lua: { mode: 'custom', path: 'C:/x.exe' } },
    )
    expect(merged.lua).toEqual({ mode: 'custom', path: 'C:/x.exe', args: ['--stdio'] })
  })

  it('resolveProviderSpec 把 mode 与 args 传到启动规格', () => {
    const home = makeHome()
    const exe = fakeServer(home)
    const spec = resolveProviderSpec({ languageServers: { lua: { mode: 'custom', path: exe, args: ['--stdio'] } } }, 'lua')
    expect(spec.kind).toBe('manual')
    expect(spec.argv).toEqual([exe, '--stdio'])
  })
})

describe('lsp/preferences 用户配置存储', () => {
  it('保存后重新加载，文件带版本号且不含空参数', async () => {
    const home = makeHome()
    const store = lspPrefsStore(home)
    expect(store.load()).toEqual({})
    const exe = fakeServer(home)
    await store.save({
      lua: { enabled: true, mode: 'custom', path: exe, args: ['--stdio', ''] },
      csharp: { path: exe, mode: undefined },
    })
    const file = lspConfigFile(home)
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    expect(raw).toEqual({
      version: LSP_PREFERENCES_VERSION,
      languageServers: {
        lua: { enabled: true, mode: 'custom', path: exe, args: ['--stdio'] },
        csharp: { path: exe },
      },
    })
    expect(store.load()).toEqual({
      lua: { enabled: true, mode: 'custom', path: exe, args: ['--stdio'] },
      csharp: { path: exe },
    })
    expect(readdirSync(dirname(file))).toEqual(['lsp.json'])
  })

  it('损坏 JSON 回落空配置并告警，版本不符按空配置处理', () => {
    const home = makeHome()
    const file = lspConfigFile(home)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, '{bad json')
    const warnings: string[] = []
    const store = lspPrefsStore(home, (line) => warnings.push(line))
    expect(store.load()).toEqual({})
    expect(warnings[0]).toContain('LSP 用户配置读取失败')

    writeFileSync(file, JSON.stringify({ version: 99, languageServers: { lua: { mode: 'official' } } }))
    expect(parseLspPrefs(readFileSync(file, 'utf8'))).toEqual({})
  })

  it('并发保存按调用顺序串行落盘，最后一次保存生效', async () => {
    const home = makeHome()
    const store = lspPrefsStore(home)
    await Promise.all([
      store.save({ lua: { mode: 'custom', path: 'C:/first.exe' } }),
      store.save({ lua: { mode: 'official' } }),
      store.save({ lua: { mode: 'bundled' } }),
    ])
    expect(store.load().lua).toEqual({ mode: 'bundled' })
  })
})

describe('edrv.lsp.configUpdate 持久化与切换', () => {
  it('保存成功才重置该语言并跨 RPC 实例保留', async () => {
    const home = makeHome()
    const exe = fakeServer(home)
    const resets: string[] = []
    const rpc = createLspRpc({
      ctx: {} as never,
      pluginConfig: { languageServers: { lua: { mode: 'bundled' } } },
      manager: fakeManager(resets) as never,
      home,
    })
    const res = await rpc.handlers['edrv.lsp.configUpdate']!({
      languageId: 'lua', mode: 'custom', path: exe, args: ['--stdio'],
    })
    expect(res.ok).toBe(true)
    expect(resets).toEqual(['lua'])
    const saved = JSON.parse(readFileSync(lspConfigFile(home), 'utf8'))
    expect(saved.languageServers.lua).toEqual({ mode: 'custom', path: exe, args: ['--stdio'] })

    const next = createLspRpc({
      ctx: {} as never,
      pluginConfig: {},
      manager: fakeManager([]) as never,
      home,
    })
    const got = await next.handlers['edrv.lsp.configGet']!({})
    expect(got.ok).toBe(true)
    expect((got as { config: { lua?: unknown } }).config.lua).toEqual({ mode: 'custom', path: exe, args: ['--stdio'] })
  })

  it('写盘失败时返回错误，不替换内存配置也不重置服务器', async () => {
    const home = makeHome()
    const root = join(home, 'dsh-vscode-mode')
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'config'), 'not a directory')
    const resets: string[] = []
    const rpc = createLspRpc({
      ctx: {} as never,
      pluginConfig: { languageServers: { lua: { mode: 'bundled' } } },
      manager: fakeManager(resets) as never,
      home,
    })
    const res = await rpc.handlers['edrv.lsp.configUpdate']!({ languageId: 'lua', mode: 'official' })
    expect(res.ok).toBe(false)
    expect((res as { error?: string }).error).toContain('配置保存失败')
    expect(resets).toEqual([])
    const got = await rpc.handlers['edrv.lsp.configGet']!({})
    expect((got as { config: { lua?: unknown } }).config.lua).toEqual({ mode: 'bundled' })
  })

  it('非法 mode 与非 Lua 方案请求被拒绝，不落盘也不重置', async () => {
    const home = makeHome()
    const resets: string[] = []
    const rpc = createLspRpc({ ctx: {} as never, pluginConfig: {}, manager: fakeManager(resets) as never, home })
    const bad = await rpc.handlers['edrv.lsp.configUpdate']!({ languageId: 'lua', mode: 'auto' as never })
    expect(bad.ok).toBe(false)
    expect((bad as { error?: string }).error).toContain('无效的 Lua 解析方案')
    const wrongLang = await rpc.handlers['edrv.lsp.configUpdate']!({ languageId: 'csharp', mode: 'official' })
    expect(wrongLang.ok).toBe(false)
    expect((wrongLang as { error?: string }).error).toContain('只有 Lua 支持')
    expect(resets).toEqual([])
    expect(existsSync(lspConfigFile(home))).toBe(false)
  })

  it('C# 配置同样持久化，且不要求 Lua 的 mode', async () => {
    const home = makeHome()
    const exe = fakeServer(home)
    const resets: string[] = []
    const rpc = createLspRpc({ ctx: {} as never, pluginConfig: {}, manager: fakeManager(resets) as never, home })
    const res = await rpc.handlers['edrv.lsp.configUpdate']!({ languageId: 'csharp', path: exe })
    expect(res.ok).toBe(true)
    expect(resets).toEqual(['csharp'])
    expect(JSON.parse(readFileSync(lspConfigFile(home), 'utf8')).languageServers.csharp).toEqual({ path: exe })
  })
})
