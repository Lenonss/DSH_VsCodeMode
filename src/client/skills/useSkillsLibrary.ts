/**
 * dsh-vscode-mode client — 技能库数据钩子。
 * 管理页与快捷菜单使用同一组 RPC；写入后广播变更事件，让其他界面重读候选。
 * 作者 ddj 2026年12月21号
 */
import React from 'react'
import { rpc } from '../rpc.js'
import type {
  ManagedSkillInfo, SkillDistribution, SkillImportCandidate, SkillImportInput, SkillListPayload, SkillSaveInput,
} from '../../shared/skillLibrary.js'

export const SKILLS_CHANGED_EVENT = 'edrv:skills-changed'

export interface SkillMutationResult {
  ok: boolean
  error?: string
  skill?: ManagedSkillInfo
  warning?: string
}

export interface SkillsLibraryApi {
  data: SkillListPayload | null
  loading: boolean
  error: string
  busy: boolean
  reload(initial?: boolean): Promise<void>
  read(id: string): Promise<{ ok: boolean; content?: string; error?: string }>
  save(input: SkillSaveInput): Promise<SkillMutationResult>
  toggle(id: string, enabled: boolean): Promise<SkillMutationResult>
  remove(id: string): Promise<SkillMutationResult>
  reveal(id: string): Promise<SkillMutationResult>
  assign(id: string, distribution: SkillDistribution): Promise<SkillMutationResult>
  candidates(cwd?: string): Promise<{ ok: boolean; candidates?: SkillImportCandidate[]; error?: string }>
  importSkill(input: SkillImportInput): Promise<SkillMutationResult>
}

/**
 * 订阅中央技能库并按稳定 ID 执行增删改与导入。
 * @author ddj 2026年12月21号
 * @returns 列表状态与写操作
 */
export function useSkillsLibrary(): SkillsLibraryApi {
  const [data, setData] = React.useState<SkillListPayload | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const mountedRef = React.useRef(true)
  const sourceRef = React.useRef('skills-' + Math.random().toString(36).slice(2))
  const busyRef = React.useRef(false)

  const reload = React.useCallback(async (initial = false): Promise<void> => {
    if (initial) setLoading(true)
    try {
      const res = await rpc('skillLibrary.list', {})
      if (!mountedRef.current) return
      if (res && res.ok) {
        setData(res as unknown as SkillListPayload)
        setError('')
      } else {
        setError(res?.error ?? '读取技能库失败')
      }
    } catch (cause) {
      if (mountedRef.current) setError('读取技能库异常：' + String(cause))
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
    window.addEventListener(SKILLS_CHANGED_EVENT, onChanged)
    return () => {
      mountedRef.current = false
      window.removeEventListener(SKILLS_CHANGED_EVENT, onChanged)
    }
  }, [reload])

  const run = React.useCallback(async (
    method: 'skillLibrary.save' | 'skillLibrary.toggle' | 'skillLibrary.remove' | 'skillLibrary.assign' | 'skillLibrary.import',
    args: Record<string, unknown>,
  ): Promise<SkillMutationResult> => {
    if (busyRef.current) return { ok: false, error: '上一个操作仍在保存，请稍候' }
    busyRef.current = true
    setBusy(true)
    try {
      const res = await rpc(method, args as never) as unknown as { ok: boolean; error?: string; skill?: ManagedSkillInfo; warning?: string }
      if (!res || !res.ok) return { ok: false, error: res?.error ?? '操作失败' }
      await reload(false)
      window.dispatchEvent(new CustomEvent(SKILLS_CHANGED_EVENT, { detail: { source: sourceRef.current } }))
      return { ok: true, skill: res.skill, warning: res.warning }
    } catch (cause) {
      return { ok: false, error: '操作异常：' + String(cause) }
    } finally {
      busyRef.current = false
      if (mountedRef.current) setBusy(false)
    }
  }, [reload])

  const read = React.useCallback(async (id: string): Promise<{ ok: boolean; content?: string; error?: string }> => {
    try {
      const res = await rpc('skillLibrary.read', { id })
      if (res?.ok) return { ok: true, content: res.content }
      return { ok: false, error: res?.error ?? '读取技能正文失败' }
    } catch (cause) {
      return { ok: false, error: '读取技能正文异常：' + String(cause) }
    }
  }, [])

  const save = React.useCallback((input: SkillSaveInput) => run('skillLibrary.save', input as unknown as Record<string, unknown>), [run])
  const toggle = React.useCallback((id: string, enabled: boolean) => run('skillLibrary.toggle', { id, enabled }), [run])
  const remove = React.useCallback((id: string) => run('skillLibrary.remove', { id }), [run])
  const assign = React.useCallback((id: string, distribution: SkillDistribution) => run('skillLibrary.assign', { id, distribution }), [run])
  const importSkill = React.useCallback((input: SkillImportInput) => run('skillLibrary.import', input as unknown as Record<string, unknown>), [run])

  const reveal = React.useCallback(async (id: string): Promise<SkillMutationResult> => {
    try {
      const res = await rpc('skillLibrary.reveal', { id })
      if (res?.ok) return { ok: true }
      return { ok: false, error: res?.error ?? '打开技能位置失败' }
    } catch (cause) {
      return { ok: false, error: '打开技能位置异常：' + String(cause) }
    }
  }, [])

  const candidates = React.useCallback(async (cwd?: string) => {
    try {
      const res = await rpc('skillLibrary.importCandidates', cwd ? { cwd } : {})
      if (res?.ok) return { ok: true, candidates: res.candidates }
      return { ok: false, error: res?.error ?? '读取可导入技能失败' }
    } catch (cause) {
      return { ok: false, error: '读取可导入技能异常：' + String(cause) }
    }
  }, [])

  return { data, loading, error, busy, reload, read, save, toggle, remove, reveal, assign, candidates, importSkill }
}
