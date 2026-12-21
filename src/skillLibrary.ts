/**
 * dsh-vscode-mode host — 中央托管技能库。
 * 中央库保存唯一 SKILL.md 与随技能分发的资源；启用后复制到 DSH 原生技能目录
 * （全局 $DSH_HOME/skills 或指定工作区 <workspace>/.dsh/skills），停用、移出范围或删除时清理这些受管副本。
 * 作者 ddj 2026年12月21号
 */
import { randomUUID } from 'node:crypto'
import { cp, lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { dshHome, skillLibraryDir } from './paths.js'
import { isParsedSkill, parseSkillMd } from './skills.js'
import { listSkillCatalog, skillRootsOf } from './skillCatalog.js'
import { revealInExplorer } from './reveal.js'
import type { Ctx } from './store.js'
import type { SkillInfo } from './shared/skillCatalog.js'
import {
  MANAGED_SKILL_CONTENT_CAP, MANAGED_SKILL_IMPORT_BYTES_CAP, MANAGED_SKILL_IMPORT_FILE_CAP,
  skillNameError,
} from './shared/skillLibrary.js'
import type {
  ManagedSkillInfo, SkillAssignInput, SkillDistribution, SkillImportCandidate, SkillImportInput,
  SkillImportResult, SkillListPayload, SkillRefInput, SkillSaveInput, SkillWorkspace,
} from './shared/skillLibrary.js'

// --region 常量、环境与索引
const INDEX_FILE = 'index.json'
const FILES_DIR = 'files'
const INDEX_VERSION = 1
const SKILL_FILE = 'SKILL.md'
const MARKER_FILE = '.dsh-vscodemode-skill.json'
const MARKER_KIND = 'dsh-vscode-mode-managed-skill'
const SKILL_ID_RE = /^sk-[a-z0-9-]{8,64}$/

/** 技能库可选运行环境（测试注入临时 home）。 */
export interface SkillLibraryOptions {
  home?: string
}

interface SkillEnv {
  home: string
  root: string
  filesDir: string
}

interface SkillRecord {
  id: string
  name: string
  distribution: SkillDistribution
  enabled: boolean
  deployed: string[]
  createdAt: number
  updatedAt: number
}

interface SkillIndex {
  version: number
  revision: number
  skills: SkillRecord[]
}

interface TargetSpec {
  root: string
  target: string
}

interface DeploymentPlan {
  desired: TargetSpec[]
  remove: string[]
}

const libraryLocks = new Map<string, Promise<void>>()

function envOf(options?: SkillLibraryOptions): SkillEnv {
  const home = options?.home ?? dshHome()
  const root = skillLibraryDir(home)
  return { home, root, filesDir: join(root, FILES_DIR) }
}

function pathKey(value: string): string {
  return resolve(value).trim().replace(/\//g, '\\').replace(/\\+$/g, '').toLowerCase()
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

class DeployConflictError extends Error {}

async function withLibraryLock<T>(root: string, task: () => Promise<T>): Promise<T> {
  const previous = libraryLocks.get(root) ?? Promise.resolve()
  let release!: () => void
  const gate = new Promise<void>((done) => { release = done })
  const queued = previous.then(() => gate)
  libraryLocks.set(root, queued)
  await previous
  try {
    return await task()
  } finally {
    release()
    if (libraryLocks.get(root) === queued) libraryLocks.delete(root)
  }
}

function indexFileOf(env: SkillEnv): string {
  return join(env.root, INDEX_FILE)
}

function skillDirOf(env: SkillEnv, id: string): string {
  if (!SKILL_ID_RE.test(id)) throw new Error('无效的技能 ID')
  return join(env.filesDir, id)
}

function skillFileOf(env: SkillEnv, id: string): string {
  return join(skillDirOf(env, id), SKILL_FILE)
}

/**
 * 归一化单条索引记录；字段缺失或非法时返回 null。
 * @author ddj 2026年12月21号
 * @param raw 索引原始条目
 * @returns 规范记录或 null
 */
function normalizeRecord(raw: unknown): SkillRecord | null {
  const item = raw as Partial<SkillRecord> | undefined
  if (!item || typeof item.id !== 'string' || !SKILL_ID_RE.test(item.id)) return null
  if (typeof item.name !== 'string' || skillNameError(item.name) !== null) return null
  const distribution = cleanDistribution(item.distribution)
  if (distribution === null) return null
  const deployed = Array.isArray(item.deployed) ? item.deployed.filter((entry): entry is string => typeof entry === 'string') : []
  const now = Date.now()
  return {
    id: item.id,
    name: item.name,
    distribution,
    enabled: item.enabled !== false,
    deployed,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : now,
    updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : now,
  }
}

async function readIndex(env: SkillEnv): Promise<SkillIndex> {
  const file = indexFileOf(env)
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: INDEX_VERSION, revision: 0, skills: [] }
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error('技能库索引损坏，无法解析：' + errorText(error))
  }
  const raw = parsed as { revision?: unknown; skills?: unknown }
  const skills: SkillRecord[] = []
  const seenIds = new Set<string>()
  const seenNames = new Set<string>()
  for (const entry of Array.isArray(raw?.skills) ? raw.skills : []) {
    const record = normalizeRecord(entry)
    if (!record || seenIds.has(record.id) || seenNames.has(record.name)) continue
    seenIds.add(record.id)
    seenNames.add(record.name)
    skills.push(record)
  }
  return { version: INDEX_VERSION, revision: typeof raw?.revision === 'number' ? raw.revision : 0, skills }
}

async function writeIndex(env: SkillEnv, index: SkillIndex): Promise<void> {
  await mkdir(env.root, { recursive: true })
  const tmp = join(env.root, '.index-' + randomUUID() + '.tmp')
  await writeFile(tmp, JSON.stringify(index, null, 2), 'utf8')
  try {
    await rename(tmp, indexFileOf(env))
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}
// --endregion

// --region 工作区、分发与副本归属
function workspaceList(ctx: Ctx): SkillWorkspace[] {
  const list = ctx.get?.('workspaceRegistry')?.list?.() ?? []
  const out: SkillWorkspace[] = []
  const seen = new Set<string>()
  for (const item of list as Array<{ path?: unknown; title?: unknown }>) {
    if (!item || typeof item.path !== 'string' || item.path.trim() === '') continue
    const key = pathKey(item.path)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ path: item.path, title: typeof item.title === 'string' && item.title.trim() !== '' ? item.title : basename(item.path) })
  }
  return out
}

