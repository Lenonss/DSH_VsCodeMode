/**
 * dsh-vscode-mode host — 中央规则库。
 * 一条规则只有一份正文和稳定 ID，分发范围决定它在全局或指定工作区生效。
 * 旧用户目录与各工作区 .dsh/rules 只在升级后首次扫描时导入，成功后不再参与注入。
 * 作者 ddj 2026年09月03号 / 2026年12月18号
 */
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { Buffer } from 'node:buffer'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { dshHome, ruleLibraryDir } from './paths.js'
import { legacyRuleAliasKey, normalizeRuleFilename, RULE_FILENAME_MAX, validateRuleFilename } from './shared/rules.js'
export { normalizeRuleFilename, RULE_FILENAME_MAX, validateRuleFilename } from './shared/rules.js'
import type {
  RuleAssignInput, RuleDistribution, RuleInfo, RuleListPayload, RuleMigrationInfo,
  RuleRefInput, RuleSaveInput, RuleType, RuleWorkspace,
} from './shared/rules.js'
import type { Ctx } from './store.js'
import { cwdOfSession } from './store.js'
import { revealInExplorer } from './reveal.js'

// --region 常量与目录定位
/** 单目录最多读取的规则文件数（防失控目录拖垮装配）。 */
const RULE_DIR_CAP = 200
/** 注入时单条规则正文字节上限（超出截断）。 */
const RULE_SINGLE_CAP = 16 * 1024
/** 注入时全部规则总字节预算。 */
const RULE_TOTAL_CAP = 64 * 1024
/** systemPrompt section 名（同层唯一）。 */
const SECTION_NAME = 'dsh-vscode-mode:rules'
/** section 顺序：persona(0) 与 PLAN_POLICY(500) 之间。 */
const SECTION_ORDER = 400
const INDEX_FILE = 'index.json'
const FILES_DIR = 'files'
const INDEX_VERSION = 1
const MIGRATION_VERSION = 1
const RULE_ID_RE = /^r-[a-z0-9-]{8,64}$/

/** 用户规则目录（DSH_HOME/rules）。 */
export function userRulesDir(home = dshHome()): string {
  return join(home, 'rules')
}

export interface UserRulesDirs {
  current: string
  legacy?: string
}

/** 当前 DSH_HOME 与系统用户目录的旧规则位置；相同路径不重复加载。 */
export function userRuleDirs(activeHome = dshHome(), systemHome = homedir()): UserRulesDirs {
  const current = resolve(userRulesDir(activeHome))
  const legacy = resolve(userRulesDir(join(systemHome, '.dsh')))
  return pathKey(current) === pathKey(legacy) ? { current } : { current, legacy }
}

/** 项目旧规则目录（<工作区>/.dsh/rules）；只供迁移与失败回退读取。 */
export function projectRulesDir(workspacePath: string): string {
  return join(workspacePath, '.dsh', 'rules')
}

/** 规则库可选运行环境（测试注入临时目录，生产走 DSH_HOME）。 */
export interface RuleHostOptions {
  home?: string
  dirs?: UserRulesDirs
}

interface RuleEnv {
  home: string
  libraryDir: string
  dirs: UserRulesDirs
}

function ruleEnv(options?: RuleHostOptions): RuleEnv {
  const home = options?.home ?? dshHome()
  return {
    home,
    libraryDir: ruleLibraryDir(home),
    dirs: options?.dirs ?? userRuleDirs(home),
  }
}

function indexFileOf(env: RuleEnv): string {
  return join(env.libraryDir, INDEX_FILE)
}

function filesDirOf(env: RuleEnv): string {
  return join(env.libraryDir, FILES_DIR)
}

function contentPathOf(env: RuleEnv, id: string): string {
  if (!RULE_ID_RE.test(id)) throw new Error('无效的规则 ID')
  return join(filesDirOf(env), id + '.mdc')
}

