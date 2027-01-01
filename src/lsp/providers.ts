/**
 * dsh-vscode-mode host — 语言服务器 provider 解析。
 * 优先级：手动配置 > extmgr 扩展源(Phase 2 挂载) > 自动发现(~/.vscode/extensions、
 * ~/.dsh/dsh-vscode-mode/extensions、PATH)。C# 自动发现覆盖 ms-dotnettools.csharp
 * （Roslyn/OmniSharp）与 DotRush（自带 DotRush.dll 服务器，需对应 .NET 运行时）。
 * 产物 LspProviderSpec：{ ready, argv, cwd, reason }，供 manager 启动服务器。
 * 作者 ddj 2026-08-27
 */
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, type Dirent } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { isAbsolute } from 'node:path'
import { extensionsRoot } from './extmgr.js'
import { assetsDirOf, dshHome, lspSpecCacheFile } from '../paths.js'
import type { LspCandidate } from '../shared/lsp.js'

/** provider 来源标记（与 shared/lsp.ts 的 status.source 一致）。 */
export type LspProviderKind = 'bundled' | 'extension' | 'discover' | 'manual' | 'none'

/** 插件随包的 EmmyLua 版本与目标平台（目前仅 Windows x64 包内置二进制）。 */
export const BUNDLED_EMMYLUA_VERSION = '0.25.1'
const BUNDLED_LUA_TARGET = 'win32-x64'

/** Lua 解析方案：内置 EmmyLua、官方 LuaLS、自定义 LSP。 */
export type LspLuaMode = 'bundled' | 'official' | 'custom'

/** 单语言启动配置（配置清洗后的有效字段）。 */
export interface LspLaunchConfig {
  mode?: LspLuaMode
  command?: string
  path?: string
  args?: string[]
}

/** provider 解析可选环境（测试可注入内置资源根与目标平台）。 */
export interface LuaResolveOptions {
  assetsRoot?: string
  platform?: string
  arch?: string
}

export interface LspProviderSpec {
  languageId: string
  kind: LspProviderKind
  argv: string[]
  cwd?: string
  env?: Record<string, string>
  /** 需自动配置的 .NET 运行时大版本（发现 DotRush 但缺运行时时设置，见 dotnetProvision.ts）。 */
  provisionRuntime?: number
  ready: boolean
  reason?: string
  version?: string
  providerName?: string
}

/** 语言 → 扩展名（用于判断哪些文件触发该语言服务器）。 */
export const LSP_LANG_EXT: Record<string, string[]> = {
  lua: ['lua'],
  csharp: ['cs', 'csx'],
  // C/C++ 共用同一个 clangd：头文件一律按 C++ 归口，具体按 C 还是 C++ 解析由 clangd 依据文件扩展名决定
  cpp: ['c', 'cc', 'cpp', 'cxx', 'c++', 'h', 'hh', 'hpp', 'hxx', 'h++', 'inl', 'ipp', 'tpp', 'tcc'],
}

/** 平台目录名（LuaLS/OmniSharp 的 server/bin/<平台>）。 */
export function platformServerDir(platform = process.platform): string {
  if (platform === 'win32') return 'Windows'
  if (platform === 'darwin') return 'macOS'
  return 'Linux'
}

/** exe 后缀（Windows 为 .exe）。 */
export function exeSuffix(platform = process.platform): string {
  return platform === 'win32' ? '.exe' : ''
}

/** 列出目录下匹配前缀的子目录（如 ~/.vscode/extensions/sumneko.lua-*）。 */
export function listMatchingDirs(dir: string, prefix: string): string[] {
  if (!existsSync(dir)) return []
  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    return []
  }
  return entries.filter((e) => e.isDirectory() && e.name.startsWith(prefix)).map((e) => join(dir, e.name))
}

/**
 * VSCode 扩展目录（~/.vscode/extensions、~/.vscode-server/extensions + extmgr 目录；无则空数组）。
 * 测试可用 DSH_LSP_EXT_DIRS（平台路径分隔符分隔）完全覆盖扫描列表，避免受真实机器扩展影响。
 * @author ddj 2026年09月03号
 */
export function vscodeExtensionsDirs(home = dshHome()): string[] {
  const override = process.env.DSH_LSP_EXT_DIRS
  if (override) {
    return override.split(sep === '\\' ? ';' : ':').map((dir) => dir.trim()).filter((dir) => dir && existsSync(dir))
  }
  const userHome = homedir()
  return [
    join(userHome, '.vscode', 'extensions'),
    join(userHome, '.vscode-server', 'extensions'),
    extensionsRoot(home),
  ].filter((dir) => existsSync(dir))
}

// --region 扩展源 provider 挂载点（extmgr 安装扩展后注册；kind=extension）
/** 扩展源 provider 注册表：languageId → 启动参数。 */
const extProviders = new Map<string, { argv: string[]; cwd?: string; version?: string }>()

/**
 * 注册扩展源 provider（extmgr 安装的 VSIX 扩展调用；覆盖/清除传空 argv 可注销）。
 * @author ddj 2026年08月27号
 * @param languageId 语言 id
 * @param argv 启动参数（argv[0] 为可执行）
 * @param cwd 工作目录
 * @param version 扩展版本（诊断展示）
 */
