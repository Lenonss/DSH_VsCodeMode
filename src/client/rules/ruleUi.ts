/**
 * dsh-vscode-mode client — 规则界面纯函数（表单草稿、展示文案与筛选）。
 * 不碰 DOM 与 RPC，供设置页和侧边栏共用。
 * 作者 ddj 2026年12月18号
 */
import { normalizeRuleFilename, validateRuleFilename } from '../../shared/rules.js'
import type { RuleDistribution, RuleInfo, RuleType, RuleWorkspace } from '../../shared/rules.js'
import { applyRuleMeta, parseRuleFm } from '../rulesMdc.js'

export const RULE_TYPE_LABEL: Record<RuleType, string> = { always: '总是', auto: '自动', manual: '手动' }

export const NEW_RULE_TEMPLATE = '---\ndescription: \nalwaysApply: true\nenabled: true\n---\n\n'

export type RuleFormMode = 'new' | 'edit'
export type RuleScopeFilter = 'all' | 'global' | 'workspaces' | 'current'
export type RuleStatusFilter = 'all' | 'enabled' | 'disabled'

export interface RuleFormState {
  mode: RuleFormMode
  id: string
  filename: string
  content: string
  fmType: RuleType
  desc: string
  globsText: string
  distributionMode: 'global' | 'workspaces'
  workspacePaths: string[]
  dirty: boolean
  saving: boolean
  errors: Record<string, string>
  serverError: string
}

export interface RuleFilterOptions {
  query: string
  status: RuleStatusFilter
  scope: RuleScopeFilter
  currentWorkspace?: string
}

