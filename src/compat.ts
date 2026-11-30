/**
 * dsh-vscode-mode host — 身份常量与路由护栏。
 *
 * 0.48.0 起 `engines.dsh` 下限定为 0.2.3-alpha.3：低于它的宿主由框架判 incompatible 并跳过，
 * 插件不再维护"兼容性报告"（DSH 版本线对照、外部依赖探测、适配项清单），本文件只留
 * 身份常量、项目 MCP 条目 id 解析与路由冲突检查。
 * 作者 ddj 2026-08-24 / 2026年11月30号
 */
import { dirname, join } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ROUTE_PREFIX } from './paths.js'

export { ROUTE_PREFIX }

export const PLUGIN_NAME = 'dsh-vscode-mode'
export const MCP_PACKAGE = '@deepseek-ai/dsh-mcp-client'
/** 项目级 MCP 的 loader entry id 固定前缀（区分 profile 全局 MCP；loader id 不能用 ':'，故用 '.'）。 */
export const PROJECT_ENTRY_PREFIX = 'vsm-mcp.'
/** 旧版项目 MCP 条目前缀（升级残留识别，不显示为全局 MCP）。 */
export const LEGACY_PROJECT_PREFIX = 'vsm-mcp:'

/**
 * 判断新旧格式项目 MCP 条目 id（旧残留不被视为全局 MCP）。
 * @author ddj 2026-08-24
 * @param id loader 条目 id
 * @returns 是否为项目级 MCP 条目
 */
export function isProjectEntryId(id: string): boolean {
  return id.startsWith(PROJECT_ENTRY_PREFIX) || id.startsWith(LEGACY_PROJECT_PREFIX)
}

/**
 * 从项目条目 id 解析 workspace hash（新旧格式通用）。
 * @author ddj 2026-08-24
 * @param id loader 条目 id
 * @returns workspace hash；不是项目条目时 undefined
 */
export function entryHash(id: string): string | undefined {
  if (id.startsWith(PROJECT_ENTRY_PREFIX)) return id.slice(PROJECT_ENTRY_PREFIX.length).split('.')[0]
  if (id.startsWith(LEGACY_PROJECT_PREFIX)) return id.slice(LEGACY_PROJECT_PREFIX.length).split(':')[0]
  return undefined
}

/**
 * 读取随包 package.json 版本号（缺失/解析失败降级为空串）。
 * @author ddj 2026-08-24
 * @returns 插件版本；读不到为空串
 */
export function pluginVersionOf(): string {
  try {
    const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json')
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown }
    return typeof pkg.version === 'string' ? pkg.version : ''
  } catch {
    return ''
  }
}

/** 本插件已注册的路由（kind → path 集合），冲突检测时排除自身，避免自误报。 */
const ownRoutes = { exact: new Set<string>(), prefixes: new Set<string>() }

/**
 * 清空本插件路由记录（registerRoutes 装配开始时调用，热重载不残留）。
 * @author ddj 2026-08-24
 * @returns 无
 */
export function resetOwnRoutes(): void {
  ownRoutes.exact.clear()
  ownRoutes.prefixes.clear()
}

/**
 * 记录本插件路由（routes.ts 注册成功时调用）。
 * @author ddj 2026-08-24
 * @param kind 路由种类
 * @param path 路径或前缀
 * @returns 无
 */
export function noteOwnRoute(kind: 'exact' | 'prefix', path: string): void {
  const table = kind === 'exact' ? ownRoutes.exact : ownRoutes.prefixes
  table.add(path)
}

/**
 * 检测路由前缀占用与重叠（排除本插件自有路由；内部表不可读视为无冲突）。
 * @author ddj 2026-08-24
 * @param web 宿主 webServer 服务
 * @param prefix 待检查前缀
 * @returns 冲突说明；无冲突返回 null
 */
export function routeConflict(web: unknown, prefix: string): string | null {
  try {
    const w = web as { exact?: Map<unknown, unknown>; prefixes?: Map<unknown, unknown> } | undefined
    const exact = w?.exact
    const prefixes = w?.prefixes
    if (exact instanceof Map) {
      for (const path of exact.keys()) {
        const other = String(path)
        if (other.startsWith(prefix + '/') && !ownRoutes.exact.has(other)) {
          return '精确路由 ' + other + ' 与 ' + prefix + ' 前缀重叠（可能来自热重载残留或其他插件）'
        }
      }
    }
    if (prefixes instanceof Map) {
      for (const path of prefixes.keys()) {
        const other = String(path)
        if (other !== prefix && (other.startsWith(prefix + '/') || prefix.startsWith(other + '/')) && !ownRoutes.prefixes.has(other)) {
          return '路由前缀 ' + prefix + ' 与 ' + other + ' 重叠'
        }
      }
    }
  } catch {
    /* 内部表不可读时放弃检查 */
  }
  return null
}