export function registerExtensionProvider(languageId: string, argv: string[], cwd?: string, version?: string): void {
  if (!argv.length) {
    extProviders.delete(languageId)
    return
  }
  extProviders.set(languageId, { argv, cwd, version })
}

/** 取扩展源 provider spec（未注册返回 null）。 */
export function extensionProviderFor(languageId: string): LspProviderSpec | null {
  const p = extProviders.get(languageId)
  if (!p || !p.argv.length) return null
  return { languageId, kind: 'extension', argv: p.argv, cwd: p.cwd, ready: true, version: p.version, providerName: '语言服务器扩展' }
}

/** 清空全部扩展源注册（插件卸载/扩展目录重建时）。 */
export function clearExtensionProviders(): void {
  extProviders.clear()
}
// --endregion

/** PATH 中查找可执行文件（不含扩展名校验，交由 spawn 报错）。 */
export function findInPath(name: string): string | null {
  const pathEnv = process.env.PATH ?? ''
  const exts = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : ['']
  for (const dir of pathEnv.split(sep === '\\' ? ';' : ':')) {
    if (!dir) continue
    for (const ext of exts) {
      const candidate = join(dir, name + ext)
      if (existsSync(candidate)) return candidate
    }
  }
  return null
}

/** dotnet 候选（PATH 命中 + 常见安装路径 + 用户级安装位置），仅保留真实存在者。 */
export function dotnetCandidates(): string[] {
  const localAppData = process.env.LOCALAPPDATA
  const out = [
    findInPath('dotnet'),
    'C:/Program Files/dotnet/dotnet.exe',
    'C:/Program Files (x86)/dotnet/dotnet.exe',
    localAppData ? join(localAppData, 'Microsoft', 'dotnet', 'dotnet.exe') : null,
  ]
  return out.filter((p): p is string => !!p && existsSync(p))
}

/** 查找 dotnet（PATH + 常见安装路径）。 */
export function findDotnet(): string | null {
  return dotnetCandidates()[0] ?? null
}

/**
 * 查找具备指定 .NET 运行时大版本的 dotnet（按 dotnetCandidates 顺序探测）。
 * @author ddj 2026年09月03号
 * @param minMajor 运行时最低大版本（如 10）
 * @param candidates dotnet 候选路径（缺省 dotnetCandidates()；测试可注入）
 * @returns 满足条件的 dotnet 路径；无满足者返回 null
 */
export function dotnetWithRuntime(minMajor: number, candidates: string[] = dotnetCandidates()): string | null {
  for (const dotnet of candidates) {
    const sharedDir = join(dirname(dotnet), 'shared', 'Microsoft.NETCore.App')
    let versions: string[] = []
    try {
      versions = readdirSync(sharedDir)
    } catch (error) {
      continue
    }
    const found = versions.some((name) => {
      const major = Number.parseInt(name.split('.')[0] ?? '', 10)
      return Number.isInteger(major) && major >= minMajor
    })
    if (found) return dotnet
  }
  return null
}

/**
 * 探测含 .NET SDK 的 dotnet 根目录（MSBuild 工程求值与 restore 需要，runtime-only 不够）。
 * @author ddj 2026年09月03号
 * @param candidates dotnet 候选路径（缺省 dotnetCandidates()；测试可注入）
 * @returns 含 SDK 的 dotnet 根目录；无则 null
 */
export function findSdkRoot(candidates: string[] = dotnetCandidates()): string | null {
  for (const dotnet of candidates) {
    const root = dirname(dotnet)
    if (sdkVersionOf(root)) return root
  }
  return null
}

/**
 * dotnet 根目录下最新 SDK 版本号（无 SDK 返回 null）。
 * @author ddj 2026年09月03号
 * @param root dotnet 根目录
 * @returns SDK 版本号
 */
export function sdkVersionOf(root: string): string | null {
  try {
    const versions = readdirSync(join(root, 'sdk')).filter((name) => /^\d+\.\d+/.test(name))
    if (!versions.length) return null
    return versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0] ?? null
  } catch (error) {
    return null
  }
}

/**
 * C# 服务器所需的 MSBuild 环境变量（SDK 解析 + restore 的 muxer 定位）。
 * @author ddj 2026年09月03号
 * @param sdkRoot 含 SDK 的 dotnet 根目录
 * @returns 环境变量表
 */
export function sdkEnvOf(sdkRoot: string): Record<string, string> {
  const version = sdkVersionOf(sdkRoot)
  const env: Record<string, string> = {
    DOTNET_ROOT: sdkRoot,
    DOTNET_MSBUILD_SDK_RESOLVER_CLI_DIR: sdkRoot,
  }
  if (version) env.DOTNET_SDK_PATH = join(sdkRoot, 'sdk', version)
  return env
}

/** 读扩展目录 package.json 的 version（读取失败不影响入口使用，返回 undefined）。
 * 导出供 dap/discovery 复用（扩展清单版本排序同口径，避免第二份实现）。 */
