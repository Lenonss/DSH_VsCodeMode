/**
 * dsh-vscode-mode client — 中央托管技能库。
 * Agent 配置「Skill」页签挂载本组件；外观与交互对齐规则库，额外说明原生目录副本与导入来源。
 * 作者 ddj 2026年12月21号
 */
import React from 'react'
import '../styles/rules.css'
import '../styles/skills.css'
import { useSkillsLibrary } from './useSkillsLibrary.js'
import { SkillEditor } from './SkillEditor.js'
import {
  createEditForm, createNewForm, scopeOfForm, filterSkills, findWorkspace, hasStaleTarget,
  parseSkillMeta, skillStats, targetLabel, validateSkillForm, workspaceKey,
} from './skillUi.js'
import type { SkillFormState, SkillScopeFilter, SkillStatusFilter } from './skillUi.js'
import type { ManagedSkillInfo, SkillImportCandidate, SkillWorkspace } from '../../shared/skillLibrary.js'
import type { SkillMutationResult } from './useSkillsLibrary.js'
import {
  IconAlert, IconCheck, IconClose, IconFolder, IconFolderOpen, IconGlobe, IconPlus, IconRuleFile, IconSearch, IconTrash,
} from '../rules/icons.js'

const h = React.createElement

export interface SkillLibraryProps {
  variant?: 'settings' | 'sidebar'
  currentWorkspacePath?: string | null
  notify?: (message: string) => void
}

interface ImportPanelProps {
  candidates: SkillImportCandidate[]
  loading: boolean
  error: string
  busy: boolean
  onPick(candidate: SkillImportCandidate): void
  onClose(): void
}

/** 导入面板：列出当前原生技能，点击后复制到托管库，不改原件。 */
function ImportPanel(props: ImportPanelProps): React.ReactElement {
  const sourceLabel = (candidate: SkillImportCandidate): string => candidate.source === 'project' ? '当前工作区原生技能' : '全局原生技能'
  return h('div', { className: 'vsm-skills-import', role: 'region', 'aria-label': '从已有技能导入' },
    h('div', { className: 'vsm-skills-import-head' },
      h('div', null, h('strong', null, '从已有技能导入'), h('span', null, '复制整个技能目录到托管库，原目录保持不动；同名源会先暂存为停用。')),
      h('button', { type: 'button', className: 'vsm-rules-iconbtn', title: '关闭导入面板', 'aria-label': '关闭导入面板', onClick: props.onClose }, h(IconClose, { size: 13 }))),
    props.loading && h('div', { className: 'vsm-skills-import-empty' }, '正在扫描原生技能目录…'),
    props.error && h('div', { className: 'vsm-rules-banner error', role: 'alert' }, h(IconAlert, { size: 14 }), h('span', null, props.error)),
    !props.loading && !props.error && props.candidates.length === 0 && h('div', { className: 'vsm-skills-import-empty' }, '当前原生技能目录里没有可导入的技能。'),
    !props.loading && props.candidates.length > 0 && h('div', { className: 'vsm-skills-import-list' },
      props.candidates.map((candidate) => h('div', { key: candidate.path, className: 'vsm-skills-import-row' },
        h('span', { className: 'vsm-skills-import-icon' }, h(IconRuleFile, { size: 15 })),
        h('span', { className: 'vsm-skills-import-copy' },
          h('strong', null, candidate.name, h('em', null, sourceLabel(candidate))),
          h('small', { title: candidate.description }, candidate.description || '暂无描述')),
        h('button', { type: 'button', className: 'vsm-rule-btn', disabled: props.busy, onClick: () => props.onPick(candidate) }, '导入')))),
    props.candidates.length > 0 && h('p', { className: 'vsm-rule-inline-note' }, '全局来源默认分发到全局；项目来源默认分发到来源工作区。原生同名技能仍在时，导入副本会暂存为停用，避免覆盖。'))
}

