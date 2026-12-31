/**
 * dsh-vscode-mode client — 设置页二级切换栏公共组件。
 * 统一「Agent 配置」与「集成」的二级页签：ARIA tablist、方向键与 Home/End、点击切换与 localStorage 记忆。
 * @author ddj 2026年12月31号
 */
import React from 'react'
import '../styles/rules.css'

/** 二级页签定义。 */
export interface SettingsSubTab {
  id: string
  label: string
  /** 当前页签在工具栏右侧显示的一句提示（窄容器隐藏）。 */
  hint?: string
  icon?: React.ComponentType<{ size?: number }>
}

export interface SettingsSubTabsProps {
  tabs: readonly SettingsSubTab[]
  /** localStorage 记忆键。 */
  storageKey: string
  /** tablist 的无障碍名称。 */
  ariaLabel: string
  /** 按钮 id 前缀（按钮 id = idPrefix + 页签 id）。 */
  idPrefix: string
  panelId: string
  /** 没有记忆或记忆值无效时的页签。 */
  fallbackId: string
  className?: string
  panelClassName?: string | ((activeId: string) => string)
  renderBody: (activeId: string) => React.ReactNode
}

/**
 * @private
 * @author ddj 2026年12月31号
 * @description 读取上次选中的页签；存储不可用或值不在列表里时回落默认页签。
 * @param tabs 页签定义
 * @param storageKey 记忆键
 * @param fallbackId 默认页签 id
 * @returns 有效的页签 id
 */
function readStoredTab(tabs: readonly SettingsSubTab[], storageKey: string, fallbackId: string): string {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved && tabs.some((tab) => tab.id === saved)) return saved
  } catch {
    // localStorage 不可用时使用默认页签
  }
  return fallbackId
}

/**
 * @private
 * @author ddj 2026年12月31号
 * @description 记住当前页签；存储失败不影响切换。
 * @param storageKey 记忆键
 * @param tab 页签 id
 * @sideEffects 写 localStorage
 */
function storeTab(storageKey: string, tab: string): void {
  try { localStorage.setItem(storageKey, tab) } catch { /* 忽略存储失败 */ }
}

/**
 * @public
 * @author ddj 2026年12月31号
 * @description 渲染二级工具栏与当前页签面板，支持方向键、Home/End 与点击切换。
 * @param props 页签定义、记忆键、无障碍名称与内容渲染器
 * @returns 带 ARIA tab 语义的二级页签区域
 */
export function SettingsSubTabs(props: SettingsSubTabsProps): React.ReactElement {
  const { tabs, storageKey, fallbackId } = props
  const [active, setActive] = React.useState(() => readStoredTab(tabs, storageKey, fallbackId))

  const choose = (tab: string, focus = false): void => {
    setActive(tab)
    storeTab(storageKey, tab)
    if (!focus) return
    requestAnimationFrame(() => { document.getElementById(props.idPrefix + tab)?.focus() })
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    const current = tabs.findIndex((item) => item.id === active)
    let next = current
    if (event.key === 'ArrowRight') next = (current + 1) % tabs.length
    else if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    else return
    event.preventDefault()
    choose(tabs[next].id, true)
  }

  const activeTab = tabs.find((item) => item.id === active) ?? tabs[0]
  const panelClass = typeof props.panelClassName === 'function' ? props.panelClassName(active) : props.panelClassName
  return React.createElement('div', { className: props.className ?? 'vsm-subtabs' },
    React.createElement('div', { className: 'vsm-subtabs-toolbar-wrap' },
      React.createElement('nav', { className: 'vsm-subtabs-toolbar', role: 'tablist', 'aria-label': props.ariaLabel, onKeyDown },
        tabs.map((item) => React.createElement('button', {
          key: item.id, id: props.idPrefix + item.id, type: 'button', role: 'tab',
          'aria-selected': active === item.id, 'aria-controls': props.panelId,
          tabIndex: active === item.id ? 0 : -1,
          className: 'vsm-subtabs-tab' + (active === item.id ? ' active' : ''),
          onClick: () => choose(item.id),
        }, item.icon && React.createElement(item.icon, { size: 14 }), React.createElement('span', null, item.label)))),
      activeTab.hint && React.createElement('span', { className: 'vsm-subtabs-toolbar-hint' }, activeTab.hint)),
    React.createElement('div', {
      className: 'vsm-subtabs-panel' + (panelClass ? ' ' + panelClass : ''),
      id: props.panelId, role: 'tabpanel', 'aria-labelledby': props.idPrefix + active, tabIndex: 0,
    }, props.renderBody(active)))
}
