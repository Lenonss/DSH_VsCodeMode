/**
 * lsp/providers.ts 发现纯函数测试（临时目录伪造扩展布局，不启动真实服务器）。
 * 覆盖：DotRush 发现与启动参数、DotRush 优先于 ms-Roslyn、皆未发现时的 reason、
 * LuaLS/Roslyn/OmniSharp 多版本并存取清单最高、candidatesFor 候选汇总、
 * dotnetWithRuntime 的运行时版本探测（注入候选目录）。
 * 作者 ddj 2026-09-03
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BUNDLED_EMMYLUA_VERSION, bundledEmmyLua, candidateCSharpServers, candidatesFor, dotnetCandidates, dotnetWithRuntime, findInPath, findSdkRoot, resolveCSharpProvider, resolveLuaProvider, sdkEnvOf, sdkVersionOf } from '../src/lsp/providers.js'

/** 本轮测试创建的临时 home（afterEach 统一清理）。 */
const homes: string[] = []

afterEach(() => {
  delete process.env.DSH_LSP_EXT_DIRS
  while (homes.length) rmSync(homes.pop()!, { recursive: true, force: true })
})

/** 建临时 home 并登记清理；同时把扫描列表覆盖为该 home 的 extensions 目录（隔离真实机器）。 */
function makeHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'dsh-lsp-test-'))
  homes.push(home)
  process.env.DSH_LSP_EXT_DIRS = join(home, 'dsh-vscode-mode', 'extensions')
  return home
}

/** 在临时 home 安装伪 DotRush 扩展（package.json + LanguageServer/DotRush.dll + runtimeconfig）。 */
function installDotRush(home: string, version = '26.9.244'): string {
  const extDir = join(home, 'dsh-vscode-mode', 'extensions', 'nromanov.dotrush-' + version)
  const lsDir = join(extDir, 'extension', 'bin', 'LanguageServer')
  mkdirSync(lsDir, { recursive: true })
  writeFileSync(join(extDir, 'package.json'), JSON.stringify({ publisher: 'nromanov', name: 'dotrush', version }))
  writeFileSync(join(lsDir, 'DotRush.dll'), 'fake')
  writeFileSync(join(lsDir, 'DotRush.runtimeconfig.json'), JSON.stringify({
    runtimeOptions: { framework: { name: 'Microsoft.NETCore.App', version: '10.0.0' } },
  }))
  return extDir
}

/** 在临时 home 安装伪 ms-dotnettools.csharp 扩展（.roslyn 服务器 dll + 清单）。 */
function installMsCSharp(home: string, version = '2.75.0'): string {
  const extDir = join(home, 'dsh-vscode-mode', 'extensions', 'ms-dotnettools.csharp-' + version)
  const roslynDir = join(extDir, '.roslyn')
  mkdirSync(roslynDir, { recursive: true })
  writeFileSync(join(extDir, 'package.json'), JSON.stringify({ publisher: 'ms-dotnettools', name: 'csharp', version }))
  writeFileSync(join(roslynDir, 'Microsoft.CodeAnalysis.LanguageServer.dll'), 'fake')
  return extDir
}

/** 在临时 home 安装伪 sumneko.lua 扩展（server/bin/lua-language-server 可执行占位，新布局）。 */
function installSumneko(home: string, version = '3.13.6'): string {
  const extDir = join(home, 'dsh-vscode-mode', 'extensions', 'sumneko.lua-' + version)
  const binDir = join(extDir, 'server', 'bin')
  mkdirSync(binDir, { recursive: true })
  writeFileSync(join(extDir, 'package.json'), JSON.stringify({ publisher: 'sumneko', name: 'lua', version }))
  writeFileSync(join(binDir, 'lua-language-server' + (process.platform === 'win32' ? '.exe' : '')), 'fake')
  return extDir
}

