/**
 * dsh-vscode-mode host — RPC 分发：类型化方法表替代巨型 switch。
 * 迁移自原 src/index.ts 的 handleRpc，方法名/载荷/错误文案一字不改。
 * 新功能 = shared/rpc.ts 加方法 + 这里加一个 handler，不改其他模块。
 * 作者 ddj 2026-08-20
 */
import type { DecideItem, DecideResult, RpcHandlerMap, RpcMethod, RpcRequestMap, RpcResult, RpcScope } from './shared/rpc.js'
import { binaryMimeOf, SESSION_MISSING_ERROR, SESSION_NO_WORKSPACE_ERROR } from './shared/rpc.js'
import { isModelPath, MODEL_READ_CAP } from './shared/modelPreview.js'
import type { DiffRecord, RecordView } from './shared/types.js'
import type { Ctx, Session } from './store.js'
import {
  BINARY_READ_CAP,
  READ_CAP,
  appendArchiveEntries,
  archiveRecords,
  archiveCanceled,
  autoArchiveStale,
  reclaimActive,
  retireCovered,
  policyOf,
  resolveTarget,
  resolveTargetIn,
  saveBucket,
} from './store.js'
import { cp, mkdir, readFile, rename, rm, stat, readdir } from 'node:fs/promises'
import { writeFile } from './hostWrite.js'
import { basename, dirname, join } from 'node:path'
import { archiveEntryFor, markDecision, recordResolved, reconstructOriginal } from './model.js'
import { clearRevertState, listArchives, pageArchives, readArchives, revertState, setRevertState, startReverts } from './archiveDb.js'
import { purgeArchiveDb, scheduleArchiveRewrite } from './archivePurge.js'
import { hasOfficial } from './reviewDb.js'
import { log } from './log.js'
import { planRuntimeAssets, renderAutoPlanPage } from './planAutoPage.js'
import { wrapAuthoredHtml } from './planPageShell.js'
import { packPlanPage, repairableOf } from './planPagePack.js'
import { beginOperation } from './slowLog.js'
import type { Registry, SessionScope } from './registry.js'
import { bucketOf, cwdOfSession, resolveScope, sessionOf } from './registry.js'
import type { SearchOrchestrator } from './search/orchestrator.js'
import { newSearcher } from './search/orchestrator.js'
import type { ContentSearcher } from './search/content.js'
import { newContentSearcher } from './search/content.js'
import { restoreFile, revertCall, revertHunk, revertHunks, type Result } from './revert.js'
import { rulesAssign, rulesList, rulesRead, rulesRemove, rulesReveal, rulesSave, rulesToggle } from './rules.js'
import { listSkillCatalog } from './skillCatalog.js'
import {
  importCandidates, managedCatalog, skillsAssign, skillsImport, skillsList, skillsRead, skillsRemove,
  skillsReveal, skillsSave, skillsToggle,
} from './skillLibrary.js'
import { isSnippetFilePath, snippetsEntries, snippetsList, snippetsRead, snippetsRemove, snippetsSave } from './snippets.js'
import { patchLauncher, readQuickMenu, saveQuickMenu } from './quickMenu.js'
import { managerPort } from './mcpManagerBridge.js'
import { officialMcpInfo } from './officialMcp.js'
import { normalizeFileOpenTool, FILE_OPEN_DEFAULT, FILE_OPEN_SETTINGS_NS, sectionOf, updateSection } from './fileOpenSettings.js'
import type { OpenSettingsHandle } from './fileOpenSettings.js'
import { INTEGRATION_BASE_DEFAULT } from './shared/integration.js'
import { shellMenuRegister, shellMenuRemove, shellMenuStatus } from './integrate.js'
import { unityAdd, unityInstall, unityList, unityRemove } from './unityBridge.js'
import { ackPending, handoffOpen, pendingState, pollPending } from './externalHandoff.js'
import { findProfileDir, readDevForm, setDevForm } from './devForm.js'
import { checkUpdate, startSelfUpdate } from './selfUpdate.js'
import { readPresetDefault, setPresetDefault } from './presetDefault.js'
import { normalizeRel } from './tree.js'
import type { EncodingVerdict } from './textEncoding.js'
import { backupPathOf, classifyEncoding, decodePreview, isEncodingError, lossyCountOf, repairBytes } from './textEncoding.js'
import { baseNameOf, checkNewName, checkRenameName, isSubPath, joinRelPath, parentRelOf } from './shared/fsNames.js'
import { invalidateIndex, listDirCached } from './treeIndex.js'
import { pathKeyOf, windows } from './pending/provenance.js'
import { findRemoteWs, remoteDisplayOf, type RemoteWs } from './remoteWorkspace.js'
import { revealInExplorer } from './reveal.js'
import { dshHome, debugLogFile, pluginLogRoot, uiGlobalsFile, uiStateFile } from './paths.js'
import { readUiState, writeUiState } from './uiState.js'
import { clearDebugLog, debugRecord, isDebugLogName, listDebugLogs, readDebugLog } from './debugLog.js'
import { markActiveSessions, markOfficialFlags, moveOutSessions, planMoveOut, purgeArchive, restoreSession, scanSessionInventory, sessionsArchiveRoot, sessionSizeOf, sidecarSummaryOf, unarchiveOfficial } from './perf.js'
import { patchHasPerfConfig, patchInsertPerfConfig, patchRemovePerfConfig, perfConfigBlock } from './perfPatch.js'
import type { FileVersions } from './fileVersions.js'
import { settingsDocPath } from './settingsDocPath.js'
import { createTextPages } from './textPages.js'
import { reviewHandlers } from './reviewRpc.js'
import { pendingHandlers } from './pendingRpc.js'
import { univerHandlers } from './univerRpc.js'
import { checkHandlers } from './testCheckRpc.js'
import { fileAbsent, missingReview, missingDecide, missingPath, refusalCodeOf } from './missingReview.js'
import { pendingCovers } from './pendingCompat.js'
import { runReplace } from './search/replaceRun.js'
import { projectRootOf } from './uiIntakePage.js'
import { latestIntakeSubmission, markIntakeSent, saveIntakeSubmission, type IncomingIntakeFile } from './uiIntakeStore.js'
import { UI_INTAKE_DEFAULT_LIMITS } from './shared/uiIntake.js'
import { resolveRefPath } from './refPointer.js'

/** Process-local cursor signer; reads must stay on the Host filesystem capability. */
const readTextPage = createTextPages()

/** cwd → 上次 stale 自动清理时间：全量轮询（EditorView/DiffBadge/Dock 各自 5s）节流，避免每轮都读文件算指纹。 */
const staleCheckedAt = new Map<string, number>()
/** stale 自动清理最小间隔。 */
const STALE_CHECK_MIN_MS = 10_000
// #region debug log
/** 诊断由 client 的 edrv.debug 激活，过期后不再产生 Host 耗时日志。 */
const diffTraceUntil = new Map<string, { until: number; id: string }>()
// #endregion
/**
 * 无会话期诊断的伪 cwd：冷启动早期本插件客户端就会上报界面状态镜像事件
 * （此时 `sessions` 可能尚未就绪，`requireSession` 会失败），退回本固定值落盘
 * `logs/debug.<hashOf(该值)>.log`，保证「换 origin 后没恢复」这类问题的诊断不丢。
 */
const UI_AUDIT_CWD = 'ui-state'

/** 记录 → 客户端视图（不含 before 全文，仅长度）；远程工作区附远端展示路径（issue #7）。 */
function recView(record: DiffRecord, ws: RemoteWs | null = null): RecordView {
  return {
    callId: record.callId,
    toolName: record.toolName,
    path: record.path,
    beforeLen: typeof record.before === 'string' ? record.before.length : 0,
    create: record.create === true,
    callHunk: record.callHunk,
    hunks: record.hunks,
    decisions: record.decisions,
    note: record.note ?? null,
    superseded: record.superseded === true,
    after: record.after ?? null,
    baseFingerprint: record.baseFingerprint ?? null,
    afterFingerprint: record.afterFingerprint ?? null,
    conflict: record.conflict === true,
    legacy: record.legacy === true,
    at: record.at,
    ...(ws ? { displayPath: remoteDisplayOf(record.path, ws) ?? undefined } : {}),
  }
}

/**
 * 旧写入口守卫：本会话可见的待审累计基线接管了该路径时一律拒绝，避免两套权威同时写同一文件。
 * 只按会话可见范围判定：别的会话在管、本会话看不见的条目不能拦人，否则用户无从处理。
 * @author ddj 2026年11月3号
 * @param sc 会话与工作区
 * @param path 请求涉及的路径（可为空表示无法定位）
 * @returns 拒绝原因，未接管时为 null
 */
function legacyBlocked(sc: { session: Session; cwd: string }, path: string | undefined): string | null {
  if (!path) return null
  if (!pendingCovers(sc.cwd, path, sc.session.id)) return null
  return '该文件已由待审累计基线接管，请使用面板 Keep/Revert（edrv.review.decide）'
}

/** 会话/工作区公共前置：返回 {session,cwd} 或错误文案。 */
async function requireSession(ctx: Ctx, sessionId: string | undefined): Promise<
  { session: Session; cwd: string } | { err: string }
> {
  const session = sessionOf(ctx, sessionId)
  if (!session) return { err: SESSION_MISSING_ERROR }
  const cwd = cwdOfSession(ctx, session)
  if (!cwd) return { err: SESSION_NO_WORKSPACE_ERROR }
  return { session, cwd }
}

/** 材料页所在项目根（与 ui_builder_intake 工具同一探测规则）。 */
async function projectRootOfCwd(cwd: string): Promise<string> {
  const root = await projectRootOf(cwd, async (path) => {
    try {
      await stat(path)
      return true
    } catch {
      return false
    }
  })
  return root.root
}

/** 官方 fileUpload 回执 → 原始字节；只读附件服务，不写库。 */
async function receiptBytes(ctx: Ctx, session: Session, receiptId: string): Promise<Uint8Array | { err: string }> {
  const agents = ctx.get('agents') as { get?: (id: string) => unknown } | undefined
  const uploads = ctx.get('fileUploads') as {
    resolve?: (agent: unknown, id: unknown) => { type?: string; attachment?: unknown } | undefined
  } | undefined
  const agent = agents && typeof agents.get === 'function' ? agents.get(session.id) : undefined
  if (!agent || !uploads || typeof uploads.resolve !== 'function') return { err: '当前宿主没有可用的附件回执通道' }
  let staged: { type?: string; attachment?: unknown } | undefined
  try {
    staged = uploads.resolve(agent, receiptId)
  } catch {
    staged = undefined
  }
  if (!staged || staged.type !== 'file' || !staged.attachment) return { err: '附件回执不可用（可能已过期）' }
  const attachments = ctx.get('attachments') as {
    readFileStream?: (ref: unknown, signal?: AbortSignal) => AsyncIterable<Uint8Array>
  } | undefined
  if (!attachments || typeof attachments.readFileStream !== 'function') return { err: '当前宿主没有可用的附件读取通道' }
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for await (const chunk of attachments.readFileStream(staged.attachment)) {
      total += chunk.byteLength
      if (total > UI_INTAKE_DEFAULT_LIMITS.maxFileBytes) return { err: '附件超过单张图片大小上限' }
      chunks.push(chunk)
    }
  } catch (error) {
    return { err: '读取附件失败：' + String(error) }
  }
  return Buffer.concat(chunks, total)
}

/** 片段文件保存时的沙箱策略：用户显式 GUI 写操作，放开到 danger-full-access（镜像 rules.fullPolicy）。 */
function snippetPolicy(ctx: Ctx): unknown {
  const svc = ctx.get('sandboxPolicy')
  if (!svc || typeof svc.resolve !== 'function') return undefined
  return svc.resolve({ mode: 'danger-full-access' })
}

/**
 * 片段文件路径解析：命中全局片段目录（~/.dsh/snippets）返回归一化绝对路径，否则 null。
 * 全局片段位于工作区之外，edrv.read / edrv.save 需绕开 resolveTarget 的 cwd 语义直读直写。
 * @author ddj 2026年09月10号
 * @param path 客户端请求路径（绝对路径）
 * @returns 归一化后的绝对路径或 null
 */
function snippetTargetOf(path: string): string | null {
  return isSnippetFilePath(path) ? path.replace(/\\/g, '/') : null
}


/**
 * 返回与当前 settings provider 文档路径精确匹配的授权目标。
 * @author ddj 2026年10月02号
 * @param ctx DSH host 上下文
 * @param path 编辑器请求路径
 * @returns provider 当前配置文档的绝对路径；未匹配返回 null
 */
function settingsTargetOf(ctx: Ctx, path: string): string | null {
  try {
    const settings = ctx.get('settings') as { documentPath?: unknown } | undefined
    return settingsDocPath(settings?.documentPath, path)
  } catch {
    return null
  }
}

