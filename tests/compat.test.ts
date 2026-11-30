/** host 身份常量与路由护栏测试（兼容性报告已于 0.48.0 移除，相关用例随代码一并删除）。
 * 作者 ddj 2026年08月24号 / 2026年09月18号 / 2026年11月30号 */
import { describe, expect, it } from 'vitest'
import {
  LEGACY_PROJECT_PREFIX,
  MCP_PACKAGE,
  PLUGIN_NAME,
  PROJECT_ENTRY_PREFIX,
  ROUTE_PREFIX,
  entryHash,
  isProjectEntryId,
  noteOwnRoute,
  resetOwnRoutes,
  routeConflict,
} from '../src/compat.js'

describe('identity constants', () => {
  it('新旧项目 MCP 前缀与判定一致', () => {
    expect(PROJECT_ENTRY_PREFIX).toBe('vsm-mcp.')
    expect(LEGACY_PROJECT_PREFIX).toBe('vsm-mcp:')
    expect(isProjectEntryId('vsm-mcp.abc123.alpha')).toBe(true)
    expect(isProjectEntryId('vsm-mcp:abc123:alpha')).toBe(true)
    expect(isProjectEntryId('include:mcp-codegraph')).toBe(false)
  })

  it('entryHash 解析新旧格式的 workspace hash', () => {
    expect(entryHash('vsm-mcp.abc123.alpha')).toBe('abc123')
    expect(entryHash('vsm-mcp:abc123:alpha')).toBe('abc123')
    expect(entryHash('include:mcp-codegraph')).toBeUndefined()
  })

  it('包名与路由前缀不漂移', () => {
    expect(PLUGIN_NAME).toBe('dsh-vscode-mode')
    expect(MCP_PACKAGE).toBe('@deepseek-ai/dsh-mcp-client')
    expect(ROUTE_PREFIX).toBe('/edrv')
  })
})

describe('routeConflict', () => {
  it('精确路由占用 /edrv 前缀时告警', () => {
    const web = { exact: new Map([['/edrv/rpc', {}]]), prefixes: new Map() }
    expect(routeConflict(web, '/edrv')).toContain('/edrv/rpc')
  })

  it('其他前缀路由与本前缀重叠时告警', () => {
    const web = { exact: new Map(), prefixes: new Map([['/edrv/vendor', {}]]) }
    expect(routeConflict(web, '/edrv')).toContain('/edrv/vendor')
    const sibling = { exact: new Map(), prefixes: new Map([['/edrv2', {}]]) }
    expect(routeConflict(sibling, '/edrv')).toBeNull()
  })

  it('无冲突或内部表不可读时返回 null', () => {
    expect(routeConflict({ exact: new Map(), prefixes: new Map() }, '/edrv')).toBeNull()
    expect(routeConflict({}, '/edrv')).toBeNull()
    expect(routeConflict(undefined, '/edrv')).toBeNull()
  })

  it('本插件自有路由不计入冲突（自误报排除）', () => {
    const web = { exact: new Map([['/edrv/rpc', {}]]), prefixes: new Map([['/edrv/vendor', {}]]) }
    expect(routeConflict(web, '/edrv')).toContain('/edrv/rpc')
    noteOwnRoute('exact', '/edrv/rpc')
    noteOwnRoute('prefix', '/edrv/vendor')
    expect(routeConflict(web, '/edrv')).toBeNull()
    resetOwnRoutes()
    expect(routeConflict(web, '/edrv')).toContain('/edrv/rpc')
  })
})