/**
 * 纯结构校验分发范围；不解析工作区是否注册。
 * @author ddj 2026年12月21号
 * @param input 原始分发范围
 * @returns 规范副本或 null
 */
function cleanDistribution(input: unknown): SkillDistribution | null {
  const value = input as Partial<SkillDistribution> | undefined
  if (!value || typeof value !== 'object') return null
  if (value.mode === 'global') return { mode: 'global' }
  if (value.mode !== 'workspaces' || !Array.isArray(value.workspacePaths)) return null
  const paths: string[] = []
  const seen = new Set<string>()
  for (const raw of value.workspacePaths) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    const key = pathKey(raw)
    if (seen.has(key)) continue
    seen.add(key)
    paths.push(resolve(raw))
  }
  return paths.length > 0 ? { mode: 'workspaces', workspacePaths: paths } : null
}

function validateScope(input: SkillDistribution, registered: SkillWorkspace[], existing?: SkillDistribution): SkillDistribution {
  if (!input || typeof input !== 'object') throw new Error('请选择分发范围')
  if (input.mode === 'global') return { mode: 'global' }
  if (input.mode !== 'workspaces' || !Array.isArray(input.workspacePaths) || input.workspacePaths.length === 0) {
    throw new Error('指定工作区至少要选择一个工作区')
  }
  const known = new Map(registered.map((workspace) => [pathKey(workspace.path), workspace.path]))
  const oldKeys = new Set(existing?.mode === 'workspaces' ? existing.workspacePaths.map((path) => pathKey(path)) : [])
  const paths: string[] = []
  const seen = new Set<string>()
  for (const raw of input.workspacePaths) {
    if (typeof raw !== 'string' || raw.trim() === '') throw new Error('无效的工作区路径')
    const key = pathKey(raw)
    if (seen.has(key)) continue
    const knownPath = known.get(key)
    if (!knownPath && !oldKeys.has(key)) throw new Error('工作区未注册或已移除：' + raw)
    seen.add(key)
    paths.push(knownPath ?? resolve(raw))
  }
  if (paths.length === 0) throw new Error('指定工作区至少要选择一个工作区')
  return { mode: 'workspaces', workspacePaths: paths }
}