function pathKey(value: string): string {
  return value.trim().replace(/\//g, '\\').replace(/\\+$/g, '').toLowerCase()
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
// --endregion

// --region frontmatter 解析（纯函数）
/** parseRuleMdc 的产出：frontmatter 字段 + 正文 + 可选错误。 */
export interface ParsedRule {
  description: string
  alwaysApply: boolean
  globs: string[]
  enabled: boolean
  body: string
  error?: string
}

function stripQuotes(raw: string): string {
  const value = raw.trim()
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
    return value.slice(1, -1)
  }
  return value
}

function parseGlobs(value: string, listLines: string[]): string[] {
  const inline = stripQuotes(value)
  const items = inline ? inline.split(',') : listLines
  return items.map((item) => stripQuotes(item)).filter(Boolean)
}

/**
 * 容错解析一条 .mdc 规则：首行 --- 且 100 行内有闭合 --- 才视为 frontmatter。
 * 解析永不抛错。
 * @author ddj 2026年09月03号
 * @param text 文件全文
 * @returns 解析结果
 */
export function parseRuleMdc(text: string): ParsedRule {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return { description: '', alwaysApply: false, globs: [], enabled: true, body: text }
  let close = -1
  for (let i = 1; i < lines.length && i <= 101; i++) {
    if (lines[i].trim() === '---') { close = i; break }
  }
  if (close < 0) return { description: '', alwaysApply: false, globs: [], enabled: true, body: text }
  const result: ParsedRule = { description: '', alwaysApply: false, globs: [], enabled: true, body: lines.slice(close + 1).join('\n') }
  for (let i = 1; i < close; i++) {
    const match = /^([A-Za-z_-]+)[ \t]*:[ \t]?(.*)$/.exec(lines[i])
    if (!match) continue
    const [, key, raw] = match
    if (key === 'description') result.description = stripQuotes(raw)
    else if (key === 'alwaysApply') result.alwaysApply = stripQuotes(raw).toLowerCase() === 'true'
    else if (key === 'enabled') result.enabled = stripQuotes(raw).toLowerCase() !== 'false'
    else if (key === 'globs') {
      const listLines: string[] = []
      for (let j = i + 1; j < close; j++) {
        const item = /^[ \t]*-[ \t]*(.+)$/.exec(lines[j])
        if (!item) break
        listLines.push(item[1])
      }
      result.globs = parseGlobs(raw, listLines)
    }
  }
  return result
}

/** 由 frontmatter 推导规则类型：总是 / 自动（有 globs）/ 手动。 */
export function ruleTypeOf(parsed: ParsedRule): RuleType {
  if (parsed.alwaysApply) return 'always'
  if (parsed.globs.length) return 'auto'
  return 'manual'
}
// --endregion

// --region 开关改写（纯函数）
/**
 * 只改写 frontmatter 的 enabled 行（保留 BOM、CRLF 与其余内容不动）；无规则 frontmatter 返回 null。
 * @author ddj 2026年09月03号
 * @param text 文件全文
 * @param enabled 目标开关状态
 * @returns 改写后的全文；null=无法安全改写
 */
export function toggleEnabledLine(text: string, enabled: boolean): string | null {
  const hasBom = text.startsWith('\uFEFF')
  const rest = hasBom ? text.slice(1) : text
  const eol = rest.includes('\r\n') ? '\r\n' : '\n'
  const lines = rest.split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return null
  let close = -1
  for (let i = 1; i < lines.length && i <= 101; i++) {
    if (lines[i].trim() === '---') { close = i; break }
  }
  if (close < 0) return null
  const line = 'enabled: ' + (enabled ? 'true' : 'false')
  let replaced = false
  for (let i = 1; i < close; i++) {
    if (/^[ \t]*enabled[ \t]*:/.test(lines[i])) { lines[i] = line; replaced = true; break }
  }
  if (!replaced) lines.splice(1, 0, line)
  return (hasBom ? '\uFEFF' : '') + lines.join(eol)
}
// --endregion

// --region 中央索引与原子写盘
interface RuleRecord {
  id: string
  filename: string
  distribution: RuleDistribution
  createdAt: number
  updatedAt: number
  legacySources?: string[]
}

interface LegacyMigration {
  version: number
  completedAt: number
  scannedWorkspaces: string[]
  aliases: Record<string, string>
  imported: number
  skipped: number
  conflicts: string[]
  warnings: string[]
}

interface RuleIndex {
  version: number
  revision: number
  rules: RuleRecord[]
  migration?: LegacyMigration
}

function emptyIndex(): RuleIndex {
  return { version: INDEX_VERSION, revision: 0, rules: [] }
}

function cloneDistribution(distribution: RuleDistribution): RuleDistribution {
  if (distribution.mode === 'global') return { mode: 'global' }
  return { mode: 'workspaces', workspacePaths: distribution.workspacePaths.slice() }
}

function normalizeStoredDistribution(raw: unknown): RuleDistribution {
  const record = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  if (record.mode === 'workspaces' && Array.isArray(record.workspacePaths)) {
    const seen = new Set<string>()
    const paths: string[] = []
    for (const entry of record.workspacePaths) {
      if (typeof entry !== 'string') continue
      const value = entry.trim()
      const key = pathKey(value)
      if (value === '' || seen.has(key)) continue
      seen.add(key)
      paths.push(value)
    }
    if (paths.length > 0) return { mode: 'workspaces', workspacePaths: paths }
  }
  return { mode: 'global' }
}

function readIndexSync(env: RuleEnv): RuleIndex {
  const file = indexFileOf(env)
  if (!existsSync(file)) return emptyIndex()
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  if (!raw || raw.version !== INDEX_VERSION || !Array.isArray(raw.rules)) {
    throw new Error('规则库索引格式无效，请备份后检查 ' + file)
  }
  const rules: RuleRecord[] = []
  const seen = new Set<string>()
  for (const item of raw.rules) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const id = typeof record.id === 'string' ? record.id : ''
    if (!RULE_ID_RE.test(id) || seen.has(id)) continue
    const filename = typeof record.filename === 'string' && record.filename.trim() !== '' ? record.filename : id + '.mdc'
    seen.add(id)
    rules.push({
      id,
      filename,
      distribution: normalizeStoredDistribution(record.distribution),
      createdAt: typeof record.createdAt === 'number' ? record.createdAt : 0,
      updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
      ...(Array.isArray(record.legacySources) ? { legacySources: record.legacySources.filter((v): v is string => typeof v === 'string') } : {}),
    })
  }
  const rawMigration = raw.migration && typeof raw.migration === 'object' ? raw.migration as Record<string, unknown> : null
  const migration = rawMigration?.version === MIGRATION_VERSION
    ? {
        version: MIGRATION_VERSION,
        completedAt: typeof rawMigration.completedAt === 'number' ? rawMigration.completedAt : 0,
        scannedWorkspaces: Array.isArray(rawMigration.scannedWorkspaces) ? rawMigration.scannedWorkspaces.filter((v): v is string => typeof v === 'string') : [],
        aliases: rawMigration.aliases && typeof rawMigration.aliases === 'object' ? rawMigration.aliases as Record<string, string> : {},
        imported: typeof rawMigration.imported === 'number' ? rawMigration.imported : 0,
        skipped: typeof rawMigration.skipped === 'number' ? rawMigration.skipped : 0,
        conflicts: Array.isArray(rawMigration.conflicts) ? rawMigration.conflicts.filter((v): v is string => typeof v === 'string') : [],
        warnings: Array.isArray(rawMigration.warnings) ? rawMigration.warnings.filter((v): v is string => typeof v === 'string') : [],
      }
    : undefined
  return {
    version: INDEX_VERSION,
    revision: typeof raw.revision === 'number' ? raw.revision : 0,
    rules,
    ...(migration ? { migration } : {}),
  }
}

