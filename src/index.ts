/** dsh-vscode-mode Host composition. @author ddj 2026年09月28号 */
import { registerRoutes } from './routes.js'
import { captureToolResult } from './capture.js'
import { installCapture } from './officialCapture.js'
import { installEvidence } from './reviewCapture.js'
import { installRepair } from './sessionRepair.js'
import { installPending } from './pending/capture.js'
import type { PendingWrite } from './pending/capture.js'
import { installExternalCapture, setCapture } from './pending/externalCapture.js'
import { windows } from './pending/provenance.js'
import { isTrackedPath } from './pending/tracking.js'
import { foldTracked, recordWrite } from './pending/store.js'
import { cwdOfSession } from './store.js'
import { trackPendingCover } from './pendingCompat.js'
import { closeArchiveDbs } from './archiveDb.js'
import { startArchiveSweep } from './archivePurge.js'
import { startLoopWatchdog } from './slowLog.js'
import { handleRpc, integrationBaseUrlOf } from './rpc.js'
import { newSearcher } from './search/orchestrator.js'
import { newContentSearcher } from './search/content.js'

import { cwdOf } from './registry.js'
import { setupOpenSettings, buildSettingsSchema } from './fileOpenSettings.js'
import type { SettingsDeps } from './fileOpenSettings.js'
import z from '@deepseek-ai/schemastery'
import { shellMenuLifecycle } from './integrate.js'
import { startOpenInbox } from './openInbox.js'
import { ensureActiveBridge } from './openBridge.js'
import { installPlanTool } from './svnPlanTool.js'
import { installNoteTool } from './pending/noteTool.js'
import { installUiIntakeTool } from './uiIntakeTool.js'
import { installPlanPageTool } from './htmlPlanPageTool.js'
import { installResultTool } from './htmlResultPageTool.js'
import { clearNotes } from './pending/notes.js'
import { disposeIndex } from './treeIndex.js'
import { sweepTreeCache } from './paths.js'
import { bindHostLog, log } from './log.js'
import { bindHostFs } from './hostWrite.js'
import { auditPresetUser } from './presetAudit.js'
import { createLspManager } from './lsp/manager.js'
import { createLspRpc } from './lsp/rpc.js'
import { disposeAllServers, hookExitReclaim } from './lsp/transport.js'
import { createAiRpc } from './ai/rpc.js'
import { createRepairer } from './planPageRepair.js'
import { createRepairRpc } from './planRepairRpc.js'
import { aiModels } from './ai/inline.js'
import { createThinkRpc } from './think/rpc.js'
import { installThinkScheduler } from './think/apply.js'
import { createFileVersions } from './fileVersions.js'
import { createSvnRpc } from './svn.js'
import { installSvnTools } from './svnTools.js'
import { createDapRpc } from './dap/rpc.js'
import { installRulesSection } from './rules.js'
import { installSkillGroup } from './skills.js'
import { installHtmlPlanMode } from './htmlPlanMode.js'
import { installCheckMode } from './testCheckMode.js'
import { disposeTestCheck } from './testCheckStore.js'
import type { RpcHandlerMap, RpcMethod, RpcRequestMap } from './shared/rpc.js'
import type { Registry } from './registry.js'
import type { Ctx } from './store.js'

export const name = 'dsh-vscode-mode'
export const inject = ['sessions', 'fs', 'webServer', 'loader', 'tools', 'workspaceRegistry', 'agents']
/** Shared settings schema; volatile fields remain live across supported Host generations. */
export const Config = buildSettingsSchema(z as unknown as SettingsDeps['z'], { volatile: true })
type Runtime = ReturnType<typeof createRuntime>

// #region Owned services
/**
 * Create the managers shared by RPC routes, tools and lifecycle callbacks.
 * @author ddj 2026年09月28号
 * @param ctx Host context.
 * @param config Plugin configuration.
 * @returns One owned set of managers for this plugin instance.
 */
function createRuntime(ctx: Ctx, config: unknown) {
  const registry: Registry = new Map()
  const searcher = newSearcher(ctx)
  const contentSearcher = newContentSearcher(ctx)
  const settings = setupOpenSettings(ctx, config, () => {})
  const lspManager = createLspManager((line) => log.debug(line))
  const lspRpc = createLspRpc({ ctx, pluginConfig: config, manager: lspManager })
  const aiRpc = createAiRpc({ ctx, settings })
  const thinkRpc = createThinkRpc({ settings, models: () => aiModels(ctx) })
  const repairer = createRepairer(ctx)
  const repairRpc = createRepairRpc({ ctx, settings, repair: repairer.repair })
  const svnRpc = createSvnRpc({ ctx, settings })
  const dapRpc = createDapRpc(ctx)
  const fileVersions = createFileVersions(ctx)
  return { registry, searcher, contentSearcher, lspManager, lspRpc, aiRpc, thinkRpc, repairer, repairRpc, svnRpc, dapRpc, fileVersions, settings }
}

/**
 * Own tool capture, per-session caches, and process cleanup under one Host fiber.
 * @author ddj 2026年09月28号
 * @param ctx Host context.
 * @param runtime Managers created by this instance.
 */