export function manifestVersionOf(extDir: string): string | undefined {
  try {
    const manifest = JSON.parse(readFileSync(join(extDir, 'package.json'), 'utf8')) as { version?: unknown }
    return typeof manifest.version === 'string' ? manifest.version : undefined
  } catch (error) {
    return undefined
  }
}

/**
 * 插件随包 EmmyLua 候选（assets/lsp/win32-x64/emmylua_ls.exe）。
 * 非 Windows x64 或文件缺失时返回 null；内置方案据此给出明确原因而不回退其他服务器。
 * @author ddj 2026年12月15号
 * @param options 资源根与平台覆盖（测试注入）
 * @returns 可执行路径与服务器版本；不可用返回 null
 */
export function bundledEmmyLua(options: LuaResolveOptions = {}): { path: string; version: string } | null {
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  if (platform + '-' + arch !== BUNDLED_LUA_TARGET) return null
  const root = options.assetsRoot ?? assetsDirOf(import.meta.url)
  const server = join(root, 'lsp', BUNDLED_LUA_TARGET, 'emmylua_ls.exe')
  return existsSync(server) ? { path: server, version: BUNDLED_EMMYLUA_VERSION } : null
}

/** EmmyLua 自动发现候选（tangzx.emmylua-* / server/emmylua_ls）。 */
export function candidateEmmyLua(home = dshHome()): { path: string; version?: string } | null {
  const candidates: { path: string; version?: string }[] = []
  for (const dir of vscodeExtensionsDirs(home)) {
    for (const extDir of listMatchingDirs(dir, 'tangzx.emmylua-')) {
      const server = join(extDir, 'server', 'emmylua_ls' + exeSuffix())
      if (!existsSync(server)) continue
      candidates.push({ path: server, version: manifestVersionOf(extDir) })
    }
  }
  candidates.sort((a, b) => (b.version ?? '').localeCompare(a.version ?? '', undefined, { numeric: true }) || a.path.localeCompare(b.path))
  return candidates[0] ?? null
}

/**
 * LuaLS 自动发现候选（VSCode 扩展目录 + extmgr 目录下 sumneko.lua-* 的 server/bin 可执行）。
 * 多版本并存时按清单版本降序、路径升序排序（与 EmmyLua/DotRush 发现的排序策略一致）。
 * @author ddj 2026年09月03号
 * @param home DSH home（缺省真实；测试可注入临时目录）
 * @returns 排序后的候选列表（首个为建议选用者）
 */
export function candidateLuaServers(home = dshHome()): { path: string; version?: string }[] {
  const plat = platformServerDir()
  const suffix = exeSuffix()
  const out: { path: string; version?: string }[] = []
  for (const dir of vscodeExtensionsDirs(home)) {
    for (const extDir of listMatchingDirs(dir, 'sumneko.lua-')) {
      const binDir = join(extDir, 'server', 'bin')
      const binName = 'lua-language-server' + suffix
      // 新布局（3.x 平台变体 vsix）：server/bin/xxx.exe；旧布局：server/bin/<平台>/xxx.exe
      const bin = existsSync(join(binDir, binName)) ? join(binDir, binName) : join(binDir, plat, binName)
      if (existsSync(bin) && !out.some((c) => c.path === bin)) out.push({ path: bin, version: manifestVersionOf(extDir) })
    }
  }
  return out.sort((a, b) => (b.version ?? '').localeCompare(a.version ?? '', undefined, { numeric: true }) || a.path.localeCompare(b.path))
}

/**
 * clangd 自动发现候选（PATH + Homebrew/系统/Xcode 工具链；首个为建议选用者）。
 * @author ddj 2026年11月17号
 * @returns 候选列表（去重、仅含存在的文件）
 */
export function candidateClangdServers(): { path: string; version?: string }[] {
  const suffix = exeSuffix()
  const out: string[] = []
  const push = (p: string | null | undefined) => {
    if (p && existsSync(p) && !out.includes(p)) out.push(p)
  }
  push(findInPath('clangd' + suffix))
  push('/opt/homebrew/opt/llvm/bin/clangd' + suffix)
  push('/opt/homebrew/bin/clangd' + suffix)
  push('/usr/local/opt/llvm/bin/clangd' + suffix)
  push('/usr/local/bin/clangd' + suffix)
  push('/usr/bin/clangd' + suffix)
  // Xcode / CommandLineTools 自带 Apple clangd，无需额外安装
  push('/Library/Developer/CommandLineTools/usr/bin/clangd' + suffix)
  for (const xcode of ['/Applications/Xcode.app', '/Applications/Xcode-beta.app']) {
    push(xcode + '/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/clangd' + suffix)
  }
  return out.map((path) => ({ path }))
}

/**
 * clangd 启动环境：GUI 启动的 DSH 进程 PATH 往往不含 Homebrew / Xcode 工具链目录，
 * 而 clangd 需要调用系统 ld、clang 驱动与 xcrun，补上常见目录避免找不到。
 * @author ddj 2026年11月17号
 * @param clangdPath clangd 可执行文件绝对路径
 * @returns 需要覆盖的环境变量（无需补充时 undefined）
 */