let atomicSequence = 0

function writeAtomicSync(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true })
  atomicSequence += 1
  const temporary = file + '.tmp-' + process.pid + '-' + atomicSequence
  writeFileSync(temporary, text, 'utf8')
  try {
    renameSync(temporary, file)
  } catch {
    try {
      writeFileSync(file, text, 'utf8')
    } finally {
      rmSync(temporary, { force: true })
    }
  }
}

function writeIndexSync(env: RuleEnv, index: RuleIndex): void {
  writeAtomicSync(indexFileOf(env), JSON.stringify(index, null, 2) + '\n')
}

function writeContentSync(env: RuleEnv, id: string, content: string): string {
  const path = contentPathOf(env, id)
  writeAtomicSync(path, content)
  contentCache.delete(path)
  return path
}
// --endregion

// --region 工作区与分发范围
function workspaceList(ctx: Ctx): RuleWorkspace[] {
  const list = ctx.get('workspaceRegistry')?.list?.() ?? []
  const out: RuleWorkspace[] = []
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

function validateDistribution(input: RuleDistribution, registered: RuleWorkspace[], existing?: RuleDistribution): RuleDistribution {
  if (!input || typeof input !== 'object') throw new Error('请选择分发范围')
  if (input.mode === 'global') return { mode: 'global' }
  if (input.mode !== 'workspaces' || !Array.isArray(input.workspacePaths)) throw new Error('无效的分发范围')
  const registeredByKey = new Map(registered.map((ws) => [pathKey(ws.path), ws.path]))
  const existingKeys = new Set(existing?.mode === 'workspaces' ? existing.workspacePaths.map(pathKey) : [])
  const seen = new Set<string>()
  const paths: string[] = []
  for (const raw of input.workspacePaths) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    const key = pathKey(raw)
    if (seen.has(key)) continue
    seen.add(key)
    const canonical = registeredByKey.get(key)
    if (canonical) {
      paths.push(canonical)
      continue
    }
    if (existingKeys.has(key)) {
      paths.push(raw.trim())
      continue
    }
    throw new Error('工作区未注册，不能作为分发目标：' + raw)
  }
  if (paths.length === 0) throw new Error('指定工作区至少要选择一个工作区')
  return { mode: 'workspaces', workspacePaths: paths }
}

/** 当前 cwd 所属的已注册工作区（取最长匹配前缀，支持会话在子目录）。 */
function workspaceForCwd(ctx: Ctx, cwd: string): RuleWorkspace | undefined {
  const current = pathKey(cwd)
  if (current === '') return undefined
  let best: RuleWorkspace | undefined
  let bestLength = -1
  for (const workspace of workspaceList(ctx)) {
    const key = pathKey(workspace.path)
    if (current !== key && !current.startsWith(key + '\\')) continue
    if (key.length > bestLength) {
      best = workspace
      bestLength = key.length
    }
  }
  return best
}