/** 工作区路径比较键（与规则库 host 匹配口径一致）。 */
export function workspaceKey(value: string): string {
  return value.trim().replace(/\//g, '\\').replace(/\\+$/g, '').toLowerCase()
}

/** 把 cwd 匹配到最长的已注册工作区前缀。 */
export function findWorkspace(workspaces: RuleWorkspace[], cwd?: string | null): RuleWorkspace | undefined {
  const current = workspaceKey(cwd ?? '')
  if (current === '') return undefined
  let best: RuleWorkspace | undefined
  let bestLength = -1
  for (const workspace of workspaces) {
    const key = workspaceKey(workspace.path)
    if (key === '' || (current !== key && !current.startsWith(key + '\\'))) continue
    if (key.length > bestLength) {
      best = workspace
      bestLength = key.length
    }
  }
  return best
}

/** 工作区展示名：优先注册标题，注销目标只显示路径末段。 */
export function workspaceLabel(workspaces: RuleWorkspace[], path: string): string {
  const found = workspaces.find((item) => workspaceKey(item.path) === workspaceKey(path))
  if (found) return found.title
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts[parts.length - 1] || path
}

/** 分发范围短标签（列表徽标用）。 */
export function targetLabel(rule: RuleInfo, workspaces: RuleWorkspace[]): string {
  if (rule.distribution.mode === 'global') return '所有工作区'
  const paths = rule.distribution.workspacePaths
  if (paths.length === 0) return '未指定工作区'
  const first = workspaceLabel(workspaces, paths[0])
  return paths.length === 1 ? first : first + ' +' + (paths.length - 1)
}

/** 分发目标里是否存在已注销的工作区。 */
export function hasStaleTarget(rule: RuleInfo, workspaces: RuleWorkspace[]): boolean {
  if (rule.distribution.mode === 'global') return false
  const known = new Set(workspaces.map((item) => workspaceKey(item.path)))
  return rule.distribution.workspacePaths.some((path) => !known.has(workspaceKey(path)))
}

/** 逗号分隔 globs → 去空数组。 */
export function globList(text: string): string[] {
  return String(text ?? '').split(',').map((item) => item.trim()).filter(Boolean)
}

/** 控件值写回 .mdc：保持正文与其余 frontmatter 键不动。 */
export function rebuildRuleContent(base: string, type: RuleType, desc: string, globsText: string): string {
  return applyRuleMeta(parseRuleFm(base), { type, description: desc, globs: globList(globsText) })
}

/** 生成新建草稿：有当前工作区时预选为指定范围，否则默认全局。 */
export function createNewForm(current?: RuleWorkspace): RuleFormState {
  const parsed = parseRuleFm(NEW_RULE_TEMPLATE)
  const scoped = Boolean(current)
  return {
    mode: 'new', id: '', filename: '', content: NEW_RULE_TEMPLATE,
    fmType: parsed.type, desc: parsed.description, globsText: parsed.globs.join(', '),
    distributionMode: scoped ? 'workspaces' : 'global',
    workspacePaths: scoped && current ? [current.path] : [],
    dirty: false, saving: false, errors: {}, serverError: '',
  }
}

/** 由已有规则与正文生成编辑草稿。 */
export function createEditForm(rule: RuleInfo, content: string): RuleFormState {
  const parsed = parseRuleFm(content)
  return {
    mode: 'edit', id: rule.id, filename: rule.filename, content,
    fmType: parsed.type, desc: parsed.description, globsText: parsed.globs.join(', '),
    distributionMode: rule.distribution.mode,
    workspacePaths: rule.distribution.mode === 'workspaces' ? rule.distribution.workspacePaths.slice() : [],
    dirty: false, saving: false, errors: {}, serverError: '',
  }
}

/** 直接编辑 Markdown 后回读控件值。 */
export function syncFormFromContent(form: RuleFormState, content: string): RuleFormState {
  const parsed = parseRuleFm(content)
  return {
    ...form, content, fmType: parsed.type, desc: parsed.description,
    globsText: parsed.globs.join(', '), dirty: true,
    errors: { ...form.errors, form: '', filename: '' }, serverError: '',
  }
}

/** 校验整个表单（文件名、重复名、自动规则 globs、至少一个目标工作区）。 */
export function validateRuleForm(form: RuleFormState, rules: RuleInfo[]): Record<string, string> {
  const errors: Record<string, string> = {}
  const nameError = validateRuleFilename(form.filename)
  if (nameError) errors.filename = nameError
  else {
    const wanted = normalizeRuleFilename(form.filename).toLowerCase()
    const duplicate = rules.find((rule) => rule.id !== form.id && rule.filename.toLowerCase() === wanted)
    if (duplicate) errors.filename = '已存在同名规则「' + duplicate.filename + '」，请换一个文件名'
  }
  if (form.fmType === 'auto' && globList(form.globsText).length === 0) errors.globs = '自动规则需要至少一个 glob，多个用逗号分隔'
  if (form.distributionMode === 'workspaces' && form.workspacePaths.length === 0) errors.workspaces = '指定工作区至少要选择一个工作区'
  return errors
}

/** 表单草稿 → 保存入参。 */
export function distributionOfForm(form: RuleFormState): RuleDistribution {
  return form.distributionMode === 'global'
    ? { mode: 'global' }
    : { mode: 'workspaces', workspacePaths: form.workspacePaths.slice() }
}

/** 统计规则总数、全局、指定工作区与停用数量。 */
export function ruleStats(rules: RuleInfo[]): { total: number; global: number; workspace: number; disabled: number } {
  return {
    total: rules.length,
    global: rules.filter((rule) => rule.distribution.mode === 'global').length,
    workspace: rules.filter((rule) => rule.distribution.mode === 'workspaces').length,
    disabled: rules.filter((rule) => !rule.enabled).length,
  }
}

/** 规则是否命中当前工作区（全局或分发目标包含它）。 */
export function ruleHitsWorkspace(rule: RuleInfo, workspaces: RuleWorkspace[], current?: RuleWorkspace): boolean {
  if (rule.distribution.mode === 'global') return true
  if (!current) return false
  const currentKey = workspaceKey(current.path)
  return rule.distribution.workspacePaths.some((path) => workspaceKey(path) === currentKey)
}

/** 按搜索词、启停状态与范围过滤规则。 */
export function filterRules(rules: RuleInfo[], workspaces: RuleWorkspace[], options: RuleFilterOptions): RuleInfo[] {
  const query = options.query.trim().toLowerCase()
  const current = options.currentWorkspace ? { path: options.currentWorkspace, title: '' } : undefined
  return rules.filter((rule) => {
    if (options.status === 'enabled' && !rule.enabled) return false
    if (options.status === 'disabled' && rule.enabled) return false
    if (options.scope === 'global' && rule.distribution.mode !== 'global') return false
    if (options.scope === 'workspaces' && rule.distribution.mode !== 'workspaces') return false
    if (options.scope === 'current' && !ruleHitsWorkspace(rule, workspaces, current)) return false
    if (query === '') return true
    const targets = rule.distribution.mode === 'global'
      ? '所有工作区 全局'
      : rule.distribution.workspacePaths.map((path) => workspaceLabel(workspaces, path)).join(' ')
    const haystack = [rule.filename, rule.description, rule.globs.join(' '), targets, RULE_TYPE_LABEL[rule.type]].join(' ').toLowerCase()
    return haystack.includes(query)
  }).sort((a, b) => a.filename.localeCompare(b.filename, 'zh-CN'))
}
