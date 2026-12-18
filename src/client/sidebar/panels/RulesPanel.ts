// @ts-nocheck
/**
 * dsh-vscode-mode client — 侧边栏「规则」面板入口（懒加载）。
 * 与设置页「Agent 配置 → 规则」共用同一个集中式规则管理组件。
 * 作者 ddj 2026年09月03号 / 2026年12月18号
 */
import React from 'react'
import { RuleLibrary } from '../../rules/RuleLibrary.js'

/**
 * 侧边栏规则面板。
 * @author ddj 2026年09月03号 / 2026年12月18号
 * @param props.ctx 面板共享上下文（cwd / notify）
 * @returns 窄容器友好的规则管理界面
 */
export function RulesPanel(props) {
  const ctx = props?.ctx
  return React.createElement(RuleLibrary, {
    variant: 'sidebar',
    currentWorkspacePath: ctx?.cwd ?? null,
    notify: ctx?.notify,
  })
}
