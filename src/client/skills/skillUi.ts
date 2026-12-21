/**
 * dsh-vscode-mode client — 技能库表单、校验、筛选与展示文案（纯函数）。
 * 作者 ddj 2026年12月21号
 */
import {
  NEW_MANAGED_SKILL_TEMPLATE, skillNameError,
} from '../../shared/skillLibrary.js'
import type {
  ManagedSkillInfo, SkillDistribution, SkillWorkspace,
} from '../../shared/skillLibrary.js'

export type SkillStatusFilter = 'all' | 'enabled' | 'disabled'
export type SkillScopeFilter = 'all' | 'global' | 'workspaces' | 'current'

export interface SkillFormState {
  mode: 'new' | 'edit'
  id: string
  name: string
  description: string
  content: string
  enabled: boolean
  distributionMode: 'global' | 'workspaces'
  workspacePaths: string[]
  saving: boolean
  dirty: boolean
  errors: Record<string, string>
  serverError: string
}

export interface SkillFilterOptions {
  query: string
  status: SkillStatusFilter
  scope: SkillScopeFilter
  currentWorkspace?: string
}

/**
 * 解析 SKILL.md 的 frontmatter 用于表单预览与校验。
 * @author ddj 2026年12月21号
 * @param content SKILL.md 全文
 * @returns 名称、描述与解析错误
 */
export function parseSkillMeta(content: string): { name: string; description: string; error?: string } {
  const lines = String(content ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0] !== '---') return { name: '', description: '', error: '缺少合法 frontmatter（首行须为 --- 且存在闭合 ---）' }
  let close = -1
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i] === '---') { close = i; break }
  }
  if (close < 0) return { name: '', description: '', error: '缺少合法 frontmatter（首行须为 --- 且存在闭合 ---）' }
  const fields: Record<string, string> = {}
  for (let i = 1; i < close; i += 1) {
    const matched = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i])
    if (!matched) continue
    let value = matched[2].trim()
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1)
    fields[matched[1]] = value
  }
  const name = (fields.name ?? '').trim()
  const description = (fields.description ?? '').trim()
  const invalid = skillNameError(name)
  if (invalid) return { name, description, error: invalid }
  if (!description) return { name, description, error: '技能缺少 description' }
  return { name, description }
}

/**
 * 工作区路径归一化键。
 * @author ddj 2026年12月21号
 * @param value 路径
 * @returns 比较键
 */