function attachRuntime(ctx: Ctx, runtime: Runtime): void {
  const evidence = installEvidence(ctx)
  // 会话自动补挂：启动扫描 + 监听新建会话，把掉出分组的会话挂回匹配工作区
  const stopRepair = installRepair(ctx)
  // 自动思考强度：开关关闭时监听仍挂载但不计算、不写模型选择（开关可即时生效）
  const stopThink = installThinkScheduler(ctx, {
    config: () => runtime.settings.think(),
    ai: () => runtime.settings.ai(),
  })
  // 官方快照只保留正在追踪窗口内的文件：Unity 自己写盘不再借官方线冒出来
  const stopCapture = installCapture(
    ctx,
    (cwd, snapshot) => { evidence.persist(cwd, snapshot); return true },
    (cwd, identity) => isTrackedPath(cwd, identity),
  )
  /** @author ddj 2026年11月24号 @param write 已确认的一次写入 @returns 无；落库失败不打断用户工具调用 */
  function recordPendingWrite(write: PendingWrite): void {
    try { trackPendingCover(write.cwd, write.path, true, write.sessionId) } catch { /* 内存登记失败不阻断采集 */ }
    try { recordWrite(write) } catch (error) { log.warn('待审差异落库失败：' + String(error)) }
  }
  /** @author ddj 2026年11月25号 @param write 窗口内的外部/编辑器改动 @returns 是否折进窗口；失败不打断写盘方 */
  function foldPendingWrite(write: PendingWrite): boolean {
    try { trackPendingCover(write.cwd, write.path, true, write.sessionId) } catch { /* 内存登记失败不阻断采集 */ }
    try { return foldTracked(write) } catch (error) { log.warn('窗口改动折叠失败：' + String(error)); return false }
  }
  // 待审累计基线：只有写后内容确实变化才落库，异常一律不打断用户工具调用
  const pending = installPending(ctx, recordPendingWrite)
  // 差异窗口跟随器：只跟随 AI 文件工具动过的文件，其余路径的写盘一律忽略
  const external = installExternalCapture({
    ctx,
    settings: () => runtime.settings.external(),
    fold: foldPendingWrite,
  })
  setCapture(external)
  // 归档库每日清理：保留期 + 每文件上限，独立于会话存续
  const sweep = startArchiveSweep()
  // 事件循环看门狗：宿主是单进程单事件循环，任何同步大活都会把所有 RPC 一起拖住
  const loopWatch = startLoopWatchdog()
  /** @author ddj 2026年11月24号 @param session 新建会话 @returns 无；工作区可用即开始监听 */
  function onCreated(session: { id?: unknown }): void {
    if (typeof session.id !== 'string') return
    const cwd = cwdOfSession(ctx, session)
    if (cwd) external.ensure(cwd, session.id)
  }
  /** @author ddj 2026年09月28号 @param exec Tool execution. @param result Tool result. */
  function onResult(exec: unknown, result: unknown): void {
    void captureToolResult(ctx, runtime.registry, exec, result)
  }
  /** @author ddj 2026年09月28号 @param session Disposed session. */
  function onDisposed(session: { id?: unknown }): void {
    const cwd = cwdOf(session)
    if (cwd) {
      external.dismiss(cwd)
      runtime.registry.delete(cwd)
      runtime.searcher.dispose(cwd)
      runtime.contentSearcher.dispose(cwd)
      disposeIndex(cwd)
    }
    if (typeof session.id === 'string') runtime.lspRpc.disposeSession(session.id)
  }
  /** @author ddj 2026年09月28号 Release every manager even if another cleanup rejects. */
  async function cleanup(): Promise<void> {
    await stopCapture()
    stopRepair()
    evidence.dispose()
    pending.dispose()
    external.dispose()
    setCapture(undefined)
    clearNotes()
    sweep.dispose()
    loopWatch.dispose()
    windows.dispose()
    runtime.fileVersions.dispose()
    stopThink()
    disposeTestCheck()
    closeArchiveDbs()
    disposeAllServers()
    const tasks = [() => runtime.lspManager.disposeAll(), () => runtime.svnRpc.dispose(), () => runtime.dapRpc.dispose()]
    await Promise.allSettled(tasks.map((run) => Promise.resolve().then(run)))
  }
  ctx.on('tools/result', onResult)
  ctx.on('session/created', onCreated)
  ctx.on('session/disposed', onDisposed)
  // 启动时给已有会话的工作区各开一份监听（会话内 cd 后由 session/created 与 ensure 幂等补齐）
  for (const session of ctx.get('sessions').list()) onCreated(session)
  ctx.effect(() => cleanup, 'vscode-mode:runtime')
  hookExitReclaim()
}

/**
 * Add user rules and bundled skills without requiring them on older Hosts.
 * @author ddj 2026年09月28号
 * @param ctx Host context.
 */
function installContent(ctx: Ctx): void {
  if (!installRulesSection(ctx)) log.warn('未检测到 systemPrompt 服务，规则仅可管理不注入')
  if (!installSkillGroup(ctx)) log.warn('技能组未调度，插件技能组不可用')
}
// #endregion

