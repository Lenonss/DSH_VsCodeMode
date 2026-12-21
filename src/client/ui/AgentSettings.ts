/**
 * dsh-vscode-mode client — 「Agent 配置」页：MCP / 规则 / Skill / AI 配置二级工具栏。
 * MCP 沿用官方连接器只读映射；规则与 Skill 分别挂载各自中央库；AI 配置复用现有补全与任务模型字段。
 * 作者 ddj 2026年12月18号
 */
import React from 'react'
import { AiSettings } from './AiSettings.js'
import { RuleLibrary } from '../rules/RuleLibrary.js'
import { SkillLibrary } from '../skills/SkillLibrary.js'
import { IconRuleFile } from '../rules/icons.js'
import { IconTabMcp, IconListPenOutline16, IconTabLanguage } from './icons.js'

type AgentTabId = 'mcp' | 'rules' | 'skill' | 'ai'

interface AgentTabDef {
  id: AgentTabId
  label: string
  hint: string
  icon: React.ComponentType<{ size?: number }>
}

const AGENT_TABS: AgentTabDef[] = [
  { id: 'mcp', label: 'MCP', hint: '官方连接器入口与状态', icon: IconTabMcp as AgentTabDef['icon'] },
  { id: 'rules', label: '规则', hint: '集中管理规则与分发范围', icon: IconListPenOutline16 as AgentTabDef['icon'] },
  { id: 'skill', label: 'Skill', hint: '中央维护技能，按工作区复制分发', icon: IconRuleFile as AgentTabDef['icon'] },
  { id: 'ai', label: 'AI 配置', hint: '补全与任务模型', icon: IconTabLanguage as AgentTabDef['icon'] },
]

const AGENT_TAB_KEY = 'edrv.agent.settings.tab.v1'

function readTab(): AgentTabId {
  try {
    const saved = localStorage.getItem(AGENT_TAB_KEY)
    if (saved === 'mcp' || saved === 'rules' || saved === 'skill' || saved === 'ai') return saved
  } catch {
    // localStorage 不可用时退回默认页签
  }
  return 'mcp'
}

function writeTab(tab: AgentTabId): void {
  try { localStorage.setItem(AGENT_TAB_KEY, tab) } catch { /* 忽略存储失败 */ }
}

export interface AgentSettingsProps {
  /** MCP 页签内容（官方连接器只读映射或降级说明）。 */
  mcp: React.ReactNode
  /** 当前会话工作区 cwd（新建规则预选与筛选）。 */
  currentWorkspacePath?: string | null
}

/**
 * Agent 配置页：二级工具栏 + 对应内容面板。
 * @author ddj 2026年12月18号
 * @param props MCP 内容与当前工作区
 * @returns 带 ARIA tab 语义的二级页签区域
 */
export function AgentSettings(props: AgentSettingsProps): React.ReactElement {
  const [active, setActive] = React.useState<AgentTabId>(readTab)

  const choose = (tab: AgentTabId, focus = false): void => {
    setActive(tab)
    writeTab(tab)
    if (focus) {
      requestAnimationFrame(() => {
        const button = document.getElementById('vsm-agent-tab-' + tab)
        button?.focus()
      })
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    const current = AGENT_TABS.findIndex((item) => item.id === active)
    let next = current
    if (event.key === 'ArrowRight') next = (current + 1) % AGENT_TABS.length
    else if (event.key === 'ArrowLeft') next = (current - 1 + AGENT_TABS.length) % AGENT_TABS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = AGENT_TABS.length - 1
    else return
    event.preventDefault()
    choose(AGENT_TABS[next].id, true)
  }

  const activeDef = AGENT_TABS.find((item) => item.id === active) ?? AGENT_TABS[0]
  let body: React.ReactNode
  if (active === 'mcp') body = props.mcp
  else if (active === 'rules') body = React.createElement(RuleLibrary, { variant: 'settings', currentWorkspacePath: props.currentWorkspacePath })
  else if (active === 'skill') body = React.createElement(SkillLibrary, { variant: 'settings', currentWorkspacePath: props.currentWorkspacePath })
  else body = React.createElement('div', { className: 'vsm-agent-ai' }, React.createElement(AiSettings, null))

  return React.createElement('div', { className: 'vsm-agent' },
    React.createElement('div', { className: 'vsm-agent-toolbar-wrap' },
      React.createElement('nav', { className: 'vsm-agent-toolbar', role: 'tablist', 'aria-label': 'Agent 配置分类', onKeyDown },
        AGENT_TABS.map((item) => React.createElement('button', {
          key: item.id, id: 'vsm-agent-tab-' + item.id, type: 'button', role: 'tab',
          'aria-selected': active === item.id, 'aria-controls': 'vsm-agent-panel', tabIndex: active === item.id ? 0 : -1,
          className: 'vsm-agent-tab' + (active === item.id ? ' active' : ''),
          onClick: () => choose(item.id),
        }, React.createElement(item.icon, { size: 14 }), React.createElement('span', null, item.label)))),
      React.createElement('span', { className: 'vsm-agent-toolbar-hint' }, activeDef.hint)),
    React.createElement('div', {
      className: 'vsm-agent-panel' + (active === 'rules' || active === 'skill' ? ' is-rules' : ''),
      id: 'vsm-agent-panel', role: 'tabpanel', 'aria-labelledby': 'vsm-agent-tab-' + active, tabIndex: 0,
    }, body))
}