/** readTargetOf 成功形态：解析后的目标路径、stat 信息与 fs 服务句柄。 */
interface ReadTargetOk {
  target: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fs: any
  info: { version?: unknown; size?: number }
}

/**
 * 二进制预览的实际读取上限：3D 模型放宽到 256MB，其余沿用 32MB。
 * @author ddj 2026年12月29号
 * @param path 客户端请求路径
 * @returns 本次读取允许的最大字节数
 */
function binaryCapOf(path: string): number {
  return isModelPath(path) ? MODEL_READ_CAP : BINARY_READ_CAP
}

/**
 * 二进制/文本读取共用前置（edrv.read 与 edrv.readBinary）：解析路径 + debugRecord +
 * stat + 文件类型校验 + 按文件格式选择的二进制上限，保证两条读通道的错误口径一致。
 * @author ddj 2026年09月22号 / 2026年12月29号
 * @param ctx DSH 上下文
 * @param sc requireSession 成功结果（session + cwd）
 * @param path 客户端请求路径
 * @returns 成功返回解析目标与 stat；失败返回错误文案（文件不存在时附 resolvedPath）
 */
async function readTargetOf(
  ctx: Ctx,
  sc: SessionScope,
  path: string,
): Promise<ReadTargetOk | { err: string; resolvedPath?: string; code?: 'file-too-large' | 'file-missing' }> {
  const fs = ctx.get('fs')
  if (!fs) return { err: '缺少 fs' }
  try {
    const target = await resolveTargetIn(ctx, sc.cwd, path)
    debugRecord(ctx, sc.cwd, '[DEBUG path.resolve] input=' + String(path ?? '') + ' resolved=' + fs.processPath(target), 'debug')
    const info = await fs.stat(target)
    if (!info) return { err: '文件不存在', resolvedPath: fs.processPath(target), code: 'file-missing' }
    if (info.type !== 'file') return { err: '目标不是文件', resolvedPath: fs.processPath(target) }
    const cap = binaryCapOf(path)
    if ((info.size ?? 0) > cap) {
      return { err: '文件过大（>' + Math.floor(cap / 1024 / 1024) + 'MB），不支持整文件预览', code: 'file-too-large' }
    }
    return { target, fs, info }
  } catch (error) {
    if (['ENOENT', 'FS_NOT_FOUND'].includes(String((error as { code?: string }).code))) return { err: '文件不存在', code: 'file-missing' }
    return { err: '读取失败：' + String(error) }
  }
}

/**
 * readTargetOf 失败结果 → RPC 错误载荷（文件不存在时保留 resolvedPath 供诊断）。
 * @author ddj 2026年09月22号
 * @param prep readTargetOf 的失败分支
 * @returns { ok:false } 形态载荷
 */
function targetErrOf(prep: { err: string; resolvedPath?: string; code?: 'file-too-large' | 'file-missing' }): { ok: false; error: string; resolvedPath?: string; code?: 'file-too-large' | 'file-missing' } {
  return { ok: false, error: prep.err,
    ...(prep.resolvedPath !== undefined ? { resolvedPath: prep.resolvedPath } : {}),
    ...(prep.code ? { code: prep.code } : {}) }
}

/**
 * 按推荐方式把 GB18030 文件转成 UTF-8：先写同级备份，再经版本守卫覆盖正文。
 * @private @author ddj 2026年11月21号
 * @param ctx 宿主上下文
 * @param sc 会话与工作区
 * @param path 客户端相对路径
 * @param prep 解析后的目标与 fs 句柄
 * @param bytes 原始字节
 * @param verdict 判定结果
 * @returns 新版本与备份相对路径；不可修复或写入被拒时给稳定 code
 */
async function applyCompat(
  ctx: Ctx, sc: { session: Session; cwd: string }, path: string, prep: ReadTargetOk, bytes: Uint8Array, verdict: EncodingVerdict,
) {
  const repaired = repairBytes(bytes, verdict)
  if (!repaired.ok) return { ok: false as const, error: repaired.reason, code: 'not-repairable' as const }

  const written = await writeUtf8Backup(ctx, sc, path, prep, bytes, repaired.text)
  if (!written.ok) return written
  return { ok: true as const, mode: 'repair' as const, verdict, version: written.version, backup: written.backup }
}

/**
 * 用户在只读/可编辑视图里改好后显式保存：仍含 U+FFFD 占位就拒绝，避免把坏字节覆盖掉。
 * @private @author ddj 2026年11月21号
 * @param ctx 宿主上下文
 * @param sc 会话与工作区
 * @param path 客户端相对路径
 * @param prep 解析后的目标与 fs 句柄
 * @param bytes 原始字节（备份用）
 * @param text 用户编辑后的正文
 * @returns 新版本与备份路径；占位未清或写入被拒时给稳定 code
 */
async function commitCompat(
  ctx: Ctx, sc: { session: Session; cwd: string }, path: string, prep: ReadTargetOk, bytes: Uint8Array, text: string,
) {
  const lossy = lossyCountOf(text)
  if (lossy > 0) {
    return { ok: false as const, error: '正文还有 ' + lossy + ' 处未处理的坏字节（显示为乱码占位），先改好再保存', code: 'not-repairable' as const }
  }

  const written = await writeUtf8Backup(ctx, sc, path, prep, bytes, text)
  if (!written.ok) return written
  return { ok: true as const, mode: 'commit' as const, version: written.version, backup: written.backup }
}

/**
 * 先落同级备份，再按读取时的版本守卫写入 UTF-8 正文。
 * @private @author ddj 2026年11月21号
 * @param ctx 宿主上下文
 * @param sc 会话与工作区
 * @param path 客户端相对路径
 * @param prep 解析后的目标与 fs 句柄
 * @param bytes 原始字节
 * @param text 待写入的 UTF-8 正文
 * @returns 新版本与备份相对路径
 */
async function writeUtf8Backup(
  ctx: Ctx, sc: { session: Session; cwd: string }, path: string, prep: ReadTargetOk, bytes: Uint8Array, text: string,
) {
  const backupRel = backupPathOf(path)
  const backupTarget = await resolveTargetIn(ctx, sc.cwd, backupRel)
  const rootTarget = await prep.fs.resolve(policyOf(ctx, sc.session)?.workspaceRoot ?? '.', {})
  if (!prep.fs.contains(rootTarget, backupTarget)) {
    return { ok: false as const, error: '拒绝写入备份：目标不在会话工作区内' }
  }
  await writeFile(prep.fs.processPath(backupTarget), bytes)

  const version = String(prep.info.version ?? '')
  try {
    const outcome = await prep.fs.writeText(prep.target, text, { kind: 'replaceIfVersion', version }, void 0, policyOf(ctx, sc.session))
    return { ok: true as const, version: String(outcome?.version ?? ''), backup: backupRel }
  } catch (error) {
    return { ok: false as const, error: '写入失败：' + String(error), code: 'enc-conflict' as const }
  }
}

/**
 * 撤销一次编码修复：备份存在且正文版本匹配时还原原始字节，然后删除备份。
 * @private @author ddj 2026年11月21号
 * @param ctx 宿主上下文
 * @param sc 会话与工作区
 * @param path 客户端相对路径
 * @param prep 解析后的目标与 fs 句柄
 * @param rev 修复后的版本（不匹配则拒绝还原）
 * @returns 还原后的版本；缺备份或版本不匹配时给稳定 code
 */
async function undoCompat(
  ctx: Ctx, sc: { session: Session; cwd: string }, path: string, prep: ReadTargetOk, rev?: string,
) {
  const backupRel = backupPathOf(path)
  const backupTarget = await resolveTargetIn(ctx, sc.cwd, backupRel)
  const backupInfo = await prep.fs.stat(backupTarget).catch(() => null)
  if (!backupInfo || backupInfo.type !== 'file') {
    return { ok: false as const, error: '找不到备份文件 ' + backupRel + '，无法撤销', code: 'not-repairable' as const }
  }

  const current = await prep.fs.stat(prep.target)
  const currentVersion = String(current?.version ?? '')
  if (rev && rev !== currentVersion) return { ok: false as const, error: '文件在修复后被改过，已停止还原', code: 'enc-conflict' as const }

  const rootTarget = await prep.fs.resolve(policyOf(ctx, sc.session)?.workspaceRoot ?? '.', {})
  if (!prep.fs.contains(rootTarget, backupTarget) || !prep.fs.contains(rootTarget, prep.target)) {
    return { ok: false as const, error: '拒绝还原：目标不在会话工作区内' }
  }

  const bytes = await readFile(prep.fs.processPath(backupTarget))
  await writeFile(prep.fs.processPath(prep.target), bytes)
  await rm(prep.fs.processPath(backupTarget), { force: true })
  const after = await prep.fs.stat(prep.target).catch(() => null)
  return { ok: true as const, mode: 'undo' as const, version: String(after?.version ?? currentVersion) }
}

/**
 * 本地文件系统版本令牌（mtime+size）：与 ctx.fs 的不透明版本串用途相同，
 * 仅供全局片段文件（走 node:fs 直读、不经 ctx.fs）在 edrv.read 时回带。
 * @author ddj 2026年09月15号
 * @param info node fs.Stats（stat 失败传 null）
 * @returns 版本令牌；取不到 → 空串（不启用护栏）
 */
function fileVersionOf(info: { mtimeMs?: number; size?: number } | null): string {
  if (!info || typeof info.mtimeMs !== 'number' || typeof info.size !== 'number') return ''
  return info.mtimeMs + ':' + info.size
}

/**
 * 判定错误是否为「读取后文件已被外部修改」（版本守卫拒绝写入）。
 * 不依赖 host fs 的 FsError 类（外置模块，instanceof 不可靠），按错误码与文案双重判定。
 * @author ddj 2026年09月15号
 * @param error 捕获到的异常
 * @returns 是否为版本冲突
 */
function isStaleVersion(error: unknown): boolean {
  const err = error as { code?: unknown; message?: unknown } | null
  if (err && err.code === 'FS_STALE_VERSION') return true
  const message = err && typeof err.message === 'string' ? err.message : String(error)
  return message.includes('changed since it was read')
}

/**
 * 手动保存收尾（edrv.save / edrv.saveBinary 共用）：目录树失效 + 该路径 pending
 * 文本差异记录标记 superseded 并归档（旧文本 diff 不得再应用到新内容上）。
 * @author ddj 2026年09月22号
 * @param ctx DSH 上下文
 * @param registry 差异记录桶注册表
 * @param sc requireSession 成功结果（session + cwd）
 * @param path 保存的文件路径
 */
async function afterManualSave(
  ctx: Ctx,
  registry: Registry,
  sc: { session: Session; cwd: string },
  path: string,
  identity?: string,
): Promise<void> {
  // 手动保存后目录树可能变化（新建/删除文件）：父目录+祖先进失效，后台自愈。
  invalidateIndex(ctx, sc.cwd, path)
  // 这是用户自己在编辑器里保存：打标记让外部改动采集只推进基线，不新建待审行。
  // 标记必须用解析后的绝对身份，否则与 watch 事件的比较键对不上。
  windows.markEditor(pathKeyOf(identity ?? path))
  // Editing disk is not a review decision. Keep all historical pending records;
  // location checks may report conflict but must not silently accept or archive them.
}

/**
 * 批量决策核心：一次会话/桶解析 + 逐项处理 + 统一落盘（accept/reject 单条与 decideBatch 共用）。
 * rejected 项先做回滚，失败记入该项 error 且不改决策；hunk 的新文本已不在文件中
 * （被后续修改覆盖/撤销）时不算失败：不写文件，按已回滚记录决策并归档（结果项带 stale）。
 * 本批次新增"已解决"记录一次性归档，有任何成功项则整桶只写盘一次，避免逐条读写整个 sidecar。
 * @author ddj 2026年08月25号
 * @param items 决策项（按数组顺序处理，rejected 的先后即回滚顺序）
 * @returns 逐项结果（ok 项含更新后的记录视图）
 */