/**
 * Activate authenticated routes, scoped MCP, analysis submission and private file opens.
 * @author ddj 2026年09月28号
 * @param ctx Injected Host context.
 * @param config Validated live plugin configuration.
 * @returns Startup readiness; owned effects are released on activation failure or unload.
 */
export async function apply(ctx: Ctx, config?: unknown): Promise<void> {
  bindHostLog(ctx)
  // 写盘统一入口：宿主有 ctx.fs.writeBytes（0.2.3-alpha.3+）就走沙箱/SSH 通道，否则回落 node:fs。
  bindHostFs(ctx.fs)
  // 过期覆盖自检：用户层抄了旧宿主那一代 Office 包名时提前告警，只读不改配置。
  auditPresetUser(ctx)
  const runtime = createRuntime(ctx, config)
  const warnings: string[] = []
  attachRuntime(ctx, runtime)
  installContent(ctx)
  if (!installHtmlPlanMode(ctx)) log.warn('/html-plan 未调度：DSH 未提供 ctx.inject')
  if (!installCheckMode(ctx)) log.warn('/test-check 未调度：DSH 未提供 ctx.inject')
  /** @author ddj 2026年09月28号 @param method RPC name. @param args Typed request. @returns RPC result. */
  function dispatch<M extends RpcMethod>(method: M, args: RpcRequestMap[M]) {
    const { registry, searcher, contentSearcher, lspRpc, aiRpc, thinkRpc, repairRpc, fileVersions, svnRpc, dapRpc, settings } = runtime
    const aiHandlers = { ...aiRpc.handlers, ...thinkRpc.handlers, ...repairRpc.handlers }
    return handleRpc(ctx, registry, method, args, searcher, contentSearcher, lspRpc.handlers,
      aiHandlers, fileVersions, svnRpc.handlers as Partial<RpcHandlerMap>, dapRpc.handlers, settings)
  }
  /** @author ddj 2026年09月28号 @param warning Startup compatibility diagnostic. */
  function noteWarning(warning: string): void { warnings.push(warning) }
  /** @author ddj 2026年09月28号 @returns Private inbox disposer, or a reported disabled capability. */
  async function mountInbox(): Promise<() => void> {
    try { return await startOpenInbox(ctx) } catch (error) {
      noteWarning('外部打开通道未启用：' + String(error))
      return () => {}
    }
  }
  registerRoutes(ctx, config, dispatch, noteWarning)
  // MCP 一律由官方 mcpManager 管理（engines.dsh >= 0.2.3-alpha.3）：插件不再装配自己的 MCP
  // 运行时、隔离层与发现工具，项目级 .mcp.json 也不再读取。
  log.info('MCP 由官方连接器管理：插件不装配 MCP 运行时与隔离层')
  /** @author ddj 2026年09月28号 @param args Session-bound plan. @returns Validated inbox result. */
  function submitPlan(args: RpcRequestMap['svn.aiPlanSubmit']) { return dispatch('svn.aiPlanSubmit', args) }
  await installPlanTool(ctx, submitPlan)
  await installSvnTools(ctx, runtime.svnRpc.api)
  // 只读编辑说明：模型可以给文件留一句「为什么改」，只展示、不参与差异判定
  await installNoteTool(ctx, (session) => cwdOfSession(ctx, session as never))
  // UI 材料页：`/ui-builder 创建ui` 的默认入口，生成页面后由客户端在官方 HTML 预览布打开
  await installUiIntakeTool(ctx, (session) => cwdOfSession(ctx, session as never))
  // HTML 计划页骨架：模型只填 <main>，外壳由插件统一套用
  await installPlanPageTool(ctx, (session) => cwdOfSession(ctx, session as never))
  // HTML 结果页：模型交 ResultSpec，生成器写 results/<slug>/result.html 并由客户端自动打开结果页签
  await installResultTool(ctx, (session) => cwdOfSession(ctx, session as never))
  ctx.effect(mountInbox, 'vscode-mode:open-inbox')
  ctx.effect(() => shellMenuLifecycle(ctx), 'vscode-mode:integration')
  /** @author ddj 2026年10月12号 @returns Active-profile bridge disposer; failures never block boot. */
  async function provisionBridge(): Promise<() => void> {
    try { await ensureActiveBridge(ctx, await integrationBaseUrlOf(ctx)) }
    catch (error) { noteWarning('外部打开桥接未就绪：' + String(error)) }
    return () => {}
  }
  ctx.effect(provisionBridge, 'vscode-mode:bridge')
  void sweepTreeCache()
  logStartupWarnings(warnings)
  log.info('编辑差异审查已装配（认证路由、SVN 方案工具与外部打开通道）')
}


/**
 * Log activation diagnostics without turning reporting into a boot failure.
 * @author ddj 2026年09月28号 / 2026年11月30号
 * @param warnings Activation diagnostics.
 * @returns 无
 */
function logStartupWarnings(warnings: string[]): void {
  if (warnings.length === 0) {
    log.info('启动完成，无警告')
    return
  }
  log.warn('启动完成，警告 ' + warnings.length + ' 条：' + warnings.join('；'))
}
