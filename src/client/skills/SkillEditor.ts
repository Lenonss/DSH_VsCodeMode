/**
 * dsh-vscode-mode client — 托管技能编辑器（SKILL.md 原文、分发范围与删除）。
 * 纯受控组件：保存与状态由 SkillLibrary 管理；样式复用规则编辑器并补充技能差异。
 * 作者 ddj 2026年12月21号
 */
import React from 'react'
import { workspaceKey, workspaceLabel, parseSkillMeta } from './skillUi.js'
import type { SkillFormState } from './skillUi.js'
import type { SkillWorkspace } from '../../shared/skillLibrary.js'
import { IconAlert, IconBack, IconCheck, IconClose, IconFolder, IconGlobe, IconSearch, IconTrash } from '../rules/icons.js'

const h = React.createElement

export interface SkillEditorProps {
  form: SkillFormState
  workspaces: SkillWorkspace[]
  currentWorkspace?: SkillWorkspace
  onContent(value: string): void
  onDistributionMode(mode: 'global' | 'workspaces'): void
  onToggleWorkspace(path: string): void
  onSelectWorkspaces(paths: string[]): void
  onSave(): void
  onCancel(): void
  onDelete(): void
}

/** 技能正文区：直接编辑 SKILL.md，实时回读名称与描述。 */
function SkillSourceEditor(props: { form: SkillFormState; onContent(value: string): void }): React.ReactElement {
  const { form } = props
  const meta = parseSkillMeta(form.content)
  return h('section', { className: 'vsm-rule-form-section' },
    h('div', { className: 'vsm-rule-section-head' },
      h('span', { className: 'vsm-rule-step' }, '01'),
      h('div', null,
        h('h4', null, 'SKILL.md 原文'),
        h('p', null, '技能名在 frontmatter 的 name 中设置；创建后不可改名。正文与脚本等资源会一起复制到分发目录。'))),
    h('div', { className: 'vsm-skill-meta-preview' },
      h('span', null, '识别到的技能名：', h('b', null, meta.name || '未填写')),
      h('span', null, '描述：', h('b', null, meta.description || '未填写'))),
    (form.errors.name || form.errors.description) && h('div', { className: 'vsm-rule-field-error', role: 'alert' },
      h(IconAlert, { size: 13 }), form.errors.name || form.errors.description),
    h('textarea', {
      className: 'vsm-rule-content vsm-skill-source' + (form.errors.name || form.errors.description ? ' is-invalid' : ''),
      value: form.content, spellCheck: false, autoFocus: form.mode === 'new',
      'aria-label': 'SKILL.md 原文', placeholder: '在这里编写 SKILL.md…',
      onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => props.onContent(event.target.value),
    }))
}