/** 在临时 home 安装伪 EmmyLua VS Code 扩展（tangzx.emmylua-* / server/emmylua_ls）。 */
function installEmmyLua(home: string, version = '0.9.41'): string {
  const extDir = join(home, 'dsh-vscode-mode', 'extensions', 'tangzx.emmylua-' + version)
  const serverDir = join(extDir, 'server')
  mkdirSync(serverDir, { recursive: true })
  writeFileSync(join(extDir, 'package.json'), JSON.stringify({ publisher: 'tangzx', name: 'emmylua', version }))
  const exe = join(serverDir, 'emmylua_ls' + (process.platform === 'win32' ? '.exe' : ''))
  writeFileSync(exe, 'fake')
  return exe
}

/** 造临时内置资源目录与 Windows x64 的假服务器文件，返回资源根与可执行路径。 */
function fakeBundled(): { assetsRoot: string; exe: string } {
  const assetsRoot = mkdtempSync(join(tmpdir(), 'dsh-lsp-bundled-'))
  homes.push(assetsRoot)
  const dir = join(assetsRoot, 'lsp', 'win32-x64')
  mkdirSync(dir, { recursive: true })
  const exe = join(dir, 'emmylua_ls.exe')
  writeFileSync(exe, 'fake')
  return { assetsRoot, exe }
}

/** 伪造一个 dotnet 根目录（含指定版本的 shared/Microsoft.NETCore.App），返回 dotnet 可执行路径。 */
function fakeDotnet(root: string, runtimes: string[]): string {
  for (const version of runtimes) mkdirSync(join(root, 'shared', 'Microsoft.NETCore.App', version), { recursive: true })
  return join(root, process.platform === 'win32' ? 'dotnet.exe' : 'dotnet')
}

describe('candidateCSharpServers', () => {
  it('发现 DotRush 扩展的服务器 dll 与版本', () => {
    const home = makeHome()
    installDotRush(home)
    const found = candidateCSharpServers(home)
    expect(found.dotrushDll).toContain('nromanov.dotrush-26.9.244')
    expect(found.dotrushDll).toContain(join('extension', 'bin', 'LanguageServer', 'DotRush.dll'))
    expect(found.dotrushVersion).toBe('26.9.244')
    expect(found.roslynDll).toBeUndefined()
    expect(found.omnisharpExe).toBeUndefined()
  })

  it('ms-Roslyn 与 DotRush 并存时均上报（优先级由 resolver 决定）', () => {
    const home = makeHome()
    installDotRush(home)
    installMsCSharp(home)
    const found = candidateCSharpServers(home)
    expect(found.roslynDll).toBeTruthy()
    expect(found.dotrushDll).toBeTruthy()
  })

  it('多版本 DotRush 并存时取清单版本最高者', () => {
    const home = makeHome()
    installDotRush(home, '26.9.244')
    installDotRush(home, '26.10.1')
    const found = candidateCSharpServers(home)
    expect(found.dotrushVersion).toBe('26.10.1')
    expect(found.dotrushDll).toContain('26.10.1')
  })

  it('多版本 ms-Roslyn 并存时取清单版本最高者', () => {
    const home = makeHome()
    installMsCSharp(home, '2.75.0')
    installMsCSharp(home, '2.98.1')
    const found = candidateCSharpServers(home)
    expect(found.roslynVersion).toBe('2.98.1')
    expect(found.roslynDll).toContain('2.98.1')
  })
})

describe('resolveLuaProvider 多版本发现', () => {
  it('多版本 sumneko.lua 并存时取清单版本最高者并标记 LuaLS', () => {
    const home = makeHome()
    installSumneko(home, '3.9.3')
    installSumneko(home, '3.13.6')
    const spec = resolveLuaProvider(undefined, home)
    expect(spec.kind).toBe('discover')
    expect(spec.argv[0]).toContain('3.13.6')
    expect(spec.providerName).toBe('LuaLS')
    expect(spec.version).toBe('3.13.6')
  })

  it('未发现任何服务器 → none（PATH 命中除外）', () => {
    const spec = resolveLuaProvider(undefined, makeHome())
    if (spec.kind === 'none') {
      expect(spec.ready).toBe(false)
      expect(spec.reason).toContain('lua-language-server')
    } else {
      // 本机 PATH 恰有 lua-language-server 时走 discover 分支
      expect(spec.kind).toBe('discover')
      expect(spec.ready).toBe(true)
    }
  })
})

