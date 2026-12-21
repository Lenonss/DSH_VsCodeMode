/**
 * dsh-vscode-mode client — 共用的集中式规则管理界面。
 * 设置页「Agent 配置 → 规则」与侧边栏「规则」都挂载本组件；宽屏主从布局，窄容器单列。
 * 作者 ddj 2026年12月18号
 */
import React from 'react'
import { rpc } from '../rpc.js'
import '../styles/rules.css'
import { useRulesLibrary } from './useRulesLibrary.js'
import { RuleEditor } from './RuleEditor.js'
import {
  RULE_TYPE_LABEL, createEditForm, createNewForm, distributionOfForm, filterRules, findWorkspace,
  hasStaleTarget, rebuildRuleContent, ruleStats, syncFormFromContent, targetLabel, validateRuleForm, workspaceKey,
} from './ruleUi.js'
import type { RuleFormState, RuleScopeFilter, RuleStatusFilter } from './ruleUi.js'
import type { RuleInfo, RuleType, RuleWorkspace } from '../../shared/rules.js'
import { IconAlert, IconCheck, IconClose, IconFolder, IconFolderOpen, IconGlobe, IconPlus, IconRuleFile, IconSearch, IconTrash } from './icons.js'

export interface RuleLibraryProps {
  /** 外观上下文：设置页带标题说明，侧边栏占满可用高度。 */
  variant?: 'settings' | 'sidebar'
  /** 当前会话 cwd（用来预选新建范围与「当前工作区」筛选）。 */
  currentWorkspacePath?: string | null
  /** 侧边栏通知回调（可选）。 */
  notify?: (message: string) => void
}

/**
 * 规则管理主界面。
 * @author ddj 2026年12月18号
 * @param props 展示上下文与当前工作区
 * @returns 规则管理工作区
 */