/** 列表单行：技能元信息、受管副本数量、打开位置与移除。 */
function SkillRow(props: {
  skill: ManagedSkillInfo
  workspaces: SkillWorkspace[]
  active: boolean
  busy: boolean
  reading: boolean
  onOpen(skill: ManagedSkillInfo): void
  onToggle(skill: ManagedSkillInfo): void
  onReveal(skill: ManagedSkillInfo): void
  onRemove(skill: ManagedSkillInfo): void
}): React.ReactElement {
  const { skill, workspaces } = props
  const stale = hasStaleTarget(skill, workspaces)
  const meta = skill.error ? '解析失败：' + skill.error : (skill.description || '暂无描述')
  return h('article', { className: 'vsm-rule-row' + (skill.enabled ? '' : ' is-off') + (props.active ? ' is-active' : ''), role: 'listitem' },
    h('button', {
      type: 'button', className: 'vsm-rule-row-main', onClick: () => props.onOpen(skill),
      'aria-current': props.active ? 'true' : undefined, title: skill.absPath,
    },
      h('span', { className: 'vsm-rule-row-top' },
        h('span', { className: 'vsm-rule-file' }, h(IconRuleFile, { size: 14 }), h('span', { className: 'vsm-rule-filename' }, skill.name)),
        h('span', { className: 'vsm-skill-kind-pill' }, skill.invocation.userInvocable ? '可手动调用' : '仅模型可用')),
      h('span', { className: 'vsm-rule-desc' }, meta),
      h('span', { className: 'vsm-rule-meta' },
        h('span', {
          className: 'vsm-rule-target-pill ' + (skill.distribution.mode === 'global' ? 'global' : 'workspaces') + (stale ? ' stale' : ''),
          title: skill.distribution.mode === 'workspaces' ? skill.distribution.workspacePaths.join('\n') : '全局生效',
        },
          skill.distribution.mode === 'global' ? h(IconGlobe, { size: 12 }) : h(IconFolder, { size: 12 }),
          targetLabel(skill, workspaces)),
        skill.enabled && h('span', { className: 'vsm-rule-mini-flag' }, '已复制 ' + skill.deployed.length + ' 处'),
        stale && h('span', { className: 'vsm-rule-mini-flag stale' }, '目标失效'),
        !skill.enabled && h('span', { className: 'vsm-rule-mini-flag' }, '已停用'),
        props.reading && h('span', { className: 'vsm-rule-mini-flag' }, '读取中…'),
        !skill.invocation.modelInvocable && h('span', { className: 'vsm-rule-mini-flag' }, '模型不可见'))),
    h('div', { className: 'vsm-rule-row-actions' },
      h('button', {
        type: 'button', className: 'vsm-rules-iconbtn vsm-rule-row-action open', title: '打开技能「' + skill.name + '」的中央文件位置',
        'aria-label': '打开技能「' + skill.name + '」的中央文件位置', onClick: () => props.onReveal(skill),
      }, h(IconFolderOpen, { size: 15 })),
      h('button', {
        type: 'button', className: 'vsm-rules-iconbtn vsm-rule-row-action remove', title: '移除技能「' + skill.name + '」及其受管副本',
        'aria-label': '移除技能「' + skill.name + '」', disabled: props.busy, onClick: () => props.onRemove(skill),
      }, h(IconTrash, { size: 15 }))),
    h('button', {
      type: 'button', role: 'switch', 'aria-checked': skill.enabled,
      'aria-label': (skill.enabled ? '停用技能 ' : '启用技能 ') + skill.name,
      title: props.active ? '请先关闭编辑器再切换启停' : (skill.enabled ? '已启用，点击停用并清理受管副本' : '已停用，点击启用并复制到分发目录'),
      disabled: props.busy || props.active || Boolean(skill.error),
      className: 'vsm-rule-switch' + (skill.enabled ? ' on' : ''),
      onClick: () => props.onToggle(skill),
    }, h('span', { className: 'vsm-rule-switch-knob' })))
}