/** 规则是否在给定已注册工作区生效；全局规则对所有会话生效。 */
export function ruleAppliesTo(distribution: RuleDistribution, workspacePath?: string): boolean {
  if (distribution.mode === 'global') return true
  if (!workspacePath) return false
  const wanted = pathKey(workspacePath)
  return distribution.workspacePaths.some((entry) => pathKey(entry) === wanted)
}

/** 规则是否在会话 cwd 生效（workspaceForCwd 未命中时只命中全局规则）。 */
export function ruleAppliesToCwd(ctx: Ctx, distribution: RuleDistribution, cwd: string | null | undefined): boolean {
  if (distribution.mode === 'global') return true
  if (!cwd) return false
  const workspace = workspaceForCwd(ctx, cwd)
  return workspace ? ruleAppliesTo(distribution, workspace.path) : false
}
// --endregion

// --region 旧规则自动迁移
interface LegacyFile {
  file: string
  absPath: string
  content: string
  size: number
  mtime: number
}

function readLegacyDir(dir: string): LegacyFile[] {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const out: LegacyFile[] = []
  for (const file of names.filter((name) => name.toLowerCase().endsWith('.mdc')).sort().slice(0, RULE_DIR_CAP)) {
    const absPath = join(dir, file)
    try {
      const info = statSync(absPath)
      if (!info.isFile()) continue
      out.push({ file, absPath, content: readFileSync(absPath, 'utf8'), size: info.size, mtime: info.mtimeMs })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
  }
  return out
}

function legacyIdFor(sourceKey: string): string {
  return 'r-' + createHash('sha1').update('legacy:' + pathKey(sourceKey)).digest('hex').slice(0, 16)
}

function safeSuffix(label: string): string {
  const cleaned = label.replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '-').replace(/\s+/g, ' ').trim()
  return (cleaned || '旧规则').slice(0, 28)
}

function uniqueFilename(existing: Set<string>, desired: string, suffix?: string): string {
  if (!existing.has(desired.toLowerCase())) return desired
  const stem = desired.replace(/\.mdc$/i, '')
  const tag = safeSuffix(suffix ?? '')
  let index = 2
  let candidate = stem + '（' + tag + '）.mdc'
  while (existing.has(candidate.toLowerCase())) {
    candidate = stem + '（' + tag + ' ' + index + '）.mdc'
    index += 1
  }
  return candidate
}

function appendLegacyRecord(
  index: RuleIndex,
  env: RuleEnv,
  input: { file: string; content: string; distribution: RuleDistribution; sourceKey: string; sourceLabel: string; aliasKey: string },
): { imported: boolean; renamed?: string } {
  const existingNames = new Set(index.rules.map((rule) => rule.filename.toLowerCase()))
  const filename = uniqueFilename(existingNames, input.file, input.sourceLabel)
  const id = legacyIdFor(input.sourceKey)
  if (index.rules.some((rule) => rule.id === id)) return { imported: false }
  const now = Date.now()
  const record: RuleRecord = {
    id,
    filename,
    distribution: cloneDistribution(input.distribution),
    createdAt: now,
    updatedAt: now,
    legacySources: [input.sourceKey],
  }
  writeContentSync(env, id, input.content)
  index.rules.push(record)
  const alias = input.aliasKey
  if (!(alias in (index.migration?.aliases ?? {}))) {
    if (!index.migration) index.migration = { version: MIGRATION_VERSION, completedAt: 0, scannedWorkspaces: [], aliases: {}, imported: 0, skipped: 0, conflicts: [], warnings: [] }
    index.migration.aliases[alias] = id
  }
  return filename === input.file ? { imported: true } : { imported: true, renamed: filename }
}

function scanWorkspaceLegacy(
  ctx: Ctx,
  env: RuleEnv,
  index: RuleIndex,
  workspace: RuleWorkspace,
  migration: LegacyMigration,
): void {
  const entries = readLegacyDir(projectRulesDir(workspace.path)).filter((entry) => validateRuleFilename(entry.file) === null)
  for (const entry of entries) {
    const sourceKey = 'project:' + workspace.path + ':' + entry.absPath
    const result = appendLegacyRecord(index, env, {
      file: entry.file,
      content: entry.content,
      distribution: { mode: 'workspaces', workspacePaths: [workspace.path] },
      sourceKey,
      sourceLabel: workspace.title || basename(workspace.path),
      aliasKey: legacyRuleAliasKey({ scope: 'project', workspacePath: workspace.path, file: entry.file }),
    })
    if (!result.imported) continue
    migration.imported += 1
    if (result.renamed) migration.conflicts.push('工作区「' + workspace.title + '」的 ' + entry.file + ' 重名，已导入为 ' + result.renamed)
  }
}

