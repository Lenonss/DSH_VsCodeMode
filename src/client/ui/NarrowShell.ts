/**
 * dsh-vscode-mode client — 窄屏壳层：顶部切换栏与插件页面层（挂在 shell.overlay）。
 * 对话内容由 DSH 在下方渲染；壳层只负责顶部切换、会话侧栏入口与编辑页挂载/显隐。
 * 作者 ddj 2026年12月30号
 */
import React from 'react'
import type {
  NarrowPage,
  NarrowShellProps,
} from '../narrowMode.js'
import { NarrowPluginPage } from './NarrowPluginPage.js'
import '../styles/narrow.css'

/** 顶部条左侧会话侧栏按钮的菜单图标（内联 SVG，不依赖图标包）。 */
const MENU_ICON = React.createElement('svg', {
  className: 'edrv-narrow-menu-icon',
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
}, React.createElement('path', { d: 'M4 6h16M4 12h16M4 18h16' }))

/**
 * 构造顶部切换栏的页签按钮。
 * @author ddj 2026年12月30号
 * @param target 目标页面
 * @param label 按钮文字
 * @param active 当前页面
 * @param onSelect 页面切换回调
 * @returns 页签按钮元素
 */
function tabButton(target: NarrowPage, label: string, active: NarrowPage, onSelect: (page: NarrowPage) => void): React.ReactElement {
  const selected = active === target
  return React.createElement('button', {
    type: 'button',
    role: 'tab',
    className: 'edrv-narrow-tab' + (selected ? ' edrv-narrow-tab-on' : ''),
    'aria-selected': selected,
    onClick: () => onSelect(target),
  }, label)
}

/**
 * 窄屏壳层组件：订阅显示状态与会话作用域，渲染顶部切换栏和插件页面层。
 * @author ddj 2026年12月30号
 * @param props 状态源、作用域源、动作、编辑页渲染函数与可见通知
 * @returns 壳层元素；未启用窄屏时返回 null
 */
export function NarrowShell(props: NarrowShellProps): React.ReactElement | null {
  const { source, scope: scopeSource, actions, renderEditor, onEditorShown } = props
  const view = React.useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
  const scope = React.useSyncExternalStore(scopeSource.subscribe, scopeSource.getSnapshot, scopeSource.getSnapshot)
  const shownRef = React.useRef(onEditorShown)
  shownRef.current = onEditorShown

  // 仅在壳层真正显示时给根节点加窄屏标记；离开窄屏或让开时移除
  React.useEffect(() => {
    if (!view.enabled || !view.shellVisible) return undefined
    const root = document.documentElement
    root.setAttribute('data-edrv-narrow', '1')
    return () => { root.removeAttribute('data-edrv-narrow') }
  }, [view.enabled, view.shellVisible])

  // 记录可见视口高度：软键盘弹起时让插件页随可见区域收缩，输入行不被遮住
  React.useEffect(() => {
    if (!view.enabled) return undefined
    const root = document.documentElement
    const viewport = window.visualViewport
    const sync = (): void => {
      if (viewport) root.style.setProperty('--edrv-narrow-view-h', Math.round(viewport.height) + 'px')
      else root.style.removeProperty('--edrv-narrow-view-h')
    }
    sync()
    window.addEventListener('resize', sync)
    viewport?.addEventListener('resize', sync)
    viewport?.addEventListener('scroll', sync)
    return () => {
      window.removeEventListener('resize', sync)
      viewport?.removeEventListener('resize', sync)
      viewport?.removeEventListener('scroll', sync)
      root.style.removeProperty('--edrv-narrow-view-h')
    }
  }, [view.enabled])

  // 每次编辑页从隐藏变可见都通知控制器，由它送出排队中的打开请求
  React.useEffect(() => {
    if (!view.pluginVisible) return
    shownRef.current()
  }, [view.pluginVisible])

  if (!view.enabled) return null

  const pluginLayer = view.pluginMounted
    ? React.createElement(NarrowPluginPage, {
        visible: view.pluginVisible,
        renderEditor,
        ...(scope.sessionId ? { sessionId: scope.sessionId } : {}),
        ...(scope.cwd ? { cwd: scope.cwd } : {}),
      })
    : null

  return React.createElement('div', {
    className: 'edrv-narrow-root',
    'data-edrv-narrow-shell': '1',
    hidden: !view.shellVisible,
  },
    React.createElement('header', { className: 'edrv-narrow-topbar' },
      React.createElement('button', {
        type: 'button',
        className: 'edrv-narrow-menu-btn',
        'aria-label': '打开会话侧栏',
        title: '打开会话侧栏',
        onClick: () => { actions.toggleSidebar() },
      }, MENU_ICON),
      React.createElement('div', { className: 'edrv-narrow-tabs', role: 'tablist', 'aria-label': '窄屏主页面' },
        tabButton('conversation', '对话', view.page, actions.selectPage),
        tabButton('plugin', '插件', view.page, actions.selectPage)),
      React.createElement('div', { className: 'edrv-narrow-spacer', 'aria-hidden': 'true' })),
    React.createElement('div', { className: 'edrv-narrow-pages' }, pluginLayer))
}