/** 工作区勾选列表：搜索、全选当前与失效目标保留提示。 */
function WorkspaceChooser(props: {
  form: SkillFormState
  workspaces: SkillWorkspace[]
  currentWorkspace?: SkillWorkspace
  onToggleWorkspace(path: string): void
  onSelectWorkspaces(paths: string[]): void
}): React.ReactElement {
  const { form, workspaces } = props
  const [query, setQuery] = React.useState('')
  const selectedKeys = new Set(form.workspacePaths.map(workspaceKey))
  const needle = query.trim().toLowerCase()
  const visible = workspaces.filter((item) => needle === '' || item.title.toLowerCase().includes(needle) || item.path.toLowerCase().includes(needle))
  const stale = form.workspacePaths.filter((path) => !workspaces.some((item) => workspaceKey(item.path) === workspaceKey(path)))
  const allSelected = visible.length > 0 && visible.every((item) => selectedKeys.has(workspaceKey(item.path)))
  const toggleVisible = (): void => {
    const keys = new Set(visible.map((item) => workspaceKey(item.path)))
    props.onSelectWorkspaces(allSelected
      ? form.workspacePaths.filter((path) => !keys.has(workspaceKey(path)))
      : form.workspacePaths.concat(visible.filter((item) => !keys.has(workspaceKey(item.path))).map((item) => item.path)))
  }
  return h('div', { className: 'vsm-rule-ws-picker' },
    h('div', { className: 'vsm-rule-ws-toolbar' },
      h('div', { className: 'vsm-rule-ws-search' },
        h(IconSearch, { size: 14 }),
        h('input', { value: query, placeholder: '搜索工作区名称或路径', 'aria-label': '搜索分发工作区', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value) })),
      h('button', { type: 'button', className: 'vsm-rule-textbtn', disabled: visible.length === 0, onClick: toggleVisible }, allSelected ? '取消当前列表' : '全选当前列表')),
    h('div', { className: 'vsm-rule-ws-list', role: 'group', 'aria-label': '选择分发技能的工作区' },
      visible.map((workspace) => {
        const checked = selectedKeys.has(workspaceKey(workspace.path))
        const current = props.currentWorkspace && workspaceKey(props.currentWorkspace.path) === workspaceKey(workspace.path)
        return h('label', { key: workspace.path, className: 'vsm-rule-ws-row' + (checked ? ' selected' : '') },
          h('input', { type: 'checkbox', checked, onChange: () => props.onToggleWorkspace(workspace.path) }),
          h('span', { className: 'vsm-rule-check' }, h(IconCheck, { size: 11 })),
          h('span', { className: 'vsm-rule-ws-copy' },
            h('strong', null, workspace.title, current && h('span', { className: 'vsm-rule-current-tag' }, '当前')),
            h('small', { title: workspace.path }, workspace.path)))
      }),
      needle !== '' && visible.length === 0 && h('div', { className: 'vsm-rule-ws-empty' }, '没有匹配的工作区'),
      stale.map((path) => h('label', { key: 'stale:' + path, className: 'vsm-rule-ws-row stale selected' },
        h('input', { type: 'checkbox', checked: true, onChange: () => props.onToggleWorkspace(path) }),
        h('span', { className: 'vsm-rule-check' }, h(IconCheck, { size: 11 })),
        h('span', { className: 'vsm-rule-ws-copy' },
          h('strong', null, workspaceLabel(workspaces, path), h('span', { className: 'vsm-rule-stale-tag' }, '已失效')),
          h('small', { title: path }, path + ' · 未注册或已移除，取消勾选后保存可移除')))),
      workspaces.length === 0 && stale.length === 0 && h('div', { className: 'vsm-rule-ws-empty' }, '暂无可选工作区')),
    h('div', { className: 'vsm-rule-ws-foot' },
      h('span', null, '已选 ', h('b', null, String(form.workspacePaths.length)), ' 个工作区'),
      form.errors.workspaces && h('span', { className: 'vsm-rule-field-error', role: 'alert' }, h(IconAlert, { size: 13 }), form.errors.workspaces),
      !form.errors.workspaces && stale.length > 0 && h('span', { className: 'vsm-rule-stale-note' }, '含 ' + stale.length + ' 个失效目标')))
}