async function applyDecisions(
  ctx: Ctx,
  session: Session,
  cwd: string,
  bucket: Map<string, DiffRecord>,
  items: DecideItem[],
): Promise<DecideResult[]> {
  const results: DecideResult[] = []
  const resolved: DiffRecord[] = []
  const touched = new Map<string, DiffRecord>()
  const ws = findRemoteWs(cwd)
  let changed = false
  const grouped = new Map<number, Result>()
  // #region debug log
  const trace = diffTraceUntil.get(cwd)
  const traceId = trace && trace.until > Date.now() ? trace.id : null
  const started = traceId ? performance.now() : 0
  let revertMs = 0
  let revertGroups = 0
  // #endregion
  for (let index = 0; index < items.length; index++) {
    const item = items[index]
    const record = bucket.get(item.callId)
    if (!record) {
      results.push({ callId: item.callId, ok: false, error: '记录不存在' })
      continue
    }
    if (hasOfficial(cwd, record.path)) {
      results.push({ callId: item.callId, ok: false, error: '该文件已有官方审查记录；旧工具记录禁止决策或回滚，请使用官方审查入口' })
      continue
    }
    if (record.archived) {
      results.push({ callId: item.callId, ok: false, error: '记录已归档，无法重复决策' })
      continue
    }
    try {
      if (await fileAbsent(ctx, cwd, record.path)) {
        results.push({ callId: item.callId, ok: false, error: '文件已删除，请刷新后按整文件删除预览执行 Keep / Undo' })
        continue
      }
    } catch (error) {
      results.push({ callId: item.callId, ok: false, error: '无法确认文件状态：' + String(error) })
      continue
    }
    // 重试已执行的决定只补持久化，不能再次修改磁盘上的同一个 hunk。
    const previous = item.scope === 'hunk'
      ? record.decisions.perHunk[item.hunkIndex ?? -1] : record.decisions.call
    const alreadyDone = previous === item.decision
    if (alreadyDone) {
      if (recordResolved(record) && !record.archived) resolved.push(record)
      changed = true
      touched.set(record.callId, record)
      results.push({ callId: item.callId, ok: true, record: recView(record, ws) })
      continue
    }
    let revertedStale = false
    if (item.decision === 'rejected' && !alreadyDone) {
      const scope: RpcScope = item.scope ?? 'call'
      const hunkIndex = scope === 'hunk' ? item.hunkIndex ?? -1 : -1
      let existingIntent: ReturnType<typeof revertState>
      try { existingIntent = grouped.has(index) ? null : revertState(cwd, record.callId, scope, hunkIndex) }
      catch (error) {
        results.push({ callId: item.callId, ok: false, error: '回滚状态读取失败，未修改文件：' + String(error) })
        continue
      }
      if (existingIntent === 'started') {
        results.push({ callId: item.callId, ok: false, error: '回滚结果不确定，请人工核对文件后处理；已阻止再次修改文件' })
        continue
      }
      if (existingIntent === 'applied') {
        markDecision(record, scope, item.hunkIndex, item.decision)
        changed = true
        touched.set(record.callId, record)
        if (recordResolved(record)) resolved.push(record)
        results.push({ callId: item.callId, ok: true, record: recView(record, ws) })
        continue
      }
      if (!grouped.has(index)) {
        let last = index + 1
        if (scope === 'hunk' && !ws && record.toolName !== 'remote_ssh_write') {
          while (last < items.length && items[last].callId === item.callId
            && items[last].decision === 'rejected' && items[last].scope === 'hunk') last++
        }
        let groupReady = false
        try {
          groupReady = last > index + 1 && items.slice(index + 1, last).every((next) =>
            revertState(cwd, record.callId, 'hunk', next.hunkIndex ?? -1) === null)
          if (groupReady) startReverts(cwd, record.callId, items.slice(index, last).map((next) => next.hunkIndex ?? -1))
          else setRevertState(cwd, record.callId, scope, hunkIndex, 'started')
        } catch (error) {
          results.push({ callId: item.callId, ok: false, error: '回滚状态无法登记，未修改文件：' + String(error) })
          continue
        }
        if (groupReady) {
          // #region debug log
          const revertStart = traceId ? performance.now() : 0
          // #endregion
          const outcomes = await revertHunks(ctx, session, record, items.slice(index, last).map((next) => next.hunkIndex ?? -1), traceId ?? undefined)
          // #region debug log
          if (traceId) revertMs += performance.now() - revertStart
          revertGroups++
          // #endregion
          outcomes.forEach((outcome, offset) => grouped.set(index + offset, outcome))
        }
      }
      // #region debug log
      const revertStart = traceId ? performance.now() : 0
      // #endregion
      const outcome = grouped.get(index) ?? (scope === 'hunk'
        ? await revertHunk(ctx, session, record, item.hunkIndex ?? -1, traceId ?? undefined)
        : await revertCall(ctx, session, record))
      // #region debug log
      if (traceId && !grouped.has(index)) revertMs += performance.now() - revertStart
      // #endregion
      grouped.delete(index)
      try {
        if (outcome.ok) setRevertState(cwd, record.callId, scope, hunkIndex, 'applied')
        else if (outcome.stale === true || outcome.error === '找不到该差异块' || outcome.error === '回滚失败：文件不存在'
          || outcome.error === '回滚失败：文件过大，无法安全定位') {
          clearRevertState(cwd, record.callId, scope, hunkIndex)
        }
        // 其余失败可能发生在写盘途中：保留 started，阻止不确定状态下重复回滚。
      } catch (error) {
        results.push({ callId: item.callId, ok: false, error: '回滚状态保存失败，请人工核对文件：' + String(error) })
        continue
      }
      if (!outcome.ok) {
        results.push({ callId: item.callId, ok: false, error: outcome.error || '差异已偏移，未修改文件，保留待处理' })
        continue
      }
    }
    const wasResolved = recordResolved(record)
    markDecision(record, item.scope ?? 'call', item.hunkIndex, item.decision)
    changed = true
    touched.set(record.callId, record)
    if (!wasResolved && recordResolved(record)) resolved.push(record)
    const result: DecideResult = { callId: item.callId, ok: true, record: recView(record, ws) }
    if (revertedStale) result.stale = true
    results.push(result)
  }
  // #region debug log
  const decisionMs = traceId ? performance.now() - started : 0
  const archiveStart = traceId ? performance.now() : 0
  // #endregion
  if (resolved.length) {
    const reason = items.some((item) => item.decision === 'rejected') ? '已处理（回滚）' : '已处理'
    try {
      await archiveRecords(ctx, session, cwd, bucket, resolved, reason, { deferSave: true, traceId: traceId ?? undefined, changed: [...touched.values()] })
    } catch (error) {
      const failed = new Set(resolved.map((record) => record.callId))
      for (const result of results) {
        if (!failed.has(result.callId) || !result.ok) continue
        result.ok = false
        result.error = '归档失败：' + String(error)
        delete result.record
      }
      // 决策保留于内存并尝试写回 sidecar，Undo 不再重复反替换。
      if (changed) {
        try { await saveBucket(ctx, cwd, bucket, session, { upserts: [...touched.values()], removed: [] }) }
        catch (saveError) { log.error('归档失败后的 SQLite 补写失败：' + String(saveError)) }
      }
      return results
    }
  }
  // #region debug log
  const archiveMs = traceId ? performance.now() - archiveStart : 0
  const saveStart = traceId ? performance.now() : 0
  // #endregion
  if (changed && !resolved.length) {
    try {
      await saveBucket(ctx, cwd, bucket, session, { upserts: [...touched.values()], removed: [] })
    } catch (error) {
      for (const result of results) {
        if (!result.ok) continue
        result.ok = false
        result.error = '决策记录保存失败：' + String(error)
        delete result.record
      }
      return results
    }
  }
  // #region debug log
  try {
    if (traceId) {
      const saveMs = performance.now() - saveStart
      const totalMs = performance.now() - started
      debugRecord(ctx, cwd, `[DEBUG diffDecision] trace=${traceId} items=${items.length} rejected=${items.filter((item) => item.decision === 'rejected').length} ok=${results.filter((result) => result.ok).length} stale=${results.filter((result) => result.stale === true).length} grouped=${revertGroups} loopMs=${decisionMs.toFixed(1)} revertMs=${revertMs.toFixed(1)} archiveMs=${archiveMs.toFixed(1)} saveMs=${saveMs.toFixed(1)} totalMs=${totalMs.toFixed(1)}`)
    }
  } catch { /* 诊断不可影响决策 */ }
  // #endregion
  return results
}

/** 当前活跃会话 id 集合（live sessions，用于移出/恢复护栏）。 */
function activeSessionIds(ctx: Ctx): Set<string> {
  const sessions = ctx.get('sessions')
  if (!sessions || typeof sessions.list !== 'function') return new Set()
  return new Set((sessions.list() as Session[]).map((s) => s.id).filter(Boolean))
}

/** profile patch 文件定位（依赖本插件的 profile，同 devForm）。 */
async function patchFileInfo(ctx: Ctx): Promise<{ profileDir?: string; patchPath?: string }> {
  const profileDir = findProfileDir(ctx)
  if (!profileDir) return {}
  return { profileDir, patchPath: join(profileDir, 'cordis.patch.yml') }
}

/** 最新一次压缩配置备份文件名（cordis.patch.yml.bak-<ts>，按名倒序取新）。 */
async function latestPatchBackup(patchPath: string): Promise<string | undefined> {
  const dir = join(patchPath, '..')
  const base = basename(patchPath)
  const names = await readdir(dir).catch(() => [])
  return names.filter((n) => n.startsWith(base + '.bak-')).sort().reverse()[0]
}

/** 读取设置中的深链基址（缺省/非法回退默认 3080）。 */
export async function integrationBaseUrlOf(ctx: Ctx): Promise<string> {
  const settings = ctx.get('settings')
  const value = sectionOf(settings, FILE_OPEN_SETTINGS_NS)?.value as { integrationBaseUrl?: unknown } | undefined
  const raw = typeof value?.integrationBaseUrl === 'string' ? value.integrationBaseUrl.trim() : ''
  return raw || INTEGRATION_BASE_DEFAULT
}

// --region 文件操作（edrv.fs.*：资源管理器右键的新建/重命名/删除/复制/移动）

/**
 * 文件操作目标解析：工作区相对路径 → 绝对路径，并做工作区边界检查。
 * edrv.fs.* 各方法共用（对齐 edrv.saveBinary 的 contains 护栏口径）。
 * @author ddj 2026年09月22号
 * @param ctx DSH 上下文
 * @param session 当前会话
 * @param rel 工作区相对路径
 * @returns 绝对路径；缺 fs/越界/解析失败返回错误文案
 */
async function fsOpsTarget(ctx: Ctx, session: Session, rel: string): Promise<{ abs: string } | { err: string }> {
  const fs = ctx.get('fs')
  if (!fs) return { err: '缺少 fs' }
  try {
    const target = await resolveTarget(ctx, session, rel)
    const rootTarget = await fs.resolve(policyOf(ctx, session)?.workspaceRoot ?? '.', {})
    if (!fs.contains(rootTarget, target)) return { err: '拒绝操作：目标不在会话工作区内' }
    return { abs: fs.processPath(target) }
  } catch (error) {
    return { err: '路径解析失败：' + String(error) }
  }
}

/**
 * 取异常的系统错误码（EEXIST/EXDEV 等分支判定用）。
 * @author ddj 2026年09月22号
 * @param error 捕获到的异常
 * @returns 错误码；取不到返回空串
 */
function fsErrCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : ''
}

/**
 * 复制/移动共用核心（edrv.fsCopy / edrv.fsMove）：目标目录存在 + 同名拒绝覆盖 +
 * 「不能以自身或其子目录为目标」护栏；move 跨设备（EXDEV）回退「递归复制 + 删除源」。
 * @author ddj 2026年09月22号
 * @param ctx DSH 上下文
 * @param sc requireSession 成功结果（session + cwd）
 * @param args 请求载荷（from / toDir 均为工作区相对路径）
 * @param mode copy = 复制；move = 移动
 * @returns 成功返回 from/to 相对路径；失败返回错误文案
 */
async function fsTransfer(
  ctx: Ctx,
  sc: { session: Session; cwd: string },
  args: { from: string; toDir: string },
  mode: 'copy' | 'move',
): Promise<{ from: string; to: string } | { err: string }> {
  const fromRel = normalizeRel(args.from)
  const toDirRel = normalizeRel(args.toDir)
  if (fromRel === null || fromRel === '' || toDirRel === null) return { err: '路径不合法' }
  if (isSubPath(fromRel, toDirRel)) return { err: '不能以自身或其子目录为目标' }
  const src = await fsOpsTarget(ctx, sc.session, fromRel)
  if ('err' in src) return src
  const dir = await fsOpsTarget(ctx, sc.session, toDirRel)
  if ('err' in dir) return dir
  const dirInfo = await stat(dir.abs).catch(() => null)
  if (!dirInfo || !dirInfo.isDirectory()) return { err: '目标目录不存在' }
  const toRel = joinRelPath(toDirRel, baseNameOf(fromRel))
  const dst = await fsOpsTarget(ctx, sc.session, toRel)
  if ('err' in dst) return dst
  const srcInfo = await stat(src.abs).catch(() => null)
  if (!srcInfo) return { err: '源不存在' }
  if (await stat(dst.abs).catch(() => null)) return { err: '目标目录已存在同名文件或目录' }
  try {
    await transferEntry(src.abs, dst.abs, mode)
  } catch (error) {
    return { err: (mode === 'copy' ? '复制失败：' : '移动失败：') + String(error) }
  }
  invalidateIndex(ctx, sc.cwd, fromRel)
  invalidateIndex(ctx, sc.cwd, toRel)
  return { from: fromRel, to: toRel }
}

