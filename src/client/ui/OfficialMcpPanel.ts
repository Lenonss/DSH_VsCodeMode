/**
 * dsh-vscode-mode client — 设置页的「MCP」页签：映射到官方连接器。
 * 官方接管后本页不再增删改任何服务器，只做两件事：说明现状 + 给一个进插件页的入口，
 * 再把官方 mcpManager 的服务器状态只读列出来（数据来自 mcp.manager.views）。
 * 作者 ddj 2026年11月30号
 */
import React from 'react'
import type { ReactElement } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { SettingGroup } from './SettingsUi.js'
import { officialCounts, officialSummary, type OfficialServerRow } from '../mcpOfficialView.js'
import type { OfficialMcpSnapshot, OfficialMcpState } from '../officialMcpStatus.js'
import { useOfficialMcp } from './useOfficialMcp.js'

/** 面板入参。 */
export interface OfficialMcpPanelProps {
  /** 运行中 DSH 版本串（展示用，可为空）。 */
  version: string
  /** 共享的官方状态轮询器。 */
  store: OfficialMcpState
  /** 打开插件页主列表；返回 false 表示宿主没有该导航服务。 */
  openConnectors: () => boolean
  /** 设置面板的离开动作：跳转前先关掉设置，避免两层叠在一起。 */
  closeSettings?: () => void
}

/** 状态色调 → 已有卡片圆点样式。 */
const DOT_CLASS: Readonly<Record<OfficialServerRow['tone'], string>> = {
  ok: 'connected',
  warn: 'connecting',
  bad: 'error',
  idle: 'disabled',
}

/**
 * MCP 页签的官方映射面板。
 * @public @author ddj 2026年11月30号
 * @param props 版本、状态轮询器、跳转与关闭动作
 * @returns 说明卡 + 只读状态卡
 */
export function OfficialMcpPanel(props: OfficialMcpPanelProps): ReactElement {
  const view = useOfficialMcp(props.store)
  const [navMissing, setNavMissing] = React.useState(false)

  /** 先关设置页再跳插件页；宿主没有导航服务时留在原地给手动路径。 */
  const open = (): void => {
    props.closeSettings?.()
    setNavMissing(!props.openConnectors())
  }

  return React.createElement(React.Fragment, null,
    explainCard(props.version, open, navMissing),
    statusCard(view))
}

/**
 * 说明卡：官方接管了什么、去哪配置。
 * @private @author ddj 2026年11月30号
 * @param version 运行中版本（可空）
 * @param open 跳转动作
 * @param navMissing 宿主是否缺少插件页导航
 * @returns 说明卡
 */
function explainCard(version: string, open: () => void, navMissing: boolean): ReactElement {
  return React.createElement(SettingGroup, {
    title: 'MCP 已交给官方连接器',
    description: 'DSH ' + (version || '当前版本') + ' 起，MCP 服务器与官方连接器由 DSH 自己管理，本插件不再提供 MCP 配置界面。',
  },
  React.createElement('p', { className: 'vsm-lsp-note' },
    '在插件页的「连接器」标签里安装官方连接器（飞书、企业微信、钉钉、腾讯会议、Notion、腾讯文档、Linear），'
    + '或在同一页新增自定义 MCP 服务器；本插件不复制这些界面。'),
  React.createElement('div', { className: 'vsm-lsp-row' },
    React.createElement(Button, { variant: 'primary', size: 'sm', onClick: open }, '打开插件页的「连接器」')),
  navMissing && React.createElement('p', { className: 'vsm-lsp-note' },
    '当前宿主没有插件页导航服务：请手动点左侧栏的「插件」，再选「连接器」。'),
  React.createElement('p', { className: 'vsm-lsp-note' },
    '项目根目录的 .mcp.json 不再被本插件读取：需要保留的服务器请照连接器表单填一遍，'
    + '凭据要重新填（官方存在自己的凭据存储里）。'))
}

/**
 * 只读状态卡：官方台账 + 每台服务器的状态与错误。
 * @private @author ddj 2026年11月30号
 * @param view 当前快照
 * @returns 状态卡
 */
function statusCard(view: OfficialMcpSnapshot): ReactElement {
  const rows = view.rows
  const counts = officialCounts(rows)
  return React.createElement(SettingGroup, {
    title: '官方 MCP 状态',
    description: view.available ? officialSummary(counts) : '当前宿主没有 mcpManager 服务，无法读取官方 MCP 状态。',
  },
  view.stale && React.createElement('p', { className: 'vsm-lsp-note' },
    view.reason === 'paused' ? '页面不可见，状态已暂停刷新。' : '状态读取暂不可用，下面保留上次观测结果。'),
  rows.length === 0
    ? React.createElement('div', { className: 'vsm-mcp-empty' }, view.stale ? '还没有读到官方 MCP 状态' : '在连接器页面添加服务器后，状态会出现在这里')
    : rows.map((row) => React.createElement(ServerLine, { key: row.name, row })),
  React.createElement('p', { className: 'vsm-lsp-note' }, '状态来自官方 mcpManager 的只读台账；增删改请回连接器页面。'))
}

/**
 * 一行服务器状态（复用 MCP 卡片样式与圆点）。
 * @private @author ddj 2026年11月30号
 * @param props 一行状态
 * @returns 卡片
 */
function ServerLine({ row }: { row: OfficialServerRow }): ReactElement {
  return React.createElement('article', { className: 'vsm-mcp-card' },
    React.createElement('div', { className: 'vsm-mcp-card-head' },
      React.createElement('div', { className: 'vsm-mcp-title' },
        React.createElement('span', { className: 'vsm-mcp-dot ' + DOT_CLASS[row.tone] }),
        row.name),
      React.createElement('span', { className: 'vsm-mcp-meta' }, row.label)),
    row.error && React.createElement('div', { className: 'vsm-mcp-error' }, row.error))
}
