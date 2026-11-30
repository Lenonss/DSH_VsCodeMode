/**
 * dsh-vscode-mode client — 会话行的官方 MCP 标记与悬浮详情（官方接管时的形态）。
 * 原先是本插件自己的项目 MCP 初始化进度；官方 manager 没有会话维度，数据换成全局台账，
 * 所以文案必须写明「全局范围、与会话无关」，不能让人以为这是本会话的连接状态。
 * 作者 ddj 2026年11月30号
 */
import React from 'react'
import type { ReactElement } from 'react'
import { officialBadge, officialCounts, officialLabel, officialSummary } from '../mcpOfficialView.js'
import type { OfficialMcpSnapshot, OfficialMcpState } from '../officialMcpStatus.js'
import { useOfficialMcp } from './useOfficialMcp.js'

/** 组件入参：官方状态轮询器。 */
export interface OfficialRowProps {
  store: OfficialMcpState
}

/** 悬浮详情里最多列出的服务器条数，超出只给台数。 */
const MAX_LINES = 8

/**
 * 会话行前的 16px 标记：只有失败或连接中才出现，平稳状态不占位。
 * @public @author ddj 2026年11月30号
 * @param props 官方状态轮询器
 * @returns 标记元素或 null
 */
export function OfficialMcpIcon({ store }: OfficialRowProps): ReactElement | null {
  const view = useOfficialMcp(store)
  const counts = officialCounts(view.rows)
  const label = officialLabel(counts)
  if (!label || !view.available) return null
  const failed = officialBadge(counts) === 'failed'
  return React.createElement('span', {
    role: 'img', 'aria-label': label, title: label,
    style: {
      display: 'inline-flex', width: 16, height: 16, alignItems: 'center', justifyContent: 'center',
      color: failed ? 'var(--color-warning, #b7791f)' : 'var(--color-text-secondary, currentColor)',
      fontSize: 13,
    },
  }, failed ? '⚠' : '◌')
}

/**
 * 会话行悬浮详情：官方 MCP 的全局健康摘要。
 * @public @author ddj 2026年11月30号
 * @param props 官方状态轮询器
 * @returns 悬浮详情
 */
export function OfficialMcpDetail({ store }: OfficialRowProps): ReactElement {
  const view = useOfficialMcp(store)
  const counts = officialCounts(view.rows)
  const children: React.ReactNode[] = [React.createElement('strong', { key: 'title' }, '官方 MCP')]
  children.push(React.createElement('div', { key: 'scope' }, '全局范围，与会话无关'))
  children.push(React.createElement('div', { key: 'summary' }, officialSummary(counts)))
  if (view.stale) children.push(React.createElement('div', { key: 'stale', role: 'status' }, staleText(view)))
  for (const row of view.rows.slice(0, MAX_LINES)) {
    children.push(React.createElement('div', { key: 'row:' + row.name },
      row.name + '：' + row.label + (row.error ? ' · ' + row.error : '')))
  }
  if (view.rows.length > MAX_LINES) {
    children.push(React.createElement('div', { key: 'more' }, '还有 ' + (view.rows.length - MAX_LINES) + ' 台未列出'))
  }
  children.push(React.createElement('small', { key: 'where' }, '在插件页「连接器」中管理。'))
  return React.createElement('section', {
    'aria-label': '官方 MCP 状态',
    style: { display: 'grid', gap: 4, maxWidth: 320, overflowWrap: 'anywhere', fontSize: 12 },
  }, children)
}

/**
 * 过期状态的说明文案：区分「已暂停」与「读不到」，不把它们说成连接失败。
 * @private @author ddj 2026年11月30号
 * @param view 当前快照
 * @returns 说明文案
 */
function staleText(view: OfficialMcpSnapshot): string {
  if (view.reason === 'paused') return '页面不可见，状态已暂停刷新'
  if (view.reason === 'pending') return '正在读取官方 MCP 状态'
  return '状态读取暂不可用，下面是上次观测结果'
}