/** 分发范围区：全局或指定工作区，说明复制到 DSH 原生目录的行为。 */
function SkillScopeEditor(props: {
  form: SkillFormState
  workspaces: SkillWorkspace[]
  currentWorkspace?: SkillWorkspace
  onDistributionMode(mode: 'global' | 'workspaces'): void
  onToggleWorkspace(path: string): void
  onSelectWorkspaces(paths: string[]): void
}): React.ReactElement {
  const { form, workspaces } = props
  const scoped = form.distributionMode === 'workspaces'
  return h('section', { className: 'vsm-rule-form-section' },
    h('div', { className: 'vsm-rule-section-head' },
      h('span', { className: 'vsm-rule-step' }, '02'),
      h('div', null,
        h('h4', null, '分发范围'),
        h('p', null, '保存或启用时复制到 DSH 原生技能目录；停用、移出范围或移除技能时清理相应受管副本。'))),
    h('div', { className: 'vsm-rule-scope-cards', role: 'radiogroup', 'aria-label': '技能分发范围' },
      h('button', {
        type: 'button', role: 'radio', 'aria-checked': !scoped, className: 'vsm-rule-scope-card' + (!scoped ? ' active' : ''),
        onClick: () => props.onDistributionMode('global'),
      },
        h('span', { className: 'vsm-rule-scope-icon' }, h(IconGlobe, { size: 17 })),
        h('span', { className: 'vsm-rule-scope-copy' },
          h('strong', null, '全局生效'),
          h('small', null, '复制到 ~/.dsh/skills，所有工作区都可用')),
        h('span', { className: 'vsm-rule-radio' })),
      h('button', {
        type: 'button', role: 'radio', 'aria-checked': scoped, disabled: workspaces.length === 0,
        className: 'vsm-rule-scope-card' + (scoped ? ' active' : ''), title: workspaces.length === 0 ? '还没有已注册的工作区' : undefined,
        onClick: () => props.onDistributionMode('workspaces'),
      },
        h('span', { className: 'vsm-rule-scope-icon' }, h(IconFolder, { size: 17 })),
        h('span', { className: 'vsm-rule-scope-copy' },
          h('strong', null, '指定工作区', scoped && h('span', { className: 'vsm-rule-count' }, String(form.workspacePaths.length))),
          h('small', null, '复制到所选工作区的 .dsh/skills，只在这些工作区可用')),
        h('span', { className: 'vsm-rule-radio' }))),
    workspaces.length === 0 && h('p', { className: 'vsm-rule-inline-note' }, '还没有已注册的工作区；先在 DSH 打开或创建工作区，之后即可指定分发范围。'),
    scoped && h(WorkspaceChooser, {
      form, workspaces, currentWorkspace: props.currentWorkspace,
      onToggleWorkspace: props.onToggleWorkspace, onSelectWorkspaces: props.onSelectWorkspaces,
    }),
    !scoped && h('p', { className: 'vsm-rule-inline-note' }, '全局技能会复制到全局原生技能目录；若目录中已有同名非托管技能，保存会被拒绝，原技能不会被覆盖。'))
}

/**
 * 技能编辑表单：宽屏在右侧详情列，窄容器自动成为单列主视图。
 * @author ddj 2026年12月21号
 * @param props 草稿、工作区与修改回调
 * @returns 编辑器区域
 */
export function SkillEditor(props: SkillEditorProps): React.ReactElement {
  const { form } = props
  const isNew = form.mode === 'new'
  return h('div', { className: 'vsm-rule-editor' },
    h('header', { className: 'vsm-rule-editor-head' },
      h('button', { type: 'button', className: 'vsm-rules-back', onClick: props.onCancel }, h(IconBack, { size: 14 }), '列表'),
      h('div', { className: 'vsm-rule-editor-title' },
        h('span', { className: 'vsm-rule-kicker' }, isNew ? '新建技能' : '编辑技能'),
        h('h3', null, isNew ? (parseSkillMeta(form.content).name || '未命名技能') : form.name),
        form.dirty && h('span', { className: 'vsm-rule-dirty' }, '未保存')),
      h('button', { type: 'button', className: 'vsm-rules-iconbtn', title: '关闭编辑', 'aria-label': '关闭编辑', onClick: props.onCancel }, h(IconClose, { size: 15 }))),
    h('div', { className: 'vsm-rule-editor-body' },
      h(SkillSourceEditor, { form, onContent: props.onContent }),
      h(SkillScopeEditor, {
        form, workspaces: props.workspaces, currentWorkspace: props.currentWorkspace,
        onDistributionMode: props.onDistributionMode, onToggleWorkspace: props.onToggleWorkspace, onSelectWorkspaces: props.onSelectWorkspaces,
      })),
    form.serverError && h('div', { className: 'vsm-rule-server-error', role: 'alert' }, h(IconAlert, { size: 14 }), form.serverError),
    h('footer', { className: 'vsm-rule-editor-foot' },
      !isNew && h('button', { type: 'button', className: 'vsm-rule-danger', disabled: form.saving, onClick: props.onDelete }, h(IconTrash, { size: 14 }), '移除技能'),
      h('div', { className: 'vsm-rule-foot-actions' },
        h('button', { type: 'button', className: 'vsm-rule-btn', disabled: form.saving, onClick: props.onCancel }, '取消'),
        h('button', { type: 'button', className: 'vsm-rule-btn primary', disabled: form.saving, onClick: props.onSave }, form.saving ? '保存中…' : (isNew ? '创建并分发' : '保存修改')))))
}
