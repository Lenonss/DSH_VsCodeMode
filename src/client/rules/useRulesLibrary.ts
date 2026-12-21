/**
 * dsh-vscode-mode client — 规则库数据钩子。
 * 设置页与侧边栏使用同一组 RPC；写入后广播变更事件，让另一个已挂载的界面立即重读。
 * 作者 ddj 2026年12月18号
 */
import React from 'react'
import { rpc } from '../rpc.js'
import type { RuleDistribution, RuleInfo, RuleListPayload, RuleSaveInput } from '../../shared/rules.js'

export const RULES_CHANGED_EVENT = 'edrv:rules-changed'

export interface RuleMutationResult {
  ok: boolean
  error?: string
  rule?: RuleInfo
}

export interface RulesLibraryApi {
  data: RuleListPayload | null
  loading: boolean
  error: string
  busy: boolean
  reload(initial?: boolean): Promise<void>
  save(input: RuleSaveInput): Promise<RuleMutationResult>
  toggle(id: string, enabled: boolean): Promise<RuleMutationResult>
  remove(id: string): Promise<RuleMutationResult>
  reveal(id: string): Promise<RuleMutationResult>
  assign(id: string, distribution: RuleDistribution): Promise<RuleMutationResult>
}

/**
 * 订阅中央规则库并按稳定 ID 执行增删改。
 * @author ddj 2026年12月18号
 * @returns 列表状态与写操作
 */
export function useRulesLibrary(): RulesLibraryApi {
  const [data, setData] = React.useState<RuleListPayload | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const mountedRef = React.useRef(true)
  const sourceRef = React.useRef('rules-' + Math.random().toString(36).slice(2))
  const busyRef = React.useRef(false)

  const reload = React.useCallback(async (initial = false): Promise<void> => {
    if (initial) setLoading(true)
    try {
      const res = await rpc('rules.list', {})
      if (!mountedRef.current) return
      if (res && res.ok) {
        setData(res as RuleListPayload)
        setError('')
      } else {
        setError(res?.error ?? '读取规则失败')
      }
    } catch (cause) {
      if (mountedRef.current) setError('读取规则异常：' + String(cause))
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    mountedRef.current = true
    void reload(true)
    const onChanged = (event: Event): void => {
      const detail = (event as CustomEvent<{ source?: string }>).detail
      if (detail?.source === sourceRef.current) return
      void reload(false)
    }
    window.addEventListener(RULES_CHANGED_EVENT, onChanged)
    return () => {
      mountedRef.current = false
      window.removeEventListener(RULES_CHANGED_EVENT, onChanged)
    }
  }, [reload])

  const run = React.useCallback(async (method: 'rules.save' | 'rules.toggle' | 'rules.remove' | 'rules.assign', args: Record<string, unknown>): Promise<RuleMutationResult> => {
    if (busyRef.current) return { ok: false, error: '上一个操作仍在保存，请稍候' }
    busyRef.current = true
    setBusy(true)
    try {
      const res = await rpc(method, args as never) as unknown as { ok: boolean; error?: string; rule?: RuleInfo }
      if (!res || !res.ok) return { ok: false, error: res?.error ?? '操作失败' }
      await reload(false)
      window.dispatchEvent(new CustomEvent(RULES_CHANGED_EVENT, { detail: { source: sourceRef.current } }))
      return { ok: true, rule: res.rule }
    } catch (cause) {
      return { ok: false, error: '操作异常：' + String(cause) }
    } finally {
      busyRef.current = false
      if (mountedRef.current) setBusy(false)
    }
  }, [reload])

  const save = React.useCallback((input: RuleSaveInput) => run('rules.save', input as unknown as Record<string, unknown>), [run])
  const toggle = React.useCallback((id: string, enabled: boolean) => run('rules.toggle', { id, enabled }), [run])
  const remove = React.useCallback((id: string) => run('rules.remove', { id }), [run])

  /**
   * 在系统文件管理器中定位规则正文。
   * @author ddj 2026年12月18号
   * @param id 规则稳定 ID
   * @returns 成功或失败原因
   */
  const reveal = React.useCallback(async (id: string): Promise<RuleMutationResult> => {
    try {
      const res = await rpc('rules.reveal', { id })
      if (res?.ok) return { ok: true }
      return { ok: false, error: res?.error ?? '打开规则文件夹失败' }
    } catch (cause) {
      return { ok: false, error: '打开规则文件夹异常：' + String(cause) }
    }
  }, [])
  const assign = React.useCallback((id: string, distribution: RuleDistribution) => run('rules.assign', { id, distribution }), [run])

  return { data, loading, error, busy, reload, save, toggle, remove, reveal, assign }
}