function clangdLaunchEnv(clangdPath: string): Record<string, string> | undefined {
  const sepChar = sep === '\\' ? ';' : ':'
  const dirs = [dirname(clangdPath), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/Library/Developer/CommandLineTools/usr/bin']
  const current = process.env.PATH ?? ''
  const merged = [...new Set([...dirs, ...current.split(sepChar)].filter(Boolean))].join(sepChar)
  return merged === current ? undefined : { PATH: merged }
}

/** C# 服务器发现结果（ms-Roslyn / DotRush / OmniSharp + 系统 dotnet；各取清单版本最高者）。 */
export interface CSharpCandidates {
  roslynDll?: string
  roslynVersion?: string
  dotrushDll?: string
  dotrushVersion?: string
  omnisharpExe?: string
  dotnet?: string
}

/**
 * C# 自动发现候选：ms-dotnettools.csharp 的 Roslyn dll（需 dotnet）/ OmniSharp 可执行，
 * 以及 DotRush 扩展自带服务器（extension/bin/LanguageServer/DotRush.dll，需对应 .NET 运行时）。
 * 同类多版本并存时取清单版本最高者（与 EmmyLua/DotRush 发现的排序策略一致）。
 * @author ddj 2026年09月03号
 * @param home DSH home（缺省真实；测试可注入临时目录）
 * @returns 发现结果
 */
export function candidateCSharpServers(home = dshHome()): CSharpCandidates {
  const out: CSharpCandidates = {}
  /** 命中收集 → 清单版本降序取最高（平级按路径稳定排序）。 */
  const bestOf = (hits: { entry: string; version?: string }[]): { entry: string; version?: string } | null =>
    hits.sort((a, b) => (b.version ?? '').localeCompare(a.version ?? '', undefined, { numeric: true }) || a.entry.localeCompare(b.entry))[0] ?? null
  const roslynHits: { entry: string; version?: string }[] = []
  const omniHits: { entry: string; version?: string }[] = []
  const dotrushHits: { entry: string; version?: string }[] = []
  for (const dir of vscodeExtensionsDirs(home)) {
    for (const extDir of listMatchingDirs(dir, 'ms-dotnettools.csharp-')) {
      const version = manifestVersionOf(extDir)
      const roslyn = join(extDir, '.roslyn', 'Microsoft.CodeAnalysis.LanguageServer.dll')
      if (existsSync(roslyn)) roslynHits.push({ entry: roslyn, version })
      const omni = join(extDir, '.omnisharp', 'OmniSharp' + exeSuffix())
      if (existsSync(omni)) omniHits.push({ entry: omni, version })
    }
    for (const extDir of listMatchingDirs(dir, 'nromanov.dotrush-')) {
      const dll = join(extDir, 'extension', 'bin', 'LanguageServer', 'DotRush.dll')
      if (!existsSync(dll)) continue
      dotrushHits.push({ entry: dll, version: manifestVersionOf(extDir) })
    }
  }
  const roslynBest = bestOf(roslynHits)
  if (roslynBest) {
    out.roslynDll = roslynBest.entry
    out.roslynVersion = roslynBest.version
  }
  const omniBest = bestOf(omniHits)
  if (omniBest) out.omnisharpExe = omniBest.entry
  const dotrushBest = bestOf(dotrushHits)
  if (dotrushBest) {
    out.dotrushDll = dotrushBest.entry
    out.dotrushVersion = dotrushBest.version
  }
  const dotnet = findDotnet()
  if (dotnet) out.dotnet = dotnet
  return out
}

/**
 * 从服务器 dll 同目录的 *.runtimeconfig.json 解析所需 .NET 运行时大版本。
 * @author ddj 2026年09月03号
 * @param dllDir 服务器 dll 所在目录
 * @returns 运行时大版本；无清单或解析失败返回 null
 */
export function runtimeMajorOf(dllDir: string): number | null {
  try {
    for (const name of readdirSync(dllDir)) {
      if (!name.endsWith('.runtimeconfig.json')) continue
      const config = JSON.parse(readFileSync(join(dllDir, name), 'utf8')) as { runtimeOptions?: { framework?: { version?: unknown } } }
      const version = config.runtimeOptions?.framework?.version
      if (typeof version !== 'string') continue
      const major = Number.parseInt(version.split('.')[0] ?? '', 10)
      if (Number.isInteger(major)) return major
    }
  } catch (error) { /* 清单读取失败按无约束处理 */ }
  return null
}

/**
 * 解析 DotRush 启动参数：优先扩展内置 SDK dotnet，否则找满足其运行时大版本的 dotnet。
 * @author ddj 2026年09月03号
 * @param dll DotRush.dll 绝对路径
 * @returns argv 可直接启动；reason 为不可启动的原因
 */
function dotrushLaunch(dll: string): { argv: string[] } | { reason: string } {
  const sdkDotnet = join(dirname(dirname(dll)), 'Sdk', 'dotnet' + exeSuffix())
  const major = runtimeMajorOf(dirname(dll))
  const dotnet = existsSync(sdkDotnet) ? sdkDotnet : major !== null ? dotnetWithRuntime(major) : findDotnet()
  if (dotnet) return { argv: [dotnet, dll] }
  return { reason: 'DotRush 需 .NET ' + (major ?? '') + ' 运行时，未找到满足的 dotnet' }
}

/**
 * 手动配置归一化：path 指向可执行文件/目录，command 为可执行名（PATH 解析）。
 * 未配置时返回空 reason（由各 resolve 兜底输出语言相关安装指引文案）。
 * @author ddj 2026年08月27号
 */
export function manualSpec(manual: LspLaunchConfig | undefined): { argv: string[]; cwd?: string; ready: boolean; reason?: string } {
  if (!manual) return { argv: [], ready: false }
  const pathValue = typeof manual.path === 'string' && manual.path.trim() ? manual.path.trim() : ''
  const commandValue = typeof manual.command === 'string' && manual.command.trim() ? manual.command.trim() : ''
  if (!pathValue && !commandValue) return { argv: [], ready: false }
  const extraArgs = Array.isArray(manual.args)
    ? manual.args.filter((arg): arg is string => typeof arg === 'string' && arg.length > 0)
    : []
  if (pathValue) {
    if (!existsSync(pathValue)) return { argv: [], ready: false, reason: '路径不存在：' + pathValue }
    return { argv: [pathValue, ...extraArgs], ready: true }
  }
  const found = findInPath(commandValue)
  if (!found) return { argv: [], ready: false, reason: 'PATH 中找不到命令：' + commandValue }
  return { argv: [found, ...extraArgs], ready: true }
}

/**
 * 内置 EmmyLua 规格：只认随包二进制，缺失时不回退。
 * @author ddj 2026年12月15号
 * @param options 资源根与平台覆盖
 * @returns provider 规格
 */
function bundledLuaSpec(options: LuaResolveOptions): LspProviderSpec {
  const found = bundledEmmyLua(options)
  if (found) {
    return {
      languageId: 'lua',
      kind: 'bundled',
      argv: [found.path],
      ready: true,
      version: found.version,
      providerName: 'EmmyLua（内置）',
    }
  }
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const target = platform + '-' + arch
  const reason = target !== BUNDLED_LUA_TARGET
    ? '内置 EmmyLua 仅随 Windows x64 包分发；当前平台请选择官方 Lua LSP 或自定义 Lua LSP'
    : '内置 EmmyLua 服务器文件缺失：' + join(options.assetsRoot ?? assetsDirOf(import.meta.url), 'lsp', BUNDLED_LUA_TARGET, 'emmylua_ls.exe')
  return { languageId: 'lua', kind: 'none', argv: [], ready: false, reason }
}

/**
 * 官方 Lua LSP（LuaLS）规格：只找 LuaLS 扩展与 PATH，不借用 EmmyLua。
 * @author ddj 2026年12月15号
 * @param home DSH home
 * @returns provider 规格
 */
function officialLuaSpec(home: string): LspProviderSpec {
  const base = { languageId: 'lua' }
  const best = candidateLuaServers(home)[0]
  if (best) return { ...base, kind: 'discover', argv: [best.path], cwd: undefined, ready: true, version: best.version, providerName: 'LuaLS' }
  const inPath = findInPath('lua-language-server' + exeSuffix())
  if (inPath) return { ...base, kind: 'discover', argv: [inPath], ready: true, providerName: 'LuaLS' }
  return {
    ...base,
    kind: 'none',
    argv: [],
    ready: false,
    reason: '未发现官方 Lua LSP（LuaLS）；可在“市场”安装 sumneko.lua，或改选“自定义 Lua LSP”填写路径',
  }
}

/**
 * 自定义 Lua LSP 规格：路径优先、命令名走 PATH，启动参数原样追加。
 * @author ddj 2026年12月15号
 * @param manual 用户填写字段
 * @returns provider 规格
 */
function customLuaSpec(manual: LspLaunchConfig | undefined): LspProviderSpec {
  const resolved = manualSpec(manual)
  if (resolved.ready) {
    return {
      languageId: 'lua',
      kind: 'manual',
      argv: resolved.argv,
      cwd: resolved.cwd,
      ready: true,
      providerName: '自定义 Lua LSP',
    }
  }
  return {
    languageId: 'lua',
    kind: 'none',
    argv: [],
    ready: false,
    reason: resolved.reason ?? '自定义 Lua LSP 未填写可执行文件路径或命令名',
  }
}

/**
 * 解析 Lua provider：选定方案只用自己的来源，不隐式切换。
 * 未选方案时优先随包内置；内置不可用才回落旧的扩展/自动发现顺序，兼容升级前配置。
 * @author ddj 2026年08月27号 / 2026年12月15号
 * @param manual 启动配置（可含 mode/args）
 * @param home DSH home（缺省真实；测试可注入临时目录）
 * @param options 内置资源根与平台覆盖（测试注入）
 * @returns provider 规格
 */
export function resolveLuaProvider(
  manual?: LspLaunchConfig,
  home = dshHome(),
  options: LuaResolveOptions = {},
): LspProviderSpec {
  const base = { languageId: 'lua' }
  const mode = manual?.mode
  if (mode === 'bundled') return bundledLuaSpec(options)
  if (mode === 'official') return officialLuaSpec(home)
  if (mode === 'custom') return customLuaSpec(manual)
  if ((manual?.path && manual.path.trim()) || (manual?.command && manual.command.trim())) return customLuaSpec(manual)
  const bundled = bundledLuaSpec(options)
  if (bundled.ready) return bundled
  return resolveCached('lua', manual, home, (h) => {
    const ext = extensionProviderFor('lua')
    if (ext) return ext
    const emmy = candidateEmmyLua(h)
    if (emmy) return { ...base, kind: 'extension', argv: [emmy.path], ready: true, version: emmy.version, providerName: 'EmmyLua' }
    const best = candidateLuaServers(h)[0]
    if (best) return { ...base, kind: 'discover', argv: [best.path], cwd: undefined, ready: true, version: best.version, providerName: 'LuaLS' }
    const inPath = findInPath('lua-language-server' + exeSuffix())
    if (inPath) return { ...base, kind: 'discover', argv: [inPath], ready: true }
    return { ...base, kind: 'none', argv: [], ready: false, reason: '未发现 lua-language-server 或内置 EmmyLua（可安装 LuaLS 或手动指定路径）' }
  })
}

/**
 * 解析 C# provider（优先级：手动 > 扩展源 > 自动发现；DotRush 优先——自带 sln 加载与
 * 反编译跳转；Roslyn dll 需 dotnet，但无 C# Dev Kit 时不加载项目；或 OmniSharp）。
 * @author ddj 2026年08月27号
 * @param manual 手动配置
 * @param home DSH home（缺省真实；测试可注入临时目录）
 * @returns provider 规格
 */
export function resolveCSharpProvider(manual?: LspLaunchConfig, home = dshHome()): LspProviderSpec {
  const base = { languageId: 'csharp' }
  const manualResolved = manualSpec(manual ? { command: manual.command, path: manual.path } : undefined)
  if (manualResolved.ready) return { ...base, kind: 'manual', argv: manualResolved.argv, cwd: manualResolved.cwd, ready: true }
  return resolveCached('csharp', manual, home, (h) => {
    const ext = extensionProviderFor('csharp')
    if (ext) return ext
    const discovered = candidateCSharpServers(h)
    // SDK 环境注入：runtime-only 的 dotnet 会导致 MSBuild 求值/restore 退化
    const sdkRoot = findSdkRoot()
    const msbuildEnv = sdkRoot ? sdkEnvOf(sdkRoot) : undefined
    // DotRush 优先：其服务器从 cwd 自动发现 sln 并自行加载（restore/compile/索引），
    // 元数据符号可跳转反编译源码（实测 GameObject.Find → _decompiled_/UnityEngine.GameObject.cs）。
    // Roslyn（ms-dotnettools.csharp）依赖 C# Dev Kit 的 serviceBroker 加载 sln；
    // 无 Dev Kit 时即使发 solution/open 也不加载项目，references 不跨文件、元数据 definition 全空（实测 2026-10-19）。
    let dotrushReason: string | null = null
    let provisionMajor: number | undefined
    if (discovered.dotrushDll) {
      const major = runtimeMajorOf(dirname(discovered.dotrushDll))
      const launch = dotrushLaunch(discovered.dotrushDll)
      if ('argv' in launch) {
        return { ...base, kind: 'discover', argv: launch.argv, env: msbuildEnv, ready: true, version: discovered.dotrushVersion, providerName: 'DotRush' }
      }
      dotrushReason = launch.reason
      provisionMajor = major ?? undefined
    }
    if (discovered.roslynDll && discovered.dotnet) {
      return { ...base, kind: 'discover', argv: [discovered.dotnet, discovered.roslynDll, '--stdio'], env: msbuildEnv, ready: true }
    }
    if (discovered.omnisharpExe) {
      return { ...base, kind: 'discover', argv: [discovered.omnisharpExe, '--stdio'], ready: true }
    }
    const reasons: string[] = []
    if (dotrushReason) {
      reasons.push(dotrushReason)
    } else {
      if (!discovered.dotnet) reasons.push('未找到 dotnet')
      reasons.push('未发现 ms-dotnettools.csharp / DotRush 扩展')
    }
    return { ...base, kind: 'none', argv: [], ready: false, provisionRuntime: provisionMajor, reason: reasons.join('；') + '（可手动指定 Roslyn/OmniSharp 入口）' }
  })
}

/**
 * 解析 C/C++ provider（clangd）。
 *
 * 精准跳转依赖编译数据库：clangd 会从文件所在目录逐级向上找 compile_commands.json /
 * compile_flags.txt / .clangd。三者都没有时默认编译命令缺 -I，头文件解析失败会让跳转
 * 退化（实测 brpc 上会跳到无关行），因此建议在工程（或工作区）根放一份 .clangd 声明
 * include 目录。
 * @author ddj 2026年11月17号
 * @param manual 手动配置
 * @param home DSH home（缺省真实；测试可注入临时目录）
 * @returns provider 规格
 */
export function resolveClangdProvider(manual?: { command?: string; path?: string }, home = dshHome()): LspProviderSpec {
  const base = { languageId: 'cpp' }
  const manualResolved = manualSpec(manual)
  if (manualResolved.ready) {
    const exe = manualResolved.argv[0] ?? ''
    return { ...base, kind: 'manual', argv: manualResolved.argv, cwd: manualResolved.cwd, env: clangdLaunchEnv(exe), ready: true }
  }
  return resolveCached('cpp', manual, home, () => {
    const best = candidateClangdServers()[0]
    if (best) return { ...base, kind: 'discover', argv: [best.path, '--background-index'], env: clangdLaunchEnv(best.path), ready: true, providerName: 'clangd' }
    return { ...base, kind: 'none', argv: [], ready: false, reason: manualResolved.reason ?? '未发现 clangd（macOS 可装：xcode-select --install 或 brew install llvm；也可手动指定路径）' }
  })
}

/** 语言 → provider 解析器（可扩展；Phase 2 由 extmgr 注册扩展源 provider）。 */
export type ProviderResolver = (manual?: LspLaunchConfig) => LspProviderSpec

export const PROVIDER_RESOLVERS: Record<string, ProviderResolver> = {
  lua: resolveLuaProvider,
  csharp: resolveCSharpProvider,
  cpp: resolveClangdProvider,
}

/**
 * 汇总某语言当前检测到的候选服务器（每类服务器一条、取该类最高版本；设置页展示用）。
 * chosen 以候选路径命中 spec.argv 判定；未选用（kind=none/manual 不匹配）时不标记。
 * @author ddj 2026年09月03号
 * @param languageId 语言 id
 * @param spec 已解析的 provider 规格
 * @param home DSH home（缺省真实；测试可注入临时目录）
 * @returns 候选列表（不支持的语言/检测异常返回空）
 */
export function candidatesFor(languageId: string, spec: LspProviderSpec, home = dshHome(), options: LuaResolveOptions = {}): LspCandidate[] {
  /** 候选路径命中 spec.argv 时补 chosen 标记。 */
  const markChosen = (candidate: LspCandidate): LspCandidate =>
    spec.ready && candidate.path && spec.argv.includes(candidate.path) ? { ...candidate, chosen: true } : candidate
  try {
    if (languageId === 'lua') {
      const out: LspCandidate[] = []
      const bundled = bundledEmmyLua(options)
      if (bundled) out.push(markChosen({ name: 'EmmyLua（内置）', version: bundled.version, path: bundled.path }))
      const emmy = candidateEmmyLua(home)
      if (emmy && emmy.path !== bundled?.path) out.push(markChosen({ name: 'EmmyLua', version: emmy.version, path: emmy.path }))
      const lua = candidateLuaServers(home)[0]
      if (lua) out.push(markChosen({ name: 'LuaLS（sumneko.lua）', version: lua.version, path: lua.path }))
      const inPath = findInPath('lua-language-server' + exeSuffix())
      if (inPath) out.push(markChosen({ name: 'lua-language-server（PATH）', path: inPath }))
      return out
    }
    if (languageId === 'cpp') {
      return candidateClangdServers().slice(0, 3).map((c) => markChosen({ name: 'clangd', path: c.path }))
    }
    if (languageId === 'csharp') {
      const out: LspCandidate[] = []
      const found = candidateCSharpServers(home)
      if (found.roslynDll) out.push(markChosen({ name: 'Roslyn（ms-dotnettools.csharp）', version: found.roslynVersion, path: found.roslynDll }))
      if (found.dotrushDll) out.push(markChosen({ name: 'DotRush', version: found.dotrushVersion, path: found.dotrushDll }))
      if (found.omnisharpExe) out.push(markChosen({ name: 'OmniSharp', path: found.omnisharpExe }))
      return out
    }
    return []
  } catch (error) {
    return []
  }
}

/** 手动配置是否为绝对路径可执行（供设置页判断输入类型）。 */
export function looksAbsolute(value: string): boolean {
  return isAbsolute(value)
}

// --region provider 发现结果缓存（进程级 + 磁盘持久化）
/**
 * 发现结果缓存：只缓存"自动发现/扩展源"结论，不缓存 manual（用户改配置要立即生效）。
 * 进程内 Map 命中优先；未命中读磁盘缓存（跨会话/跨重启共享）；仍无才真扫描。
 * 缓存条目按"配置签名 + 扩展目录指纹"校验，任一变化即失效重扫。
 * 作者 ddj 2026年08月28号
 */

/** 缓存条目：spec + 生成时的环境指纹。 */
interface SpecCacheEntry {
  spec: LspProviderSpec
  fingerprint: string
  at: number
}

/** 进程级缓存（home|languageId → 条目），同一 DSH home 的不同会话共享。 */
const specCache = new Map<string, SpecCacheEntry>()
/** 磁盘缓存是否已载入本进程（home → loaded），不同 profile 不串缓存。 */
const diskLoaded = new Set<string>()
/** 自动发现成功结果的复用时长；过期后才检查目录指纹。 */
const SPEC_CACHE_TTL_MS = 30 * 60 * 1000
/** 未发现结果的短缓存时长，避免缺失服务器时反复扫描 PATH。 */
const SPEC_NEGATIVE_CACHE_MS = 60 * 1000

/** 生成带 home 的缓存键，避免不同 profile 的 provider 结果串用。 */
function cacheEntryKey(home: string, languageId: string): string {
  return home + '|' + languageId
}

/**
 * 构造缓存 key：语言 + 手动配置（manual 结果不缓存，故只参与"是否走缓存"判定）。
 * @author ddj 2026年08月28号
 * @param languageId 语言 id
 * @param manual 手动配置
 * @returns 缓存 key（manual 有效时返回空串表示跳过缓存）
 */
function cacheKeyOf(languageId: string, manual?: LspLaunchConfig): string {
  const pathValue = manual?.path?.trim() ?? ''
  const commandValue = manual?.command?.trim() ?? ''
  if (pathValue || commandValue) return '' // 手动配置：不缓存，立即生效
  return languageId
}

/**
 * 环境指纹：扩展目录清单 + 平台。目录增删/换平台即失效（防缓存陈旧指向已删扩展）。
 * @author ddj 2026年08月28号
 * @param home DSH home
 * @returns 指纹串
 */
function fingerprintOf(home: string): string {
  const dirs = vscodeExtensionsDirs(home)
  const marks = dirs.map((dir) => {
    try {
      return readdirSync(dir).sort().join(',')
    } catch (error) {
      return '?'
    }
  })
  return process.platform + '|' + (findSdkRoot() ?? 'no-sdk') + '|' + marks.join('|')
}

/**
 * 读取磁盘缓存（幂等：每进程只载一次；schema 文件名已隔离版本）。
 * @author ddj 2026年08月28号
 * @param home DSH home
 */
function loadDiskCache(home: string): void {
  if (diskLoaded.has(home)) return
  diskLoaded.add(home)
  const file = lspSpecCacheFile(home)
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, SpecCacheEntry>
    for (const [languageId, entry] of Object.entries(raw)) {
      if (entry && typeof entry === 'object' && entry.spec && typeof entry.fingerprint === 'string') {
        specCache.set(cacheEntryKey(home, languageId), entry)
      }
    }
  } catch (error) { /* 首次运行/损坏：静默降级为真扫描 */ }
}