describe('resolveLuaProvider 三种显式方案', () => {
  it('内置方案只认随包二进制：存在时返回 bundled，缺失时不回退本机扩展', () => {
    const home = makeHome()
    installEmmyLua(home)
    const { assetsRoot, exe } = fakeBundled()
    const found = resolveLuaProvider({ mode: 'bundled' }, home, { assetsRoot, platform: 'win32', arch: 'x64' })
    expect(found.kind).toBe('bundled')
    expect(found.ready).toBe(true)
    expect(found.argv).toEqual([exe])
    expect(found.version).toBe(BUNDLED_EMMYLUA_VERSION)
    expect(found.providerName).toBe('EmmyLua（内置）')

    const empty = mkdtempSync(join(tmpdir(), 'dsh-lsp-empty-'))
    homes.push(empty)
    const missing = resolveLuaProvider({ mode: 'bundled' }, home, { assetsRoot: empty, platform: 'win32', arch: 'x64' })
    expect(missing.kind).toBe('none')
    expect(missing.ready).toBe(false)
    expect(missing.reason).toContain('内置 EmmyLua 服务器文件缺失')
  })

  it('非 Windows x64 平台内置方案不可用并说明原因', () => {
    const { assetsRoot } = fakeBundled()
    const spec = resolveLuaProvider({ mode: 'bundled' }, makeHome(), { assetsRoot, platform: 'linux', arch: 'x64' })
    expect(spec.kind).toBe('none')
    expect(spec.reason).toContain('仅随 Windows x64')
  })

  it('未指定 mode 且内置可用时默认用内置，旧路径配置仍优先按自定义启动', () => {
    const home = makeHome()
    installSumneko(home, '3.13.6')
    const { assetsRoot, exe } = fakeBundled()
    const defaults = resolveLuaProvider(undefined, home, { assetsRoot, platform: 'win32', arch: 'x64' })
    expect(defaults.kind).toBe('bundled')
    expect(defaults.argv[0]).toBe(exe)

    const legacy = resolveLuaProvider({ path: exe }, home, { assetsRoot, platform: 'win32', arch: 'x64' })
    expect(legacy.kind).toBe('manual')
    expect(legacy.argv).toEqual([exe])
  })

  it('官方方案只选 LuaLS：EmmyLua 与内置同时存在也不回退，找不到时明确提示', () => {
    const home = makeHome()
    installEmmyLua(home)
    const { assetsRoot } = fakeBundled()
    const options = { assetsRoot, platform: 'win32', arch: 'x64' }
    if (!findInPath('lua-language-server' + (process.platform === 'win32' ? '.exe' : ''))) {
      const missing = resolveLuaProvider({ mode: 'official' }, home, options)
      expect(missing.kind).toBe('none')
      expect(missing.ready).toBe(false)
      expect(missing.reason).toContain('未发现官方 Lua LSP')
    }
    installSumneko(home, '3.13.6')
    const spec = resolveLuaProvider({ mode: 'official' }, home, options)
    expect(spec.kind).toBe('discover')
    expect(spec.providerName).toBe('LuaLS')
    expect(spec.argv[0]).toContain('sumneko.lua-3.13.6')
  })

  it('自定义方案接受路径、PATH 命令与参数，缺配置或路径不存在时不回退', () => {
    const home = makeHome()
    const { assetsRoot, exe } = fakeBundled()
    const options = { assetsRoot, platform: 'win32', arch: 'x64' }
    const byPath = resolveLuaProvider({ mode: 'custom', path: exe, args: ['--stdio', '--flag'] }, home, options)
    expect(byPath.kind).toBe('manual')
    expect(byPath.argv).toEqual([exe, '--stdio', '--flag'])

    const nodeName = basename(process.execPath)
    if (findInPath(nodeName)) {
      const byCommand = resolveLuaProvider({ mode: 'custom', command: nodeName, args: ['--version'] }, home, options)
      expect(byCommand.kind).toBe('manual')
      expect(byCommand.argv[1]).toBe('--version')
    }

    const empty = resolveLuaProvider({ mode: 'custom' }, home, options)
    expect(empty.kind).toBe('none')
    expect(empty.reason).toContain('未填写可执行文件路径或命令名')
    const missing = resolveLuaProvider({ mode: 'custom', path: join(home, 'nope.exe') }, home, options)
    expect(missing.kind).toBe('none')
    expect(missing.reason).toContain('路径不存在')
  })

  it('candidatesFor 汇总内置候选并标记当前选用者', () => {
    const { assetsRoot, exe } = fakeBundled()
    const spec = resolveLuaProvider({ mode: 'bundled' }, makeHome(), { assetsRoot, platform: 'win32', arch: 'x64' })
    const list = candidatesFor('lua', spec, makeHome(), { assetsRoot, platform: 'win32', arch: 'x64' })
    const builtin = list.find((item) => item.name === 'EmmyLua（内置）')
    expect(builtin?.path).toBe(exe)
    expect(builtin?.chosen).toBe(true)
    expect(bundledEmmyLua({ assetsRoot, platform: 'win32', arch: 'x64' })?.version).toBe(BUNDLED_EMMYLUA_VERSION)
  })
})

