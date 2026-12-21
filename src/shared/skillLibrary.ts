/**
 * dsh-vscode-mode 技能库共享契约：中央库只存一份正文，按全局或指定工作区复制分发到 DSH 原生技能目录。
 * 纯类型与校验模块：禁 node/react 导入。
 * 作者 ddj 2026年12月21号
 */

/** 技能分发范围：全局原生技能目录，或指定工作区下的原生技能目录。 */
export type SkillDistribution =
  | { mode: 'global' }
  | { mode: 'workspaces'; workspacePaths: string[] }

/** 可用于分发与筛选的已注册工作区。 */
export interface SkillWorkspace {
  path: string
  title: string
}

/** 技能调用权限（由 SKILL.md frontmatter 解析）。 */
export interface ManagedSkillInvocation {
  modelInvocable: boolean
  userInvocable: boolean
}

/** 一条中央托管技能的元信息。 */
export interface ManagedSkillInfo {
  id: string
  name: string
  description: string
  /** 中央 SKILL.md 绝对路径。 */
  absPath: string
  /** 中央技能目录（含 SKILL.md 与随技能分发的资源）。 */
  directory: string
  enabled: boolean
  invocation: ManagedSkillInvocation
  size: number
  mtime: number
  distribution: SkillDistribution
  /** 当前由本技能库复制出去的原生目录目标（绝对路径）。 */
  deployed: string[]
  createdAt: number
  updatedAt: number
  error?: string
}

/** skillLibrary.list 载荷。 */
export interface SkillListPayload {
  skills: ManagedSkillInfo[]
  workspaces: SkillWorkspace[]
  revision: number
  /** 中央技能库绝对路径。 */
  root: string
}

/** 保存技能：id 缺省为新建，content 为完整 SKILL.md。 */
export interface SkillSaveInput {
  id?: string
  content: string
  distribution: SkillDistribution
  enabled?: boolean
}

/** 按稳定 ID 操作技能。 */
export interface SkillRefInput {
  id: string
}

/** 修改分发范围。 */
export interface SkillAssignInput {
  id: string
  distribution: SkillDistribution
}

/** 可导入的原生技能（来自全局原生目录或当前工作区原生目录）。 */
export interface SkillImportCandidate {
  name: string
  description: string
  /** 原生 SKILL.md 或扁平 .md 的绝对路径。 */
  path: string
  source: 'user' | 'project'
  /** 工作区技能对应的项目根（用于默认分发目标）。 */
  projectRoot?: string
}

/** 导入候选列表入参。 */
export interface SkillImportCandidatesInput {
  cwd?: string
}

/** 从原生技能复制导入托管库。 */
export interface SkillImportInput {
  path: string
  cwd?: string
  distribution?: SkillDistribution
}

/** 导入结果：原生同名技能仍存在时会暂存为停用并给出说明。 */
export interface SkillImportResult {
  skill: ManagedSkillInfo
  warning?: string
}

/** 托管技能名上限。 */
export const MANAGED_SKILL_NAME_MAX = 64

/** 托管技能名语法：kebab-case（下划线非法）。 */
export const MANAGED_SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** 随插件发布的内置技能前缀，托管库不得占用，避免与插件技能组重名。 */
export const MANAGED_SKILL_RESERVED_PREFIXES = ['dsh-vscodemode-'] as const

/** SKILL.md 单文件大小上限。 */
export const MANAGED_SKILL_CONTENT_CAP = 256 * 1024

/** 导入技能目录的文件数量上限。 */
export const MANAGED_SKILL_IMPORT_FILE_CAP = 200

/** 导入技能目录的总大小上限。 */
export const MANAGED_SKILL_IMPORT_BYTES_CAP = 16 * 1024 * 1024

/** 新建技能的 SKILL.md 模板。 */
export const NEW_MANAGED_SKILL_TEMPLATE = [
  '---',
  'name: ',
  'description: ',
  'disable-model-invocation: false',
  'user-invocable: true',
  '---',
  '',
  '# ',
  '',
  '',
].join('\n')

/**
 * 校验托管技能名并给出可操作的错误文案。
 * @author ddj 2026年12月21号
 * @param name 候选技能名
 * @returns 合法时返回 null，否则返回原因
 */
export function skillNameError(name: string): string | null {
  const value = String(name ?? '').trim()
  if (!value) return '技能名不能为空'
  if (value.length > MANAGED_SKILL_NAME_MAX) return '技能名不能超过 ' + MANAGED_SKILL_NAME_MAX + ' 个字符'
  if (!MANAGED_SKILL_NAME_RE.test(value)) return '技能名须为 kebab-case：小写字母或数字，段间用连字符，不能含下划线或空格'
  if (MANAGED_SKILL_RESERVED_PREFIXES.some((prefix) => value.startsWith(prefix))) {
    return '技能名不能以 ' + MANAGED_SKILL_RESERVED_PREFIXES.join('、') + ' 开头（随插件发布的内置技能保留前缀）'
  }
  return null
}
