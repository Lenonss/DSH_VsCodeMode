/**
 * dsh-vscode-mode client — 规则编辑器（文件名、元数据、分发范围与正文）。
 * 纯受控组件：状态与保存由 RuleLibrary 管，本组件只呈现与回传修改。
 * 作者 ddj 2026年12月18号
 */
import React from 'react'
import { RULE_TYPE_LABEL, workspaceKey, workspaceLabel } from './ruleUi.js'
import type { RuleFormState } from './ruleUi.js'
import type { RuleType, RuleWorkspace } from '../../shared/rules.js'
import { normalizeRuleFilename } from '../../shared/rules.js'
import { IconAlert, IconBack, IconCheck, IconClose, IconFolder, IconGlobe, IconSearch, IconTrash } from './icons.js'

export interface RuleEditorProps {
  form: RuleFormState
  workspaces: RuleWorkspace[]
  currentWorkspace?: RuleWorkspace
  onFilename(value: string): void
  onType(value: RuleType): void
  onDesc(value: string): void
  onGlobs(value: string): void
  onContent(value: string): void
  onDistributionMode(mode: 'global' | 'workspaces'): void
  onToggleWorkspace(path: string): void
  onSelectWorkspaces(paths: string[]): void
  onSave(): void
  onCancel(): void
  onDelete(): void
}

const TYPE_OPTIONS: RuleType[] = ['always', 'auto', 'manual']
const TYPE_HINTS: Record<RuleType, string> = {
  always: '每次加载全文，适合必须遵守的规范。',
  auto: '处理匹配 globs 的文件时带入，适合按语言或目录生效的约定。',
  manual: '只在索引里列出名字与路径，需要时再读取正文。',
}

/**
 * 规则编辑表单：宽屏在右侧详情列，窄容器自动成为单列主视图。
 * @author ddj 2026年12月18号
 * @param props 草稿、可用工作区与修改回调
 * @returns 编辑器区域
 */