describe('candidatesFor', () => {
  it('Lua 候选含 LuaLS 最高版本并标记当前选用；不支持语言返回空', () => {
    const home = makeHome()
    installSumneko(home, '3.9.3')
    installSumneko(home, '3.13.6')
    const spec = resolveLuaProvider(undefined, home)
    const candidates = candidatesFor('lua', spec, home)
    const lua = candidates.find((c) => c.name.startsWith('LuaLS'))
    expect(lua).toBeTruthy()
    expect(lua?.version).toBe('3.13.6')
    expect(lua?.path).toContain('3.13.6')
    expect(lua?.chosen).toBe(true)
    expect(candidatesFor('rust', spec, home)).toEqual([])
  })

  it('C# 候选列出 Roslyn/DotRush，选用者唯一且命中 spec.argv', () => {
    const home = makeHome()
    installMsCSharp(home, '2.98.1')
    installDotRush(home, '26.9.244')
    const spec = resolveCSharpProvider(undefined, home)
    const candidates = candidatesFor('csharp', spec, home)
    const names = candidates.map((c) => c.name)
    expect(names.some((n) => n.includes('Roslyn'))).toBe(true)
    expect(names.some((n) => n.includes('DotRush'))).toBe(true)
    const chosen = candidates.filter((c) => c.chosen)
    if (dotnetWithRuntime(10)) {
      // 有满足 .NET 10 的 dotnet：DotRush 优先被选用（自带 sln 加载与反编译跳转），Roslyn 不标记
      expect(chosen).toHaveLength(1)
      expect(chosen[0]?.name).toContain('DotRush')
      expect(spec.argv).toContain(chosen[0]?.path)
    } else if (dotnetCandidates().length) {
      // 有 dotnet 但无 .NET 10：Roslyn 被选用
      expect(chosen).toHaveLength(1)
      expect(chosen[0]?.name).toContain('Roslyn')
      expect(spec.argv).toContain(chosen[0]?.path)
    } else {
      // 无 dotnet：两类候选都存在但无一可用（spec 为 none 且提示缺运行时）
      expect(chosen).toHaveLength(0)
      expect(spec.kind).toBe('none')
    }
  })

  it('手动配置命中同路径时仍可标记选用', () => {
    const home = makeHome()
    const extDir = installSumneko(home, '3.13.6')
    const bin = join(extDir, 'server', 'bin', 'lua-language-server' + (process.platform === 'win32' ? '.exe' : ''))
    const spec = resolveLuaProvider({ path: bin }, home)
    expect(spec.kind).toBe('manual')
    const candidates = candidatesFor('lua', spec, home)
    const lua = candidates.find((c) => c.name.startsWith('LuaLS'))
    expect(lua?.chosen).toBe(true)
  })
})

