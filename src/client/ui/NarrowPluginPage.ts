/**
 * dsh-vscode-mode client — 窄屏插件页面层：承载编辑页并在隐藏时保持挂载。
 * 作者 ddj 2026年12月30号
 */
import React from 'react'
import type { NarrowEditorRenderer } from '../narrowMode.js'

/** 窄屏插件页面层 props。 */
export interface NarrowPluginPageProps {
  /** 编辑页是否可见（false 时保留挂载并隐藏）。 */
  visible: boolean
  /** 编辑页渲染函数。 */
  renderEditor: NarrowEditorRenderer
  /** 当前会话 id。 */
  sessionId?: string
  /** 当前工作区目录。 */
  cwd?: string
}

/**
 * 窄屏插件页面层：渲染编辑页并设置 data-edrv-narrow-plugin 标记。
 * @author ddj 2026年12月30号
 * @param props 可见性与编辑页渲染上下文
 * @returns 页面层元素
 */
export function NarrowPluginPage(props: NarrowPluginPageProps): React.ReactElement {
  const { visible, renderEditor, sessionId, cwd } = props
  const context = {
    visible,
    ...(sessionId ? { sessionId } : {}),
    ...(cwd ? { cwd } : {}),
  }

  return React.createElement('div', {
    className: 'edrv-narrow-plugin',
    'data-edrv-narrow-plugin': '1',
    hidden: !visible,
    'aria-hidden': visible ? undefined : true,
  }, renderEditor(context))
}