/**
 * 确保旧规则完成一次性导入；已完成后只补扫首次见到的新工作区。
 * 失败时抛错且不写完成标记，调用方保留旧读取路径。
 * @author ddj 2026年12月18号
 * @param ctx DSH 上下文
 * @param options 测试注入环境
 * @returns 中央索引与是否本次发生导入
 */
export function ensureRulesMigrated(ctx: Ctx, options?: RuleHostOptions): { index: RuleIndex; migrated: boolean } {
  const env = ruleEnv(options)
  const index = readIndexSync(env)
  const registered = workspaceList(ctx)
  if (index.migration?.version === MIGRATION_VERSION) {
    const scanned = new Set(index.migration.scannedWorkspaces.map(pathKey))
    let changed = false
    for (const workspace of registered) {
      if (scanned.has(pathKey(workspace.path))) continue
      try {
        scanWorkspaceLegacy(ctx, env, index, workspace, index.migration)
      } catch (error) {
        index.migration.warnings.push('旧规则目录读取失败（' + workspace.path + '）：' + errorText(error))
      }
      index.migration.scannedWorkspaces.push(workspace.path)
      changed = true
    }
    if (changed) {
      index.revision += 1
      writeIndexSync(env, index)
    }
    return { index, migrated: false }
  }

  const migration: LegacyMigration = {
    version: MIGRATION_VERSION,
    completedAt: Date.now(),
    scannedWorkspaces: [],
    aliases: {},
    imported: 0,
    skipped: 0,
    conflicts: [],
    warnings: [],
  }
  index.migration = migration
  const current = readLegacyDir(env.dirs.current)
  const currentNames = new Set(current.map((entry) => entry.file.toLowerCase()))
  for (const entry of current) {
    if (validateRuleFilename(entry.file) !== null) {
      migration.skipped += 1
      continue
    }
    const result = appendLegacyRecord(index, env, {
      file: entry.file,
      content: entry.content,
      distribution: { mode: 'global' },
      sourceKey: 'user:current:' + entry.absPath,
      sourceLabel: '用户旧规则',
      aliasKey: legacyRuleAliasKey({ scope: 'user', file: entry.file }),
    })
    if (!result.imported) continue
    migration.imported += 1
    if (result.renamed) migration.conflicts.push('用户规则的 ' + entry.file + ' 重名，已导入为 ' + result.renamed)
  }
  if (env.dirs.legacy) {
    for (const entry of readLegacyDir(env.dirs.legacy)) {
      // 旧目录被当前目录同名规则遮蔽时它本来就不生效，迁移不把它重新激活。
      if (currentNames.has(entry.file.toLowerCase()) || validateRuleFilename(entry.file) !== null) {
        migration.skipped += 1
        continue
      }
      const result = appendLegacyRecord(index, env, {
        file: entry.file,
        content: entry.content,
        distribution: { mode: 'global' },
        sourceKey: 'user:legacy:' + entry.absPath,
        sourceLabel: '用户旧目录',
        aliasKey: legacyRuleAliasKey({ scope: 'user', file: entry.file }),
      })
      if (!result.imported) continue
      migration.imported += 1
      if (result.renamed) migration.conflicts.push('旧用户目录的 ' + entry.file + ' 重名，已导入为 ' + result.renamed)
    }
  }
  for (const workspace of registered) {
    try {
      scanWorkspaceLegacy(ctx, env, index, workspace, migration)
    } catch (error) {
      migration.warnings.push('旧规则目录读取失败（' + workspace.path + '）：' + errorText(error))
    }
    migration.scannedWorkspaces.push(workspace.path)
  }
  migration.completedAt = Date.now()
  index.revision += 1
  writeIndexSync(env, index)
  return { index, migrated: migration.imported > 0 }
}
// --endregion

// --region 规则元信息与注入渲染
/** 一条已加载规则：元信息 + 正文（注入渲染输入）。 */
export interface LoadedRule {
  info: RuleInfo
  body: string
}

interface ParsedCacheEntry {
  mtimeMs: number
  size: number
  content: string
  parsed: ParsedRule
}

const contentCache = new Map<string, ParsedCacheEntry>()

function readParsedSync(absPath: string): ParsedCacheEntry {
  const info = statSync(absPath)
  const cached = contentCache.get(absPath)
  if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached
  const content = readFileSync(absPath, 'utf8')
  const parsed = parseRuleMdc(content)
  const entry = { mtimeMs: info.mtimeMs, size: info.size, content, parsed }
  contentCache.set(absPath, entry)
  return entry
}

function toRuleInfo(env: RuleEnv, record: RuleRecord, absPath: string, content: string, parsed: ParsedRule, size: number, mtime: number, error?: string): RuleInfo {
  return {
    id: record.id,
    filename: record.filename,
    absPath,
    description: parsed.description,
    type: ruleTypeOf(parsed),
    globs: parsed.globs,
    enabled: parsed.enabled,
    size,
    mtime,
    distribution: cloneDistribution(record.distribution),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(error ? { error } : {}),
  }
}