/** 列表主体：统一处理加载、错误、空库、无匹配与正常列表。 */
function SkillListBody(props: {
  api: ReturnType<typeof useSkillsLibrary>
  skills: ManagedSkillInfo[]
  visible: ManagedSkillInfo[]
  workspaces: SkillWorkspace[]
  form: SkillFormState | null
  reading: string
  filtering: boolean
  onOpenNew(): void
  onOpen(skill: ManagedSkillInfo): void
  onToggle(skill: ManagedSkillInfo): void
  onReveal(skill: ManagedSkillInfo): void
  onRemove(skill: ManagedSkillInfo): void
  onClear(): void
}): React.ReactElement {
  const { api } = props
  if (api.loading && !api.data) return h('div', { className: 'vsm-rules-skeletons', 'aria-label': '正在读取技能库' },
    [0, 1, 2].map((index) => h('div', { key: index, className: 'vsm-rules-skeleton' })))
  if (api.error && !api.data) return h('div', { className: 'vsm-rules-empty error' },
    h(IconAlert, { size: 20 }), h('strong', null, '读取技能库失败'), h('p', null, api.error),
    h('button', { type: 'button', className: 'vsm-rule-btn', onClick: () => { void api.reload(true) } }, '重试'))
  if (props.skills.length === 0) return h('div', { className: 'vsm-rules-empty' },
    h('span', { className: 'vsm-rules-empty-icon' }, h(IconRuleFile, { size: 24 })),
    h('strong', null, '还没有托管技能'), h('p', null, '新建一条技能，或从已有原生技能复制导入；启用后会分发到 DSH 的原生目录。'),
    h('button', { type: 'button', className: 'vsm-rule-btn primary', onClick: props.onOpenNew }, h(IconPlus, { size: 14 }), '新建第一条技能'))
  if (props.visible.length === 0) return h('div', { className: 'vsm-rules-empty' },
    h(IconSearch, { size: 22 }), h('strong', null, '没有匹配的技能'), h('p', null, '换个关键词，或清除当前筛选条件。'),
    props.filtering && h('button', { type: 'button', className: 'vsm-rule-btn', onClick: props.onClear }, '清除筛选'))
  return h('div', { className: 'vsm-rules-list', role: 'list' },
    props.visible.map((skill) => h(SkillRow, {
      key: skill.id, skill, workspaces: props.workspaces, busy: api.busy, reading: props.reading === skill.id,
      active: props.form?.mode === 'edit' && props.form.id === skill.id,
      onOpen: props.onOpen, onToggle: props.onToggle, onReveal: props.onReveal, onRemove: props.onRemove,
    })))
}

/**
 * 托管技能管理主界面。
 * @author ddj 2026年12月21号
 * @param props 展示上下文与当前工作区
 * @returns 技能管理主从工作区
 */
