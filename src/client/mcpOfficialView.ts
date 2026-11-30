/**
 * dsh-vscode-mode client — 官方 MCP 状态的数据整形（纯函数，可单测）。
 * 输入是 Host 侧 mcp.manager.views 返回的原始视图数组，输出给设置页表格与会话行摘要用；
 * 这里不判断连接健康之外的任何东西，也不推断官方没报的状态。
 * 作者 ddj 2026年11月30号
 */

/** 状态色调：ok 正常、warn 进行中、bad 失败、idle 未启用。 */
export type OfficialTone = 'ok' | 'warn' | 'bad' | 'idle'

/** 一台官方 MCP 服务器在界面上的样子。 */
export interface OfficialServerRow {
  /** 服务器名，也是工具命名空间。 */
  name: string
  /** 官方报告的原始状态名。 */
  state: string
  /** 中文状态文案。 */
  label: string
  tone: OfficialTone
  /** 官方报告的最近错误（可能没有）。 */
  error?: string
}

/** 按状态归类后的计数。 */
export interface OfficialCounts {
  total: number
  connected: number
  busy: number
  failed: number
  off: number
}

/** 官方状态名 → 中文文案与色调；未列出的状态按未知处理。 */
const STATE_LABELS: Readonly<Record<string, readonly [string, OfficialTone]>> = {
  connected: ['已连接', 'ok'],
  connecting: ['连接中', 'warn'],
  reconnecting: ['重连中', 'warn'],
  'waiting-credentials': ['等待凭据', 'warn'],
  'waiting-authorization': ['等待授权', 'warn'],
  closed: ['已断开', 'bad'],
  failed: ['失败', 'bad'],
  disabled: ['已关闭', 'idle'],
}

/**
 * 原始视图 → 界面行（无法识别形状的条目直接跳过，不抛错）。
 * @public @author ddj 2026年11月30号
 * @param input Host 返回的视图数组
 * @returns 有序的界面行
 */
export function officialRows(input: unknown): OfficialServerRow[] {
  if (!Array.isArray(input)) return []
  const rows: OfficialServerRow[] = []
  for (const item of input) {
    const row = rowOf(item)
    if (row !== undefined) rows.push(row)
  }
  return rows
}

/**
 * 单条视图 → 界面行。
 * @private @author ddj 2026年11月30号
 * @param item 单条原始视图
 * @returns 界面行；形状不可用时 undefined
 */
function rowOf(item: unknown): OfficialServerRow | undefined {
  if (!item || typeof item !== 'object') return undefined
  const raw = item as { name?: unknown; state?: unknown; error?: unknown }
  const name = typeof raw.name === 'string' ? raw.name : ''
  if (!name) return undefined
  const state = typeof raw.state === 'string' && raw.state ? raw.state : 'unknown'
  const [label, tone] = STATE_LABELS[state] ?? (['状态未知', 'idle'] as const)
  const row: OfficialServerRow = { name, state, label, tone }
  if (typeof raw.error === 'string' && raw.error) row.error = raw.error
  return row
}

/**
 * 统计各状态台数。
 * @public @author ddj 2026年11月30号
 * @param rows 界面行
 * @returns 计数
 */
export function officialCounts(rows: readonly OfficialServerRow[]): OfficialCounts {
  const counts: OfficialCounts = { total: rows.length, connected: 0, busy: 0, failed: 0, off: 0 }
  for (const row of rows) {
    if (row.tone === 'ok') counts.connected += 1
    else if (row.tone === 'warn') counts.busy += 1
    else if (row.tone === 'bad') counts.failed += 1
    else counts.off += 1
  }
  return counts
}

/**
 * 会话行是否该出现标记：只在有失败或连接中时露出，平稳状态不常驻。
 * @public @author ddj 2026年11月30号
 * @param counts 计数
 * @returns 'failed' / 'busy'；平稳时为 undefined
 */
export function officialBadge(counts: OfficialCounts): 'failed' | 'busy' | undefined {
  if (counts.failed > 0) return 'failed'
  if (counts.busy > 0) return 'busy'
  return undefined
}

/**
 * 会话行标记的无障碍文案。
 * @public @author ddj 2026年11月30号
 * @param counts 计数
 * @returns 文案；平稳时为 undefined
 */
export function officialLabel(counts: OfficialCounts): string | undefined {
  const badge = officialBadge(counts)
  if (badge === 'failed') return '官方 MCP：' + counts.failed + ' 台失败'
  if (badge === 'busy') return '官方 MCP：' + counts.busy + ' 台正在连接'
  return undefined
}

/**
 * 设置页与会话悬浮共用的一行摘要。
 * @public @author ddj 2026年11月30号
 * @param counts 计数
 * @returns 摘要文案
 */
export function officialSummary(counts: OfficialCounts): string {
  if (counts.total === 0) return '官方还没有配置 MCP 服务器'
  return '共 ' + counts.total + ' 台 · 已连接 ' + counts.connected + ' · 连接中 ' + counts.busy
    + ' · 失败 ' + counts.failed + ' · 已关闭 ' + counts.off
}