function loadedFromRecord(env: RuleEnv, record: RuleRecord): LoadedRule {
  const absPath = contentPathOf(env, record.id)
  try {
    const cached = readParsedSync(absPath)
    return {
      info: toRuleInfo(env, record, absPath, cached.content, cached.parsed, cached.size, cached.mtimeMs),
      body: cached.parsed.body,
    }
  } catch (error) {
    const message = (error as NodeJS.ErrnoException).code === 'ENOENT' ? '规则正文文件缺失' : errorText(error)
    const parsed: ParsedRule = { description: '', alwaysApply: false, globs: [], enabled: true, body: '' }
    return { info: toRuleInfo(env, record, absPath, '', parsed, 0, 0, message), body: '' }
  }
}

function renderRuleBlock(rule: LoadedRule): string {
  let body = rule.body
  if (body.length > RULE_SINGLE_CAP) body = body.slice(0, RULE_SINGLE_CAP) + '\n…（规则正文超长已截断）'
  const condition = rule.info.type === 'auto' && rule.info.globs.length
    ? '（当处理匹配 ' + rule.info.globs.join(', ') + ' 的文件时应用）'
    : ''
  const desc = rule.info.description ? '\n' + rule.info.description : ''
  return '#### ' + rule.info.filename + condition + desc + '\n' + body + '\n'
}

function renderRuleScope(title: string, rules: LoadedRule[]): string {
  const enabled = rules.filter((rule) => rule.info.enabled && !rule.info.error)
  const always = enabled.filter((rule) => rule.info.type === 'always')
  const auto = enabled.filter((rule) => rule.info.type === 'auto')
  const manual = enabled.filter((rule) => rule.info.type === 'manual')
  if (!always.length && !auto.length && !manual.length) return ''
  const out: string[] = ['## ' + title, '']
  let budget = RULE_TOTAL_CAP
  let omitted = false
  const push = (block: string): void => {
    if (block.length > budget) { omitted = true; return }
    budget -= block.length
    out.push(block)
  }
  if (always.length) {
    out.push('### 总是生效', '')
    for (const rule of always) push(renderRuleBlock(rule))
  }
  if (auto.length) {
    out.push('### 按文件匹配生效', '')
    for (const rule of auto) push(renderRuleBlock(rule))
  }
  if (manual.length) {
    out.push('### 可按需读取（未自动生效；需要时读取对应文件）', '')
    for (const rule of manual) {
      const desc = rule.info.description ? ' — ' + rule.info.description : ''
      push('- ' + rule.info.filename + desc + '（路径: ' + rule.info.absPath + '）\n')
    }
  }
  if (omitted) out.push('', '（部分规则因总长度预算被省略，请精简规则文件）')
  return out.join('\n') + '\n'
}

/**
 * 渲染当前工作区命中的规则：全局规则与指定工作区规则各只出现一次。
 * @author ddj 2026年12月18号
 * @param rules 中央库全部规则
 * @param workspacePath 当前会话所属的已注册工作区
 * @returns 注入文本；没有可用规则时返回空串
 */
export function renderRulesSection(rules: LoadedRule[], workspacePath?: string): string {
  const applicable = rules.filter((rule) => ruleAppliesTo(rule.info.distribution, workspacePath))
  if (applicable.length === 0) return ''
  const title = workspacePath ? '规则（工作区 ' + workspacePath + '，必须遵守）' : '规则（全局，必须遵守）'
  return renderRuleScope(title, applicable)
}

function renderLegacyFallback(ctx: Ctx, cwd: string | null, env: RuleEnv): string {
  const toLoaded = (entry: LegacyFile, distribution: RuleDistribution): LoadedRule => {
    const parsed = parseRuleMdc(entry.content)
    const now = Date.now()
    const synthetic: RuleRecord = { id: 'r-legacy-' + createHash('sha1').update(entry.absPath).digest('hex').slice(0, 12), filename: entry.file, distribution, createdAt: now, updatedAt: now }
    return {
      info: toRuleInfo(env, synthetic, entry.absPath, entry.content, parsed, entry.size, entry.mtime),
      body: parsed.body,
    }
  }
  const current = readLegacyDir(env.dirs.current)
  const currentNames = new Set(current.map((entry) => entry.file.toLowerCase()))
  const user = current.map((entry) => toLoaded(entry, { mode: 'global' }))
  if (env.dirs.legacy) {
    for (const entry of readLegacyDir(env.dirs.legacy)) {
      if (!currentNames.has(entry.file.toLowerCase())) user.push(toLoaded(entry, { mode: 'global' }))
    }
  }
  const project = cwd ? readLegacyDir(projectRulesDir(cwd)).map((entry) => toLoaded(entry, { mode: 'global' })) : []
  const userText = renderRuleScope('用户规则（旧目录回退，必须遵守）', user)
  const projectText = cwd ? renderRuleScope('项目规则（旧目录回退，工作区 ' + cwd + '，必须遵守）', project) : ''
  return [userText, projectText].filter(Boolean).join('\n')
}
// --endregion