describe('resolveCSharpProvider', () => {
  it('仅有 DotRush：可运行时 argv=[dotnet, DotRush.dll] 无 --stdio；否则 none 并提示缺 .NET 10', () => {
    const home = makeHome()
    installDotRush(home)
    const spec = resolveCSharpProvider(undefined, home)
    if (dotnetWithRuntime(10)) {
      expect(spec.kind).toBe('discover')
      expect(spec.argv).toHaveLength(2)
      expect(spec.argv[1]).toContain('DotRush.dll')
      expect(spec.argv).not.toContain('--stdio')
      expect(spec.providerName).toBe('DotRush')
      expect(spec.version).toBe('26.9.244')
    } else {
      expect(spec.kind).toBe('none')
      expect(spec.ready).toBe(false)
      expect(spec.reason).toContain('.NET 10')
    }
  })

  it('DotRush 优先于 ms-Roslyn（本机有满足 .NET 10 的 dotnet 时）；否则回落 Roslyn', () => {
    const home = makeHome()
    installDotRush(home)
    installMsCSharp(home)
    const spec = resolveCSharpProvider(undefined, home)
    if (dotnetWithRuntime(10)) {
      expect(spec.kind).toBe('discover')
      expect(spec.argv[1]).toContain('DotRush.dll')
      expect(spec.providerName).toBe('DotRush')
    } else if (dotnetCandidates().length) {
      expect(spec.kind).toBe('discover')
      expect(spec.argv[1]).toContain('Microsoft.CodeAnalysis.LanguageServer.dll')
      expect(spec.argv[2]).toBe('--stdio')
    } else {
      expect(spec.kind).toBe('none')
    }
  })

  it('皆未发现：reason 提示 ms-dotnettools.csharp / DotRush 两类扩展', () => {
    const spec = resolveCSharpProvider(undefined, makeHome())
    expect(spec.ready).toBe(false)
    expect(spec.reason).toContain('未发现 ms-dotnettools.csharp / DotRush 扩展')
  })
})

describe('dotnetWithRuntime', () => {
  it('按大版本挑选满足运行时要求的 dotnet', () => {
    const rootA = makeHome()
    const rootB = makeHome()
    const dotnetA = fakeDotnet(join(rootA, 'dotnet-a'), ['9.0.10'])
    const dotnetB = fakeDotnet(join(rootB, 'dotnet-b'), ['8.0.13', '10.0.5'])
    expect(dotnetWithRuntime(10, [dotnetA, dotnetB])).toBe(dotnetB)
    expect(dotnetWithRuntime(9, [dotnetA, dotnetB])).toBe(dotnetA)
    expect(dotnetWithRuntime(11, [dotnetA, dotnetB])).toBeNull()
  })
})

describe('findSdkRoot / sdkEnvOf', () => {
  it('挑选含 sdk 目录的 dotnet 根并生成环境变量', () => {
    const rootA = makeHome()
    const rootB = makeHome()
    const noSdk = fakeDotnet(join(rootA, 'dotnet-a'), [])
    const withSdkRoot = join(rootB, 'dotnet-b')
    mkdirSync(join(withSdkRoot, 'sdk', '9.0.306'), { recursive: true })
    const withSdk = join(withSdkRoot, process.platform === 'win32' ? 'dotnet.exe' : 'dotnet')
    expect(findSdkRoot([noSdk, withSdk])).toBe(withSdkRoot)
    expect(sdkVersionOf(withSdkRoot)).toBe('9.0.306')
    const env = sdkEnvOf(withSdkRoot)
    expect(env.DOTNET_ROOT).toBe(withSdkRoot)
    expect(env.DOTNET_MSBUILD_SDK_RESOLVER_CLI_DIR).toBe(withSdkRoot)
    expect(env.DOTNET_SDK_PATH).toBe(join(withSdkRoot, 'sdk', '9.0.306'))
  })

  it('无 SDK 的候选返回 null / 空', () => {
    const root = makeHome()
    const noSdk = fakeDotnet(join(root, 'd'), [])
    expect(findSdkRoot([noSdk])).toBeNull()
    expect(sdkVersionOf(join(root, 'd'))).toBeNull()
  })
})
