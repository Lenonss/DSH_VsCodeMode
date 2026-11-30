/**
 * dsh-vscode-mode client — 订阅官方 MCP 状态的 React 绑定（设置页与会话行共用）。
 * 作者 ddj 2026年11月30号
 */
import React from 'react'
import type { OfficialMcpSnapshot, OfficialMcpState } from '../officialMcpStatus.js'

/**
 * 把共享轮询器接到组件上。
 * @public @author ddj 2026年11月30号
 * @param store 官方 MCP 状态轮询器
 * @returns 当前快照（引用稳定，变化才重渲染）
 */
export function useOfficialMcp(store: OfficialMcpState): OfficialMcpSnapshot {
  const subscribe = React.useCallback((notify: () => void) => store.subscribe(notify), [store])
  const snapshot = React.useCallback(() => store.get(), [store])
  return React.useSyncExternalStore(subscribe, snapshot, snapshot)
}