export function workspaceKey(value: string): string {
  return value.trim().replace(/\//g, '\\').replace(/\\+$/g, '').toLowerCase()
}

/**
 * 按当前 cwd 找已注册工作区。
 * @author ddj 2026年12月21号
 * @param workspaces 已注册工作区
 * @param cwd 当前目录
 * @returns 命中的工作区
 */
export function findWorkspace(workspaces: SkillWorkspace[], cwd?: string | null): SkillWorkspace | undefined {
  if (!cwd) return undefined
  const target = workspaceKey(cwd)
  return workspaces.find((item) => workspaceKey(item.path) === target)
    ?? workspaces.filter((item) => target.startsWith(workspaceKey(item.path) + '\\')).sort((a, b) => b.path.length - a.path.length)[0]
}

/**
 * 工作区展示名。
 * @author ddj 2026年12月21号
 * @param workspaces 已注册工作区
 * @param path 目标路径
 * @returns 标题或路径
 */
export function workspaceLabel(workspaces: SkillWorkspace[], path: string): string {
  return workspaces.find((item) => workspaceKey(item.path) === workspaceKey(path))?.title ?? path
}

/**
 * 技能分发范围展示文案。
 * @author ddj 2026年12月21号
 * @param skill 技能
 * @param workspaces 已注册工作区
 * @returns 全局或工作区列表文案
 */
export function targetLabel(skill: ManagedSkillInfo, workspaces: SkillWorkspace[]): string {
  if (skill.distribution.mode === 'global') return '所有工作区'
  const names = skill.distribution.workspacePaths.map((path) => workspaceLabel(workspaces, path))
  return names.length <= 2 ? names.join('、') : names.slice(0, 2).join('、') + ' 等 ' + names.length + ' 个'
}

/**
 * 分发范围是否包含已失效的工作区。
 * @author ddj 2026年12月21号
 * @param skill 技能
 * @param workspaces 已注册工作区
 * @returns 是否存在失效目标
 */
export function hasStaleTarget(skill: ManagedSkillInfo, workspaces: SkillWorkspace[]): boolean {
  if (skill.distribution.mode === 'global') return false
  const known = new Set(workspaces.map((item) => workspaceKey(item.path)))
  return skill.distribution.workspacePaths.some((path) => !known.has(workspaceKey(path)))
}

/**
 * 新建技能表单；有当前工作区时默认分发到当前工作区，否则全局。
 * @author ddj 2026年12月21号
 * @param current 当前工作区
 * @returns 初始表单状态
 */
export function createNewForm(current?: SkillWorkspace): SkillFormState {
  const scoped = current !== undefined
  return {
    mode: 'new', id: '', name: '', description: '', content: NEW_MANAGED_SKILL_TEMPLATE, enabled: true,
    distributionMode: scoped ? 'workspaces' : 'global', workspacePaths: scoped ? [current.path] : [],
    saving: false, dirty: false, errors: {}, serverError: '',
  }
}

/**
 * 从已有技能创建编辑表单。
 * @author ddj 2026年12月21号
 * @param skill 技能元信息
 * @param content SKILL.md 全文
 * @returns 编辑表单状态
 */
export function createEditForm(skill: ManagedSkillInfo, content: string): SkillFormState {
  return {
    mode: 'edit', id: skill.id, name: skill.name, description: skill.description, content, enabled: skill.enabled,
    distributionMode: skill.distribution.mode, workspacePaths: skill.distribution.mode === 'workspaces' ? skill.distribution.workspacePaths.slice() : [],
    saving: false, dirty: false, errors: {}, serverError: '',
  }
}

/**
 * 保存前校验表单并返回字段错误。
 * @author ddj 2026年12月21号
 * @param form 表单
 * @param skills 当前技能列表
 * @returns 字段错误表
 */
export function validateSkillForm(form: SkillFormState, skills: ManagedSkillInfo[]): Record<string, string> {
  const errors: Record<string, string> = {}
  const meta = parseSkillMeta(form.content)
  const invalid = skillNameError(meta.name)
  if (invalid) errors.name = invalid
  else if (meta.error) errors.description = meta.error
  else if (!meta.description) errors.description = '请填写 description'
  if (form.mode === 'edit' && meta.name && meta.name !== form.name) errors.name = '已创建技能的名称不可修改'
  if (!invalid && skills.some((item) => item.name === meta.name && item.id !== form.id)) errors.name = '托管技能库已有同名技能「' + meta.name + '」'
  if (form.distributionMode === 'workspaces' && form.workspacePaths.length === 0) errors.workspaces = '指定工作区至少要选择一个工作区'
  return errors
}

/**
 * 表单 → 分发范围入参。
 * @author ddj 2026年12月21号
 * @param form 表单
 * @returns 分发范围
 */
export function scopeOfForm(form: SkillFormState): SkillDistribution {
  return form.distributionMode === 'global'
    ? { mode: 'global' }
    : { mode: 'workspaces', workspacePaths: form.workspacePaths.slice() }
}

/**
 * 统计技能总数、全局/指定分发与停用数量。
 * @author ddj 2026年12月21号
 * @param skills 技能列表
 * @returns 统计
 */
export function skillStats(skills: ManagedSkillInfo[]): { total: number; global: number; workspace: number; disabled: number } {
  return {
    total: skills.length,
    global: skills.filter((item) => item.distribution.mode === 'global').length,
    workspace: skills.filter((item) => item.distribution.mode === 'workspaces').length,
    disabled: skills.filter((item) => !item.enabled).length,
  }
}

function hitsWorkspace(skill: ManagedSkillInfo, workspaces: SkillWorkspace[], current?: SkillWorkspace): boolean {
  if (skill.distribution.mode === 'global') return current !== undefined
  if (!current) return false
  const key = workspaceKey(current.path)
  return skill.distribution.workspacePaths.some((path) => workspaceKey(path) === key)
}

/**
 * 按关键词、启停状态、分发范围筛选技能。
 * @author ddj 2026年12月21号
 * @param skills 全部技能
 * @param workspaces 已注册工作区
 * @param options 筛选条件
 * @returns 可见技能
 */
export function filterSkills(skills: ManagedSkillInfo[], workspaces: SkillWorkspace[], options: SkillFilterOptions): ManagedSkillInfo[] {
  const query = options.query.trim().toLowerCase()
  const current = findWorkspace(workspaces, options.currentWorkspace)
  return skills.filter((skill) => {
    if (options.status === 'enabled' && !skill.enabled) return false
    if (options.status === 'disabled' && skill.enabled) return false
    if (options.scope === 'global' && skill.distribution.mode !== 'global') return false
    if (options.scope === 'workspaces' && skill.distribution.mode !== 'workspaces') return false
    if (options.scope === 'current' && !hitsWorkspace(skill, workspaces, current)) return false
    if (query === '') return true
    const targets = skill.distribution.mode === 'workspaces'
      ? skill.distribution.workspacePaths.map((path) => workspaceLabel(workspaces, path)).join(' ')
      : '所有工作区'
    return [skill.name, skill.description, targets, skill.error ?? ''].join(' ').toLowerCase().includes(query)
  })
}