export function RuleLibrary(props: RuleLibraryProps): React.ReactElement {
  const variant = props.variant ?? 'settings'
  const api = useRulesLibrary()
  const rules = api.data?.rules ?? []
  const workspaces = api.data?.workspaces ?? []
  const currentWorkspace = React.useMemo(
    () => findWorkspace(workspaces, props.currentWorkspacePath ?? undefined),
    [workspaces, props.currentWorkspacePath],
  )
  const [form, setForm] = React.useState<RuleFormState | null>(null)
  const [query, setQuery] = React.useState('')
  const [status, setStatus] = React.useState<RuleStatusFilter>('all')
  const [scope, setScope] = React.useState<RuleScopeFilter>('all')
  const [notice, setNotice] = React.useState<{ text: string; error: boolean } | null>(null)
  const [reading, setReading] = React.useState('')
  const [migrationOpen, setMigrationOpen] = React.useState(true)
  const noticeTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const formRef = React.useRef<RuleFormState | null>(null)
  const mountedRef = React.useRef(true)
  formRef.current = form

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (noticeTimer.current) clearTimeout(noticeTimer.current)
    }
  }, [])
  React.useEffect(() => {
    if (scope === 'current' && !currentWorkspace) setScope('all')
  }, [scope, currentWorkspace])

  const notify = (text: string, error = false): void => {
    setNotice({ text, error })
    props.notify?.(text)
    if (noticeTimer.current) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => { if (mountedRef.current) setNotice(null) }, error ? 7000 : 4200)
  }

  const confirmDiscard = (): boolean => !formRef.current?.dirty || window.confirm('当前规则有未保存的修改，确认放弃这些修改？')

  /**
   * 规则分发范围的确认文案。
   * @author ddj 2026年12月18号
   * @param distribution 规则分发范围
   * @returns 生效范围文案
   */
  const scopeTextOf = (distribution: RuleInfo['distribution']): string => distribution.mode === 'global'
    ? '所有工作区'
    : '指定的 ' + distribution.workspacePaths.length + ' 个工作区'

  /**
   * 删除前确认：写明规则名、生效范围与未保存草稿的后果。
   * @author ddj 2026年12月18号
   * @param filename 规则文件名
   * @param scopeText 生效范围文案
   * @param hasDraft 是否存在会一并丢弃的未保存修改
   * @returns 用户是否确认删除
   */
  const confirmRemove = (filename: string, scopeText: string, hasDraft: boolean): boolean => {
    const draftNote = hasDraft ? '\n当前未保存的修改也会一并丢弃。' : ''
    return window.confirm('删除规则「' + filename + '」？\n它将不再对' + scopeText + '生效，且无法恢复。' + draftNote)
  }

  const openNew = (): void => {
    if (!confirmDiscard()) return
    setForm(createNewForm(currentWorkspace))
    setNotice(null)
  }

  const openEdit = async (rule: RuleInfo): Promise<void> => {
    if (formRef.current?.id === rule.id) return
    if (!confirmDiscard()) return
    setReading(rule.id)
    try {
      const res = await rpc('rules.read', { id: rule.id })
      if (res?.ok) setForm(createEditForm(rule, res.content))
      else notify(res?.error ?? '读取规则正文失败', true)
    } catch (cause) {
      notify('读取规则异常：' + String(cause), true)
    } finally {
      setReading('')
    }
  }

  const patchForm = (patch: Partial<RuleFormState>, clearError?: string): void => {
    setForm((prev) => prev ? {
      ...prev, ...patch, dirty: true, serverError: '',
      errors: clearError ? { ...prev.errors, [clearError]: '' } : prev.errors,
    } : prev)
  }

  const changeType = (type: RuleType): void => {
    const prev = formRef.current
    if (!prev || prev.fmType === type) return
    patchForm({ fmType: type, content: rebuildRuleContent(prev.content, type, prev.desc, prev.globsText) }, 'globs')
  }

  const changeDesc = (desc: string): void => {
    const prev = formRef.current
    if (!prev) return
    patchForm({ desc, content: rebuildRuleContent(prev.content, prev.fmType, desc, prev.globsText) })
  }

  const changeGlobs = (globsText: string): void => {
    const prev = formRef.current
    if (!prev) return
    patchForm({ globsText, content: rebuildRuleContent(prev.content, prev.fmType, prev.desc, globsText) }, 'globs')
  }

  const changeContent = (content: string): void => {
    setForm((prev) => prev ? syncFormFromContent(prev, content) : prev)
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

  const selectWorkspaces = (paths: string[]): void => {
    patchForm({ distributionMode: 'workspaces', workspacePaths: paths }, 'workspaces')
  }

  const saveForm = async (): Promise<void> => {
    const current = formRef.current
    if (!current || current.saving) return
    const errors = validateRuleForm(current, rules)
    if (Object.keys(errors).length > 0) {
      setForm({ ...current, errors, serverError: '' })
      return
    }
    setForm({ ...current, saving: true, errors: {}, serverError: '' })
    const res = await api.save({
      ...(current.mode === 'edit' ? { id: current.id } : {}),
      filename: current.filename.trim(),
      content: current.content,
      distribution: distributionOfForm(current),
    })
    if (res.ok) {
      const savedName = res.rule?.filename ?? current.filename.trim()
      setForm(null)
      notify(current.mode === 'new' ? '已创建规则：' + savedName : '已保存规则：' + savedName)
    } else {
      setForm((prev) => prev ? { ...prev, saving: false, serverError: res.error ?? '保存失败，请重试' } : prev)
    }
  }

  const deleteForm = async (): Promise<void> => {
    const current = formRef.current
    if (!current || current.mode !== 'edit' || current.saving) return
    const scopeText = current.distributionMode === 'global'
      ? '所有工作区'
      : '指定的 ' + current.workspacePaths.length + ' 个工作区'
    if (!confirmRemove(current.filename, scopeText, current.dirty)) return
    setForm({ ...current, saving: true, serverError: '' })
    const res = await api.remove(current.id)
    if (res.ok) {
      setForm(null)
      notify('已删除规则：' + current.filename)
    } else {
      setForm((prev) => prev ? { ...prev, saving: false, serverError: res.error ?? '删除失败，请重试' } : prev)
    }
  }

  /**
   * 列表行内移除规则：确认后复用删除接口，必要时关闭正在编辑的规则。
   * @author ddj 2026年12月18号
   * @param rule 待移除规则
   * @returns 无
   */
  const deleteRuleRow = async (rule: RuleInfo): Promise<void> => {
    if (api.busy) return
    const editing = formRef.current?.mode === 'edit' && formRef.current.id === rule.id
    const hasDraft = Boolean(editing && formRef.current?.dirty)
    if (!confirmRemove(rule.filename, scopeTextOf(rule.distribution), hasDraft)) return

    const res = await api.remove(rule.id)
    if (!res.ok) {
      notify(res.error ?? '删除失败，请重试', true)
      return
    }
    if (formRef.current?.mode === 'edit' && formRef.current.id === rule.id) setForm(null)
    notify('已删除规则：' + rule.filename)
  }

  /**
   * 在系统文件管理器中打开规则所在文件夹。
   * @author ddj 2026年12月18号
   * @param rule 目标规则
   * @returns 无
   */
  const openRuleFolder = async (rule: RuleInfo): Promise<void> => {
    const res = await api.reveal(rule.id)
    if (!res.ok) notify(res.error ?? '打开规则文件夹失败', true)
  }

  const cancelForm = (): void => {
    if (!confirmDiscard()) return
    setForm(null)
  }

  const toggleRule = async (rule: RuleInfo): Promise<void> => {
    const res = await api.toggle(rule.id, !rule.enabled)
    if (res.ok) notify((rule.enabled ? '已停用：' : '已启用：') + rule.filename)
    else notify(res.error ?? '切换启停失败', true)
  }

  const clearFilters = (): void => {
    setQuery('')
    setStatus('all')
    setScope('all')
  }

  const stats = ruleStats(rules)
  const visible = filterRules(rules, workspaces, { query, status, scope, currentWorkspace: currentWorkspace?.path })
  const migration = api.data?.migration
  const filtering = query.trim() !== '' || status !== 'all' || scope !== 'all'

  const listBody = (): React.ReactElement => {
    if (api.loading && !api.data) return React.createElement('div', { className: 'vsm-rules-skeletons', 'aria-label': '正在读取规则库' },
      [0, 1, 2].map((index) => React.createElement('div', { key: index, className: 'vsm-rules-skeleton' })))
    if (api.error) return React.createElement('div', { className: 'vsm-rules-empty error' },
      React.createElement(IconAlert, { size: 20 }), React.createElement('strong', null, '读取规则库失败'), React.createElement('p', null, api.error),
      React.createElement('button', { type: 'button', className: 'vsm-rule-btn', onClick: () => { void api.reload(true) } }, '重试'))
    if (rules.length === 0) return React.createElement('div', { className: 'vsm-rules-empty' },
      React.createElement('span', { className: 'vsm-rules-empty-icon' }, React.createElement(IconRuleFile, { size: 24 })),
      React.createElement('strong', null, '还没有规则'), React.createElement('p', null, '新建第一条规则，再选择它要对哪些工作区生效。'),
      React.createElement('button', { type: 'button', className: 'vsm-rule-btn primary', onClick: openNew }, React.createElement(IconPlus, { size: 14 }), '新建第一条规则'))
    if (visible.length === 0) return React.createElement('div', { className: 'vsm-rules-empty' },
      React.createElement(IconSearch, { size: 22 }), React.createElement('strong', null, '没有匹配的规则'),
      React.createElement('p', null, '换个关键词，或清除当前的筛选条件。'),
      filtering && React.createElement('button', { type: 'button', className: 'vsm-rule-btn', onClick: clearFilters }, '清除筛选'))
    return React.createElement('div', { className: 'vsm-rules-list', role: 'list' },
      visible.map((rule) => ruleRow(rule)))
  }

  /**
   * 规则行的悬浮操作按钮：打开文件夹与移除。
   * @author ddj 2026年12月18号
   * @param rule 规则元信息
   * @returns 操作按钮组
   */
  const rowActions = (rule: RuleInfo): React.ReactElement => React.createElement('div', { className: 'vsm-rule-row-actions' },
    React.createElement('button', {
      type: 'button', className: 'vsm-rules-iconbtn vsm-rule-row-action open',
      title: '打开规则「' + rule.filename + '」所在文件夹',
      'aria-label': '打开规则「' + rule.filename + '」所在文件夹',
      onClick: () => { void openRuleFolder(rule) },
    }, React.createElement(IconFolderOpen, { size: 15 })),
    React.createElement('button', {
      type: 'button', className: 'vsm-rules-iconbtn vsm-rule-row-action remove',
      title: '移除规则「' + rule.filename + '」',
      'aria-label': '移除规则「' + rule.filename + '」',
      disabled: api.busy,
      onClick: () => { void deleteRuleRow(rule) },
    }, React.createElement(IconTrash, { size: 15 })))

  const ruleRow = (rule: RuleInfo): React.ReactElement => {
    const target = targetLabel(rule, workspaces)
    const stale = hasStaleTarget(rule, workspaces)
    const active = form?.mode === 'edit' && form.id === rule.id
    const editingThis = active
    return React.createElement('article', { key: rule.id, className: 'vsm-rule-row' + (rule.enabled ? '' : ' is-off') + (active ? ' is-active' : ''), role: 'listitem' },
      React.createElement('button', {
        type: 'button', className: 'vsm-rule-row-main', onClick: () => { void openEdit(rule) },
        'aria-current': active ? 'true' : undefined, title: rule.absPath,
      },
        React.createElement('span', { className: 'vsm-rule-row-top' },
          React.createElement('span', { className: 'vsm-rule-file' },
            React.createElement(IconRuleFile, { size: 14 }),
            React.createElement('span', { className: 'vsm-rule-filename' }, rule.filename)),
          React.createElement('span', { className: 'vsm-rule-type-pill type-' + rule.type }, RULE_TYPE_LABEL[rule.type])),
        React.createElement('span', { className: 'vsm-rule-desc' }, rule.error ? '解析失败：' + rule.error : (rule.description || (rule.type === 'auto' ? 'globs: ' + rule.globs.join(', ') : '暂无描述'))),
        React.createElement('span', { className: 'vsm-rule-meta' },
          React.createElement('span', { className: 'vsm-rule-target-pill ' + (rule.distribution.mode === 'global' ? 'global' : 'workspaces') + (stale ? ' stale' : ''), title: rule.distribution.mode === 'workspaces' ? rule.distribution.workspacePaths.join('\n') : '全局生效' },
            rule.distribution.mode === 'global' ? React.createElement(IconGlobe, { size: 12 }) : React.createElement(IconFolder, { size: 12 }), target),
          stale && React.createElement('span', { className: 'vsm-rule-mini-flag stale' }, '目标失效'),
          !rule.enabled && React.createElement('span', { className: 'vsm-rule-mini-flag' }, '已停用'),
          reading === rule.id && React.createElement('span', { className: 'vsm-rule-mini-flag' }, '读取中…'))),
      rowActions(rule),
      React.createElement('button', {
        type: 'button', role: 'switch', 'aria-checked': rule.enabled,
        'aria-label': (rule.enabled ? '停用规则 ' : '启用规则 ') + rule.filename,
        title: editingThis ? '请先关闭编辑器再切换启停' : (rule.enabled ? '已启用，点击停用' : '已停用，点击启用'),
        disabled: api.busy || editingThis,
        className: 'vsm-rule-switch' + (rule.enabled ? ' on' : ''),
        onClick: () => { void toggleRule(rule) },
      }, React.createElement('span', { className: 'vsm-rule-switch-knob' })))
  }

  const banner = (): React.ReactNode => {
    const nodes: React.ReactNode[] = []
    if (api.data && migration?.status === 'failed') {
      nodes.push(React.createElement('div', { key: 'migration-error', className: 'vsm-rules-banner error', role: 'alert' },
        React.createElement(IconAlert, { size: 15 }),
        React.createElement('div', null,
          React.createElement('strong', null, '旧规则迁移未完成'),
          React.createElement('p', null, '中央库暂不可用，继续读取旧目录。原因：' + (migration.error || '未知错误')),
          React.createElement('button', { type: 'button', className: 'vsm-rule-textbtn', onClick: () => { void api.reload(true) } }, '重试迁移')),
        React.createElement('button', { type: 'button', className: 'vsm-rules-iconbtn', 'aria-label': '关闭迁移提示', onClick: () => setMigrationOpen(false) }, React.createElement(IconClose, { size: 13 }))))
    } else if (api.data && migration?.status === 'done' && migration.imported > 0 && migrationOpen) {
      const extra = migration.conflicts.length > 0 ? '；其中 ' + migration.conflicts.length + ' 条因重名已自动改名，原目录仍保留' : ''
      nodes.push(React.createElement('div', { key: 'migration-done', className: 'vsm-rules-banner info', role: 'status' },
        React.createElement(IconCheck, { size: 15 }),
        React.createElement('div', null,
          React.createElement('strong', null, '已集中 ' + migration.imported + ' 条旧规则'),
          React.createElement('p', null, '原目录保留作备份，之后只在中央规则库维护' + extra + '。' + (migration.warnings.length > 0 ? ' 另有 ' + migration.warnings.length + ' 条读取提醒。' : '')),
          migration.conflicts.length > 0 && React.createElement('details', null,
            React.createElement('summary', null, '查看改名记录'),
            React.createElement('ul', null, migration.conflicts.map((item, index) => React.createElement('li', { key: index }, item))))),
        React.createElement('button', { type: 'button', className: 'vsm-rules-iconbtn', 'aria-label': '关闭迁移提示', onClick: () => setMigrationOpen(false) }, React.createElement(IconClose, { size: 13 }))))
    }
    if (notice) {
      nodes.push(React.createElement('div', { key: 'notice', className: 'vsm-rules-notice' + (notice.error ? ' error' : ''), role: notice.error ? 'alert' : 'status' },
        notice.error ? React.createElement(IconAlert, { size: 14 }) : React.createElement(IconCheck, { size: 14 }),
        React.createElement('span', null, notice.text),
        React.createElement('button', { type: 'button', className: 'vsm-rules-iconbtn', 'aria-label': '关闭提示', onClick: () => setNotice(null) }, React.createElement(IconClose, { size: 12 }))))
    }
    return nodes
  }

  return React.createElement('div', { className: 'vsm-rules is-' + variant },
    variant === 'settings' && React.createElement('div', { className: 'vsm-rules-intro' },
      React.createElement('div', null,
        React.createElement('h3', null, '规则库'),
        React.createElement('p', null, '每条规则只保存一份，按全局或指定工作区集中分发；改一次，各目标生效内容保持一致。')),
      React.createElement('span', { className: 'vsm-rules-store-chip', title: '中央规则库位置' }, React.createElement('span', { className: 'vsm-rules-store-dot' }), '中央规则库')),
    React.createElement('div', { className: 'vsm-rules-shell' + (form ? ' is-editing' : '') },
      React.createElement('aside', { className: 'vsm-rules-listpane', 'aria-label': '规则列表' },
        React.createElement('div', { className: 'vsm-rules-toolbar' },
          React.createElement('div', { className: 'vsm-rules-stats', 'aria-label': '规则统计' },
            React.createElement('span', { className: 'vsm-rules-stat total' }, React.createElement('b', null, String(stats.total)), ' 条规则'),
            React.createElement('span', { className: 'vsm-rules-stat' }, '全局 ', React.createElement('b', null, String(stats.global))),
            React.createElement('span', { className: 'vsm-rules-stat' }, '指定 ', React.createElement('b', null, String(stats.workspace))),
            stats.disabled > 0 && React.createElement('span', { className: 'vsm-rules-stat muted' }, '停用 ', React.createElement('b', null, String(stats.disabled)))),
          React.createElement('button', { type: 'button', className: 'vsm-rule-btn primary', onClick: openNew }, React.createElement(IconPlus, { size: 14 }), '新建规则')),
        React.createElement('div', { className: 'vsm-rules-filters' },
          React.createElement('label', { className: 'vsm-rules-search' },
            React.createElement(IconSearch, { size: 14 }),
            React.createElement('input', { value: query, placeholder: '搜索规则名、描述或工作区', 'aria-label': '搜索规则', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value) }),
            query !== '' && React.createElement('button', { type: 'button', className: 'vsm-rules-iconbtn', 'aria-label': '清空搜索', onClick: () => setQuery('') }, React.createElement(IconClose, { size: 12 }))),
          React.createElement('div', { className: 'vsm-rules-selects' },
            React.createElement('select', { value: status, 'aria-label': '按启停状态筛选', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setStatus(event.target.value as RuleStatusFilter) },
              React.createElement('option', { value: 'all' }, '全部状态'),
              React.createElement('option', { value: 'enabled' }, '已启用'),
              React.createElement('option', { value: 'disabled' }, '已停用')),
            React.createElement('select', { value: scope, 'aria-label': '按分发范围筛选', onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setScope(event.target.value as RuleScopeFilter) },
              React.createElement('option', { value: 'all' }, '全部范围'),
              React.createElement('option', { value: 'global' }, '全局生效'),
              React.createElement('option', { value: 'workspaces' }, '指定工作区'),
              React.createElement('option', { value: 'current', disabled: !currentWorkspace }, '当前工作区生效')))),
        React.createElement('div', { className: 'vsm-rules-banners' }, banner()),
        listBody()),
      React.createElement('section', { className: 'vsm-rules-detailpane', 'aria-label': '规则编辑' },
        form
          ? React.createElement(RuleEditor, {
              form, workspaces, currentWorkspace,
              onFilename: (value) => patchForm({ filename: value }, 'filename'),
              onType: changeType,
              onDesc: changeDesc,
              onGlobs: changeGlobs,
              onContent: changeContent,
              onDistributionMode: changeScopeMode,
              onToggleWorkspace: toggleWorkspace,
              onSelectWorkspaces: selectWorkspaces,
              onSave: () => { void saveForm() },
              onCancel: cancelForm,
              onDelete: () => { void deleteForm() },
            })
          : React.createElement('div', { className: 'vsm-rules-placeholder' },
              React.createElement('span', { className: 'vsm-rules-placeholder-art' }, React.createElement(IconRuleFile, { size: 28 })),
              React.createElement('h3', null, '选择一条规则开始编辑'),
              React.createElement('p', null, '在左侧选择规则查看正文与分发范围，或新建一条规则。'),))))
}
