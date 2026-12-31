/**
 * dsh-vscode-mode client — 「集成」页：系统集成 / SVN / 安装与更新二级切换栏。
 * 三块内容分页展示，默认落在系统集成，上次选择按 localStorage 记住。
 * @author ddj 2026年12月31号
 */
import React from 'react'
import { SettingsSubTabs } from './SettingsSubTabs.js'
import type { SettingsSubTab } from './SettingsSubTabs.js'
import { IconTabIntegration, IconBranchOutline16, IconRefreshOutline16 } from './icons.js'

type IntegrationTabId = 'system' | 'svn' | 'install'

interface IntegrationTabDef extends SettingsSubTab {
  id: IntegrationTabId
}

const INTEGRATION_TABS: IntegrationTabDef[] = [
  { id: 'system', label: '系统集成', hint: '右键菜单、Unity 一键安装与深链地址', icon: IconTabIntegration as IntegrationTabDef['icon'] },
  { id: 'svn', label: 'SVN', hint: 'SVN 路径、超时与提交行为', icon: IconBranchOutline16 as IntegrationTabDef['icon'] },
  { id: 'install', label: '安装与更新', hint: '当前安装形态与插件更新', icon: IconRefreshOutline16 as IntegrationTabDef['icon'] },
]

const INTEGRATION_TAB_KEY = 'edrv.integration.settings.tab.v1'

export interface IntegrationTabsProps {
  /** 系统集成面板（右键菜单、Unity 安装与深链地址）。 */
  system: React.ReactNode
  /** SVN 设置面板。 */
  svn: React.ReactNode
  /** 安装与更新面板。 */
  install: React.ReactNode
}

/**
 * @public
 * @author ddj 2026年12月31号
 * @description 集成页：二级工具栏 + 对应内容面板。
 * @param props 三个二级页签的内容节点
 * @returns 带 ARIA tab 语义的二级页签区域
 */
export function IntegrationTabs(props: IntegrationTabsProps): React.ReactElement {
  return React.createElement(SettingsSubTabs, {
    tabs: INTEGRATION_TABS,
    storageKey: INTEGRATION_TAB_KEY,
    ariaLabel: '集成分类',
    idPrefix: 'vsm-integration-tab-',
    panelId: 'vsm-integration-panel',
    fallbackId: 'system',
    className: 'vsm-subtabs vsm-integration',
    renderBody: (active: string) => {
      if (active === 'system') return props.system
      if (active === 'svn') return props.svn
      return props.install
    },
  })
}