/**
 * 写回磁盘缓存（best-effort；写失败不影响本次解析结果）。
 * @author ddj 2026年08月28号
 * @param home DSH home
 */
function saveDiskCache(home: string): void {
  const file = lspSpecCacheFile(home)
  try {
    mkdirSync(dirname(file), { recursive: true })
    const out: Record<string, SpecCacheEntry> = {}
    const prefix = home + '|'
    for (const [key, entry] of specCache) if (key.startsWith(prefix)) out[key.slice(prefix.length)] = entry
    writeFileSync(file, JSON.stringify(out), 'utf8')
  } catch (error) { /* 写入失败静默 */ }
}

/**
 * 带缓存执行 provider 解析（自动发现路径专用）。
 * @author ddj 2026年08月28号
 * @param languageId 语言 id
 * @param manual 手动配置
 * @param home DSH home
 * @param resolve 真解析函数（未命中时调用）
 * @returns provider 规格
 */
function resolveCached(
  languageId: string,
  manual: LspLaunchConfig | undefined,
  home: string,
  resolve: (h: string) => LspProviderSpec,
): LspProviderSpec {
  const key = cacheKeyOf(languageId, manual)
  if (!key) return resolve(home) // 手动配置：不走缓存
  loadDiskCache(home)
  const fullKey = cacheEntryKey(home, key)
  const hit = specCache.get(fullKey)
  if (hit && isCacheFresh(hit)) return hit.spec
  const fingerprint = fingerprintOf(home)
  if (hit && hit.fingerprint === fingerprint) {
    hit.at = Date.now()
    return hit.spec
  }
  const spec = resolve(home)
  specCache.set(fullKey, { spec, fingerprint, at: Date.now() })
  saveDiskCache(home)
  return spec
}

/** 判断缓存条目是否仍可直接复用，不触发扩展目录扫描。 */
function isCacheFresh(entry: SpecCacheEntry): boolean {
  const age = Date.now() - entry.at
  const ttl = entry.spec.kind === 'none' ? SPEC_NEGATIVE_CACHE_MS : SPEC_CACHE_TTL_MS
  if (age < 0 || age >= ttl) return false
  const executable = entry.spec.argv[0]
  return !entry.spec.ready || !executable || existsSync(executable)
}

/**
 * 清空 provider 发现缓存（扩展安装/卸载、配置变更后调用；进程级 + 删磁盘文件）。
 * @author ddj 2026年08月28号
 * @param home DSH home（缺省真实）
 */
export function clearProviderCache(home = dshHome()): void {
  const prefix = home + '|'
  for (const key of specCache.keys()) if (key.startsWith(prefix)) specCache.delete(key)
  diskLoaded.delete(home)
  try {
    rmSync(lspSpecCacheFile(home), { force: true })
  } catch (error) { /* 删除失败静默 */ }
}
// --endregion