// --region 中央库 CRUD
function migrationInfoOf(index: RuleIndex): RuleMigrationInfo {
  const migration = index.migration
  if (!migration) return { status: 'done', imported: 0, skipped: 0, conflicts: [], warnings: [] }
  return {
    status: 'done', imported: migration.imported, skipped: migration.skipped,
    conflicts: migration.conflicts.slice(), warnings: migration.warnings.slice(), completedAt: migration.completedAt,
  }
}

function requireRecord(index: RuleIndex, id: string): RuleRecord {
  if (!id || !RULE_ID_RE.test(id)) throw new Error('无效的规则 ID')
  const record = index.rules.find((rule) => rule.id === id)
  if (!record) throw new Error('规则不存在或已删除')
  return record
}

function assertUniqueFilename(index: RuleIndex, filename: string, exceptId?: string): void {
  const wanted = filename.toLowerCase()
  const duplicate = index.rules.find((rule) => rule.id !== exceptId && rule.filename.toLowerCase() === wanted)
  if (duplicate) throw new Error('已存在同名规则「' + duplicate.filename + '」，请换一个文件名')
}

function buildInfo(env: RuleEnv, record: RuleRecord, content: string): RuleInfo {
  const absPath = contentPathOf(env, record.id)
  const stats = statSync(absPath)
  return toRuleInfo(env, record, absPath, content, parseRuleMdc(content), stats.size, stats.mtimeMs)
}

/**
 * 规则总列表：中央库全部规则 + 已注册工作区 + 迁移状态。
 * 迁移失败时不抛错，返回 failed 供页面提示重试。
 * @author ddj 2026年12月18号
 * @param ctx DSH 上下文
 * @param options 测试注入环境
 * @returns rules.list 载荷
 */
export async function rulesList(ctx: Ctx, options?: RuleHostOptions): Promise<RuleListPayload> {
  const env = ruleEnv(options)
  const workspaces = workspaceList(ctx)
  try {
    const { index } = ensureRulesMigrated(ctx, options)
    const rules = index.rules.map((record) => loadedFromRecord(env, record).info)
    return {
      rules,
      workspaces,
      aliases: index.migration?.aliases ? { ...index.migration.aliases } : {},
      revision: index.revision,
      migration: migrationInfoOf(index),
    }
  } catch (error) {
    return {
      rules: [],
      workspaces,
      aliases: {},
      revision: 0,
      migration: { status: 'failed', imported: 0, skipped: 0, conflicts: [], warnings: [], error: errorText(error) },
    }
  }
}