function isWithinPath(parent: string, child: string): boolean {
  const base = pathKey(parent)
  const target = pathKey(child)
  return target === base || target.startsWith(base + '\\')
}

/**
 * 判断已启用技能是否应出现在指定会话工作区。
 * @author ddj 2026年12月21号
 * @param distribution 分发范围
 * @param cwd 当前会话 cwd；缺失时只认全局
 * @returns 是否应可见
 */
function scopeApplies(distribution: SkillDistribution, cwd?: string): boolean {
  if (distribution.mode === 'global') return true
  if (!cwd) return false
  return distribution.workspacePaths.some((workspace) => isWithinPath(workspace, cwd))
}

function desiredTargets(env: SkillEnv, record: SkillRecord): TargetSpec[] {
  if (!record.enabled) return []
  if (record.distribution.mode === 'global') {
    const root = join(env.home, 'skills')
    return [{ root, target: join(root, record.name) }]
  }
  const specs: TargetSpec[] = []
  const seen = new Set<string>()
  for (const workspace of record.distribution.workspacePaths) {
    const root = join(workspace, '.dsh', 'skills')
    const key = pathKey(root + '\\' + record.name)
    if (seen.has(key)) continue
    seen.add(key)
    specs.push({ root, target: join(root, record.name) })
  }
  return specs
}

function markerText(id: string, name: string): string {
  return JSON.stringify({ kind: MARKER_KIND, id, name }, null, 2)
}

async function readOwner(dir: string): Promise<string | undefined> {
  try {
    const raw = JSON.parse(await readFile(join(dir, MARKER_FILE), 'utf8')) as { kind?: unknown; id?: unknown }
    if (raw.kind !== MARKER_KIND || typeof raw.id !== 'string') return undefined
    return raw.id
  } catch {
    return undefined
  }
}

async function isOwnedTarget(target: string, id: string): Promise<boolean> {
  try {
    const info = await lstat(target)
    if (!info.isDirectory()) return false
    return (await readOwner(target)) === id
  } catch {
    return false
  }
}