export function RuleEditor(props: RuleEditorProps): React.ReactElement {
  const { form, workspaces } = props
  const [wsQuery, setWsQuery] = React.useState('')
  React.useEffect(() => { setWsQuery('') }, [form.id, form.mode])
  const isNew = form.mode === 'new'
  const selectedKeys = new Set(form.workspacePaths.map(workspaceKey))
  const query = wsQuery.trim().toLowerCase()
  const visibleWorkspaces = workspaces.filter((workspace) =>
    query === '' || workspace.title.toLowerCase().includes(query) || workspace.path.toLowerCase().includes(query))
  const stalePaths = form.workspacePaths.filter((path) => !workspaces.some((workspace) => workspaceKey(workspace.path) === workspaceKey(path)))
  const allVisibleSelected = visibleWorkspaces.length > 0 && visibleWorkspaces.every((workspace) => selectedKeys.has(workspaceKey(workspace.path)))
  const scoped = form.distributionMode === 'workspaces'

  const toggleVisible = (): void => {
    const visibleKeys = visibleWorkspaces.map((workspace) => workspaceKey(workspace.path))
    if (allVisibleSelected) {
      props.onSelectWorkspaces(form.workspacePaths.filter((path) => !visibleKeys.includes(workspaceKey(path))))
    } else {
      const merged = form.workspacePaths.slice()
      for (const workspace of visibleWorkspaces) {
        if (!merged.some((path) => workspaceKey(path) === workspaceKey(workspace.path))) merged.push(workspace.path)
      }
      props.onSelectWorkspaces(merged)
    }
  }

  return React.createElement('div', { className: 'vsm-rule-editor' },
    React.createElement('header', { className: 'vsm-rule-editor-head' },
      React.createElement('button', { type: 'button', className: 'vsm-rules-back', onClick: props.onCancel },
        React.createElement(IconBack, { size: 14 }), '列表'),
      React.createElement('div', { className: 'vsm-rule-editor-title' },
        React.createElement('span', { className: 'vsm-rule-kicker' }, isNew ? '新建规则' : '编辑规则'),
        React.createElement('h3', null, isNew ? (form.filename.trim() || '未命名规则') : form.filename),
        form.dirty && React.createElement('span', { className: 'vsm-rule-dirty' }, '未保存')),
      React.createElement('button', { type: 'button', className: 'vsm-rules-iconbtn', title: '关闭编辑', 'aria-label': '关闭编辑', onClick: props.onCancel },
        React.createElement(IconClose, { size: 15 }))),

    React.createElement('div', { className: 'vsm-rule-editor-body' },
      React.createElement('section', { className: 'vsm-rule-form-section' },
        React.createElement('div', { className: 'vsm-rule-section-head' },
          React.createElement('span', { className: 'vsm-rule-step' }, '01'),
          React.createElement('div', null,
            React.createElement('h4', null, '基本信息'),
            React.createElement('p', null, '文件名为必填项；下方控件与 Markdown 文件头双向同步。'))),
        React.createElement('label', { className: 'vsm-rule-field' },
          React.createElement('span', { className: 'vsm-rule-label' }, '文件名', React.createElement('em', null, '必填')),
          React.createElement('input', {
            className: 'vsm-rule-input' + (form.errors.filename ? ' is-invalid' : ''),
            value: form.filename, spellCheck: false, autoFocus: isNew, maxLength: 160,
            placeholder: '例如 team-style.mdc', 'aria-invalid': Boolean(form.errors.filename),
            'aria-describedby': 'vsm-rule-filename-help',
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => props.onFilename(event.target.value),
            onBlur: () => {
              const next = normalizeRuleFilename(form.filename)
              if (next !== form.filename) props.onFilename(next)
            },
          }),
          form.errors.filename
            ? React.createElement('span', { className: 'vsm-rule-field-error', role: 'alert' }, React.createElement(IconAlert, { size: 13 }), form.errors.filename)
            : React.createElement('span', { className: 'vsm-rule-help', id: 'vsm-rule-filename-help' }, '支持中文等名称；没写 .mdc 后缀时自动补全。保存后仍可改名，快捷菜单绑定不会断。')),

        React.createElement('div', { className: 'vsm-rule-field' },
          React.createElement('span', { className: 'vsm-rule-label' }, '生效方式'),
          React.createElement('div', { className: 'vsm-rule-type-seg', role: 'radiogroup', 'aria-label': '规则生效方式' },
            TYPE_OPTIONS.map((type) => React.createElement('button', {
              key: type, type: 'button', role: 'radio', 'aria-checked': form.fmType === type,
              className: 'vsm-rule-type-option' + (form.fmType === type ? ' active' : ''),
              onClick: () => props.onType(type),
            }, RULE_TYPE_LABEL[type]))),
          React.createElement('span', { className: 'vsm-rule-help' }, TYPE_HINTS[form.fmType])),

        React.createElement('label', { className: 'vsm-rule-field' },
          React.createElement('span', { className: 'vsm-rule-label' }, '描述'),
          React.createElement('input', {
            className: 'vsm-rule-input', value: form.desc, spellCheck: false,
            placeholder: '一句话说明这条规则约束什么', maxLength: 200,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => props.onDesc(event.target.value),
          })),

        form.fmType === 'auto' && React.createElement('label', { className: 'vsm-rule-field' },
          React.createElement('span', { className: 'vsm-rule-label' }, '文件匹配 globs', React.createElement('em', null, '必填')),
          React.createElement('input', {
            className: 'vsm-rule-input' + (form.errors.globs ? ' is-invalid' : ''),
            value: form.globsText, spellCheck: false, placeholder: '例如 **/*.lua, src/**/*.ts',
            'aria-invalid': Boolean(form.errors.globs),
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => props.onGlobs(event.target.value),
          }),
          form.errors.globs
            ? React.createElement('span', { className: 'vsm-rule-field-error', role: 'alert' }, React.createElement(IconAlert, { size: 13 }), form.errors.globs)
            : React.createElement('span', { className: 'vsm-rule-help' }, '多个模式用逗号分隔；处理匹配文件时带上这条规则。'))),

      React.createElement('section', { className: 'vsm-rule-form-section' },
        React.createElement('div', { className: 'vsm-rule-section-head' },
          React.createElement('span', { className: 'vsm-rule-step' }, '02'),
          React.createElement('div', null,
            React.createElement('h4', null, '分发范围'),
            React.createElement('p', null, '规则正文只保存一份；改一次，所有命中范围下次读取时保持一致。'))),
        React.createElement('div', { className: 'vsm-rule-scope-cards', role: 'radiogroup', 'aria-label': '规则分发范围' },
          React.createElement('button', {
            type: 'button', role: 'radio', 'aria-checked': !scoped,
            className: 'vsm-rule-scope-card' + (!scoped ? ' active' : ''),
            onClick: () => props.onDistributionMode('global'),
          },
            React.createElement('span', { className: 'vsm-rule-scope-icon' }, React.createElement(IconGlobe, { size: 17 })),
            React.createElement('span', { className: 'vsm-rule-scope-copy' },
              React.createElement('strong', null, '全局生效'),
              React.createElement('small', null, '全部工作区与未打开工作区的会话都生效')),
            React.createElement('span', { className: 'vsm-rule-radio' })),
          React.createElement('button', {
            type: 'button', role: 'radio', 'aria-checked': scoped, disabled: workspaces.length === 0,
            className: 'vsm-rule-scope-card' + (scoped ? ' active' : ''), title: workspaces.length === 0 ? '还没有已注册的工作区' : undefined,
            onClick: () => props.onDistributionMode('workspaces'),
          },
            React.createElement('span', { className: 'vsm-rule-scope-icon' }, React.createElement(IconFolder, { size: 17 })),
            React.createElement('span', { className: 'vsm-rule-scope-copy' },
              React.createElement('strong', null, '指定工作区', scoped && React.createElement('span', { className: 'vsm-rule-count' }, String(form.workspacePaths.length))),
              React.createElement('small', null, '只对勾选的工作区生效，可同时选择多个')),
            React.createElement('span', { className: 'vsm-rule-radio' }))),
        workspaces.length === 0 && React.createElement('p', { className: 'vsm-rule-inline-note' },
          '还没有已注册的工作区；先在 DSH 打开或创建工作区，之后即可指定分发范围。'),
        scoped && React.createElement('div', { className: 'vsm-rule-ws-picker' },
          React.createElement('div', { className: 'vsm-rule-ws-toolbar' },
            React.createElement('div', { className: 'vsm-rule-ws-search' },
              React.createElement(IconSearch, { size: 14 }),
              React.createElement('input', { value: wsQuery, placeholder: '搜索工作区名称或路径', 'aria-label': '搜索工作区', onChange: (event: React.ChangeEvent<HTMLInputElement>) => setWsQuery(event.target.value) })),
            React.createElement('button', { type: 'button', className: 'vsm-rule-textbtn', disabled: visibleWorkspaces.length === 0, onClick: toggleVisible },
              allVisibleSelected ? '取消当前列表' : '全选当前列表')),
          React.createElement('div', { className: 'vsm-rule-ws-list', role: 'group', 'aria-label': '选择生效的工作区' },
            visibleWorkspaces.map((workspace) => {
              const checked = selectedKeys.has(workspaceKey(workspace.path))
              const current = props.currentWorkspace && workspaceKey(props.currentWorkspace.path) === workspaceKey(workspace.path)
              return React.createElement('label', { key: workspace.path, className: 'vsm-rule-ws-row' + (checked ? ' selected' : '') },
                React.createElement('input', { type: 'checkbox', checked, onChange: () => props.onToggleWorkspace(workspace.path) }),
                React.createElement('span', { className: 'vsm-rule-check' }, React.createElement(IconCheck, { size: 11 })),
                React.createElement('span', { className: 'vsm-rule-ws-copy' },
                  React.createElement('strong', null, workspace.title, current && React.createElement('span', { className: 'vsm-rule-current-tag' }, '当前')),
                  React.createElement('small', { title: workspace.path }, workspace.path)))
            }),
            query !== '' && visibleWorkspaces.length === 0 && React.createElement('div', { className: 'vsm-rule-ws-empty' }, '没有匹配的工作区'),
            stalePaths.map((path) => React.createElement('label', { key: 'stale:' + path, className: 'vsm-rule-ws-row stale selected' },
              React.createElement('input', { type: 'checkbox', checked: true, onChange: () => props.onToggleWorkspace(path) }),
              React.createElement('span', { className: 'vsm-rule-check' }, React.createElement(IconCheck, { size: 11 })),
              React.createElement('span', { className: 'vsm-rule-ws-copy' },
                React.createElement('strong', null, workspaceLabel(workspaces, path), React.createElement('span', { className: 'vsm-rule-stale-tag' }, '已失效')),
                React.createElement('small', { title: path }, path + ' · 未注册或已移除；保留时不会生效，取消勾选后保存可移除')))),
            workspaces.length === 0 && stalePaths.length === 0 && React.createElement('div', { className: 'vsm-rule-ws-empty' }, '暂无可选工作区')),
          React.createElement('div', { className: 'vsm-rule-ws-foot' },
            React.createElement('span', null, '已选 ', React.createElement('b', null, String(form.workspacePaths.length)), ' 个工作区'),
            form.errors.workspaces && React.createElement('span', { className: 'vsm-rule-field-error', role: 'alert' }, React.createElement(IconAlert, { size: 13 }), form.errors.workspaces),
            !form.errors.workspaces && stalePaths.length > 0 && React.createElement('span', { className: 'vsm-rule-stale-note' }, '含 ' + stalePaths.length + ' 个失效目标'))),
        !scoped && React.createElement('p', { className: 'vsm-rule-inline-note' }, '全局规则会出现在所有会话中；如果不希望影响其他项目，请改为「指定工作区」。')),

      React.createElement('section', { className: 'vsm-rule-form-section' },
        React.createElement('div', { className: 'vsm-rule-section-head' },
          React.createElement('span', { className: 'vsm-rule-step' }, '03'),
          React.createElement('div', null,
            React.createElement('h4', null, '规则正文'),
            React.createElement('p', null, '完整 .mdc 文本；直接修改文件头时，上面的类型、描述与 globs 会同步回读。'))),
        React.createElement('textarea', {
          className: 'vsm-rule-content', value: form.content, spellCheck: false,
          'aria-label': '规则正文 Markdown', placeholder: '在这里编写规则…',
          onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => props.onContent(event.target.value),
        }))),

    form.serverError && React.createElement('div', { className: 'vsm-rule-server-error', role: 'alert' },
      React.createElement(IconAlert, { size: 14 }), form.serverError),

    React.createElement('footer', { className: 'vsm-rule-editor-foot' },
      !isNew && React.createElement('button', { type: 'button', className: 'vsm-rule-danger', disabled: form.saving, onClick: props.onDelete },
        React.createElement(IconTrash, { size: 14 }), '删除规则'),
      React.createElement('div', { className: 'vsm-rule-foot-actions' },
        React.createElement('button', { type: 'button', className: 'vsm-rule-btn', disabled: form.saving, onClick: props.onCancel }, '取消'),
        React.createElement('button', { type: 'button', className: 'vsm-rule-btn primary', disabled: form.saving, onClick: props.onSave },
          form.saving ? '保存中…' : (isNew ? '创建规则' : '保存修改')))))
}
