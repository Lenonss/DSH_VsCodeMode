import React from 'react'
import type { ReactElement, ReactNode } from 'react'

/** 控件列宽档位：默认自适应、数字框定宽、开关只占自身、长输入整行独占。 */
export type SettingRowKind = 'default' | 'numeric' | 'switch' | 'long'

interface SettingRowProps {
  label: string
  description?: string
  kind?: SettingRowKind
  // React 19 把 ReactElement 的默认 props 由 any 收紧为 unknown：这里按"任意可加
  // id / aria-describedby 的控件"接收，避免每个调用方的返回注解都得对齐同一份形状。
  children: ReactElement<Record<string, unknown>>
}

interface SettingGroupProps {
  title: string
  description?: string
  /** 标题后的短标记，例如「实验」。 */
  badge?: string
  children?: ReactNode
}

/**
 * @public
 * @author ddj 2026年11月12号
 * @description Associate setting help with its control without squeezing long labels.
 * @param props Field name, help text and one control.
 * @returns Responsive accessible settings row.
 */
export function SettingRow(props: SettingRowProps): ReactElement {
  const fieldId = React.useId()
  const helpId = fieldId + '-help'
  const describedBy = [props.children.props['aria-describedby'], props.description ? helpId : undefined].filter(Boolean).join(' ')
  const control = React.cloneElement(props.children, { id: fieldId, 'aria-describedby': describedBy || undefined })
  const kind = props.kind && props.kind !== 'default' ? ' is-' + props.kind : ''

  return React.createElement('div', { className: 'vsm-setting-row' + kind },
    React.createElement('div', { className: 'vsm-setting-copy' },
      React.createElement('label', { htmlFor: fieldId }, props.label),
      props.description && React.createElement('p', { id: helpId }, props.description)),
    React.createElement('div', { className: 'vsm-setting-control' }, control))
}

/**
 * @public
 * @author ddj 2026年11月30号
 * @description 设置分组：组标题 + 一句说明 + 组内容，全页只有这一种标题层级。
 * @param props 标题、一句说明、可选标记与组内容
 * @returns 带语义标题的分组容器
 */
export function SettingGroup(props: SettingGroupProps): ReactElement {
  return React.createElement('section', { className: 'vsm-panel' },
    React.createElement('h3', { className: 'vsm-panel-title' },
      props.title,
      props.badge && React.createElement('span', { className: 'vsm-panel-badge' }, props.badge)),
    props.description && React.createElement('p', { className: 'vsm-panel-desc' }, props.description),
    React.createElement('div', { className: 'vsm-panel-body' }, props.children))
}

/**
 * @public
 * @author ddj 2026年11月12号
 * @description Announce results without moving focus or disguising errors.
 * @param props Result content and optional error severity.
 * @returns Inline status, alert or nothing.
 */
export function SettingNotice(props: { message: ReactNode; error?: boolean }): ReactElement | null {
  if (!props.message) return null

  return React.createElement('div', {
    className: props.error ? 'vsm-setting-notice error' : 'vsm-setting-notice',
    role: props.error ? 'alert' : 'status',
  }, props.message)
}