/**
 * 单条目复制/移动落盘（文件/目录通用；move 跨设备回退复制+删除源）。
 * @author ddj 2026年09月22号
 * @param absFrom 源绝对路径
 * @param absTo 目标绝对路径
 * @param mode copy = 复制；move = 移动
 */
async function transferEntry(absFrom: string, absTo: string, mode: 'copy' | 'move'): Promise<void> {
  if (mode === 'copy') {
    await cp(absFrom, absTo, { recursive: true, force: false, errorOnExist: true })
    return
  }
  try {
    await rename(absFrom, absTo)
  } catch (error) {
    if (fsErrCode(error) !== 'EXDEV') throw error
    await cp(absFrom, absTo, { recursive: true, force: false, errorOnExist: true })
    await rm(absFrom, { recursive: true })
  }
}

// --endregion

/** 各方法 handler 表（类型由 shared/rpc 的 RpcHandlerMap 约束）。 */
export function buildHandlers(
  ctx: Ctx,
  registry: Registry,
  searcher = newSearcher(ctx),
  contentSearcher = newContentSearcher(ctx),
  lspHandlers?: Partial<RpcHandlerMap>,
  aiHandlers?: Partial<RpcHandlerMap>,
  fileVersions?: FileVersions,
  svnHandlers?: Partial<RpcHandlerMap>,
  dapHandlers?: Partial<RpcHandlerMap>,
  settings?: OpenSettingsHandle,
): RpcHandlerMap {
  return {
    // edrv.lsp.* 由 createLspRpc 一次性提供（tracker 跨请求保留），这里并入。
    ...((lspHandlers ?? {}) as RpcHandlerMap),
    // edrv.ai.* 由 createAiRpc 提供（AI 内联补全/模型目录/配置读写），这里并入。
    ...((aiHandlers ?? {}) as RpcHandlerMap),
    // svn.* 由 createSvnRpc 提供（SVN 检测/更新/Tortoise 发射），这里并入。
    ...((svnHandlers ?? {}) as RpcHandlerMap),
    // edrv.dap.* 由 createDapRpc 提供（调试会话单例），这里并入。
    ...((dapHandlers ?? {}) as RpcHandlerMap),
    ...(reviewHandlers(ctx, registry) as RpcHandlerMap),
    ...(pendingHandlers(ctx, registry) as RpcHandlerMap),
    ...(univerHandlers(ctx) as RpcHandlerMap),
    // edrv.testCheck.* 由 checkHandlers 提供（验收单视图/上报/导出），这里并入。
    ...(checkHandlers(ctx) as RpcHandlerMap),
    'edrv.list': async (args) => {
      // #region debug log
      const start = performance.now()
      let staleMs = 0
      let staleChecked = false
      // #endregion
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const bucket = await bucketOf(registry, ctx, sc.cwd)
      // #region debug log
      const loadMs = performance.now() - start
      // #endregion
      const want = Array.isArray(args.callIds) ? new Set(args.callIds) : null
      // 全量轮询时自动清理 stale 幽灵差异（批量决策后的即时刷新可 skipStale 跳过）；
      // 三个组件各自 5s 全量 list，stale 检查节流到 STALE_CHECK_MIN_MS 一次，
      // 避免每轮都对全部记录读文件 + 算指纹（keepall 期间多组件同时刷新的主要 host 开销）。
      // 跨实例冷读没有 live 会话：stale 清理要写侧车与归档，一律跳过（只读语义）。
      if (sc.session && !want && args.skipStale !== true) {
        const now = Date.now()
        if (now - (staleCheckedAt.get(sc.cwd) ?? 0) > STALE_CHECK_MIN_MS) {
          staleCheckedAt.set(sc.cwd, now)
          // #region debug log
          staleChecked = true
          const staleStart = performance.now()
          // #endregion
          await autoArchiveStale(ctx, sc.session, sc.cwd, bucket)
          await archiveCanceled(ctx, sc.session, sc.cwd, bucket)
          // 已被待审累计基线接管的路径：旧记录直接结案归档，旧通道的 Keep/Undo 随之从界面消失
          await retireCovered(ctx, sc.session, sc.cwd, bucket)
          // 待审 v7 迁移可能刚清空库内旧记录：同一个请求里的内存桶也要同步清掉
          reclaimActive(sc.cwd, bucket)
          // #region debug log
          staleMs = performance.now() - staleStart
          // #endregion
        }
      }
      const out: RecordView[] = []
      const ws = findRemoteWs(sc.cwd)
      for (const rec of bucket.values()) {
        // 面板全量查询过滤已归档；聊天条按 callId 查询保留（状态徽章仍需正确显示）
        if (!want && rec.archived) continue
        if (want && !want.has(rec.callId)) continue
        out.push(recView(rec, ws))
      }
      out.sort((a, b) => (a.at < b.at ? -1 : 1))
      // #region debug log
      try {
        const totalMs = performance.now() - start
        const trace = diffTraceUntil.get(sc.cwd)
        if (trace && trace.until > Date.now() && (totalMs >= 20 || staleMs >= 10)) debugRecord(ctx, sc.cwd, `[DEBUG diffListHost] trace=${trace.id} count=${out.length} bucket=${bucket.size} checked=${staleChecked} loadMs=${loadMs.toFixed(1)} staleMs=${staleMs.toFixed(1)} totalMs=${totalMs.toFixed(1)}`)
      } catch { /* 诊断不可影响列表 */ }
      // #endregion
      return { ok: true, records: out }
    },
    /**
     * 界面状态镜像读取：回填换 origin（Web GUI 重启换端口）后丢失的 localStorage 界面状态。
     * 文件缺失/损坏 → 空表（客户端自然不动作）。
     * @author ddj 2026年09月28号
     */
    'edrv.uiState.get': async (args) => {
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const keys = await readUiState(uiStateFile(sc.cwd))
      const globals = await readUiState(uiGlobalsFile())
      return { ok: true, keys, globals }
    },
    /**
     * 界面状态镜像写入：把客户端改动过的 `edrv.*` 键增量同步到 host 文件（空补丁不落盘）。
     * 失败时写一条诊断日志（默认静默的客户端 dbg 之外的可查证据），并如实回错误由客户端逐键回退。
     * @author ddj 2026年09月28号 / 2026年09月29号
     */
    'edrv.uiState.set': async (args) => {
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const tasks: Array<Promise<{ ok: true } | { ok: false; error: string }>> = []
      if (args.keys && Object.keys(args.keys).length) tasks.push(writeUiState(uiStateFile(sc.cwd), args.keys))
      if (args.globals && Object.keys(args.globals).length) tasks.push(writeUiState(uiGlobalsFile(), args.globals))
      const results = await Promise.all(tasks)
      const failed = results.find((item) => !item.ok)
      if (failed && !failed.ok) {
        const keyCount = Object.keys(args.keys ?? {}).length
        const globalCount = Object.keys(args.globals ?? {}).length
        debugRecord(ctx, sc.cwd, '界面状态镜像写入失败: ' + failed.error
          + '（keys=' + keyCount + ' 键, globals=' + globalCount + ' 键）', 'warn')
        return { ok: false, error: failed.error }
      }
      return { ok: true }
    },
    /**
     * HTML 计划模式兜底页：把提交给 exit_html_plan_mode 的计划正文渲染成独立 HTML。
     * 引用块按会话工作区读取原文；失败返回可读错误，客户端回落 Markdown。
     * @author ddj 2026年11月25号
     * @author ddj 2026年12月16号（传入会话工作区，填充 ref 引用块）
     */
    'edrv.planPage.render': async (args) => {
      try {
        const assets = await planRuntimeAssets()
        const scoped = args.sessionId ? await resolveScope(ctx, args.sessionId) : null
        const context = scoped && 'cwd' in scoped ? { cwd: scoped.cwd } : undefined
        return { ok: true, html: renderAutoPlanPage(String(args.markdown ?? ''), assets, context) }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
    /**
     * HTML 计划模式作者页打包：只允许会话工作区内的 .html/.htm，结果进内存、不落工作区。
     * 打包完成后把页面外壳换成标准外壳（保留作者页的头部与正文），与自动页同版式。
     * @author ddj 2026年11月25号
     * @author ddj 2026年11月27号（作者页统一套壳）
     */
    'edrv.planPage.pack': async (args) => {
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      try {
        const packed = await packPlanPage(sc.cwd, String(args.path ?? ''))
        const assets = await planRuntimeAssets()
        return { ok: true, html: wrapAuthoredHtml(packed, assets.shell, assets) }
      } catch (error) {
        const repairable = repairableOf(error)
        const canRepair = repairable && settings?.planRepair?.() === true
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
          ...(repairable ? { repairable: true, pagePath: String(args.path ?? ''), ...(canRepair ? { canRepair: true } : {}) } : {}),
        }
      }
    },
    'edrv.accept': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const bucket = await bucketOf(registry, ctx, sc.cwd)
      const blocked = legacyBlocked(sc, bucket.get(args.callId)?.path)
      if (blocked) return { ok: false, error: blocked }
      const results = await applyDecisions(ctx, sc.session, sc.cwd, bucket, [{ callId: args.callId, scope: args.scope, hunkIndex: args.hunkIndex, decision: 'accepted' }])
      const item = results[0]
      if (!item?.ok) return { ok: false, error: item?.error ?? '操作失败' }
      return { ok: true, record: item.record! }
    },
    'edrv.reject': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const bucket = await bucketOf(registry, ctx, sc.cwd)
      const blocked = legacyBlocked(sc, bucket.get(args.callId)?.path)
      if (blocked) return { ok: false, error: blocked }
      const results = await applyDecisions(ctx, sc.session, sc.cwd, bucket, [{ callId: args.callId, scope: args.scope, hunkIndex: args.hunkIndex, decision: 'rejected' }])
      const item = results[0]
      if (!item?.ok) return { ok: false, error: item?.error ?? '操作失败' }
      return { ok: true, record: item.record! }
    },
    'edrv.missingReview': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const blocked = legacyBlocked(sc, args.path)
      if (blocked) return { ok: false, error: blocked }
      try {
        const bucket = await bucketOf(registry, ctx, sc.cwd)
        if (!await fileAbsent(ctx, sc.cwd, args.path)) return { ok: true, review: null }
        return { ok: true, review: await missingReview(ctx, sc.session, sc.cwd, bucket, args.path) }
      } catch (error) {
        // 可预期的拒绝带稳定错误码：客户端据此显示「已删除」终态，而不是把错误原文当加载失败重试
        const code = refusalCodeOf(error)
        return { ok: false, error: String(error), ...(code ? { code } : {}) }
      }
    },
    'edrv.missingDecide': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const blocked = legacyBlocked(sc, missingPath(args.token))
      if (blocked) return { ok: false, error: blocked }
      try {
        const bucket = await bucketOf(registry, ctx, sc.cwd)
        return { ok: true, callIds: await missingDecide(ctx, sc.session, sc.cwd, bucket, args.token, args.operationId, args.undo === true) }
      } catch (error) { return { ok: false, error: String(error) } }
    },
    'edrv.decideBatch': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const bucket = await bucketOf(registry, ctx, sc.cwd)
      const items = Array.isArray(args.items) ? args.items : []
      const blocked = items.map((item) => legacyBlocked(sc, bucket.get(item.callId)?.path)).find((reason) => reason !== null)
      if (blocked) return { ok: false, error: blocked }
      const results = await applyDecisions(ctx, sc.session, sc.cwd, bucket, items)
      return { ok: true, results }
    },
    /** @author ddj 2026年10月22号 @param args Read-only request. @returns Bounded official range read, or unsupported on older providers; never bypasses Host IO. */
    'edrv.textPage': async (args) => {
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err, reason: 'read-failed' }
      try {
        const target = await resolveTargetIn(ctx, sc.cwd, args.path)
        const fs = ctx.get('fs')
        if (typeof fs?.readByteRange !== 'function' || typeof fs.stat !== 'function') return readTextPage(undefined, args)
        // Keys are opaque identities, never decoded into physical paths. Both legacy string and official FsTarget are supported.
        const targetKey = typeof target === 'string' ? target : (target as { targetKey?: unknown }).targetKey
        if (typeof targetKey !== 'string') return readTextPage(undefined, args)
        /** @author ddj 2026年10月22号 @returns Provider metadata used for before/after freshness checks. */
        function statPage() { return fs.stat(target) }
        /** @author ddj 2026年10月22号 @param offset Verified cursor position. @param length Bounded byte count. @returns Bytes through the official provider only. */
        function readRange(offset: number, length: number) { return fs.readByteRange(target, { offset, length }) }
        return readTextPage({ identity: JSON.stringify([sc.cwd, targetKey]), stat: statPage, readRange }, args)
      } catch (error) { return { ok: false, error: '读取失败：' + String(error), reason: 'read-failed' } }
    },
    /**
     * 非 UTF-8 文本的探测、只读预览、按推荐方式修复与撤销。
     * probe/preview 只读；repair 先落同级备份再经版本守卫写入；mixed 一律拒绝写盘。
     * @author ddj 2026年11月21号
     * @param args 会话、目标路径、模式与撤销版本
     * @returns 判定、预览文本、新版本与备份路径；失败给稳定 code
     */
    'edrv.textCompat': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const prep = await readTargetOf(ctx, sc, args.path)
      if ('err' in prep) return targetErrOf(prep)

      try {
        const size = prep.info.size ?? 0
        if (size > READ_CAP) return { ok: false, error: '文件过大（>8MB），不支持编码探测', code: 'file-too-large' as const }
        if (args.mode === 'undo') return await undoCompat(ctx, sc, args.path, prep, args.rev)

        const bytes = new Uint8Array(await prep.fs.readBytes(prep.target, undefined, READ_CAP))
        const verdict = classifyEncoding(bytes)
        const version = String(prep.info.version ?? '')
        if (args.mode === 'probe') return { ok: true, mode: 'probe' as const, verdict, version, size }

        if (args.mode === 'preview') {
          const preview = decodePreview(bytes, verdict)
          return { ok: true, mode: 'preview' as const, verdict, version, size, text: preview.text, truncated: preview.truncated }
        }
        if (args.mode === 'commit') return await commitCompat(ctx, sc, args.path, prep, bytes, String(args.text ?? ''))
        return await applyCompat(ctx, sc, args.path, prep, bytes, verdict)
      } catch (error) {
        return { ok: false, error: '编码探测失败：' + String(error) }
      }
    },
    'edrv.read': async (args) => {
      const settingsTarget = settingsTargetOf(ctx, args.path)
      if (settingsTarget && args.encoding !== 'base64') {
        try {
          const info = await stat(settingsTarget)
          if (!info.isFile()) return { ok: false, error: '设置配置文件不存在' }
          if (info.size > READ_CAP) return { ok: false, error: '设置配置文件过大（>8MB）' }
          const content = await readFile(settingsTarget, 'utf8')
          return { ok: true, content, size: content.length, version: fileVersionOf(info) }
        } catch (error) {
          return { ok: false, error: '读取设置配置文件失败：' + String(error), resolvedPath: settingsTarget }
        }
      }
      // 全局片段文件（~/.dsh/snippets/*.code-snippets）在工作区之外：直读，不走会话 cwd 解析
      const snippetTarget = snippetTargetOf(args.path)
      if (snippetTarget && args.encoding !== 'base64') {
        try {
          const content = await readFile(snippetTarget, 'utf8')
          // 版本令牌随读带回：客户端据此判断「读后是否被外部改过」（片段文件同理）
          const info = await stat(snippetTarget).catch(() => null)
          return { ok: true, content, size: content.length, version: fileVersionOf(info) }
        } catch (error) {
          return { ok: false, error: '读取片段文件失败：' + String(error), resolvedPath: snippetTarget }
        }
      }
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const prep = await readTargetOf(ctx, sc, args.path)
      if ('err' in prep) return targetErrOf(prep)
      try {
        if (args.encoding === 'base64') {
          // 图片/PDF/3D 模型预览：readBytes 无解码、无二进制拒绝；超上限已由 readTargetOf 拦截
          const bytes = await prep.fs.readBytes(prep.target, undefined, binaryCapOf(args.path))
          const content = Buffer.from(bytes).toString('base64')
          return { ok: true, content, size: bytes.byteLength, encoding: 'base64', mime: binaryMimeOf(args.path), version: String(prep.info.version ?? '') }
        }
        if ((prep.info.size ?? 0) > READ_CAP) return { ok: false, error: '文件过大（>8MB），不支持整文件预览', code: 'file-too-large' }
        const content = await prep.fs.readText(prep.target)
        return { ok: true, content, size: content.length, version: String(prep.info.version ?? '') }
      } catch (error) {
        // 编码失败给稳定 code：客户端据此进入兼容面板，而不是当成普通读取失败
        const encoding = isEncodingError(String(error)) ? ('invalid-utf8' as const) : undefined
        return { ok: false, error: '读取失败：' + String(error), ...(encoding ? { code: encoding } : {}) }
      }
    },
    'edrv.readBinary': async (args) => {
      // 二进制直读通道（图片/PDF 预览）：与 edrv.read base64 分支共用 readTargetOf 前置，
      // 返回 Uint8Array 信封；routes 接线后以 octet-stream + x-edrv-* 头直出，
      // 未接线时信封被 JSON 化，由 client 探测到后自动回退 base64 路径（见 shared/rpc readBinaryPreview）。
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const prep = await readTargetOf(ctx, sc, args.path)
      if ('err' in prep) return targetErrOf(prep)
      try {
        const bytes = await prep.fs.readBytes(prep.target, undefined, binaryCapOf(args.path))
        return {
          ok: true,
          binary: { bytes, mime: binaryMimeOf(args.path), size: bytes.byteLength, version: String(prep.info.version ?? '') },
        }
      } catch (error) {
        return { ok: false, error: '读取失败：' + String(error) }
      }
    },
    'edrv.versions': async (args) => {
      // 工作区外的 settings 文档按同一精确授权路径直接观察，其余路径保持工作区版本服务策略。
      const items = []
      const regularPaths: string[] = []
      for (const path of args.paths) {
        const target = settingsTargetOf(ctx, path)
        if (!target) {
          regularPaths.push(path)
          continue
        }
        try {
          const info = await stat(target)
          items.push({ path, version: fileVersionOf(info), size: info.size, type: 'file' as const })
        } catch (error) {
          items.push({ path, version: '', type: 'missing' as const, error: String(error) })
        }
      }
      if (regularPaths.length === 0) return { ok: true, items }
      if (!fileVersions) return { ok: false, error: '文件版本观察器未装配' }
      const regular = await fileVersions.versions({ ...args, paths: regularPaths })
      return { ...regular, items: [...items, ...regular.items] }
    },
    'edrv.original': async (args) => {
      // 重建"本批次修改前"内容：DiffEditor 原始侧。仅反解 pending 块；
      // 全部反解失败时回退到最早记录的整体 before（若存在）。
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const fs = ctx.get('fs')
      if (!fs) return { ok: false, error: '缺少 fs' }
      try {
        const target = await resolveTargetIn(ctx, sc.cwd, args.path)
         debugRecord(ctx, sc.cwd, '[DEBUG path.resolve] input=' + String(args.path ?? '') + ' resolved=' + fs.processPath(target), 'debug')
        const info = await fs.stat(target)
        if (!info || info.type !== 'file') return { ok: false, error: '文件不存在' }
        if ((info.size ?? 0) > READ_CAP) return { ok: false, error: '文件过大（>8MB），不支持差异重建' }
        const content = await fs.readText(target)
        const bucket = await bucketOf(registry, ctx, sc.cwd)
        const records = [...bucket.values()].filter((r) => r.path === args.path && !r.archived).sort((a, b) => (a.at < b.at ? -1 : 1))
        if (!records.length) return { ok: true, content, size: content.length, stale: [], fallback: false }
        const rebuilt = reconstructOriginal(records, content)
        if (rebuilt.stale.length && records[0].before !== null) {
          return { ok: true, content: records[0].before, size: records[0].before.length, stale: rebuilt.stale, fallback: true }
        }
        return { ok: true, content: rebuilt.content, size: rebuilt.content.length, stale: rebuilt.stale, fallback: false }
      } catch (error) {
        return { ok: false, error: '重建失败：' + String(error) }
      }
    },
    'edrv.save': async (args) => {
      const settingsTarget = settingsTargetOf(ctx, args.path)
      if (settingsTarget) {
        try {
          const info = await stat(settingsTarget)
          const currentRev = fileVersionOf(info)
          if (args.rev && args.rev !== currentRev) return { ok: false, conflict: true, error: '设置配置文件已被外部修改，请先重新加载' }
          if (settingsTargetOf(ctx, args.path) !== settingsTarget) return { ok: false, error: '设置配置文件路径已变化，拒绝保存' }
          await writeFile(settingsTarget, args.content, 'utf8')
          const saved = await stat(settingsTarget).catch(() => null)
          return { ok: true, rev: fileVersionOf(saved) || currentRev }
        } catch (error) {
          return { ok: false, error: '保存设置配置文件失败：' + String(error) }
        }
      }
      // 全局片段文件：直写（工作区外），且不进差异审查（片段变更不是 agent 编辑产物）
      const snippetTarget = snippetTargetOf(args.path)
      if (snippetTarget) {
        try {
          await writeFile(snippetTarget, args.content, 'utf8')
          return { ok: true }
        } catch (error) {
          return { ok: false, error: '保存片段文件失败：' + String(error) }
        }
      }
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const fs = ctx.get('fs')
      if (!fs) return { ok: false, error: '缺少 fs' }
      try {
        const target = await resolveTarget(ctx, sc.session, args.path)
         debugRecord(ctx, sc.cwd, '[DEBUG path.resolve] input=' + String(args.path ?? '') + ' resolved=' + fs.processPath(target), 'debug')
        // 版本守卫（客户端带回上次读取的版本）：文件在读取后被外部改过则拒绝写入，
        // 避免用陈旧缓冲静默覆盖外部改动；客户端未带 rev（旧版/无版本后端）时行为不变。
        const rev = typeof args.rev === 'string' && args.rev ? args.rev : null
        const intent = rev ? { kind: 'replaceIfVersion', version: rev } : undefined
        const outcome = await fs.writeText(target, args.content, intent, void 0, policyOf(ctx, sc.session))
        await afterManualSave(ctx, registry, sc, args.path, fs.processPath(target))
        return { ok: true, rev: outcome?.version ? String(outcome.version) : rev ?? undefined }
      } catch (error) {
        if (isStaleVersion(error)) {
          return { ok: false, conflict: true, error: '文件已被外部修改，请先重新加载（或用编辑器内容覆盖）' }
        }
        return { ok: false, error: '保存失败：' + String(error) }
      }
    },
    'edrv.saveBinary': async (args) => {
      if (args.encoding !== 'base64') return { ok: false, error: '仅支持 base64 编码' }
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const fs = ctx.get('fs')
      if (!fs) return { ok: false, error: '缺少 fs' }
      try {
        const target = await resolveTarget(ctx, sc.session, args.path)
         debugRecord(ctx, sc.cwd, '[DEBUG path.resolve] input=' + String(args.path ?? '') + ' resolved=' + fs.processPath(target), 'debug')
        const info = await fs.stat(target)
        if (!info || info.type !== 'file') return { ok: false, error: '文件不存在' }
        // fs 服务仅提供文本写（writeText/editText），二进制回写经 node:fs 直写解析后的
        // 真实路径；以工作区边界 + 大小上限 + 用户显式保存动作三重约束兜底（对齐
        // revert.ts deleteCreated 的 contains 用法）。
        const rootTarget = await fs.resolve(policyOf(ctx, sc.session)?.workspaceRoot ?? '.', {})
        if (!fs.contains(rootTarget, target)) return { ok: false, error: '拒绝保存：目标不在会话工作区内' }
        const bytes = Buffer.from(args.content, 'base64')
        if (bytes.byteLength === 0) return { ok: false, error: '内容为空，拒绝写回' }
        if (bytes.byteLength > BINARY_READ_CAP) return { ok: false, error: '内容过大（>32MB），拒绝写回' }
        await writeFile(fs.processPath(target), bytes)
        await afterManualSave(ctx, registry, sc, args.path, fs.processPath(target))
        return { ok: true }
      } catch (error) {
        return { ok: false, error: '二进制保存失败：' + String(error) }
      }
    },
    'edrv.archiveList': async (args) => {
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      try {
        const ws = findRemoteWs(sc.cwd)
        const entries = listArchives(sc.cwd).map((item) => ({
          ...item, ...(ws ? { displayPath: remoteDisplayOf(item.path, ws) ?? undefined } : {}),
        }))
        return { ok: true, entries }
      } catch (error) {
        return { ok: false, error: '归档列表读取失败：' + String(error) }
      }
    },
    /**
     * @author ddj 2026-11-24
     * @description: 归档库清理：保留期 + 每文件上限 + 撤销栈截断。缺省 dryRun，显式传 false 才删。
     * @param args 清理参数
     * @returns 三个统计口径与删除行数
     */
    'edrv.archive.purge': async (args) => {
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      try {
        // 删行在进程内做（快）；备份与 VACUUM 是整库 IO，交给子进程，避免堵住事件循环
        const outcome = purgeArchiveDb(sc.cwd, {
          dryRun: args.dryRun !== false,
          retentionDays: args.retentionDays,
          keepBatches: args.keepBatches,
          keepOps: args.keepOps,
          vacuum: false,
        })
        const changed = outcome.removed.batches + outcome.removed.history
        if (args.dryRun === false && changed && args.vacuum !== false) scheduleArchiveRewrite(sc.cwd)
        return { ok: true, ...outcome }
      } catch (error) {
        return { ok: false, error: '归档清理失败：' + String(error) }
      }
    },
    'edrv.archivePage': async (args) => {
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      try {
        const ws = findRemoteWs(sc.cwd)
        const page = pageArchives(sc.cwd, args.cursor, args.limit)
        return { ok: true, entries: page.entries.map((item) => ({
          ...item, ...(ws ? { displayPath: remoteDisplayOf(item.path, ws) ?? undefined } : {}),
        })), nextCursor: page.nextCursor }
      } catch (error) {
        return { ok: false, error: '归档分页读取失败：' + String(error) }
      }
    },
    'edrv.archiveRead': async (args) => {
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      try {
        if (args.batch !== undefined && (!args.path || (args.batch !== null && !Number.isInteger(args.batch)))) return { ok: false, error: '归档批次参数无效' }
        return { ok: true, batches: readArchives(sc.cwd, args.path, args.batch) }
      } catch (error) {
        return { ok: false, error: '归档详情读取失败：' + String(error) }
      }
    },
    'edrv.rollback': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const fs = ctx.get('fs')
      if (!fs) return { ok: false, error: '缺少 fs' }
      const batch = args.batch
      const bucket = await bucketOf(registry, ctx, sc.cwd)
      if (hasOfficial(sc.cwd, args.path)) return { ok: false, error: '该文件已有官方审查记录，禁止使用旧版批次回滚覆盖当前文件' }
      try {
        let affected: DiffRecord[] = []
        let beforeRec: DiffRecord | null = null
        if (batch !== undefined) {
          const all = readArchives(sc.cwd, args.path, batch)
          const recs: DiffRecord[] = []
          for (const b of all) if (b.batch === batch) for (const r of (b.records || [])) recs.push(r as unknown as DiffRecord)
          if (!recs.length) return { ok: false, error: '归档中找不到该批次' }
          recs.sort((a, b2) => (a.at < b2.at ? -1 : 1))
          beforeRec = recs[0]
          affected = recs
        } else {
          for (const r of bucket.values()) if (r.path === args.path && !r.archived) affected.push(r)
          if (!affected.length) return { ok: false, error: '该文件没有可回滚的差异' }
          affected.sort((a, b2) => (a.at < b2.at ? -1 : 1))
          beforeRec = affected[0]
        }
        const rerr = await restoreFile(ctx, sc.session, beforeRec)
        if (rerr) return { ok: false, error: rerr }
        if (batch === undefined) {
          await archiveRecords(ctx, sc.session, sc.cwd, bucket, affected, '已回滚')
        } else {
          const all = readArchives(sc.cwd, args.path, batch)
          const sumRecs = all.reduce((s, b) => s + ((b.records || []).length), 0)
          const logRec = Object.assign({}, affected[0], { note: (affected[0].note ? affected[0].note + '；' : '') + '回滚至本批次前（批次 ' + batch + '）' })
          await appendArchiveEntries(ctx, sc.cwd, [archiveEntryFor([logRec], sc.cwd, '已回滚（批次 ' + batch + '，' + sumRecs + ' 条）')], sc.session)
          // 批次回滚恢复的是旧内容，文件当前活跃差异已失效，一并归档
          const activeRecs: DiffRecord[] = []
          for (const r of bucket.values()) if (r.path === args.path && !r.archived) activeRecs.push(r)
          if (activeRecs.length) await archiveRecords(ctx, sc.session, sc.cwd, bucket, activeRecs, '已回滚（批次回滚覆盖）')
        }
        return { ok: true, path: args.path, batch: batch ?? null }
      } catch (error) {
        return { ok: false, error: '回滚/归档失败：' + String(error) }
      }
    },
    'edrv.debug': async (args) => {
      // 诊断日志：client 上报 → debugLog 模块缓冲批量落盘 ~/.dsh/dsh-vscode-mode/logs/
      // （console 不一定落盘，文件可靠）。只出现在调试开关开启时（client dbg 默认关）。
      const text = String(args.text ?? '')
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) {
        // 会话未就绪（冷启动早期、界面状态镜像水合期）也必须能落盘：否则换 origin 后的
        // 「水合失败/放弃」诊断全部丢失，只剩「界面没恢复」这个不可观测的现象。
        debugRecord(ctx, UI_AUDIT_CWD, text, args.level)
        return { ok: true }
      }
      // #region debug log
      try {
        const match = /^\[DEBUG diffAction\] stage=start trace=(\d+-\d+) /.exec(text)
        if (match) diffTraceUntil.set(sc.cwd, { until: Date.now() + 15_000, id: match[1] })
      } catch { /* 诊断不可影响日志路由 */ }
      // #endregion
      debugRecord(ctx, sc.cwd, text, args.level)
      return { ok: true }
    },
    'edrv.dlog.list': async (args) => {
      // 诊断日志清单：日志根下全部 debug.*.log + 当前会话对应文件名（可能尚不存在）
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const files = await listDebugLogs()
      const current = basename(debugLogFile(sc.cwd))
      return { ok: true, root: pluginLogRoot(), files, current }
    },
    'edrv.dlog.read': async (args) => {
      // 尾部读取：file 缺省读当前会话那份；maxBytes 夹取 [1KB, 512KB]
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const name = isDebugLogName(args.file) ? args.file : basename(debugLogFile(sc.cwd))
      const maxBytes = Math.min(Math.max(args.maxBytes ?? 256 * 1024, 1024), 512 * 1024)
      const read = await readDebugLog(name, maxBytes)
      if (!read) return { ok: false, error: '日志不存在：' + name + '（开启诊断日志并触发一次操作后生成）' }
      return { ok: true, ...read }
    },
    'edrv.dlog.clear': async (args) => {
      // 清空：file 缺省清当前会话那份；白名单外直接拒绝
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const name = isDebugLogName(args.file) ? args.file : basename(debugLogFile(sc.cwd))
      const cleared = await clearDebugLog(name)
      if (!cleared) return { ok: false, error: '清空失败：日志不存在或名字非法' }
      return { ok: true, name }
    },
    'edrv.dlog.reveal': async () => {
      // 打开日志根目录（OS 文件管理器；目录形态 → 直接打开）
      const revealed = await revealInExplorer(pluginLogRoot(), true)
      if (!revealed.ok) return { ok: false, error: revealed.error }
      return { ok: true, opened: true }
    },
    'edrv.searchFiles': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const bucket = await bucketOf(registry, ctx, sc.cwd)
      const activePaths: string[] = []
      for (const record of bucket.values()) if (record.path) activePaths.push(record.path)
      const result = await searcher.search({ session: sc.session, cwd: sc.cwd, query: args.query, activePaths })
      return { ok: true, ...result }
    },
    'edrv.searchContent': async (args) => {
      // 工作区内容搜索：rg --json 主路径；provider 失败转错误响应（无 fallback）。
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      try {
        const result = await contentSearcher.search({
          session: sc.session,
          cwd: sc.cwd,
          query: args.query,
          matchCase: args.matchCase,
          wholeWord: args.wholeWord,
          regex: args.regex,
          maxResults: args.maxResults,
          include: args.include,
          exclude: args.exclude,
          force: args.force,
        })
        return { ok: true, ...result }
      } catch (error) {
        return { ok: false, error: '搜索失败：' + String(error) }
      }
    },
    'edrv.replaceContent': async (args) => {
      // 工作区替换：rg 枚举候选 → 逐文件版本守卫写入（dryRun 只统计）。见 search/replaceRun.ts。
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      try {
        const outcome = await runReplace({
          ctx,
          session: sc.session,
          cwd: sc.cwd,
          request: {
            query: args.query,
            replacement: args.replacement,
            matchCase: args.matchCase,
            wholeWord: args.wholeWord,
            regex: args.regex,
            include: args.include,
            exclude: args.exclude,
            paths: args.paths,
            dryRun: args.dryRun,
          },
        })
        // 真实写盘后必须让内容搜索缓存失效：旧缓存会让面板继续显示已不存在的命中。
        if (args.dryRun !== true && outcome.totalReplaced > 0) contentSearcher.dispose(sc.cwd)
        return { ok: true, ...outcome }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
    'edrv.resolveRef': async (args) => {
      // 文件名/路径片段 → 工作区相对路径（拖拽、粘贴文件、粘贴 @路径 文本共用）。
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      try {
        const result = await resolveRefPath({
          ctx,
          session: sc.session,
          cwd: sc.cwd,
          ref: args.ref,
          activePath: args.activePath,
          search: (query: string) => searcher.search({ session: sc.session, cwd: sc.cwd, query, activePaths: [] }),
        })
        if (result === null) return { ok: false, error: '未在工作区内找到该文件：' + String(args.ref ?? '') }
        return { ok: true, ...result }
      } catch (error) {
        return { ok: false, error: '解析引用失败：' + String(error) }
      }
    },
    'edrv.listDir': async (args) => {
      // 目录树（侧边栏文件管理用）：树索引命中直出（内存，0 IO）；失效/force 时
      // 走快路径（resolve + listDirCheap + putIndex）；同路径在途请求去重复用。
      const sc = await resolveScope(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const rel = normalizeRel(args.path)
      if (rel === null) return { ok: false, error: '路径不合法' }
      const res = await listDirCached(ctx, sc.cwd, rel, args.force === true)
      if ('error' in res) return { ok: false, error: res.error }
      return { ok: true, root: res.root, path: rel, entries: res.entries }
    },
    'edrv.revealInExplorer': async (args) => {
      // 在 OS 文件浏览器中打开/定位路径（树行/编辑器右键菜单用），相对工作区解析。
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const fs = ctx.get('fs')
      if (!fs) return { ok: false, error: '缺少 fs' }
      try {
        const rel = normalizeRel(args.path)
        if (rel === null) return { ok: false, error: '路径不合法' }
        const target = await fs.resolve(rel || '.', { cwd: sc.cwd })
        const info = await fs.stat(target)
        if (!info) return { ok: false, error: '路径不存在' }
        const abs = fs.processPath(target)
        const outcome = await revealInExplorer(abs, info.type === 'directory')
        if (!outcome.ok) return { ok: false, error: outcome.error }
        return { ok: true, revealed: abs }
      } catch (error) {
        return { ok: false, error: '打开失败：' + String(error) }
      }
    },
    'edrv.fsCreateFile': async (args) => {
      // 新建文件（资源管理器右键「新建文件…」）：空内容独占创建（同名拒绝），
      // 名称可含 a/b.c 嵌套段（父目录按需创建）；名称校验与客户端弹窗共用 shared/fsNames。
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const bad = checkNewName(args.path)
      if (bad) return { ok: false, error: bad }
      const r = await fsOpsTarget(ctx, sc.session, args.path)
      if ('err' in r) return { ok: false, error: r.err }
      try {
        await mkdir(dirname(r.abs), { recursive: true })
        await writeFile(r.abs, '', { flag: 'wx' })
      } catch (error) {
        const code = fsErrCode(error)
        return { ok: false, error: code === 'EEXIST' ? '已存在同名文件或目录' : '新建文件失败：' + String(error) }
      }
      invalidateIndex(ctx, sc.cwd, args.path)
      return { ok: true, path: args.path }
    },
    'edrv.fsCreateDir': async (args) => {
      // 新建文件夹（资源管理器右键「新建文件夹」）：名称可含嵌套段（父目录按需创建），已存在拒绝。
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const bad = checkNewName(args.path)
      if (bad) return { ok: false, error: bad }
      const r = await fsOpsTarget(ctx, sc.session, args.path)
      if ('err' in r) return { ok: false, error: r.err }
      try {
        await mkdir(dirname(r.abs), { recursive: true })
        await mkdir(r.abs)
      } catch (error) {
        const code = fsErrCode(error)
        return { ok: false, error: code === 'EEXIST' ? '已存在同名文件或目录' : '新建文件夹失败：' + String(error) }
      }
      invalidateIndex(ctx, sc.cwd, args.path)
      return { ok: true, path: args.path }
    },
    'edrv.fsRename': async (args) => {
      // 重命名（仅名称段、同父目录内）：目标已存在拒绝；名称未变化按幂等成功返回。
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const bad = checkRenameName(args.newName)
      if (bad) return { ok: false, error: bad }
      const fromRel = normalizeRel(args.path)
      if (fromRel === null || fromRel === '') return { ok: false, error: '路径不合法' }
      const toRel = joinRelPath(parentRelOf(fromRel), args.newName)
      if (toRel === fromRel) return { ok: true, from: fromRel, to: fromRel }
      const src = await fsOpsTarget(ctx, sc.session, fromRel)
      if ('err' in src) return { ok: false, error: src.err }
      const dst = await fsOpsTarget(ctx, sc.session, toRel)
      if ('err' in dst) return { ok: false, error: dst.err }
      if (!(await stat(src.abs).catch(() => null))) return { ok: false, error: '源不存在' }
      try {
        await rename(src.abs, dst.abs)
      } catch (error) {
        const code = fsErrCode(error)
        const exists = code === 'EEXIST' || code === 'ENOTEMPTY' || code === 'EPERM'
        return { ok: false, error: exists ? '已存在同名文件或目录' : '重命名失败：' + String(error) }
      }
      invalidateIndex(ctx, sc.cwd, fromRel)
      invalidateIndex(ctx, sc.cwd, toRel)
      return { ok: true, from: fromRel, to: toRel }
    },
    'edrv.fsDelete': async (args) => {
      // 删除（文件/文件夹递归；「删除/永久删除」共用）：根拒绝；破坏性由客户端确认框把关。
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const rel = normalizeRel(args.path)
      if (rel === null || rel === '') return { ok: false, error: '路径不合法' }
      const r = await fsOpsTarget(ctx, sc.session, rel)
      if ('err' in r) return { ok: false, error: r.err }
      try {
        await rm(r.abs, { recursive: true })
      } catch (error) {
        return { ok: false, error: '删除失败：' + String(error) }
      }
      invalidateIndex(ctx, sc.cwd, rel)
      return { ok: true, path: rel }
    },
    'edrv.fsCopy': async (args) => {
      // 复制到目标目录（文件/文件夹递归）：同名拒绝覆盖（细节见 fsTransfer）。
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const r = await fsTransfer(ctx, sc, args, 'copy')
      if ('err' in r) return { ok: false, error: r.err }
      return { ok: true, from: r.from, to: r.to }
    },
    'edrv.fsMove': async (args) => {
      // 移动到目标目录（文件/文件夹）：同名拒绝覆盖（细节见 fsTransfer）。
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const r = await fsTransfer(ctx, sc, args, 'move')
      if ('err' in r) return { ok: false, error: r.err }
      return { ok: true, from: r.from, to: r.to }
    },
    // 官方 mcpManager 控制面（0.2.3+）：只读状态 + 委派授权/重启/探测，凭据不进插件
    'mcp.manager.views': async () => {
      const port = managerPort(ctx as never)
      return port.available() ? { ok: true, available: true, views: port.list() } : { ok: true, available: false, views: [] }
    },
    'mcp.manager.restart': async (args) => {
      try { await managerPort(ctx as never).restart(args.name); return { ok: true } }
      catch (error) { return { ok: false, error: String(error) } }
    },
    'mcp.manager.probe': async (args) => {
      try { return { ok: true, result: await managerPort(ctx as never).probe(args.name) } }
      catch (error) { return { ok: false, error: String(error) } }
    },
    'mcp.manager.authorize': async (args) => {
      try { return { ok: true, attempt: await managerPort(ctx as never).authorize(args.name) } }
      catch (error) { return { ok: false, error: String(error) } }
    },
    'mcp.manager.cancel': async (args) => {
      try { await managerPort(ctx as never).cancelAuthorize(args.name, args.id); return { ok: true } }
      catch (error) { return { ok: false, error: String(error) } }
    },
    'mcp.manager.signout': async (args) => {
      try { await managerPort(ctx as never).signOut(args.name); return { ok: true } }
      catch (error) { return { ok: false, error: String(error) } }
    },
    // 官方 MCP 接管信息：客户端据此显示官方连接器映射（版本仅用于展示）
    'mcp.official': async () => {
      const info = await officialMcpInfo()
      return { ok: true, version: info.version, official: info.official }
    },
    'vscode.fileOpenSettingsGet': async () => {
      const settings = ctx.get('settings')
      const section = sectionOf(settings, FILE_OPEN_SETTINGS_NS)
      const value = section?.value as { fileOpenTool?: unknown } | undefined
      return { ok: true, fileOpenTool: normalizeFileOpenTool(value?.fileOpenTool ?? FILE_OPEN_DEFAULT), integrationBaseUrl: await integrationBaseUrlOf(ctx), revision: section?.revision }
    },
    'vscode.settingsDocumentPath': async () => {
      try {
        const settings = ctx.get('settings') as { prepareDocument?: () => Promise<string> } | undefined
        if (typeof settings?.prepareDocument !== 'function') return { ok: false, error: '设置配置文件不可用' }
        const path = await settings.prepareDocument()
        if (typeof path !== 'string' || !path.trim()) return { ok: false, error: '设置配置文件路径为空' }
        return { ok: true, path }
      } catch (error) {
        return { ok: false, error: '准备设置配置文件失败：' + String(error) }
      }
    },
    'vscode.fileOpenSettingsUpdate': async (args) => {
      const settings = ctx.get('settings')
      const patch: Record<string, unknown> = { fileOpenTool: normalizeFileOpenTool(args.fileOpenTool) }
      if (typeof args.integrationBaseUrl === 'string' && args.integrationBaseUrl.trim()) patch.integrationBaseUrl = args.integrationBaseUrl.trim()
      // 冲突自愈（0.1.7 SettingsConflictError 重读重试一次）与形状校验读取统一走 fileOpenSettings 工具
      const result = await updateSection(settings, FILE_OPEN_SETTINGS_NS, patch, args.expectedRevision)
      if (!result.ok) return { ok: false, error: result.error ?? '设置服务不可用' }
      const section = sectionOf(settings, FILE_OPEN_SETTINGS_NS)
      const value = section?.value as { fileOpenTool?: unknown } | undefined
      return { ok: true, fileOpenTool: normalizeFileOpenTool(value?.fileOpenTool), integrationBaseUrl: await integrationBaseUrlOf(ctx), revision: section?.revision }
    },
    'vscode.devFormGet': async () => ({ ok: true, devForm: readDevForm(ctx) }),
    'vscode.devFormSet': async (args) => {
      try {
        const result = await setDevForm(ctx, args.enabled === true, args.path)
        if (!result.ok) return { ok: false, error: result.error ?? '切换开发形态失败' }
        return { ok: true, devForm: readDevForm(ctx), restart: result.restart }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    'vscode.updateCheck': async () => {
      try { return await checkUpdate(ctx) }
      catch (error) { return { ok: false, error: String(error) } }
    },
    'vscode.updateSelf': async () => {
      try { return await startSelfUpdate(ctx) }
      catch (error) { return { ok: false, error: String(error) } }
    },
    // 新对话默认模式：读写 DSH 官方 agent-preset-registry，与官方「新任务默认值」同源。
    'vscode.presetDefaultGet': async () => {
      try { return await readPresetDefault(ctx) }
      catch (error) { return { ok: false, error: String(error) } }
    },
    'vscode.presetDefaultSet': async (args) => {
      try { return await setPresetDefault(ctx, args.id, args.expectedRevision) }
      catch (error) { return { ok: false, error: String(error) } }
    },
    'edrv.integration.status': async () => {
      try {
        return { ok: true, ...(await shellMenuStatus(ctx, await integrationBaseUrlOf(ctx))) }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    'edrv.integration.register': async () => {
      try {
        return { ok: true, ...(await shellMenuRegister(ctx, await integrationBaseUrlOf(ctx))) }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    'edrv.integration.unregister': async () => {
      try {
        return { ok: true, ...(await shellMenuRemove(ctx, await integrationBaseUrlOf(ctx))) }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    'edrv.unity.list': async () => {
      try {
        return { ok: true, ...(await unityList()) }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    'edrv.unity.add': async (args) => {
      try {
        return { ok: true, project: await unityAdd(args.path) }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    'edrv.unity.remove': async (args) => {
      try {
        await unityRemove(args.path)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    'edrv.unity.install': async (args) => {
      try {
        return { ok: true, project: await unityInstall(args.path, undefined, { ctx, baseUrl: await integrationBaseUrlOf(ctx) }) }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    'edrv.externalStat': async (args) => {
      // 深链判型（无会话依赖）：绝对路径直过 resolve；缺失/其他类型归入 missing
      const fs = ctx.get('fs')
      if (!fs) return { ok: false, error: '缺少 fs' }
      try {
        const target = await fs.resolve(args.path)
        const info = await fs.stat(target)
        if (!info || info.type === 'other') return { ok: true, kind: 'missing' }
        return { ok: true, kind: info.type === 'directory' ? 'directory' : 'file' }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    },
    'edrv.external.handoff': async (args) => ({
      ok: true,
      ...handoffOpen({ paths: args.paths, line: args.line, column: args.column }),
    }),
    'edrv.external.pending': async (args) => ({ ok: true, open: pollPending(args) }),
    'edrv.external.ack': async (args) => ({ ok: true, accepted: ackPending(args) }),
    'edrv.external.pendingState': async (args) => ({
      ok: true,
      ...pendingState(args.token, args.take === true),
    }),
    'edrv.perf.inventory': async () => {
      try {
        const home = dshHome()
        const inventory = await scanSessionInventory(home, sessionsArchiveRoot(home))
        const active = activeSessionIds(ctx)
        markActiveSessions(inventory.sessions, active)
        markOfficialFlags(inventory.sessions, ctx)
        return { ok: true, ...inventory, activeIds: [...active] }
      } catch (error) {
        return { ok: false, error: '盘点失败：' + String(error) }
      }
    },
    'edrv.perf.sessionSize': async (args) => {
      try {
        const size = await sessionSizeOf(dshHome(), args.cwd, args.sessionId ?? '')
        return { ok: true, ...size }
      } catch (error) {
        return { ok: false, error: '读取会话体积失败：' + String(error) }
      }
    },
    'edrv.perf.movePlan': async (args) => {
      try {
        const home = dshHome()
        const inventory = await scanSessionInventory(home, sessionsArchiveRoot(home))
        markActiveSessions(inventory.sessions, activeSessionIds(ctx))
        const plan = planMoveOut(inventory, { workspaceKey: args.workspaceKey, sessionIds: args.sessionIds, minBytes: args.minBytes, olderThanDays: args.olderThanDays })
        return { ok: true, ...plan }
      } catch (error) {
        return { ok: false, error: '移出规划失败：' + String(error) }
      }
    },
    'edrv.perf.moveOut': async (args) => {
      try {
        const home = dshHome()
        const items = (args.sessionIds ?? []).map((sessionId) => ({ workspaceKey: args.workspaceKey, sessionId, bytes: 0 }))
        const result = await moveOutSessions(home, sessionsArchiveRoot(home), items, activeSessionIds(ctx), args.dryRun === true)
        return { ok: true, ...result }
      } catch (error) {
        return { ok: false, error: '移出失败：' + String(error) }
      }
    },
    'edrv.perf.restore': async (args) => {
      try {
        const result = await restoreSession(dshHome(), sessionsArchiveRoot(dshHome()), args.workspaceKey, args.sessionId)
        if (!result.ok) return { ok: false, error: result.error ?? '恢复失败' }
        // 目录搬回后对齐官方归档标志（best-effort：服务缺失/调用失败不影响恢复结果，见 perf.unarchiveOfficial）
        await unarchiveOfficial(ctx, args.sessionId)
        return { ok: true, restored: true }
      } catch (error) {
        return { ok: false, error: '恢复失败：' + String(error) }
      }
    },
    'edrv.perf.purgeArchive': async (args) => {
      try {
        const result = await purgeArchive(sessionsArchiveRoot(dshHome()), args.olderThanDays)
        return { ok: true, ...result }
      } catch (error) {
        return { ok: false, error: '清除失败：' + String(error) }
      }
    },
    'edrv.perf.sidecarSummary': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      const cwd = 'err' in sc ? null : sc.cwd
      try {
        const summary = await sidecarSummaryOf(ctx, cwd)
        return { ok: true, ...summary }
      } catch (error) {
        return { ok: false, error: '读取侧车摘要失败：' + String(error) }
      }
    },
    'edrv.perf.configGet': async () => {
      try {
        const { profileDir, patchPath } = await patchFileInfo(ctx)
        const block = perfConfigBlock()
        if (!patchPath) return { ok: true, applied: false, block }
        const text = await readFile(patchPath, 'utf8').catch(() => '')
        const backup = await latestPatchBackup(patchPath)
        return { ok: true, profileDir, patchPath, applied: patchHasPerfConfig(text), block, backup }
      } catch (error) {
        return { ok: false, error: '读取压缩配置失败：' + String(error) }
      }
    },
    'edrv.perf.configApply': async () => {
      try {
        const { patchPath } = await patchFileInfo(ctx)
        if (!patchPath) return { ok: false, error: '未找到依赖本插件的 profile（检查 DSH_HOME/profiles）' }
        const text = await readFile(patchPath, 'utf8').catch(() => '')
        const backup = patchPath + '.bak-' + Date.now()
        if (text) await writeFile(backup, text, 'utf8')
        await mkdir(join(patchPath, '..'), { recursive: true })
        await writeFile(patchPath, patchInsertPerfConfig(text), 'utf8')
        return { ok: true, applied: true, backup, restart: true }
      } catch (error) {
        return { ok: false, error: '写入压缩配置失败：' + String(error) }
      }
    },
    'edrv.perf.configUndo': async () => {
      try {
        const { patchPath } = await patchFileInfo(ctx)
        if (!patchPath) return { ok: false, error: '未找到依赖本插件的 profile（检查 DSH_HOME/profiles）' }
        const backup = await latestPatchBackup(patchPath)
        if (backup) {
          const backupPath = join(join(patchPath, '..'), backup)
          const saved = await readFile(backupPath, 'utf8').catch(() => null)
          if (saved !== null) {
            await writeFile(patchPath, saved, 'utf8')
            await rm(backupPath, { force: true }).catch(() => {})
            return { ok: true, restored: true, backup }
          }
        }
        const text = await readFile(patchPath, 'utf8').catch(() => '')
        if (!patchHasPerfConfig(text)) return { ok: false, error: '没有可撤销的压缩配置' }
        await writeFile(patchPath, patchRemovePerfConfig(text), 'utf8')
        return { ok: true, restored: true }
      } catch (error) {
        return { ok: false, error: '撤销压缩配置失败：' + String(error) }
      }
    },
    'rules.list': async () => {
      try {
        return { ok: true, ...(await rulesList(ctx)) }
      } catch (error) {
        return { ok: false, error: '读取规则失败：' + String(error) }
      }
    },
    'rules.assign': async (args) => {
      try {
        return { ok: true, rule: await rulesAssign(ctx, args) }
      } catch (error) {
        return { ok: false, error: '修改规则分发范围失败：' + String(error) }
      }
    },
    'rules.read': async (args) => {
      try {
        return { ok: true, content: await rulesRead(ctx, args) }
      } catch (error) {
        return { ok: false, error: '读取规则失败：' + String(error) }
      }
    },
    'rules.save': async (args) => {
      try {
        return { ok: true, rule: await rulesSave(ctx, args) }
      } catch (error) {
        return { ok: false, error: '保存规则失败：' + String(error) }
      }
    },
    'rules.remove': async (args) => {
      try {
        await rulesRemove(ctx, args)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: '删除规则失败：' + String(error) }
      }
    },
    'rules.reveal': async (args) => {
      try {
        return { ok: true, revealed: await rulesReveal(ctx, args) }
      } catch (error) {
        return { ok: false, error: '打开规则文件夹失败：' + String(error) }
      }
    },
    'rules.toggle': async (args) => {
      try {
        return { ok: true, rule: await rulesToggle(ctx, args, args.enabled === true) }
      } catch (error) {
        return { ok: false, error: '切换规则失败：' + String(error) }
      }
    },
    'skillLibrary.list': async () => {
      try {
        return { ok: true, ...(await skillsList(ctx)) }
      } catch (error) {
        return { ok: false, error: '读取技能库失败：' + String(error) }
      }
    },
    'skillLibrary.read': async (args) => {
      try {
        return { ok: true, content: await skillsRead(ctx, args) }
      } catch (error) {
        return { ok: false, error: '读取技能正文失败：' + String(error) }
      }
    },
    'skillLibrary.save': async (args) => {
      try {
        return { ok: true, skill: await skillsSave(ctx, args) }
      } catch (error) {
        return { ok: false, error: '保存技能失败：' + String(error) }
      }
    },
    'skillLibrary.assign': async (args) => {
      try {
        return { ok: true, skill: await skillsAssign(ctx, args) }
      } catch (error) {
        return { ok: false, error: '修改技能分发范围失败：' + String(error) }
      }
    },
    'skillLibrary.remove': async (args) => {
      try {
        await skillsRemove(ctx, args)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: '移除技能失败：' + String(error) }
      }
    },
    'skillLibrary.reveal': async (args) => {
      try {
        return { ok: true, revealed: await skillsReveal(ctx, args) }
      } catch (error) {
        return { ok: false, error: '打开技能位置失败：' + String(error) }
      }
    },
    'skillLibrary.toggle': async (args) => {
      try {
        return { ok: true, skill: await skillsToggle(ctx, args, args.enabled === true) }
      } catch (error) {
        return { ok: false, error: '切换技能启停失败：' + String(error) }
      }
    },
    'skillLibrary.importCandidates': async (args) => {
      try {
        return { ok: true, candidates: await importCandidates(args?.cwd) }
      } catch (error) {
        return { ok: false, error: '读取可导入技能失败：' + String(error) }
      }
    },
    'skillLibrary.import': async (args) => {
      try {
        const result = await skillsImport(ctx, args)
        return { ok: true, ...result }
      } catch (error) {
        return { ok: false, error: '导入技能失败：' + String(error) }
      }
    },
    'skills.list': async (args) => {
      try {
        // 只读枚举：不做 workspace 注册校验（读盘无副作用），cwd 由客户端按会话作用域传入
        const [native, managed] = await Promise.all([listSkillCatalog(args?.cwd), managedCatalog(args?.cwd)])
        return { ok: true, ...native, managed }
      } catch (error) {
        return { ok: false, error: '读取技能候选失败：' + String(error) }
      }
    },
    'snippets.list': async () => {
      try {
        return { ok: true, ...(await snippetsList(ctx)) }
      } catch (error) {
        return { ok: false, error: '读取代码片段失败：' + String(error) }
      }
    },
    'snippets.read': async (args) => {
      try {
        return { ok: true, content: await snippetsRead(ctx, args) }
      } catch (error) {
        return { ok: false, error: '读取代码片段失败：' + String(error) }
      }
    },
    'snippets.save': async (args) => {
      try {
        return { ok: true, file: await snippetsSave(ctx, args) }
      } catch (error) {
        return { ok: false, error: '保存代码片段失败：' + String(error) }
      }
    },
    'snippets.remove': async (args) => {
      try {
        await snippetsRemove(ctx, args)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: '删除代码片段失败：' + String(error) }
      }
    },
    'snippets.entries': async (args) => {
      try {
        // 当前会话工作区用于叠加项目片段；会话缺失时仅返回全局片段（不报错，补全仍可用）
        const sc = await requireSession(ctx, args.sessionId)
        const cwd = 'err' in sc ? undefined : sc.cwd
        return { ok: true, ...(await snippetsEntries(ctx, cwd)) }
      } catch (error) {
        return { ok: false, error: '读取代码片段条目失败：' + String(error) }
      }
    },
    'quickMenu.get': async () => {
      try {
        const state = await readQuickMenu()
        return { ok: true, doc: state.doc, warning: state.warning }
      } catch (error) {
        return { ok: false, error: '读取快捷菜单失败：' + String(error) }
      }
    },
    'quickMenu.save': async (args) => {
      try {
        const result = await saveQuickMenu(args.doc, args.baseRevision)
        // 冲突时只回错误文案：客户端收到后重拉最新文档，避免用旧版本覆盖别人的写入
        if (!result.ok) return { ok: false, error: result.error }
        return { ok: true, doc: result.doc }
      } catch (error) {
        return { ok: false, error: '保存快捷菜单失败：' + String(error) }
      }
    },
    'quickMenu.launcher': async (args) => {
      try {
        const result = await patchLauncher({ x: args.x, y: args.y })
        if (!result.ok) return { ok: false, error: result.error }
        return { ok: true, doc: result.doc }
      } catch (error) {
        return { ok: false, error: '保存悬浮按钮位置失败：' + String(error) }
      }
    },
    'edrv.uiIntake.save': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const projectRoot = await projectRootOfCwd(sc.cwd)
      const files: IncomingIntakeFile[] = []
      for (const file of args.files) {
        let bytes: Uint8Array
        if (typeof file.receiptId === 'string' && file.receiptId) {
          const read = await receiptBytes(ctx, sc.session, file.receiptId)
          if ('err' in read) return { ok: false, error: read.err, code: 'receipt-unavailable' }
          bytes = read
        } else if (typeof file.data === 'string' && file.data) {
          bytes = Buffer.from(file.data, 'base64')
        } else {
          return { ok: false, error: '图片缺少回执或数据：' + String(file.originalName ?? '') }
        }
        files.push({
          role: file.role,
          originalName: String(file.originalName ?? ''),
          mediaType: String(file.mediaType ?? ''),
          ...(typeof file.width === 'number' ? { width: file.width } : {}),
          ...(typeof file.height === 'number' ? { height: file.height } : {}),
          bytes,
        })
      }
      try {
        const result = await saveIntakeSubmission({
          projectRoot,
          sessionId: sc.session.id,
          pagePath: args.pagePath,
          token: args.token,
          submissionId: args.submissionId,
          form: args.form,
          files,
        })
        if (!result.ok) return { ok: false, error: result.error }
        return {
          ok: true,
          submissionId: result.submissionId,
          manifestPath: result.manifestPath,
          absoluteManifestPath: result.absoluteManifestPath,
          message: result.message,
          assets: result.assets,
          duplicate: result.duplicate,
          title: result.manifest.title,
          screen: result.manifest.screen,
          ...(result.sentAt ? { sentAt: result.sentAt } : {}),
        }
      } catch (error) {
        return { ok: false, error: '材料保存失败：' + String(error) }
      }
    },
    'edrv.uiIntake.latest': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const projectRoot = await projectRootOfCwd(sc.cwd)
      try {
        const result = await latestIntakeSubmission({ projectRoot, pagePath: args.pagePath, token: args.token })
        if (!result.ok) return { ok: false, error: result.error ?? '读取材料提交失败' }
        return {
          ok: true,
          found: result.found === true,
          ...(result.submissionId ? { submissionId: result.submissionId } : {}),
          ...(result.manifestPath ? { manifestPath: result.manifestPath } : {}),
          ...(result.absoluteManifestPath ? { absoluteManifestPath: result.absoluteManifestPath } : {}),
          ...(result.sentAt ? { sentAt: result.sentAt } : {}),
          ...(result.sentConfirmed === undefined ? {} : { sentConfirmed: result.sentConfirmed }),
          ...(result.form ? { form: result.form } : {}),
          ...(result.assets ? { assets: result.assets } : {}),
          ...(result.message ? { message: result.message } : {}),
        }
      } catch (error) {
        return { ok: false, error: '读取材料提交失败：' + String(error) }
      }
    },
    'edrv.uiIntake.markSent': async (args) => {
      const sc = await requireSession(ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const projectRoot = await projectRootOfCwd(sc.cwd)
      try {
        const result = await markIntakeSent({
          projectRoot,
          pagePath: args.pagePath,
          token: args.token,
          submissionId: args.submissionId,
          confirmed: args.confirmed,
          ...(args.messageId ? { messageId: args.messageId } : {}),
        })
        if (!result.ok) return { ok: false, error: result.error ?? '写入送达状态失败' }
        return { ok: true, sentAt: result.sentAt as string, confirmed: result.confirmed === true }
      } catch (error) {
        return { ok: false, error: '写入送达状态失败：' + String(error) }
      }
    },
  }
}

/**
 * 统一入口：按方法分发到 handler 表。
 * @author ddj 2026年08月20号 / 2026年08月26号
 */
export async function handleRpc<M extends RpcMethod>(
  ctx: Ctx,
  registry: Registry,
  method: M,
  args: RpcRequestMap[M],
  searcher = newSearcher(ctx),
  contentSearcher = newContentSearcher(ctx),
  lspHandlers?: Partial<RpcHandlerMap>,
  aiHandlers?: Partial<RpcHandlerMap>,
  fileVersions?: FileVersions,
  svnHandlers?: Partial<RpcHandlerMap>,
  dapHandlers?: Partial<RpcHandlerMap>,
  settings?: OpenSettingsHandle,
): Promise<RpcResult<M>> {
  const done = beginOperation('rpc:' + String(method))
  try {
    const handlers = buildHandlers(ctx, registry, searcher, contentSearcher, lspHandlers, aiHandlers, fileVersions, svnHandlers, dapHandlers, settings)
    const handler = Object.hasOwn(handlers, method) ? handlers[method] : undefined
    if (typeof handler !== 'function') return { ok: false, error: '未知方法: ' + String(method) } as RpcResult<M>
    return await handler(args)
  } finally {
    done()
  }
}