async function removeOwnedTarget(target: string, id: string): Promise<void> {
  let info
  try {
    info = await lstat(target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  if (!info.isDirectory() || await readOwner(target) !== id) {
    throw new Error('无法清理分发副本：目标不是本技能库创建的，已停止操作，请手动检查 ' + target)
  }
  await rm(target, { recursive: true, force: true })
}

async function findNameCollision(root: string, name: string, ownTarget: string): Promise<string | undefined> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const ownKey = pathKey(ownTarget)
  for (const entry of entries) {
    const flat = entry.name.endsWith('.md') && entry.isFile()
    const dir = !entry.name.endsWith('.md') && entry.isDirectory()
    if (!flat && !dir) continue
    const full = join(root, entry.name)
    if (dir && pathKey(full) === ownKey) continue
    const file = flat ? full : join(full, SKILL_FILE)
    try {
      const parsed = parseSkillMd(await readFile(file, 'utf8'))
      if (isParsedSkill(parsed) && parsed.name === name) return full
    } catch {
      // 非技能条目或不可读文件不构成重名证据
    }
  }
  return undefined
}

/**
 * 预检目标目录：仅允许空位或同一技能的受管副本，绝不覆盖非托管技能。
 * @author ddj 2026年12月21号
 * @param root 原生技能根
 * @param name 技能名
 * @param target 目标目录
 * @param id 当前技能 ID
 * @returns 无冲突时结束
 */
async function checkTargetFree(root: string, name: string, target: string, id: string): Promise<void> {
  if (await pathExists(target) && !(await isOwnedTarget(target, id))) {
    throw new DeployConflictError('目标位置已有同名技能：' + target + '。请先移除或改名原技能。')
  }
  const collision = await findNameCollision(root, name, target)
  if (collision !== undefined) {
    throw new DeployConflictError('原生技能目录已存在同名技能「' + name + '」：' + collision + '。请先移除或改名原技能。')
  }
}

/**
 * 计算并预检一次分发变更：要写入的目标与要清理的旧副本。
 * @author ddj 2026年12月21号
 * @param env 技能库环境
 * @param record 目标状态记录（含新分发范围）
 * @returns 部署计划
 */
async function planDeployment(env: SkillEnv, record: SkillRecord): Promise<DeploymentPlan> {
  const desired = desiredTargets(env, record)
  const desiredKeys = new Set(desired.map((spec) => pathKey(spec.target)))
  const remove = record.deployed.filter((target) => !desiredKeys.has(pathKey(target)))
  for (const target of remove) {
    if (await pathExists(target) && await readOwner(target) !== record.id) {
      throw new Error('无法移出旧分发位置：' + target + ' 不是本技能库创建的副本，请手动检查后再操作。')
    }
  }
  for (const spec of desired) await checkTargetFree(spec.root, record.name, spec.target, record.id)
  return { desired, remove }
}

async function deployBundle(env: SkillEnv, record: SkillRecord, spec: TargetSpec): Promise<void> {
  await mkdir(spec.root, { recursive: true })
  const tmp = join(spec.root, '.dsh-vscodemode-staging-' + record.id + '-' + randomUUID())
  try {
    await cp(skillDirOf(env, record.id), tmp, { recursive: true, dereference: false, filter: (src) => basename(src) !== MARKER_FILE })
    await writeFile(join(tmp, MARKER_FILE), markerText(record.id, record.name), 'utf8')
    if (await pathExists(spec.target)) await removeOwnedTarget(spec.target, record.id)
    await rename(tmp, spec.target)
  } catch (error) {
    await rm(tmp, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

/**
 * 执行分发计划并返回实际副本路径清单。
 * @author ddj 2026年12月21号
 * @param env 技能库环境
 * @param record 技能记录
 * @param plan 已预检计划
 * @returns 当前受管副本绝对路径
 */
async function commitDeployments(env: SkillEnv, record: SkillRecord, plan: DeploymentPlan): Promise<string[]> {
  for (const target of plan.remove) await removeOwnedTarget(target, record.id)
  for (const spec of plan.desired) await deployBundle(env, record, spec)
  return plan.desired.map((spec) => spec.target)
}
// --endregion

// --region 元信息与读取
function fallbackParsed(): { name: string; description: string; invocation: { modelInvocable: boolean; userInvocable: boolean } } {
  return { name: '', description: '', invocation: { modelInvocable: true, userInvocable: true } }
}

async function infoOf(env: SkillEnv, record: SkillRecord): Promise<ManagedSkillInfo> {
  const absPath = skillFileOf(env, record.id)
  const directory = skillDirOf(env, record.id)
  let text: string
  let size = 0
  let mtime = 0
  let error: string | undefined
  try {
    text = await readFile(absPath, 'utf8')
    const info = await stat(absPath)
    size = info.size
    mtime = info.mtimeMs
  } catch (cause) {
    text = ''
    error = (cause as NodeJS.ErrnoException).code === 'ENOENT' ? '技能正文文件缺失' : errorText(cause)
  }
  let parsed = fallbackParsed()
  if (!error) {
    const result = parseSkillMd(text)
    if (isParsedSkill(result)) parsed = result
    else error = result.error
  }
  return {
    id: record.id,
    name: parsed.name || record.name,
    description: parsed.description,
    absPath,
    directory,
    enabled: record.enabled,
    invocation: parsed.invocation,
    size,
    mtime,
    distribution: record.distribution.mode === 'global'
      ? { mode: 'global' }
      : { mode: 'workspaces', workspacePaths: record.distribution.workspacePaths.slice() },
    deployed: record.deployed.slice(),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(error ? { error } : {}),
  }
}

function requireRecord(index: SkillIndex, id: unknown): SkillRecord {
  const record = typeof id === 'string' ? index.skills.find((item) => item.id === id) : undefined
  if (!record) throw new Error('技能不存在或已删除')
  return record
}

async function readSkill(env: SkillEnv, record: SkillRecord): Promise<string> {
  try {
    return await readFile(skillFileOf(env, record.id), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('技能正文文件缺失：' + record.name)
    throw error
  }
}

async function writeSkill(env: SkillEnv, id: string, content: string): Promise<void> {
  const directory = skillDirOf(env, id)
  await mkdir(directory, { recursive: true })
  const file = skillFileOf(env, id)
  const tmp = join(directory, '.SKILL-' + randomUUID() + '.tmp')
  await writeFile(tmp, content, 'utf8')
  try {
    await rename(tmp, file)
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

function parseSaveContent(content: string): { name: string; description: string } {
  const text = String(content ?? '')
  if (text.length > MANAGED_SKILL_CONTENT_CAP) throw new Error('SKILL.md 不能超过 ' + Math.round(MANAGED_SKILL_CONTENT_CAP / 1024) + ' KB')
  const parsed = parseSkillMd(text)
  if (!isParsedSkill(parsed)) throw new Error(parsed.error)
  const invalid = skillNameError(parsed.name)
  if (invalid) throw new Error(invalid)
  return { name: parsed.name, description: parsed.description }
}

function assertUniqueName(index: SkillIndex, name: string, exceptId?: string): void {
  const duplicate = index.skills.find((item) => item.id !== exceptId && item.name === name)
  if (duplicate) throw new Error('托管技能库已有同名技能「' + name + '」，请换一个技能名')
}
// --endregion

// --region 中央库 CRUD
/**
 * 列出中央库全部托管技能、已注册工作区与库位置。
 * @author ddj 2026年12月21号
 * @param ctx DSH 上下文
 * @param options 测试注入环境
 * @returns skillLibrary.list 载荷
 */
export async function skillsList(ctx: Ctx, options?: SkillLibraryOptions): Promise<SkillListPayload> {
  const env = envOf(options)
  const index = await readIndex(env)
  const skills = await Promise.all(index.skills.map((record) => infoOf(env, record)))
  return { skills, workspaces: workspaceList(ctx), revision: index.revision, root: env.root }
}

/**
 * 读取托管技能的 SKILL.md 原文。
 * @author ddj 2026年12月21号
 * @param ctx DSH 上下文
 * @param ref 技能引用
 * @param options 测试注入环境
 * @returns SKILL.md 全文
 */
export async function skillsRead(ctx: Ctx, ref: SkillRefInput, options?: SkillLibraryOptions): Promise<string> {
  const env = envOf(options)
  const index = await readIndex(env)
  return readSkill(env, requireRecord(index, ref?.id))
}

/**
 * 新建或更新托管技能，并同步所有已分发原生目录里的受管副本。
 * @author ddj 2026年12月21号
 * @param ctx DSH 上下文
 * @param input 保存入参
 * @param options 测试注入环境
 * @returns 保存后的技能元信息
 */
export async function skillsSave(ctx: Ctx, input: SkillSaveInput, options?: SkillLibraryOptions): Promise<ManagedSkillInfo> {
  const env = envOf(options)
  return withLibraryLock(env.root, async () => {
    const index = await readIndex(env)
    const parsed = parseSaveContent(input.content)
    const existing = input.id ? requireRecord(index, input.id) : undefined
    if (existing && parsed.name !== existing.name) throw new Error('已创建技能的名称不可修改；需要新名字请新建技能')
    assertUniqueName(index, parsed.name, existing?.id)
    const distribution = validateScope(input.distribution, workspaceList(ctx), existing?.distribution)
    const now = Date.now()
    const record: SkillRecord = existing
      ? { ...existing, distribution, enabled: input.enabled ?? existing.enabled, updatedAt: now }
      : { id: 'sk-' + randomUUID(), name: parsed.name, distribution, enabled: input.enabled !== false, deployed: [], createdAt: now, updatedAt: now }
    const plan = await planDeployment(env, record)
    await writeSkill(env, record.id, input.content)
    try {
      record.deployed = await commitDeployments(env, record, plan)
    } catch (error) {
      if (!existing) await rm(skillDirOf(env, record.id), { recursive: true, force: true }).catch(() => {})
      throw error
    }
    if (existing) index.skills[index.skills.findIndex((item) => item.id === existing.id)] = record
    else index.skills.push(record)
    index.revision += 1
    await writeIndex(env, index)
    return infoOf(env, record)
  })
}

/**
 * 只修改分发范围；启用中的技能立即同步副本，停用的技能只记录范围。
 * @author ddj 2026年12月21号
 * @param ctx DSH 上下文
 * @param input 改分发入参
 * @param options 测试注入环境
 * @returns 更新后的元信息
 */
export async function skillsAssign(ctx: Ctx, input: SkillAssignInput, options?: SkillLibraryOptions): Promise<ManagedSkillInfo> {
  const env = envOf(options)
  return withLibraryLock(env.root, async () => {
    const index = await readIndex(env)
    const existing = requireRecord(index, input?.id)
    const distribution = validateScope(input.distribution, workspaceList(ctx), existing.distribution)
    const record: SkillRecord = { ...existing, distribution, updatedAt: Date.now() }
    const plan = await planDeployment(env, record)
    if (record.enabled) record.deployed = await commitDeployments(env, record, plan)
    index.skills[index.skills.findIndex((item) => item.id === existing.id)] = record
    index.revision += 1
    await writeIndex(env, index)
    return infoOf(env, record)
  })
}

/**
 * 切换启停：启用时复制到分发目标，停用时移除全部受管副本，不触碰原技能。
 * @author ddj 2026年12月21号
 * @param ctx DSH 上下文
 * @param ref 技能引用
 * @param enabled 目标状态
 * @param options 测试注入环境
 * @returns 更新后的元信息
 */
export async function skillsToggle(ctx: Ctx, ref: SkillRefInput, enabled: boolean, options?: SkillLibraryOptions): Promise<ManagedSkillInfo> {
  const env = envOf(options)
  return withLibraryLock(env.root, async () => {
    const index = await readIndex(env)
    const existing = requireRecord(index, ref?.id)
    const record: SkillRecord = { ...existing, enabled, updatedAt: Date.now() }
    const plan = await planDeployment(env, record)
    record.deployed = await commitDeployments(env, record, plan)
    index.skills[index.skills.findIndex((item) => item.id === existing.id)] = record
    index.revision += 1
    await writeIndex(env, index)
    return infoOf(env, record)
  })
}

/**
 * 移除托管技能：清理全部受管副本、中央正文与索引记录。
 * @author ddj 2026年12月21号
 * @param ctx DSH 上下文
 * @param ref 技能引用
 * @param options 测试注入环境
 * @returns 无
 */
export async function skillsRemove(ctx: Ctx, ref: SkillRefInput, options?: SkillLibraryOptions): Promise<void> {
  const env = envOf(options)
  await withLibraryLock(env.root, async () => {
    const index = await readIndex(env)
    const record = requireRecord(index, ref?.id)
    for (const target of record.deployed) {
      if (await pathExists(target) && await readOwner(target) !== record.id) {
        throw new Error('无法移除技能：分发位置 ' + target + ' 不是本技能库创建的副本，请手动检查后再操作。')
      }
    }
    for (const target of record.deployed) await removeOwnedTarget(target, record.id)
    index.skills = index.skills.filter((item) => item.id !== record.id)
    index.revision += 1
    await writeIndex(env, index)
    await rm(skillDirOf(env, record.id), { recursive: true, force: true })
  })
}

/**
 * 在系统文件管理器中定位中央 SKILL.md。
 * @author ddj 2026年12月21号
 * @param ctx DSH 上下文
 * @param ref 技能引用
 * @param options 测试注入环境
 * @returns 中央 SKILL.md 绝对路径
 */
export async function skillsReveal(ctx: Ctx, ref: SkillRefInput, options?: SkillLibraryOptions): Promise<string> {
  const env = envOf(options)
  const index = await readIndex(env)
  const record = requireRecord(index, ref?.id)
  const absPath = skillFileOf(env, record.id)
  if (!(await pathExists(absPath))) throw new Error('技能正文文件缺失：' + record.name)
  const outcome = await revealInExplorer(absPath, false)
  if (!outcome.ok) throw new Error(outcome.error)
  return absPath
}
// --endregion

// --region 原生技能导入
async function checkImportTree(dir: string): Promise<void> {
  const rootInfo = await lstat(dir)
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw new Error('只能导入普通技能目录或 Markdown 文件')
  let files = 0
  let bytes = 0
  const walk = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      if (entry.name === MARKER_FILE) continue
      const full = join(current, entry.name)
      const info = await lstat(full)
      if (info.isSymbolicLink()) throw new Error('待导入技能包含符号链接，已拒绝：' + full)
      if (info.isDirectory()) {
        await walk(full)
        continue
      }
      if (!info.isFile()) continue
      files += 1
      bytes += info.size
      if (files > MANAGED_SKILL_IMPORT_FILE_CAP) throw new Error('待导入技能文件数超过上限 ' + MANAGED_SKILL_IMPORT_FILE_CAP)
      if (bytes > MANAGED_SKILL_IMPORT_BYTES_CAP) throw new Error('待导入技能总大小超过上限 ' + Math.round(MANAGED_SKILL_IMPORT_BYTES_CAP / 1024 / 1024) + ' MB')
    }
  }
  await walk(dir)
}

async function copyImportBundle(env: SkillEnv, sourcePath: string, id: string): Promise<void> {
  const targetDir = skillDirOf(env, id)
  await mkdir(env.filesDir, { recursive: true })
  if (basename(sourcePath) !== SKILL_FILE) {
    if (!sourcePath.toLowerCase().endsWith('.md')) throw new Error('不支持的技能文件格式')
    const text = await readFile(sourcePath, 'utf8')
    if (text.length > MANAGED_SKILL_CONTENT_CAP) throw new Error('SKILL.md 超过大小上限')
    await writeSkill(env, id, text)
    return
  }
  const sourceDir = dirname(sourcePath)
  await checkImportTree(sourceDir)
  await cp(sourceDir, targetDir, { recursive: true, dereference: false, filter: (src) => basename(src) !== MARKER_FILE })
}

/**
 * 列出可导入的原生技能候选；跳过受管副本与保留前缀。
 * @author ddj 2026年12月21号
 * @param cwd 当前工作区
 * @returns 原生候选清单
 */
export async function importCandidates(cwd?: string, options?: SkillLibraryOptions): Promise<SkillImportCandidate[]> {
  const env = envOf(options)
  const catalog = await listSkillCatalog(cwd, env.home)
  const roots = skillRootsOf(cwd, env.home)
  const out: SkillImportCandidate[] = []
  for (const info of [...catalog.user, ...catalog.project]) {
    if (info.source === 'managed' || skillNameError(info.name) !== null) continue
    const parent = dirname(info.path)
    if (basename(info.path) === SKILL_FILE && await readOwner(parent) !== undefined) continue
    const source: 'user' | 'project' = info.source === 'project' ? 'project' : 'user'
    out.push({
      name: info.name,
      description: info.description,
      path: info.path,
      source,
      ...(source === 'project' && roots.projectRoot ? { projectRoot: roots.projectRoot } : {}),
    })
  }
  return out
}

/**
 * 从原生技能复制导入托管库；不改动原件。目标与原件重名时暂存为停用并给出说明。
 * @author ddj 2026年12月21号
 * @param ctx DSH 上下文
 * @param input 导入入参
 * @param options 测试注入环境
 * @returns 导入后的技能与可选提醒
 */
export async function skillsImport(ctx: Ctx, input: SkillImportInput, options?: SkillLibraryOptions): Promise<SkillImportResult> {
  const env = envOf(options)
  return withLibraryLock(env.root, async () => {
    const index = await readIndex(env)
    const candidates = await importCandidates(input.cwd, options)
    const picked = candidates.find((item) => pathKey(item.path) === pathKey(String(input.path ?? '')))
    if (!picked) throw new Error('待导入技能不在当前列表中，可能已被移除')
    const content = await readFile(picked.path, 'utf8').catch(() => '')
    if (!content) throw new Error('读取待导入技能失败')
    const parsed = parseSaveContent(content)
    assertUniqueName(index, parsed.name)
    const workspaces = workspaceList(ctx)
    const registeredRoot = picked.projectRoot ? workspaces.find((item) => pathKey(item.path) === pathKey(picked.projectRoot!)) : undefined
    const fallback: SkillDistribution = picked.source === 'project' && registeredRoot
      ? { mode: 'workspaces', workspacePaths: [registeredRoot.path] }
      : { mode: 'global' }
    const distribution = input.distribution ? validateScope(input.distribution, workspaces) : fallback
    const now = Date.now()
    const record: SkillRecord = {
      id: 'sk-' + randomUUID(), name: parsed.name, distribution, enabled: true,
      deployed: [], createdAt: now, updatedAt: now,
    }
    let warning: string | undefined
    try {
      await planDeployment(env, record)
    } catch (error) {
      if (!(error instanceof DeployConflictError)) throw error
      record.enabled = false
      warning = '已导入并暂存为停用：' + error.message + ' 原技能保持不动；移除或改名原技能后，在管理页启用导入副本即可分发。'
    }
    await copyImportBundle(env, picked.path, record.id)
    try {
      if (record.enabled) {
        const plan = await planDeployment(env, record)
        record.deployed = await commitDeployments(env, record, plan)
      }
    } catch (error) {
      await rm(skillDirOf(env, record.id), { recursive: true, force: true }).catch(() => {})
      throw error
    }
    index.skills.push(record)
    index.revision += 1
    await writeIndex(env, index)
    const skill = await infoOf(env, record)
    return { skill, ...(warning ? { warning } : {}) }
  })
}

/**
 * 列出指定会话工作区可见、已启用且允许用户调用的托管技能，供快捷菜单与选择器共用。
 * @author ddj 2026年12月21号
 * @param cwd 当前工作区
 * @param options 测试注入环境
 * @returns 技能候选（source=managed）
 */
export async function managedCatalog(cwd?: string, options?: SkillLibraryOptions): Promise<SkillInfo[]> {
  const env = envOf(options)
  const index = await readIndex(env)
  const out: SkillInfo[] = []
  for (const record of index.skills) {
    if (!record.enabled || !scopeApplies(record.distribution, cwd)) continue
    const info = await infoOf(env, record)
    if (info.error || !info.invocation.userInvocable) continue
    out.push({ name: info.name, description: info.description, path: info.absPath, source: 'managed' })
  }
  return out.sort((left, right) => left.name.localeCompare(right.name))
}
// --endregion
