/**
 * 官方 MCP 在会话行与设置页的呈现契约：状态整形 + 行标记 + 悬浮摘要。
 * 数据来自 Host 的 mcpManager 台账（全局），渲染不得发起任何查询。
 * 作者 ddj 2026年11月30号
 */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { officialBadge, officialCounts, officialLabel, officialRows, officialSummary } from '../src/client/mcpOfficialView.js'
import type { OfficialMcpSnapshot, OfficialMcpState } from '../src/client/officialMcpStatus.js'
import { OfficialMcpDetail, OfficialMcpIcon } from '../src/client/ui/OfficialMcpStatus.js'

/**
 * 只读渲染夹具：取快照不走网络，订阅不生效（SSR 不订阅）。
 * @private @author ddj 2026年11月30号
 * @param snapshot 预置观测
 * @returns 轮询器形状的桩
 */
function viewStore(snapshot: OfficialMcpSnapshot): OfficialMcpState {
  return { get: () => snapshot, subscribe: () => () => {}, dispose: () => {} } as unknown as OfficialMcpState
}

/** 一台已连接、一台失败的常规观测。 */
const mixed: OfficialMcpSnapshot = {
  rows: [
    { name: 'docs', state: 'connected', label: '已连接', tone: 'ok' },
    { name: 'remote', state: 'failed', label: '失败', tone: 'bad', error: '连接被拒绝' },
  ],
  available: true,
  stale: false,
}

describe('officialRows / counts', () => {
  it('按官方状态映射中文文案与色调，未知状态不冒充健康', () => {
    const rows = officialRows([
      { name: 'a', state: 'connected' },
      { name: 'b', state: 'connecting' },
      { name: 'c', state: 'waiting-authorization' },
      { name: 'd', state: 'failed', error: 'boom' },
      { name: 'e', state: 'disabled' },
      { name: 'f', state: 'something-new' },
    ])
    expect(rows.map((row) => row.label)).toEqual(['已连接', '连接中', '等待授权', '失败', '已关闭', '状态未知'])
    expect(rows.map((row) => row.tone)).toEqual(['ok', 'warn', 'warn', 'bad', 'idle', 'idle'])
    expect(rows[3].error).toBe('boom')
  })

  it('形状不可用的条目直接跳过，不抛错', () => {
    expect(officialRows(undefined)).toEqual([])
    expect(officialRows([null, 1, 'x', { state: 'connected' }, { name: '' }])).toEqual([])
  })

  it('计数与摘要覆盖四类状态', () => {
    const counts = officialCounts(officialRows([
      { name: 'a', state: 'connected' },
      { name: 'b', state: 'reconnecting' },
      { name: 'c', state: 'failed' },
      { name: 'd', state: 'disabled' },
    ]))
    expect(counts).toEqual({ total: 4, connected: 1, busy: 1, failed: 1, off: 1 })
    expect(officialSummary(counts)).toBe('共 4 台 · 已连接 1 · 连接中 1 · 失败 1 · 已关闭 1')
    expect(officialSummary(officialCounts([]))).toBe('官方还没有配置 MCP 服务器')
  })

  it('只有失败或连接中才给行标记，平稳状态保持安静', () => {
    expect(officialBadge(officialCounts([]))).toBeUndefined()
    expect(officialLabel(officialCounts(officialRows([{ name: 'a', state: 'connected' }])))).toBeUndefined()
    expect(officialLabel(officialCounts(officialRows([{ name: 'a', state: 'connecting' }])))).toBe('官方 MCP：1 台正在连接')
    expect(officialLabel(officialCounts(officialRows([{ name: 'a', state: 'failed' }])))).toBe('官方 MCP：1 台失败')
  })
})

describe('会话行渲染', () => {
  it('全部连接正常时不出现标记', () => {
    const store = viewStore({ rows: [{ name: 'docs', state: 'connected', label: '已连接', tone: 'ok' }], available: true, stale: false })
    expect(renderToStaticMarkup(React.createElement(OfficialMcpIcon, { store }))).toBe('')
  })

  it('有失败时给警告标记与可读文案', () => {
    const icon = renderToStaticMarkup(React.createElement(OfficialMcpIcon, { store: viewStore(mixed) }))
    expect(icon).toContain('⚠')
    expect(icon).toContain('官方 MCP：1 台失败')
  })

  it('连接中给进行中标记，不是失败', () => {
    const store = viewStore({ rows: [{ name: 'docs', state: 'connecting', label: '连接中', tone: 'warn' }], available: true, stale: false })
    const icon = renderToStaticMarkup(React.createElement(OfficialMcpIcon, { store }))
    expect(icon).toContain('◌')
    expect(icon).toContain('官方 MCP：1 台正在连接')
  })

  it('宿主没有官方 manager 时不装标记', () => {
    const store = viewStore({ rows: [{ name: 'docs', state: 'failed', label: '失败', tone: 'bad' }], available: false, stale: false })
    expect(renderToStaticMarkup(React.createElement(OfficialMcpIcon, { store }))).toBe('')
  })

  it('悬浮详情写清全局范围、摘要与错误，并截断过长列表', () => {
    const rows = Array.from({ length: 10 }, (_, index) => ({
      name: 'server-' + index, state: 'connected', label: '已连接' as const, tone: 'ok' as const,
    }))
    const store = viewStore({ rows, available: true, stale: false })
    const detail = renderToStaticMarkup(React.createElement(OfficialMcpDetail, { store }))
    expect(detail).toContain('全局范围，与会话无关')
    expect(detail).toContain('共 10 台 · 已连接 10')
    expect(detail).toContain('还有 2 台未列出')
    expect(detail).toContain('在插件页「连接器」中管理。')
  })

  it('过期观测保留上次结果并说明原因', () => {
    const store = viewStore({ ...mixed, stale: true, reason: 'unavailable' })
    const detail = renderToStaticMarkup(React.createElement(OfficialMcpDetail, { store }))
    expect(detail).toContain('状态读取暂不可用，下面是上次观测结果')
    expect(detail).toContain('连接被拒绝')
  })
})