export function SkillLibrary(props: SkillLibraryProps): React.ReactElement {
  const variant = props.variant ?? 'settings'
  const api = useSkillsLibrary()
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const skills = api.data?.skills ?? []
  const workspaces = api.data?.workspaces ?? []
  const currentWorkspace = React.useMemo(
    () => findWorkspace(workspaces, props.currentWorkspacePath ?? undefined),
    [workspaces, props.currentWorkspacePath],
  )
  const [form, setForm] = React.useState<SkillFormState | null>(null)
  const [query, setQuery] = React.useState('')
  const [status, setStatus] = React.useState<SkillStatusFilter>('all')
  const [scope, setScope] = React.useState<SkillScopeFilter>('all')
  const [notice, setNotice] = React.useState<{ text: string; error: boolean } | null>(null)
  const [reading, setReading] = React.useState('')
  const [importOpen, setImportOpen] = React.useState(false)
  const [importCandidates, setImportCandidates] = React.useState<SkillImportCandidate[]>([])
  const [importLoading, setImportLoading] = React.useState(false)
  const [importError, setImportError] = React.useState('')
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const formRef = React.useRef<SkillFormState | null>(null)
  const mountedRef = React.useRef(true)
  formRef.current = form

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])
  React.useEffect(() => {
    if (scope === 'current' && !currentWorkspace) setScope('all')
  }, [scope, currentWorkspace])

  const notify = (text: string, error = false): void => {
    setNotice({ text, error })
    props.notify?.(text)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => { if (mountedRef.current) setNotice(null) }, error ? 7000 : 4200)
  }
  const confirmDiscard = (): boolean => !formRef.current?.dirty || window.confirm('当前技能有未保存的修改，确认放弃这些修改？')

  const openNew = (): void => {
    if (!confirmDiscard()) return
    setForm(createNewForm(currentWorkspace))
    setNotice(null)
    setImportOpen(false)
  }

  const openEdit = async (skill: ManagedSkillInfo): Promise<void> => {
    if (formRef.current?.id === skill.id) return
    if (!confirmDiscard()) return
    setReading(skill.id)
    const res = await api.read?.(skill.id)
    setReading('')
    if (!mountedRef.current) return
    if (res?.ok) {
      setForm(createEditForm(skill, res.content ?? ''))
      setImportOpen(false)
      setNotice(null)
    } else notify(res?.error ?? '读取技能正文失败', true)
  }

  const patchForm = (patch: Partial<SkillFormState>, clearError?: string): void => {
    setForm((prev) => prev ? {
      ...prev, ...patch, dirty: true, serverError: '',
      errors: clearError ? { ...prev.errors, [clearError]: '' } : prev.errors,
    } : prev)
  }
  const changeContent = (content: string): void => {
    const meta = parseSkillMeta(content)
    setForm((prev) => prev ? {
      ...prev, content, name: prev.mode === 'new' ? meta.name : prev.name, description: meta.description,
      dirty: true, serverError: '', errors: { ...prev.errors, name: '', description: '' },
    } : prev)
  }
  const changeScopeMode = (mode: 'global' | 'workspaces'): void => {
    const prev = formRef.current
    if (!prev || prev.distributionMode === mode) return
    const paths = mode === 'workspaces' && prev.workspacePaths.length === 0 && currentWorkspace ? [currentWorkspace.path] : prev.workspacePaths
    patchForm({ distributionMode: mode, workspacePaths: paths }, 'workspaces')
  }
  const toggleWorkspace = (path: string): void => {
    const prev = formRef.current
    if (!prev) return
    const key = workspaceKey(path)
    const exists = prev.workspacePaths.some((entry) => workspaceKey(entry) === key)
    const workspacePaths = exists ? prev.workspacePaths.filter((entry) => workspaceKey(entry) !== key) : prev.workspacePaths.concat(path)
    patchForm({ distributionMode: 'workspaces', workspacePaths }, 'workspaces')
  }
  const selectWorkspaces = (paths: string[]): void => patchForm({ distributionMode: 'workspaces', workspacePaths: paths }, 'workspaces')

  const saveForm = async (): Promise<void> => {
    const current = formRef.current
    if (!current || current.saving) return
    const errors = validateSkillForm(current, skills)
    if (Object.keys(errors).length > 0) {
      setForm({ ...current, errors, serverError: '' })
      return
    }
    setForm({ ...current, saving: true, errors: {}, serverError: '' })
    const res = await api.save({
      ...(current.mode === 'edit' ? { id: current.id } : {}),
      content: current.content, distribution: scopeOfForm(current), enabled: current.enabled,
    })
    if (!mountedRef.current) return
    if (res.ok) {
      setForm(null)
      notify((current.mode === 'new' ? '已创建并分发技能：' : '已保存技能：') + (res.skill?.name ?? parseSkillMeta(current.content).name))
    } else {
      setForm((prev) => prev ? { ...prev, saving: false, serverError: res.error ?? '保存失败，请重试' } : prev)
    }
  }

  const confirmRemove = (skill: ManagedSkillInfo, hasDraft: boolean): boolean => {
    const copies = skill.enabled ? '\n将同时清理 ' + skill.deployed.length + ' 个原生目录中的受管副本。' : ''
    return window.confirm('移除托管技能「' + skill.name + '」？\n中央正文会删除，且无法恢复。' + copies + (hasDraft ? '\n当前未保存的修改也会一并丢弃。' : ''))
  }
  const removeSkill = async (skill: ManagedSkillInfo, draft: boolean): Promise<void> => {
    if (!confirmRemove(skill, draft)) return
    const res = await api.remove(skill.id)
    if (!mountedRef.current) return
    if (!res.ok) { notify(res.error ?? '移除技能失败', true); return }
    if (formRef.current?.mode === 'edit' && formRef.current.id === skill.id) setForm(null)
    notify('已移除技能及受管副本：' + skill.name)
  }

  const deleteForm = async (): Promise<void> => {
    const current = formRef.current
    if (!current || current.saving) return
    const skill = skills.find((item) => item.id === current.id)
    if (!skill) { setForm(null); return }
    await removeSkill(skill, current.dirty)
  }

  const toggleSkill = async (skill: ManagedSkillInfo): Promise<void> => {
    const res = await api.toggle(skill.id, !skill.enabled)
    if (!mountedRef.current) return
    if (res.ok) notify((skill.enabled ? '已停用并清理受管副本：' : '已启用并分发：') + skill.name)
    else notify(res.error ?? '切换技能启停失败', true)
  }

  const openFolder = async (skill: ManagedSkillInfo): Promise<void> => {
    const res = await api.reveal(skill.id)
    if (!res.ok) notify(res.error ?? '打开技能位置失败', true)
  }

  const loadImport = async (): Promise<void> => {
    setImportOpen(true)
    setImportLoading(true)
    setImportError('')
    const res = await api.candidates(props.currentWorkspacePath ?? undefined)
    if (!mountedRef.current) return
    setImportLoading(false)
    if (res.ok) setImportCandidates(res.candidates ?? [])
    else { setImportCandidates([]); setImportError(res.error ?? '读取可导入技能失败') }
  }

  const pickImport = async (candidate: SkillImportCandidate): Promise<void> => {
    const res: SkillMutationResult = await api.importSkill({ path: candidate.path, ...(props.currentWorkspacePath ? { cwd: props.currentWorkspacePath } : {}) })
    if (!mountedRef.current) return
    if (!res.ok) { notify(res.error ?? '导入技能失败', true); return }
    setImportOpen(false)
    const warn = res.warning ? ' ' + res.warning : ''
    notify((warn ? '已导入技能（暂存为停用）：' : '已导入技能：') + (res.skill?.name ?? candidate.name) + warn, Boolean(warn))
  }

  const stats = skillStats(skills)
  const visible = filterSkills(skills, workspaces, { query, status, scope, currentWorkspace: currentWorkspace?.path })
  const filtering = query.trim() !== '' || status !== 'all' || scope !== 'all'
  const banners: React.ReactNode[] = []
  if (api.error && api.data) banners.push(h('div', { key: 'load', className: 'vsm-rules-banner error', role: 'alert' }, h(IconAlert, { size: 15 }),
    h('div', null, h('strong', null, '刷新技能库失败'), h('p', null, api.error), h('button', { type: 'button', className: 'vsm-rule-textbtn', onClick: () => { void api.reload(false) } }, '重试'))))
  if (notice) banners.push(h('div', { key: 'notice', className: 'vsm-rules-notice' + (notice.error ? ' error' : ''), role: notice.error ? 'alert' : 'status' },
    notice.error ? h(IconAlert, { size: 14 }) : h(IconCheck, { size: 14 }), h('span', null, notice.text),
    h('button', { type: 'button', className: 'vsm-rules-iconbtn', 'aria-label': '关闭提示', onClick: () => setNotice(null) }, h(IconClose, { size: 12 }))))

  return h('div', { ref: rootRef, className: 'vsm-rules vsm-skills is-' + variant },
    variant === 'settings' && h('div', { className: 'vsm-rules-intro' },
      h('div', null,
        h('h3', null, '技能库'),
        h('p', null, '每个技能只维护一份正文和资源。启用后复制到 DSH 原生技能目录，按全局或指定工作区分发；停用、移出范围或移除时同步清理受管副本，原生技能保持不动。')),
      h('span', { className: 'vsm-rules-store-chip', title: api.data?.root ?? '中央技能库位置' }, h('span', { className: 'vsm-rules-store-dot' }), '中央技能库')),
    h('div', { className: 'vsm-rules-shell' + (form ? ' is-editing' : '') },
      h('aside', { className: 'vsm-rules-listpane', 'aria-label': '技能列表' },
        h('div', { className: 'vsm-rules-toolbar' },
          h('div', { className: 'vsm-rules-stats', 'aria-label': '技能统计' },
            h('span', { className: 'vsm-rules-stat total' }, h('b', null, String(stats.total)), ' 个技能'),
            h('span', { className: 'vsm-rules-stat' }, '全局 ', h('b', null, String(stats.global))),
            h('span', { className: 'vsm-rules-stat' }, '指定 ', h('b', null, String(stats.workspace))),
            stats.disabled > 0 && h('span', { className: 'vsm-rules-stat muted' }, '停用 ', h('b', null, String(stats.disabled)))),
          h('div', { className: 'vsm-skills-actions' },
            h('button', { type: 'button', className: 'vsm-rule-btn', disabled: api.busy, title: '从全局或当前工作区的原生技能复制导入', onClick: () => { void loadImport() } }, '导入已有'),
            h('button', { type: 'button', className: 'vsm-rule-btn primary', onClick: openNew }, h(IconPlus, { size: 14 }), '新建技能'))),
        h('div', { className: 'vsm-rules-filters' },
          h('label', { className: 'vsm-rules-search' },
            h(IconSearch, { size: 14 }),
            h('input', { value: query, placeholder: '搜索技能名、描述或工作区', 'aria-label': '搜索技能', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value) }),
            query !== '' && h('button', { type: 'button', className: 'vsm-rules-iconbtn', 'aria-label': '清空搜索', onClick: () => setQuery('') }, h(IconClose, { size: 12 }))),
          h('div', { className: 'vsm-rules-selects' },
            h('select', { value: status, 'aria-label': '按启停状态筛选', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStatus(event.target.value as SkillStatusFilter) },
              h('option', { value: 'all' }, '全部状态'), h('option', { value: 'enabled' }, '已启用'), h('option', { value: 'disabled' }, '已停用')),
            h('select', { value: scope, 'aria-label': '按分发范围筛选', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setScope(event.target.value as SkillScopeFilter) },
              h('option', { value: 'all' }, '全部范围'), h('option', { value: 'global' }, '全局生效'), h('option', { value: 'workspaces' }, '指定工作区'),
              h('option', { value: 'current', disabled: !currentWorkspace }, '当前工作区生效')))),
        h('div', { className: 'vsm-rules-banners' }, banners),
        importOpen && h(ImportPanel, {
          candidates: importCandidates, loading: importLoading, error: importError, busy: api.busy,
          onPick: (candidate) => { void pickImport(candidate) }, onClose: () => setImportOpen(false),
        }),
        h(SkillListBody, {
          api, skills, visible, workspaces, form, reading, filtering,
          onOpenNew: openNew, onOpen: (skill) => { void openEdit(skill) }, onToggle: (skill) => { void toggleSkill(skill) },
          onReveal: (skill) => { void openFolder(skill) }, onRemove: (skill) => { void removeSkill(skill, formRef.current?.id === skill.id && Boolean(formRef.current?.dirty)) },
          onClear: () => { setQuery(''); setStatus('all'); setScope('all') },
        })),
      h('section', { className: 'vsm-rules-detailpane', 'aria-label': '技能编辑' },
        form
          ? h(SkillEditor, {
              form, workspaces, currentWorkspace, onContent: changeContent,
              onDistributionMode: changeScopeMode, onToggleWorkspace: toggleWorkspace, onSelectWorkspaces: selectWorkspaces,
              onSave: () => { void saveForm() }, onCancel: () => { if (confirmDiscard()) setForm(null) }, onDelete: () => { void deleteForm() },
            })
          : h('div', { className: 'vsm-rules-placeholder' },
              h('span', { className: 'vsm-rules-placeholder-art' }, h(IconRuleFile, { size: 28 })),
              h('h3', null, '选择一个技能开始编辑'),
              h('p', null, '在左侧查看正文与分发范围，或新建、导入一条托管技能。')))))
}
