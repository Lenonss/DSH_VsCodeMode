/**
 * dsh-vscode-mode client — 「Agent 配置」页：MCP / 规则 / Skill / AI 配置二级工具栏。
 * MCP 沿用官方连接器只读映射；规则与 Skill 分别挂载各自中央库；AI 配置复用现有补全与任务模型字段。
 * 二级工具栏与记忆逻辑复用 SettingsSubTabs，与「集成」页保持同一套交互。
 * 作者 ddj 2026年12月18号 / 2026年12月31号
 */
import React from 'react'
import { AiSettings } from './AiSettings.js'
import { RuleLibrary } from '../rules/RuleLibrary.js'
import { SkillLibrary } from '../skills/SkillLibrary.js'
import { IconRuleFile } from '../rules/icons.js'
import { IconTabMcp, IconListPenOutline16, IconTabLanguage } from './icons.js'
import { SettingsSubTabs } from './SettingsSubTabs.js'
import type { SettingsSubTab } from './SettingsSubTabs.js'

type AgentTabId = 'mcp' | 'rules' | 'skill' | 'ai'

interface AgentTabDef extends SettingsSubTab {
  id: AgentTabId
}

const AGENT_TABS: AgentTabDef[] = [
  { id: 'mcp', label: 'MCP', hint: '官方连接器入口与状态', icon: IconTabMcp as AgentTabDef['icon'] },
  { id: 'rules', label: '规则', hint: '集中管理规则与分发范围', icon: IconListPenOutline16 as AgentTabDef['icon'] },
  { id: 'skill', label: 'Skill', hint: '中央维护技能，按工作区复制分发', icon: IconRuleFile as AgentTabDef['icon'] },
  { id: 'ai', label: 'AI 配置', hint: '补全与任务模型', icon: IconTabLanguage as AgentTabDef['icon'] },
]

const AGENT_TAB_KEY = 'edrv.agent.settings.tab.v1'

export interface AgentSettingsProps {
  /** MCP 页签内容（官方连接器只读映射或降级说明）。 */
  mcp: React.ReactNode
  /** 当前会话工作区 cwd（新建规则预选与筛选）。 */
  currentWorkspacePath?: string | null
}

/**
 * @public
 * @author ddj 2026年12月18号 / 2026年12月31号
 * @description Agent 配置页：二级工具栏 + 对应内容面板。
 * @param props MCP 内容与当前工作区
 * @returns 带 ARIA tab 语义的二级页签区域
 */
export function AgentSettings(props: AgentSettingsProps): React.ReactElement {
  return React.createElement(SettingsSubTabs, {
    tabs: AGENT_TABS,
    storageKey: AGENT_TAB_KEY,
    ariaLabel: 'Agent 配置分类',
    idPrefix: 'vsm-agent-tab-',
    panelId: 'vsm-agent-panel',
    fallbackId: 'mcp',
    className: 'vsm-subtabs vsm-agent',
    panelClassName: (active: string) => active === 'rules' || active === 'skill' ? 'is-rules' : '',
    renderBody: (active: string) => {
      if (active === 'mcp') return props.mcp
      if (active === 'rules') return React.createElement(RuleLibrary, { variant: 'settings', currentWorkspacePath: props.currentWorkspacePath })
      if (active === 'skill') return React.createElement(SkillLibrary, { variant: 'settings', currentWorkspacePath: props.currentWorkspacePath })
      return React.createElement('div', { className: 'vsm-agent-ai' }, React.createElement(AiSettings, null))
    },
  })
}
