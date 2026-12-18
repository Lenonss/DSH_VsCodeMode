/**
 * dsh-vscode-mode 规则管理共享数据契约。
 * 一条规则只有一个稳定 ID 和一份正文，分发范围决定它在哪些工作区生效。
 * 纯类型与纯函数模块：禁 node/react 导入。
 * 作者 ddj 2026年12月18号
 */

/** 旧版规则作用域（只用于迁移旧绑定与兼容字段）。 */
export type RuleScope = 'user' | 'project'

/** 规则生效类型（由 frontmatter 推导）：总是 / 自动（globs 命中时）/ 手动（仅索引）。 */
export type RuleType = 'always' | 'auto' | 'manual'

/** 规则分发范围：全局生效，或只对选定工作区生效。 */
export type RuleDistribution =
  | { mode: 'global' }
  | { mode: 'workspaces'; workspacePaths: string[] }

/** 一条中央规则的元信息。 */
export interface RuleInfo {
  id: string
  /** 展示与导出用的规则名（含 .mdc 后缀）。 */
  filename: string
  /** 中央正文文件路径（按需读取用）。 */
  absPath: string
  description: string
  type: RuleType
  globs: string[]
  enabled: boolean
  size: number
  mtime: number
  distribution: RuleDistribution
  createdAt: number
  updatedAt: number
  error?: string
}

/** 可用于分发的已注册工作区。 */
export interface RuleWorkspace {
  path: string
  title: string
}

/** 旧规则导入结果（展示给用户，不阻塞规则页）。 */
export interface RuleMigrationInfo {
  status: 'done' | 'failed'
  imported: number
  skipped: number
  conflicts: string[]
  warnings: string[]
  completedAt?: number
  error?: string
}

/** rules.list 载荷。 */
export interface RuleListPayload {
  rules: RuleInfo[]
  workspaces: RuleWorkspace[]
  /** 旧快捷菜单绑定键 → 新规则 ID。 */
  aliases: Record<string, string>
  revision: number
  migration: RuleMigrationInfo
}

/** 规则保存入参：id 缺省为新建；content 为完整 .mdc 文本。 */
export interface RuleSaveInput {
  id?: string
  filename: string
  content: string
  distribution: RuleDistribution
}

/** 规则按 ID 操作的基础入参。 */
export interface RuleRefInput {
  id: string
}

/** 单独修改分发范围的入参。 */
export interface RuleAssignInput {
  id: string
  distribution: RuleDistribution
}

/** 文件名长度上限（含 .mdc）。 */
export const RULE_FILENAME_MAX = 120
const RESERVED_RULE_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/**
 * 归一化规则名：去首尾空白，缺少 .mdc 后缀时补上。
 * @author ddj 2026年12月18号
 * @param raw 用户输入
 * @returns 归一化后的规则名
 */
export function normalizeRuleFilename(raw: string): string {
  const name = String(raw ?? '').trim()
  if (name === '') return ''
  return /\.mdc$/i.test(name) ? name : name + '.mdc'
}

/**
 * 校验规则名：允许中文等 Unicode 字符，拒绝路径分隔符、Windows 非法字符与保留设备名。
 * @author ddj 2026年12月18号
 * @param raw 用户输入（可不带后缀）
 * @returns 错误文案；null=合法
 */
export function validateRuleFilename(raw: string): string | null {
  const name = normalizeRuleFilename(raw)
  if (name === '') return '文件名为空，请填写规则文件名'
  if (name.length > RULE_FILENAME_MAX) return '文件名不能超过 ' + RULE_FILENAME_MAX + ' 个字符'
  const stem = name.slice(0, -4)
  if (stem.trim() === '' || stem === '.' || stem === '..') return '文件名不能为空'
  if (/[\u0000-\u001f<>:"/\\|?*]/.test(name)) return '文件名不能包含 \\ / : * ? " < > | 等路径或系统保留字符'
  if (/[. ]$/.test(stem)) return '文件名不能以点或空格结尾'
  if (RESERVED_RULE_NAME_RE.test(name)) return '文件名是 Windows 保留设备名，请换一个名字'
  return null
}

/** 旧绑定键：作用域 + 归一化工作区 + 小写文件名（忽略 origin）。 */
export function legacyRuleAliasKey(input: { scope: string; workspacePath?: string; file: string }): string {
  const workspace = (input.workspacePath ?? '').trim().replace(/\//g, '\\').replace(/\\+$/g, '').toLowerCase()
  return input.scope + '|' + workspace + '|' + input.file.trim().toLowerCase()
}
