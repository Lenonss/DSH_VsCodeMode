/** 规则管理界面的线性装饰图标（16×16，currentColor）。作者 ddj 2026年12月18号 */
import React from 'react'

type IconProps = { size?: number; className?: string }

function strokeIcon(paths: string[]): React.FC<IconProps> {
  return function RuleUiIcon(props: IconProps): React.ReactElement {
    return React.createElement('svg', {
      width: props.size ?? 15, height: props.size ?? 15, viewBox: '0 0 16 16', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
      className: props.className, 'aria-hidden': true, focusable: false,
    }, paths.map((d, index) => React.createElement('path', { key: index, d })))
  }
}

export const IconSearch = strokeIcon(['M7 2.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9z', 'M10.4 10.4L13.5 13.5'])
export const IconPlus = strokeIcon(['M8 3.2v9.6', 'M3.2 8h9.6'])
export const IconRuleFile = strokeIcon(['M4 1.8h5.2L12.5 5v9.2H4z', 'M9.2 1.8V5h3.3', 'M6 8h4.5', 'M6 10.6h4.5'])
export const IconGlobe = strokeIcon(['M8 1.8a6.2 6.2 0 100 12.4A6.2 6.2 0 008 1.8z', 'M1.8 8h12.4', 'M8 1.8c2 1.6 2.8 3.7 2.8 6.2S9.9 12.6 8 14.2C6 12.6 5.2 10.5 5.2 8S6.1 3.4 8 1.8z'])
export const IconFolder = strokeIcon(['M1.8 4.2h4.1l1.3 1.5h7v6.6H1.8z'])
export const IconFolderOpen = strokeIcon(['M2 12.6V3.7h3.8l1.3 1.5h5.1v2.5', 'M2 12.6l1.5-4.9h10.8l-1.5 4.9z'])
export const IconBack = strokeIcon(['M9.8 3.5L5.2 8l4.6 4.5', 'M5.6 8h8'])
export const IconTrash = strokeIcon(['M2.8 4.5h10.4', 'M6 4.5V2.8h4v1.7', 'M4 4.5l.6 8.8h6.8l.6-8.8', 'M6.6 7v4', 'M9.4 7v4'])
export const IconAlert = strokeIcon(['M8 2.2l5.7 10.1H2.3z', 'M8 6.2v2.9', 'M8 10.8v.1'])
export const IconClose = strokeIcon(['M4 4l8 8', 'M12 4l-8 8'])
export const IconCheck = strokeIcon(['M3.2 8.3l3.1 3.1 6.5-6.8'])