/** 读取规则全文（按稳定 ID，改名不影响绑定）。 */
export async function rulesRead(ctx: Ctx, ref: RuleRefInput, options?: RuleHostOptions): Promise<string> {
  const env = ruleEnv(options)
  const { index } = ensureRulesMigrated(ctx, options)
  const record = requireRecord(index, ref?.id)
  const absPath = contentPathOf(env, record.id)
  try {
    return readFileSync(absPath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('规则正文文件缺失：' + record.filename)
    throw error
  }
}

/**
 * 新建或更新一条规则：先落正文，再提交索引；文件名、重名与分发范围在 host 再校验一次。
 * @author ddj 2026年12月18号
 * @param ctx DSH 上下文
 * @param input 保存入参
 * @param options 测试注入环境
 * @returns 保存后的规则元信息
 */
export async function rulesSave(ctx: Ctx, input: RuleSaveInput, options?: RuleHostOptions): Promise<RuleInfo> {
  const env = ruleEnv(options)
  const { index } = ensureRulesMigrated(ctx, options)
  const invalid = validateRuleFilename(input?.filename)
  if (invalid) throw new Error(invalid)
  const filename = normalizeRuleFilename(input.filename)
  const content = String(input.content ?? '')
  const existing = input.id ? requireRecord(index, input.id) : undefined
  assertUniqueFilename(index, filename, existing?.id)
  const distribution = validateDistribution(input.distribution, workspaceList(ctx), existing?.distribution)
  const now = Date.now()
  const record: RuleRecord = existing
    ? { ...existing, filename, distribution, updatedAt: now }
    : { id: 'r-' + randomUUID(), filename, distribution, createdAt: now, updatedAt: now }
  writeContentSync(env, record.id, content)
  if (existing) {
    const position = index.rules.findIndex((rule) => rule.id === existing.id)
    index.rules[position] = record
  } else {
    index.rules.push(record)
  }
  index.revision += 1
  writeIndexSync(env, index)
  return buildInfo(env, record, content)
}

/** 只修改一条规则的分发范围，正文与其他规则不动。 */
export async function rulesAssign(ctx: Ctx, input: RuleAssignInput, options?: RuleHostOptions): Promise<RuleInfo> {
  const env = ruleEnv(options)
  const { index } = ensureRulesMigrated(ctx, options)
  const record = requireRecord(index, input?.id)
  record.distribution = validateDistribution(input.distribution, workspaceList(ctx), record.distribution)
  record.updatedAt = Date.now()
  index.revision += 1
  writeIndexSync(env, index)
  const loaded = loadedFromRecord(env, record)
  if (loaded.info.error) throw new Error(loaded.info.error)
  const content = readFileSync(contentPathOf(env, record.id), 'utf8')
  return buildInfo(env, record, content)
}

/** 删除一条规则：先移出索引，再清理中央正文文件。 */
export async function rulesRemove(ctx: Ctx, ref: RuleRefInput, options?: RuleHostOptions): Promise<void> {
  const env = ruleEnv(options)
  const { index } = ensureRulesMigrated(ctx, options)
  const record = requireRecord(index, ref?.id)
  index.rules = index.rules.filter((rule) => rule.id !== record.id)
  index.revision += 1
  writeIndexSync(env, index)
  const absPath = contentPathOf(env, record.id)
  rmSync(absPath, { force: true })
  contentCache.delete(absPath)
}

/**
 * 在系统文件管理器中定位规则正文文件。
 * @author ddj 2026年12月18号
 * @param ctx DSH 上下文
 * @param ref 规则引用（只取稳定 ID）
 * @param options 测试注入环境
 * @returns 正文文件绝对路径
 */
export async function rulesReveal(ctx: Ctx, ref: RuleRefInput, options?: RuleHostOptions): Promise<string> {
  const env = ruleEnv(options)
  const { index } = ensureRulesMigrated(ctx, options)
  const record = requireRecord(index, ref?.id)
  const absPath = contentPathOf(env, record.id)
  try {
    statSync(absPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('规则正文文件缺失：' + record.filename)
    throw error
  }
  const outcome = await revealInExplorer(absPath, false)
  if (!outcome.ok) throw new Error(outcome.error)
  return absPath
}

/** 切换规则启用开关：只改写正文 frontmatter 的 enabled 行。 */
export async function rulesToggle(ctx: Ctx, ref: RuleRefInput, enabled: boolean, options?: RuleHostOptions): Promise<RuleInfo> {
  const env = ruleEnv(options)
  const { index } = ensureRulesMigrated(ctx, options)
  const record = requireRecord(index, ref?.id)
  const absPath = contentPathOf(env, record.id)
  let text: string
  try {
    text = readFileSync(absPath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('规则正文文件缺失：' + record.filename)
    throw error
  }
  const next = toggleEnabledLine(text, enabled)
  if (next === null) throw new Error('规则缺少 frontmatter（首行需为 ---），无法记录开关状态')
  if (next !== text) writeContentSync(env, record.id, next)
  record.updatedAt = Date.now()
  index.revision += 1
  writeIndexSync(env, index)
  return buildInfo(env, record, next)
}
// --endregion

// --region systemPrompt 装配
function cwdFromAssemble(ctx: Ctx, asm: { agent?: { id?: unknown } } | undefined): string | null {
  const id = asm?.agent?.id
  if (typeof id !== 'string' || !id) return null
  return cwdOfSession(ctx, ctx.get('sessions')?.get?.(id))
}

/**
 * 安装规则注入 section：成功迁移后只读中央库；迁移失败则保留旧目录读取并等待下次重试。
 * @author ddj 2026年09月03号 / 2026年12月18号
 * @param ctx DSH host 上下文
 * @param options 测试注入环境
 * @returns 是否成功注册
 */
export function installRulesSection(ctx: Ctx, options?: RuleHostOptions): boolean {
  const sp = ctx.get('systemPrompt')
  if (!sp || typeof sp.section !== 'function') return false
  const env = ruleEnv(options)
  const provider = (asm: { agent?: { id?: unknown } }): string => {
    const cwd = cwdFromAssemble(ctx, asm)
    try {
      const { index } = ensureRulesMigrated(ctx, options)
      const rules = index.rules.map((record) => loadedFromRecord(env, record))
      const workspace = cwd ? workspaceForCwd(ctx, cwd) : undefined
      return renderRulesSection(rules, workspace?.path)
    } catch {
      try {
        return renderLegacyFallback(ctx, cwd, env)
      } catch {
        return ''
      }
    }
  }
  ctx.effect(() => sp.section({ name: SECTION_NAME, order: SECTION_ORDER, text: provider }), 'vscode-mode: rules section')
  return true
}
// --endregion
