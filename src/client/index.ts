/**
 * dsh-vscode-mode client — 浏览器半入口：slot 注册 + 装配。
 * 挂点：官方右侧 Sidebar「文件编辑」Tab（DSH 0.1.5+，对话+编辑同屏）> betterSidebar Tab
 * （归档，仅旧版 DSH 回退）> conversation.view 中央页签 + conversation.input.dock 差异条 + header 差异角标。
 * 与 Host 通信：同源 fetch('/edrv/rpc')（shared/rpc 契约）。
 *
 * ⚠️ 跨版本 slot 装配（2026-08-21）：新版 DSH 的 slots 系统要求 slot 必须由父 entry
 * 的 children table 先声明，直接 `ctx.slots.register({name:'conversation.view'})` 在
 * 声明未就绪时抛 `slot ... is not declared (a parent entry's children table must declare it)`。
 * 正确写法 = `ctx.slots.inject(name, () => ctx.slots.register(...))`：声明存在时同步
 * 执行，否则等待声明（官方 ui-conversation 自身即此模式）；旧版（rc.8 及更早）同样支持，
 * 故跨版本兼容。slot 名：conversation.view / conversation.session.header.utilities /
 * conversation.input.dock。
 * 作者 ddj 2026-08-20
 */
import React from 'react'
import './styles/editor.css'
import './styles/quickmenu.css'
import './styles/narrow.css'
import { EditorView } from './ui/EditorView.js'
import { NarrowShell } from './ui/NarrowShell.js'
import { DiffBadge } from './ui/DiffBadge.js'
import { PerfSizeBadge } from './ui/PerfSizeBadge.js'
import { ConversationDiffDock } from './ui/ConversationDiffDock.js'
import { McpSettings } from './ui/McpSettings.js'
import { loadOfficialMcp, officialMcpView, subscribeOfficialMcp } from './officialMcpState.js'
import { officialMcpState, type OfficialMcpState } from './officialMcpStatus.js'
import { forgeBridge } from './forgeBridge.js'
import { lazyMenus } from './contextMenusOfficial.js'
import { IconCodeOutline16 } from './ui/icons.js'
import { OfficialMcpIcon, OfficialMcpDetail } from './ui/OfficialMcpStatus.js'

import { rpc } from './rpc.js'
import { loadMonaco } from './monaco/loader.js'
import { observeScheme, schemeOfSnapshot } from './monaco/theme.js'
import { createFileOpenerRegistry, scanSidebar, officialSidebarOpener, shouldClaimFiles, type FileOpenContext } from './fileOpeners.js'
import type { FileOpenerRegistry } from './fileOpeners.js'
import { installOpenPathRouter, resolveOpenPathOwner, vscodeOpener, autoValue } from './openPathRouter.js'
import { installOfficialReview } from './officialReview.js'
import { openOriginal, patchRemoteOpen, probeRemoteOpen } from './remoteOpenRouter.js'
import { patchSettingsDoc, probeSettingsDoc } from './settingsDocRouter.js'
import { openEditorView } from './events.js'
import { setupExtOpen } from './externalOpen.js'
import { SettingsContext } from './settingsContext.js'
import { SIDEBAR_PLUGIN, registerSlotSafely, settingsBridge } from './compat.js'

import { detectSidebarService, hasSideRoute, installSideEditor, routeSideEditor, setEnsureSideEditor, SIDEBAR_INSTALL_CMD } from './sidebarBridge.js'
import { detectOfficial, installOfficial, registerOfficialFileClaim, shouldClaimFileAddress, parseOfficialFileAddress, resolveNavColumn, resolveNavLine, resolveNavOpen, OFFICIAL_TAB_KIND, OFFICIAL_TAB_TITLE, isEditorTabActive, markEditorActive, restoreEditorTab, buildFileAddress, readSavedTab, setEditorTabScope } from './officialSidebar.js'
import { NARROW_QUERY, NARROW_LAYOUT, createNarrowMode, createScopeSource, canUseNarrowMode, flushSucceeded } from './narrowMode.js'
import type { NarrowOpenDetail, NarrowPage } from './narrowMode.js'
import { flushEditors } from './editorFlush.js'
import { setNativeCsv, setNativeOpenHandler, resetNativeOpen } from './nativeOpenStore.js'
import { hasOfficialHtmlPreview, installHtmlPreviewProbe, isHtmlPath } from './htmlPreview.js'
import { installHtmlPlanActions } from './htmlPlan/planActions.js'
import { installResultTab } from './htmlResult/resultBridge.js'
import { installHtmlPlanModeChip } from './htmlPlan/HtmlPlanModeChip.js'
import { createPlanSwitch } from './htmlPlan/htmlPlanSwitch.js'
import { installCheckChip } from './testCheck/TestCheckChip.js'
import { setFeaturePrefs } from './featurePrefs.js'
import { SideEditorTab } from './ui/SideEditorTab.js'
import { OfficialSideTab } from './ui/OfficialSideTab.js'
import { createClaimRouter } from './ui/ClaimRouter.js'
import { createAddToConversation } from './addToConversation.js'
import { pickWorkspace } from './chooseDialog.js'
import { ensureDraft, waitWsReady, wsOptionsOf, type WsOption, type WsSnapshot } from './workspacePicker.js'
import { createMenuStore } from './quickMenuStore.js'
import { QuickMenuLauncher } from './ui/QuickMenuLauncher.js'
import { SkillPicker } from './ui/SkillPicker.js'
import type { QuickMenuHost, QuickSendResult } from './quickMenuHost.js'
import type { PickerSkill, SkillPickerHost } from './skillPickerHost.js'
import type { RuleListSnapshot } from '../shared/quickMenu.js'
import type { SkillCatalog } from '../shared/skillCatalog.js'
import { toastDom } from './externalOpen.js'
import { createSidebarPanelRegistry } from './sidebar/registry.js'
import { createFilePanel } from './sidebar/panels/index.js'
import { createSearchPanel } from './sidebar/panels/index.js'
import { createRulesPanel } from './sidebar/panels/index.js'
import { createSvnPanel } from './sidebar/panels/index.js'
import { createDebugPanel } from './sidebar/panels/index.js'
import { createTestCheckPanel } from './sidebar/panels/TestCheckPanel.js'
import { createTreeMenuRegistry } from './sidebar/contextMenu.js'
import { createDefaultFileMenuItems } from './sidebar/menuItems.js'
import { createOutlinePanel } from './outline/index.js'
import { createOutlineSourceRegistry, registerBuiltinOutlineSources } from './outline/sources.js'
import { createLspOutlineSource } from './outline/lspSource.js'
import { applyOfficialChords } from './keybindings.js'
import { createCommandBridge } from './commandBridge.js'
import type { CommandBridge } from './commandBridge.js'
import { REGISTRY_GLOBAL } from './commandGlobals.js'
import { awaitShortcutsService, bindCatalogChords, detectShortcuts, installLegacyKeys, migrateLegacyKeybindings, registerOfficialShortcuts } from './shortcutsOfficial.js'
import { SHORTCUT_PROFILES, defaultKeybindings, normalizeKeybindings } from '../shared/keybindings.js'
import { sidebarMinApply } from './sidebarMin.js'
import { editorLimitApply } from './editorLimit.js'
import { log } from './log.js'
import { installLocale } from './localeClient.js'
import { setupLsp, setSession, disposeLsp } from './monaco/lsp/index.js'
import { disposeSnippets } from './snippets/provider.js'
import { disposeLaunchJson } from './dap/launchSnippetProvider.js'
import { disposeAiInline } from './ai/inlineProvider.js'
import { readSessionScope, subscribeScope } from './sessionScope.js'
import { installPlanBridge } from './planBridge.js'
import { installUiIntakeBridge } from './uiIntakeBridge.js'
import { installPageReload } from './pageReload.js'
import { installFilesCss } from './filesCssCompat.js'
import { installUpdateNotice } from './updateNotice.js'
import { flushPageState, flushUiState, hydrateUiState, installUiStatePersist, onUiStateReady, reportUiStateEvent, uiStateSettled } from './state/uiStatePersist.js'
import { workspaceScopeOf } from './state/scopeStore.js'
import { dapStore } from './dap/store.js'

import { setPanelImport } from './lazyPanel.js'
import { dbg } from './rpc.js'
import { BP_MODE, MODES, fieldOfMode } from './dap/BpWidget.js'
import { ContextMenu } from './ui/ContextMenu.js'
import { editExcel, exportExcel, notifyExcel } from './excel/controller.js'
import { activateUniver, refreshUniver } from './univer/store.js'

/** Root-owned live objects shared with independent panel chunks; no copied stores or transport state. */
export const __lazyShared = { rpc, dbg, dapStore, BP_MODE, MODES, fieldOfMode, ContextMenu, editExcel, exportExcel, notifyExcel, openOriginal }
export { setPanelImport as __setPanelImport }

// ⚠️ inject 只列必需服务：webUiSettings 是 @linxin666/dsh-client-ui-web-ui-settings 提供的
// 可选兼容桥（非官方服务），列入 inject 会让未装该桥的部署启动时 entry 永久 pending，
// web boot 直接失败（'1 entry did not activate'）。兼容层用 ctx.get 运行时探测 + 降级，不靠 inject。
// 设置桥服务同理不进 inject（DSH 0.1.7 移除 settingsScope、新增 configForms，0.1.6 反之；
// 写死任一桥名都会在另一版本停等）——设置桥由 compat.pickSettingsBinder 运行时探测三级降级。
export const inject = ['slots', 'std:timer', 'locale', 'connection', 'remote', 'workspaces', 'sessions', 'conversation']

/** 指令桥单例（同一 document 重复 apply 只装配一次；HMR 重挂不重复注册）。 */
let commandsBridge: CommandBridge | null = null

/** 窄屏模式需要的最小布局服务面（可选探测，不进 inject）。 */
interface NarrowLayoutService {
  panelInfo?: {
    getSnapshot?: () => { activePanelId?: string | null }
    subscribe?: (listener: () => void) => unknown
  }
  selectPanel?: (panelId: null) => void
  toggleSidebar?: () => void
}

/** 官方右侧栏可选方法（窄屏接管页签与文件地址时需要）。 */
interface NarrowSidebarService {
  active?: () => { id?: unknown; kind?: string } | undefined
  close?: (tabId: unknown) => void
  openTabs?: { getSnapshot?: () => readonly { tabId?: unknown; kind?: string; sessionId?: string }[] }
}

/**
 * 探测 DSH 布局服务（窄屏启用条件与切换栏按钮依赖）。
 * @author ddj 2026年12月30号
 * @param ctx 客户端上下文
 * @returns 布局服务面或 undefined
 */
function detectNarrowLayout(ctx: { get: (name: string) => unknown }): NarrowLayoutService | undefined {
  try {
    const service = ctx.get('layout')
    return service && typeof service === 'object' ? service as NarrowLayoutService : undefined
  } catch { return undefined }
}

/**
 * 模板语言是否已注册进当前 Monaco（兼容性报告探针）。
 * @author ddj 2026年11月15号
 * @returns true = Monaco 语言目录里已含本插件注册的模板语言 id
 */
function templatesReady(): boolean {
  try {
    const languages = (window as unknown as { monaco?: { languages?: { getLanguages?: () => Array<{ id?: string }> } } }).monaco?.languages?.getLanguages?.()
    if (!Array.isArray(languages)) return false
    return languages.some((item) => item?.id === 'ejs' || item?.id === 'jinja')
  } catch (error) {
    return false
  }
}

/**
 * 装配指令注册表（指令桥 + 命令栏）。
 * 指令桥不依赖已挂载编辑器（run 只派发窗口事件），故可在启动期装配；
 * 命令栏浮层的宿主由 CommandPalette 自己在编辑区树内认领。
 * @author ddj 2026年09月10号 / 2026年10月
 * @param ctx 客户端根上下文
 * @returns 指令桥（官方 shortcuts 注册的执行器来源）
 */
function setupCommands(ctx: any): CommandBridge {
  if (commandsBridge) return commandsBridge
  /** @author ddj 2026年09月28号 @returns Current session/workspace for command ownership. */
  const readScope = () => readSessionScope(ctx)
  /** @author ddj 2026年09月28号 @returns Whether an installed sidebar can mount the editor. */
  const canOpen = () => hasSideRoute()
  /** @author ddj 2026年09月28号 @returns Whether the current editor route accepted the request. */
  const open = () => routeSideEditor(null, false)
  const bridge = createCommandBridge({ readScope, canOpen, open })
  commandsBridge = bridge
  ctx.provide(REGISTRY_GLOBAL, bridge.registry)
  // 无条件镜像到 window（DSH 不创建 window.dsh，旧条件式赋值是死代码 → 命令栏空表）
  const host = window as unknown as Record<string, unknown>
  host[REGISTRY_GLOBAL] = bridge.registry
  ctx.effect(() => () => {
    bridge.dispose()
    commandsBridge = null
    if (host[REGISTRY_GLOBAL] === bridge.registry) delete host[REGISTRY_GLOBAL]
  }, 'vscode-mode: command registry')
  log.info('指令系统已装配：' + bridge.registry.list().length + ' 条指令，Ctrl+Shift+P 打开命令栏')
  return bridge
}

/**
 * 装配客户端：注册中央编辑区视图与 header 差异角标。
 * @author ddj 2026年08月20号
 * @param ctx 客户端根上下文（slots + std:timer 服务）
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apply(ctx: any): Promise<void> {
  ctx.effect(installFilesCss, 'vscode-mode: files CSS compatibility')
  const schedule = (fn: () => void, ms: number) => ctx.timeout(fn, ms)

  // UI 壳层文案：注册本插件词典到官方 locale 服务（旧版无该服务时直读中文词典）。
  // slot label / 编辑 Tab 标题一律写成 thunk，让语言切换后无需重注册即可刷新。
  const t = installLocale(ctx)

  /**
   * 无门控上报界面状态镜像事件（绕过客户端 edrv.debug 开关，直接落 host 诊断日志）。
   * 开关关闭时 dbg 直接 return，「重启后没恢复」这类问题会在客户端侧彻底无痕，故另开一条通路。
   * @author ddj 2026年09月29号
   * @param text 事件文本
   * @param level 日志级别（缺省 'debug'）
   */
  const reportMirror = (text: string, level?: string): void => {
    // 只认 host 侧已知级别，其余落 'debug'（镜像内部只发 'debug'/'warn'）
    const lv = level === 'info' || level === 'warn' || level === 'error' ? level : 'debug'
    try {
      void rpc('edrv.debug', { sessionId: readSessionScope(ctx).sessionId, text: 'ui-state: ' + text, level: lv })
        .catch(() => { /* 诊断上报失败忽略 */ })
    } catch (error) { /* 会话未就绪等异常忽略 */ }
  }

  // 界面状态镜像：把 `edrv.*` 的 localStorage 状态写穿到 host，换 origin（重启换端口）后回填。
  // 必须早于任何界面首次读写 localStorage（编辑器页签/侧栏/预览态的恢复逻辑都读它）。
  if (installUiStatePersist(ctx, schedule, reportMirror)) {
    reportMirror('镜像装配成功（origin=' + (typeof location === 'undefined' ? '?' : location.origin) + '）')
    log.info('界面状态镜像已装配：界面状态随 host 持久化（重启/换端口可恢复）')
  } else {
    reportMirror('镜像装配失败：localStorage 不可用', 'warn')
    log.warn('界面状态镜像不可用（无 localStorage）：界面状态仅存当前 origin')
  }

  // 争取「回填先于任何界面组件挂载」：面板/编辑器的恢复逻辑都在挂载时读 localStorage，
  // 挂载后再回填只能靠 `edrv:ui-state-ready` 事件补跑（目前编辑器页签/侧栏已支持）。
  // 已知会话时这次 RPC 是本地往返（通常几十毫秒），故短超时即可；会话未就绪则不在此等待，
  // 交给镜像内部重试与迟到回填事件，避免拖慢启动。
  if (readSessionScope(ctx).sessionId) {
    try {
      await Promise.race([
        hydrateUiState(),
        new Promise<void>((resolve) => { schedule(() => resolve(), 600) }),
      ])
    } catch (error) { /* 水合失败已在镜像内降级 */ }
  }
  ctx.effect(() => () => { void flushUiState() }, 'vscode-mode: ui state flush')
  ctx.effect(() => {
    let disposed = false
    let attempts = 0
    let restore: (() => void) | null = null
    const install = (): void => {
      if (disposed || restore || attempts >= 15) return
      attempts += 1
      const service = probeSettingsDoc(ctx)
      if (service) {
        restore = patchSettingsDoc(service, async () => {
          const result = await rpc('vscode.settingsDocumentPath', {})
          return result.ok ? { ok: true, path: result.path } : { ok: false, error: result.error }
        }, openEditorView, (message) => log.warn(message))
        if (restore) return
      }
      if (attempts < 15) schedule(install, 2000)
    }
    install()
    return () => {
      disposed = true
      restore?.()
    }
  }, 'vscode-mode: settings document editor route')

  // 指令系统（命令栏 + 指令注册表）先装配：命令栏在被任何 React slot 渲染前即可唤起
  const commands = setupCommands(ctx)
  /** @private @author ddj 2026年10月12号 @param message Refresh refusal; surfaced in mounted editor status and diagnostic log. */
  const notifyReload = (message: string): void => {
    log.warn(message)
    window.dispatchEvent(new CustomEvent('edrv:reload-status', { detail: message }))
    window.alert(message)
  }
  ctx.effect(() => installPageReload(flushPageState, notifyReload), 'vscode-mode: guarded page reload')

  // 可用更新主动提醒：启动延迟 + 抖动后检查 registry，有新版本且未提醒过时 toast（失败静默）
  installUpdateNotice(ctx, schedule)

  const registry: FileOpenerRegistry = createFileOpenerRegistry()
  const workspaces = ctx.get('workspaces')
  const sessions = ctx.get('sessions')
  ctx.effect(() => installPlanBridge(ctx, schedule), 'vscode-mode: plan integration')

  // 外部深链落地：Windows 右键菜单 / Unity 外部编辑器 → 浏览器 URL 参数 → 打开规则路由
  ctx.effect(() => setupExtOpen(ctx), 'vscode-mode: external open')

  // Monaco 加载时机：不再 DSH 启动即预热，改为进入会话界面（当前会话出现）后再后台加载，
  // 用户点开「文件编辑」页签即用；空闲时仍由 EditorView 挂载兜底加载。
  // 模块级 promise 去重，重复触发只首次真正加载；requestIdleCallback 让出会话首屏带宽，缺省回退延时调度；
  // 预热失败静默吞掉（loader 失败会重置 promise，页签打开时仍走原有加载/重试路径）。
  //
  // 会话取值经 readSessionScope 收敛（跨版本三级链，见 sessionScope.ts）：
  // DSH 0.1.6-alpha.2 随多实例共存移除了 sessions.list.current，旧版则没有 uiSession；
  // 原先直读 list.getSnapshot().current 在新版恒为 undefined，会让预热/LSP 同步/编辑 Tab 恢复静默失效。
  // 会话切换 → LSP 文档归属更新 + 状态刷新（原先为两条订阅，取值源一致，此处合流为一条）。
  if (typeof window !== 'undefined') {
    const schedulePreload = () => {
      const preload = () => loadMonaco(() => {}).then((m: unknown) => setupLsp(m)).catch(() => {})
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(preload, { timeout: 2000 })
      else schedule(preload, 300)
    }
    let preloadedFor: string | undefined
    const onScopeChange = () => {
      const scope = readSessionScope(ctx)
      // 传 undefined = 清除绑定（保留原 LSP 同步语义：无当前会话时不残留旧归属）
      setSession(scope.sessionId)
      activateUniver(scope.sessionId ?? '')
      if (scope.sessionId) void refreshUniver(scope.sessionId)
      if (!scope.sessionId || scope.sessionId === preloadedFor) return
      preloadedFor = scope.sessionId
      schedulePreload()
    }
    ctx.effect(() => subscribeScope(ctx, onScopeChange), 'vscode-mode: monaco session trigger')
    onScopeChange()
    ctx.effect(() => {
      /** @private @author ddj 2026年11月12号 @sideEffects Rechecks optional service/policy without starting Gateway; no background-window polling. */
      function refreshOffice() {
        if (document.visibilityState === 'hidden') return
        const scope = readSessionScope(ctx)
        if (scope.sessionId) void refreshUniver(scope.sessionId)
      }
      const timer = window.setInterval(refreshOffice, 10000)
      return () => { window.clearInterval(timer); activateUniver('') }
    }, 'vscode-mode: optional Univer capability')
  }
  // 会话切换 → 编辑 Tab 跨会话自动恢复：上一会话编辑区激活时，新会话自动展开并激活
  //（官方停靠面按会话隔离，新会话默认收起；先试 openTabIn 直写新会话面，未 adopt 走有界重试）。
  // 注意：首次打开某会话时通知早于会话字段落定，故通知只调度延迟任务，执行时再读最新作用域
  ctx.effect(() => {
    let lastCurrent = readSessionScope(ctx).sessionId
    const check = () => {
      const current = readSessionScope(ctx).sessionId
      if (!current || current === lastCurrent) return
      lastCurrent = current
      if (narrow.getState().enabled || !isEditorTabActive() || officialService === undefined) return
      try { officialService.service.openTabIn?.(current, OFFICIAL_TAB_KIND, {}) } catch { /* 未 adopt 等 seat 就绪走重试 */ }
      restoreEditorTab(officialService.service, schedule)
    }
    return subscribeScope(ctx, () => schedule(check, 0))
  }, 'vscode-mode: editor tab restore')
  const originalOpenPath = workspaces?.openPath
  // 设置桥：服务不进 inject（0.1.6 settingsScope / 0.1.7 configForms 桥名互斥，写死任一
  // 都会在另一版本停等）→ compat.settingsBridge 探测 + 晚到 15×2s 有界重试，命中后重挂同步
  const bridge = settingsBridge(ctx, { schedule, attempts: 15, intervalMs: 2000 })
  let selected = autoValue('auto')
  /** 0.1.3+ 会话文件链接路由（remote.session.openWorkspacePath）是否已安装（compatSummary 展示用）。 */
  let remoteOpenInstalled = false
  /** 两条文件链接路由共用的路由日志（openPathRouter / remoteOpenRouter；统一走插件日志器）。 */
  const routeLogger = (message: string): void => log.warn(message)
  /** 两条路由共用的 FileOpenContext：当前会话 id 与工作区 cwd（跨版本取值链）。 */
  const openContext = (): FileOpenContext => readSessionScope(ctx) as FileOpenContext
  /** 可选探测 betterSidebar 服务（不进 inject：缺失会让插件停靠等待，杀死回退路径）。 */
  let sideService = detectSidebarService(ctx)
  /** 可选探测官方右侧 Sidebar（DSH 0.1.5-alpha.1+；探测命中 ≡ 版本判定，不进 inject 同上）。 */
  let officialService = detectOfficial(ctx)
  /** 官方 file 地址认领的当前注销器（null=未认领；由 syncFileClaim 依设置值切换）。 */
  let claimDisposer: (() => void) | null = null
  /** 可选的 DSH 布局服务；缺失时窄屏不启用，保持原形态链。 */
  let layoutService = detectNarrowLayout(ctx)
  /** 窄屏宽度查询（不可用时视为宽屏）。 */
  const narrowQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(NARROW_QUERY)
    : null
  /** 窄屏显示状态机（顶部切换、插件页挂载、打开队列）。 */
  const narrow = createNarrowMode({
    dispatchOpen: (detail) => { window.dispatchEvent(new CustomEvent('edrv:open-editor', { detail })) },
    schedule,
    log: (message) => log.warn(message),
  })
  /** 当前会话作用域来源（窄屏编辑页跟随会话切换）。 */
  const narrowScopeSource = createScopeSource(
    () => readSessionScope(ctx),
    (listener) => subscribeScope(ctx, listener),
  )
  /** 顶部切换栏动作：切页前回到对话主面板，按钮透传侧栏开关。 */
  const narrowActions = {
    selectPage: (page: NarrowPage) => {
      try { layoutService?.selectPanel?.(null) } catch { /* 布局服务异常不影响切页 */ }
      narrow.selectPage(page)
    },
    toggleSidebar: () => {
      try { layoutService?.toggleSidebar?.() } catch { /* 无布局服务时忽略 */ }
    },
  }
  /** 「添加到对话」动作集：编辑区/Tab 右键菜单注入文件引用与代码块（conversation 服务缺失时各动作安全降级）。 */
  const addToConversation = createAddToConversation(ctx)
  // UI 材料页桥：官方 HTML 预览里的页面提交 → 材料落盘 → 当前会话收到清单。
  ctx.effect(() => installUiIntakeBridge(ctx, { addToConversation, schedule }), 'vscode-mode: ui intake bridge')
  // 官方 HTML 渲染器探针：可选服务，缺失/旧版一律回退文本编辑，不阻断装配。
  ctx.effect(() => installHtmlPreviewProbe(ctx, { schedule }), 'vscode-mode: html preview probe')
  // HTML 计划页动作桥：状态读取 / 官方审批作答 / /plan off / 回填输入框（全部可选服务）。
  ctx.effect(() => installHtmlPlanActions(ctx), 'vscode-mode: html plan actions')
  // HTML 结果页桥：监听当前会话的工具结果，自动打开只读结果页签。
  ctx.effect(() => installResultTab(ctx), 'vscode-mode: html result bridge')
  // HTML 计划模式 chip：输入框工具行的 list 槽，模式活跃时出现，点击执行 /html-plan off。
  ctx.effect(() => installHtmlPlanModeChip(ctx), 'vscode-mode: html plan mode chip')
  // 测试验收模式 chip：同一槽位，显示「验收 x/y」，点开文件编辑里的验收单页签。
  ctx.effect(() => installCheckChip(ctx), 'vscode-mode: test-check chip')
  // 官方代码审阅扩展位（0.2.3+）：变更视图工具条与文件菜单加两条动作。
  // 服务/slot 缺失时零注册，不影响自有 diff 面板。
  ctx.effect(() => installOfficialReview(ctx, {
    openInEditor: (path: string) => openEditorView(path),
    addPending: (path: string) => {
      void addToConversation.appendReference(readSessionScope(ctx).sessionId, path)
    },
    labels: {
      toolbar: t('review.openEditor'),
      openFile: t('review.openFile'),
      addPending: t('review.addPending'),
      annotation: t('review.pendingBlock'),
      comment: t('review.commentAction'),
    },
    logger: routeLogger,
  }), 'vscode-mode: official review actions')

  /**
   * 读取规则列表（rules.list；失败抛错，由快捷菜单按「未校验」降级）。
   * @author ddj 2026年10月30号
   * @returns 用户规则 + 项目规则
   */
  const loadRules = async (): Promise<RuleListSnapshot> => {
    const result = await rpc('rules.list', {})
    if (!result.ok) throw new Error(result.error)
    return { rules: result.rules, workspaces: result.workspaces, aliases: result.aliases }
  }

  /**
   * 会话技能枚举服务（remote.skills 动态注入；旧版 DSH 无该服务时保持 null = 「未校验」）。
   * @author ddj 2026年10月30号
   */
  let skillEnumerator: { list?: (req: { sessionId: string }) => Promise<unknown> } | null = null

  /**
   * 读取当前会话真实技能目录（remote.skills.list）；保留名称、描述、模型可见性与来源。
   * @author ddj 2026年12月21号
   * @param sessionId 会话 id
   * @returns 规范化技能清单或错误
   */
  const loadSessionSkills = async (sessionId: string): Promise<{ ok: boolean; skills?: PickerSkill[]; error?: string }> => {
    const list = skillEnumerator?.list
    if (typeof list !== 'function') return { ok: false, error: '当前 DSH 版本不支持会话技能目录，或技能服务尚未就绪' }
    try {
      const result = await list.call(skillEnumerator, { sessionId }) as {
        ok?: boolean; value?: { skills?: unknown }; skills?: unknown; error?: { message?: string } | string
      }
      if (result?.ok === false) {
        const detail = typeof result.error === 'string' ? result.error : result.error?.message
        return { ok: false, error: '读取当前会话技能失败：' + (detail ?? '未知错误') }
      }
      // remote 命名空间返回 Typert 信封 { ok, value }，旧版也可能直接给裸值，两种都吃。
      const payload = (result?.value ?? result) as { skills?: unknown }
      const entries = Array.isArray(payload?.skills) ? payload.skills : []
      const skills: PickerSkill[] = []
      for (const raw of entries) {
        const entry = raw as { name?: unknown; description?: unknown; modelInvocable?: unknown; userInvocable?: unknown; source?: unknown; provider?: unknown }
        if (typeof entry.name !== 'string' || entry.name === '' || entry.userInvocable === false) continue
        const source = typeof entry.source === 'string' ? entry.source : (typeof entry.provider === 'string' ? entry.provider : undefined)
        skills.push({
          name: entry.name,
          description: typeof entry.description === 'string' ? entry.description : '',
          modelInvocable: entry.modelInvocable !== false,
          ...(source ? { source } : {}),
        })
      }
      return { ok: true, skills }
    } catch (cause) {
      return { ok: false, error: '读取当前会话技能异常：' + String(cause) }
    }
  }

  /**
   * 读取会话可见技能名（服务不可用时返回 null，界面按「未校验」处理）。
   * @author ddj 2026年10月30号 / 2026年12月21号
   * @param sessionId 会话 id
   * @returns 技能名清单或 null
   */
  const loadSkillNames = async (sessionId: string): Promise<string[] | null> => {
    const result = await loadSessionSkills(sessionId)
    return result.ok && result.skills ? result.skills.map((entry) => entry.name) : null
  }

  /**
   * 读取技能候选（全局技能 + 当前工作区技能；只读枚举，失败返回 null）。
   * @author ddj 2026年10月30号
   * @param cwd 目标工作区（缺省取当前会话作用域）
   * @returns 技能候选快照；host 无该 RPC 或读取失败时为 null
   */
  const loadSkillCatalog = async (cwd?: string): Promise<SkillCatalog | null> => {
    const target = cwd ?? readSessionScope(ctx).cwd
    try {
      const result = await rpc('skills.list', target ? { cwd: target } : {})
      if (!result.ok) return null
      return {
        managed: result.managed ?? [],
        user: result.user,
        project: result.project,
        ...(result.projectRoot ? { projectRoot: result.projectRoot } : {}),
      }
    } catch {
      return null
    }
  }

  /**
   * 等工作区列表就绪并返回可选工作区（无会话新建会话前弹窗用）。
   * @author ddj 2026年12月31号
   * @returns 已注册工作区选项（标题 + 路径）
   */
  const loadWsOptions = async (): Promise<WsOption[]> => {
    const read = () => (workspaces?.list?.getSnapshot?.() ?? {}) as WsSnapshot
    return wsOptionsOf(await waitWsReady(read))
  }

  /**
   * 确保存在可写入的会话（无会话时新建独立会话）。
   * 无当前会话时先等工作区列表就绪，再弹窗让用户选工作区并带 workspaceId 建会话；
   * 没有工作区或用户取消时返回明确错误，不自动挑最近工作区、不建未分组会话。
   * @author ddj 2026年10月30号
   * @author ddj 2026年12月31号（无会话时弹窗选工作区，带 workspaceId 建会话）
   * @returns 会话 id 或错误文案
   */
  const ensureSession = async (): Promise<{ id: string } | { error: string }> => {
    return ensureDraft({
      readScope: () => readSessionScope(ctx),
      loadWorkspaces: loadWsOptions,
      pickWorkspace: (items) => pickWorkspace(items),
      createSession: (cwd, workspaceId) => addToConversation.startDraftSession(cwd, workspaceId),
    })
  }

  /**
   * 发送快捷菜单文本（优先发到当前会话，会话忙碌时如实回报）。
   * @author ddj 2026年10月30号
   * @param text 合成后的消息文本
   * @returns 是否发送成功
   */
  const sendQuickText = async (text: string): Promise<QuickSendResult> => {
    const session = await ensureSession()
    if ('error' in session) return { ok: false, message: session.error }
    const sent = await addToConversation.sendTask(session.id, text)
    return sent ? { ok: true } : { ok: false, message: '发送被拒绝（会话可能正忙，稍后再点）' }
  }

  /**
   * 只把快捷菜单文本填入输入框。
   * @author ddj 2026年10月30号
   * @param text 合成后的消息文本
   * @returns 是否填入成功
   */
  const fillQuickText = async (text: string): Promise<QuickSendResult> => {
    const session = await ensureSession()
    if ('error' in session) return { ok: false, message: session.error }
    const outcome = await addToConversation.appendText(session.id, text)
    if (outcome === 'ok' || outcome === 'busy') return { ok: true }
    return { ok: false, message: '写入输入框失败（' + outcome + '），请重试' }
  }

  /** 快捷菜单的 HTML 计划模式开关：状态只认当前会话投影，点击转发计划模式命令。 */
  const htmlPlanSwitch = createPlanSwitch(ctx)
  ctx.effect(() => () => htmlPlanSwitch.dispose(), 'vscode-mode: html plan switch')

  /** 快捷菜单宿主桥接：菜单组件不直接摸 ctx，规则/技能/发送/工作区都从这里注入。 */
  const quickMenuHost: QuickMenuHost = {
    store: createMenuStore({
      rules: loadRules,
      skills: loadSkillNames,
      scope: () => {
        const scope = readSessionScope(ctx)
        return { sessionId: scope.sessionId, cwd: scope.cwd }
      },
    }),
    scope: () => {
      const scope = readSessionScope(ctx)
      return { sessionId: scope.sessionId, cwd: scope.cwd }
    },
    send: sendQuickText,
    fill: fillQuickText,
    rules: loadRules,
    skills: async () => {
      const scope = readSessionScope(ctx)
      return scope.sessionId ? loadSkillNames(scope.sessionId) : null
    },
    skillCatalog: loadSkillCatalog,
    readRule: async (binding) => {
      if (!('ruleId' in binding)) throw new Error('旧规则绑定尚未解析为规则 ID')
      const result = await rpc('rules.read', { id: binding.ruleId })
      if (!result.ok) throw new Error(result.error)
      return result.content
    },
    workspaces: () => (workspaces?.list.getSnapshot().items ?? []).map((item: { path: string; title: string }) => ({ path: item.path, title: item.title })),
    htmlPlan: htmlPlanSwitch,
    notify: (message: string) => { toastDom(message) },
  }

  /** 输入框技能选择器桥接：目录来自当前会话，写入走官方输入通道。 */
  const skillPickerHost: SkillPickerHost = {
    listSkills: loadSessionSkills,
    insertSkill: async (sessionId, name) => {
      const outcome = await addToConversation.insertSkill(sessionId, name)
      if (outcome === 'ok') return { ok: true }
      if (outcome === 'unavailable') return { ok: false, message: '当前输入框不可用，请点击输入框后重试' }
      return { ok: false, message: '写入输入框失败，请手动输入 /' + name + ' 后发送' }
    },
    notify: (message) => { toastDom(message) },
  }

  // 技能枚举是可选服务：按需动态注入，缺失时不影响悬浮按钮与其余功能（旧版 DSH 自然降级）。
  if (typeof ctx.inject === 'function') {
    ctx.inject(['remote:skills'], (scope: { remote?: { skills?: typeof skillEnumerator } }) => {
      skillEnumerator = scope.remote?.skills ?? null
      void quickMenuHost.store.refreshBindings(true)
    })
  }

  ctx.provide('fileOpeners', registry)
  ctx.effect(() => registry.register(vscodeOpener()), 'vscode-mode: file opener')

  // 侧边栏面板注册表（对外 provide，供本插件/第三方注册面板；文件管理为面板 #1）
  const sidebarPanels = createSidebarPanelRegistry()
  ctx.provide('edrvSidebarPanels', sidebarPanels)
  ctx.effect(() => sidebarPanels.register(createFilePanel()), 'vscode-mode: sidebar panel')
  // 搜索面板：活动栏「搜索」页签（Ctrl+Shift+F 唤起，VSCode 搜索视图形态）
  ctx.effect(() => sidebarPanels.register(createSearchPanel()), 'vscode-mode: sidebar panel search')
  // 规则面板：活动栏「规则」页签（Codebuddy 规则管理形态：用户/项目规则 + 启用开关，host 注入生效）
  ctx.effect(() => sidebarPanels.register(createRulesPanel()), 'vscode-mode: sidebar panel rules')
  // SVN 变更面板：活动栏「SVN 变更」页签（工作副本状态列表；visible 守卫使非 SVN 工作区不出现）
  ctx.effect(() => sidebarPanels.register(createSvnPanel()), 'vscode-mode: sidebar panel svn')
  // 调试面板：活动栏「调试」页签（VS Code 调试视图四段布局 + REPL；DAP 桥接）
  ctx.effect(() => sidebarPanels.register(createDebugPanel()), 'vscode-mode: sidebar panel debug')
  // 测试验收面板：活动栏「测试验收」页签（使用说明 + 专属技能 + 项目规范 + 两张验收单列表）
  ctx.effect(() => sidebarPanels.register(createTestCheckPanel()), 'vscode-mode: sidebar panel testcheck')
  // 客户端（重）装配对账：host 的 DapSession 常驻，而本模块状态随刷新/HMR 归零，
  // 不对账则调试面板与暂停态 hover 静默失效（见 dapStore.resync）。
  void dapStore.resync()
  // 文件右键菜单项注册表（对外 provide，供本插件/第三方注册；内置「在文件浏览器中打开」）
  const fileMenuItems = createTreeMenuRegistry()
  ctx.provide('edrvFileContextMenuItems', fileMenuItems)
  for (const item of createDefaultFileMenuItems()) {
    ctx.effect(() => fileMenuItems.register(item), 'vscode-mode: file context menu item ' + item.id)
  }
  // 大纲源注册表（公开预留口）：第三方语言插件（LSP/VSIX 等）注册更高优先级源即可覆盖兜底
  const outlineSources = createOutlineSourceRegistry()
  ctx.provide('edrvOutlineSources', outlineSources)
  ctx.effect(() => registerBuiltinOutlineSources(outlineSources), 'vscode-mode: outline sources')
  // LSP 大纲源（priority 60）：lua/csharp 有 host 服务器时优先生效，否则自动落入 fallback
  ctx.effect(() => outlineSources.register(createLspOutlineSource()), 'vscode-mode: outline lsp source')
  ctx.effect(() => sidebarPanels.register(createOutlinePanel()), 'vscode-mode: sidebar panel outline')
  ctx.effect(() => registry.register({
    id: 'system', label: '系统默认应用', priority: 0,
    open: async (path: string) => { await openOriginal({ path }) },
  }), 'vscode-mode: system file opener')
  ctx.effect(() => {
    const sidebar = scanSidebar(ctx)
    return sidebar ? registry.register(sidebar) : undefined
  }, 'vscode-mode: sidebar file opener')
  // 官方侧边栏正文组件装配（页类型正文；兼作 file 认领转发失败时的兜底正文）
  const forge = forgeBridge(ctx, () => readSessionScope(ctx).sessionId ?? undefined)
  const menuBridge = lazyMenus(ctx)
  if (menuBridge) ctx.effect(() => () => menuBridge.dispose(), 'vscode-mode: official menus')
  const officialRenderTab = (props: Record<string, unknown>) => React.createElement(OfficialSideTab, Object.assign({}, props, { schedule, addToConversation, sidebarPanels, outlineSources, fileMenuItems, officialMenus: menuBridge, forge, fileOpeners: registry, sessions, readSessionScope: () => readSessionScope(ctx) }))
  /** 官方 file 地址认领同步：自动/VSCodeMode 档认领（转发进单一编辑器页签），其余交官方查看器。 */
  const syncFileClaim = (): void => {
    const official = officialService
    const want = official !== undefined && shouldClaimFiles(selected) && !narrow.getState().enabled
    if (want && claimDisposer === null && official) {
      // 认领正文只做转发：文件分页收归编辑器自带页签栏，官方侧栏不再按文件分裂编辑器实例
      const renderTab = createClaimRouter({ service: official.service, schedule, fallback: officialRenderTab })
      const disposer = registerOfficialFileClaim({ tabs: official.tabs, slots: ctx.slots, renderTab })
      if (disposer !== null) claimDisposer = ctx.effect(() => disposer, 'vscode-mode: official file claim')
      return
    }
    if (!want && claimDisposer !== null) {
      claimDisposer()
      claimDisposer = null
    }
  }
  const legacyDefaults = defaultKeybindings()
  let officialReady = false
  /**
   * 获取旧版快捷键覆盖；设置桥尚未就绪时回退默认键位。
   * @author ddj 2026年09月28号
   * @returns 旧版键位弦表
   */
  const legacyChords = (): Record<string, string> => ({
    ...legacyDefaults, ...normalizeKeybindings(bridge.scope()?.getSnapshot().value?.keybindings),
  })
  applyOfficialChords(legacyChords())
  // 设置同步（fileOpenTool / 快捷键 / 侧宽 / 页签上限）：桥可能晚于本插件 apply 就绪
  // （设置桥服务不进 inject），首次命中即挂两条 effect；晚到经 bridge.whenReady 重挂一次
  // （settingsBridge 15×2s 有界重试内命中才会触发，用尽后保持旧行为不轮询）。
  let settingsSyncMounted = false
  const mountSettingsSyncs = (): void => {
    if (settingsSyncMounted) return
    const scope = bridge.scope()
    if (!scope) return
    settingsSyncMounted = true
    ctx.effect(() => {
      const sync = (): void => {
        const snapshot = scope.getSnapshot()
        if (snapshot.status === 'loading') return
        selected = autoValue(snapshot.value?.fileOpenTool)
        syncFileClaim()
        window.dispatchEvent(new CustomEvent('edrv:file-open-tool-change', { detail: { value: selected } }))
      }
      sync()
      return scope.subscribe(sync)
    }, 'vscode-mode: file opener setting sync')
    // 界面偏好同步：侧边栏最小宽度（sidebarMinWidth）→ 派发 edrv:sidebar-min-width 通知编辑器重夹
    // 页签上限（maxOpenEditors）→ 派发 edrv:max-open-editors 通知编辑器复算淘汰
    // （快捷键配置已归官方 shortcuts 机制，目录弦表同步见 'vscode-mode: official shortcuts' effect）
    ctx.effect(() => {
      const sync = (): void => {
        const snapshot = scope.getSnapshot()
        if (snapshot.status === 'loading') return
        if (!officialReady) applyOfficialChords(legacyChords())
        const minW = sidebarMinApply(snapshot.value?.sidebarMinWidth)
        window.dispatchEvent(new CustomEvent('edrv:sidebar-min-width', { detail: { value: minW } }))
        const limit = editorLimitApply(snapshot.value?.maxOpenEditors)
        window.dispatchEvent(new CustomEvent('edrv:max-open-editors', { detail: { value: limit } }))
        // 原生打开范围同拍推送（nativeOpenStore 解析缓存；旧版无该字段 → 保持默认集）
        setNativeCsv(snapshot.value?.nativeOpenExts)
        // 交互特性开关（引用接入 / 搜索替换）：模块级缓存 + 事件，输入事件热路径直接读
        setFeaturePrefs(snapshot.value ?? {})
      }
      sync()
      return scope.subscribe(sync)
    }, 'vscode-mode: keybindings setting sync')
  }
  mountSettingsSyncs()
  if (!settingsSyncMounted) ctx.effect(() => bridge.whenReady(mountSettingsSyncs), 'vscode-mode: settings bridge wait')

  // 官方 shortcuts 机制装配（可选服务，有界重试；服务缺失仅降级告警，不阻断装配）：
  // ① 全部指令注册进官方目录（含无默认键位命令，官方 UI 可自定义绑定；冲突默认自动降级未绑定）；
  // ② 订阅官方目录 → 弦表同步（chordOf/bindingsOf 数据源，tooltip/命令栏提示跟随）；
  // ③ 旧 keybindings 设置一次性迁移进官方存储（幂等，与设置桥双就绪后有界重试）。
  ctx.effect(() => {
    let cancelled = false
    let disposeRegistration: (() => void) | null = null
    let disposeCatalog: (() => void) | null = null
    const disposeLegacy = installLegacyKeys(commands.registry.list(), commands.registry, legacyChords)
    const cancelProbe = awaitShortcutsService(ctx, {
      schedule,
      onReady: (service) => {
        if (cancelled) return
        if (service === null) {
          log.warn('官方 shortcuts 服务不可用（DSH 版本过旧？），继续使用旧版快捷键派发')
          return
        }
        disposeLegacy()
        officialReady = true
        disposeRegistration = registerOfficialShortcuts(service, commands.registry.list(), commands.registry, SHORTCUT_PROFILES)
        disposeCatalog = bindCatalogChords(service, applyOfficialChords)
        let attempts = 0
        const attemptMigration = (): void => {
          if (cancelled) return
          const scope = bridge.scope()
          if (!scope) {
            if (attempts < 15) {
              attempts += 1
              schedule(attemptMigration, 2000)
            }
            return
          }
          void migrateLegacyKeybindings(service, scope).then((result) => {
            if (cancelled || result.done) return
            if (attempts < 15) {
              attempts += 1
              schedule(attemptMigration, 2000)
            }
          })
        }
        attemptMigration()
      },
    })
    return () => {
      cancelled = true
      cancelProbe()
      disposeLegacy()
      disposeRegistration?.()
      disposeCatalog?.()
    }
  }, 'vscode-mode: official shortcuts')
  // 0.2.3 把 openPath 从客户端 workspaces 移到 host 侧：先探测真实宿主再安装，
  // 探测不到就不装（旧代码在此处会往服务上新建一个永远没人调用的死属性）。
  const openTarget = resolveOpenPathOwner(ctx)
  if (openTarget) {
    ctx.effect(() => installOpenPathRouter({
      target: openTarget,
      registry,
      selected: () => selected,
      context: openContext,
      logger: routeLogger,
    }), 'vscode-mode: file link routing')
  }
  // 0.1.3+ 会话文件链接主路径：dsh-client-ui-chat 的 openFile 直接调
  // remote.session.openWorkspacePath（session/openWorkspacePath RPC），绕开
  // workspaces.openPath；该 namespace 由 api-remotes 在 loader.await 后挂载，
  // 晚于本插件 apply，且旧版 DSH 可能整段不存在——不加 inject（避免旧版停等
  // 永不激活），改为定时探测有界重试（与侧栏服务探测同款节奏）。
  let remoteRetries = 0
  const retryRemoteOpen = (): void => {
    if (remoteOpenInstalled || remoteRetries >= 15) {
      if (!remoteOpenInstalled) log.warn('未探测到 remote.session.openWorkspacePath，0.1.3+ 会话文件链接路由未安装')
      return
    }
    remoteRetries += 1
    schedule(() => {
      if (remoteOpenInstalled) return
      const service = probeRemoteOpen(ctx)
      if (!service) {
        retryRemoteOpen()
        return
      }
      const disposer = patchRemoteOpen(service, { registry, selected: () => selected, context: openContext, logger: routeLogger })
      if (!disposer) {
        log.warn('remote.session 存在但 openWorkspacePath 不可补丁，会话文件链接路由未安装')
        return
      }
      remoteOpenInstalled = true
      ctx.effect(() => disposer, 'vscode-mode: remote file link routing')
      log.info('已安装 0.1.3+ 会话文件链接路由（remote.session.openWorkspacePath）')
    }, 2000)
  }
  retryRemoteOpen()

  // 官方主题跟随（DSH 0.1.5+）：ctx.theme 快照事件优先，其次明暗标记观察（observeScheme），
  // 都不可用时 theme.ts 的 detectColorScheme 兜底；统一广播 edrv:theme-change 触发 Monaco 主题重刷。
  const themeService = ctx.get('theme') as { getTheme?: () => unknown } | undefined
  const emitTheme = (): void => {
    const snapshot = typeof themeService?.getTheme === 'function' ? themeService.getTheme() : undefined
    window.dispatchEvent(new CustomEvent('edrv:theme-change', { detail: { scheme: schemeOfSnapshot(snapshot) } }))
  }
  ctx.effect(() => {
    if (!themeService || typeof ctx.on !== 'function') return undefined
    const disposer = ctx.on('theme/change', emitTheme)
    return typeof disposer === 'function' ? disposer : undefined
  }, 'vscode-mode: official theme event')
  ctx.effect(() => observeScheme(emitTheme), 'vscode-mode: theme attribute watch')
  emitTheme()

  // 中央「文件编辑」页签（旧形态回退）：类 VSCode 编辑器；侧边栏形态（官方/better-sidebar）可用时
  // 编辑器住侧边栏 Tab，本页签不注册（避免双实例：Monaco×2 + diff dock 每会话单源抢占）。
  const registerLegacyTab = (): (() => void) | null => {
    return registerSlotSafely(ctx, {
      name: 'conversation.view',
      id: 'edrv-editor',
      order: 5,
      label: () => t('slot.fileEditor'),
      inject: (sessionId: string) => ({ sessionId }),
    }, (props: unknown) => React.createElement(EditorView, Object.assign({}, props, { layout: 'tab', sideHint: SIDEBAR_INSTALL_CMD, schedule, addToConversation, sidebarPanels, outlineSources, fileMenuItems, officialMenus: menuBridge, forge, fileOpeners: registry, sessions })))
  }

  // 侧边栏三形态互斥切换：官方（DSH 0.1.5+）> better-sidebar（归档，仅旧版回退）> 中央页签。
  // officialDisposer / sideDisposer / legacyDisposer 任一时刻只保留其一（避免双实例 Monaco 抢占）。
  // ⚠️ 两个可选服务都可能晚于本插件就绪（better-sidebar bundle 1MB+ 后加载；官方服务旧 DSH
  // 不存在），一次性探测会误报——故启动后按 2s 间隔重试（窗口 ~30s）：每 tick 先探官方再探
  // better-sidebar；better-sidebar 先命中而官方后到时自动切换（官方优先），窗口结束仍未命中
  // 则保持中央页签回退。
  let officialDisposer: (() => void) | null = null
  let sideDisposer: (() => void) | null = null
  let legacyDisposer: (() => void) | null = null
  /** 窄屏对官方服务（openTab/openResource）的包装注销器。 */
  let narrowPatches: Array<() => void> = []
  let narrowPatchesInstalled = false

  /** 撤下宽屏三形态的注册（官方 > better-sidebar > 中央页签）。 */
  const disposeWideForms = (): void => {
    if (officialDisposer !== null) { officialDisposer(); officialDisposer = null }
    if (sideDisposer !== null) { sideDisposer(); sideDisposer = null }
    if (legacyDisposer !== null) { legacyDisposer(); legacyDisposer = null }
    setEnsureSideEditor(null)
    if (claimDisposer !== null) { claimDisposer(); claimDisposer = null }
  }

  /** 当前官方右侧栏里是否正显示本插件编辑页。 */
  const hasActiveOfficialEditor = (): boolean => {
    try { return officialService?.service.active?.()?.kind === OFFICIAL_TAB_KIND } catch { return false }
  }

  /** 当前已打开的官方页签清单（含非激活页签）；取不到时为空。 */
  const officialEditorTabs = (): readonly { tabId?: unknown; kind?: string; sessionId?: string }[] => {
    try {
      const service = officialService?.service as unknown as NarrowSidebarService | undefined
      const list = service?.openTabs?.getSnapshot?.()
      return Array.isArray(list) ? list : []
    } catch { return [] }
  }

  /** 是否存在任何官方编辑器页签——决定进出窄屏前是否需要等待保存。 */
  const hasOfficialEditorTabs = (): boolean => officialEditorTabs().some((tab) => tab.kind === OFFICIAL_TAB_KIND)

  /** 关闭当前会话的官方编辑器页签；跨会话页签留给对应会话面处理。 */
  const closeOfficialEditorTabs = (): void => {
    const service = officialService?.service as unknown as NarrowSidebarService | undefined
    if (!service || typeof service.close !== 'function') return
    const current = readSessionScope(ctx).sessionId
    for (const tab of officialEditorTabs()) {
      if (tab.kind !== OFFICIAL_TAB_KIND || !tab.tabId) continue
      if (!current || tab.sessionId !== current) continue
      try { service.close(tab.tabId) } catch { /* 已关闭或不可关闭时忽略 */ }
    }
    try {
      const active = service.active?.()
      if (active?.kind === OFFICIAL_TAB_KIND && active.id !== undefined) service.close(active.id)
    } catch { /* 无活动页签时忽略 */ }
  }

  /** 等待挂载中的编辑器写完未保存内容；失败时阻止形态切换。 */
  const flushForModeSwitch = async (): Promise<boolean> => {
    const result = await flushEditors()
    if (flushSucceeded(result)) return true
    log.warn('编辑器保存未完成，暂不切换窄屏/宽屏形态（' + (result.timedOut ? '超时' : result.failures.join(',')) + '）')
    return false
  }

  /** 窄屏下把打开请求送进主界面插件页，并确保离开其它主面板。 */
  const openNarrowEditor = (request: NarrowOpenDetail): boolean => {
    if (!narrow.getState().enabled) return false
    try { layoutService?.selectPanel?.(null) } catch { /* 无布局服务时忽略 */ }
    return narrow.openEditor(request)
  }

  /** 窄屏下接管官方 openTab/openResource：编辑器页签与可编辑文件都落到主界面。 */
  const installNarrowPatches = (): void => {
    if (narrowPatchesInstalled || !officialService) return
    narrowPatchesInstalled = true
    const service = officialService.service as unknown as {
      openTab?: (kind: string, options?: { params?: unknown }) => void
      openResource?: (address: string, options?: { params?: unknown }) => void
    }
    if (typeof service.openTab === 'function') {
      const originalOpenTab = service.openTab
      const wrappedOpenTab = (kind: string, options?: { params?: unknown }): void => {
        if (kind !== OFFICIAL_TAB_KIND) { originalOpenTab.call(service, kind, options); return }
        const params = options?.params
        const request = resolveNavOpen(params)
        const preview = (params as { preview?: boolean } | null | undefined)?.preview
        if (!request.path) { narrowActions.selectPage('plugin'); return }
        openNarrowEditor({ path: request.path, focusDiff: request.focusDiff, line: resolveNavLine(params), column: resolveNavColumn(params), preview })
      }
      try {
        service.openTab = wrappedOpenTab
        if (service.openTab === wrappedOpenTab) {
          narrowPatches.push(() => { if (service.openTab === wrappedOpenTab) service.openTab = originalOpenTab })
        }
      } catch { /* 只读服务保持原样 */ }
    }
    if (typeof service.openResource === 'function') {
      const originalOpenResource = service.openResource
      const wrappedOpenResource = (address: string, options?: { params?: unknown }): void => {
        const parsed = parseOfficialFileAddress(address)
        if (!parsed || !shouldClaimFileAddress(parsed)) { originalOpenResource.call(service, address, options); return }
        const current = readSessionScope(ctx).sessionId
        const params = options?.params
        const preview = (params as { preview?: boolean } | null | undefined)?.preview
        const sessionId = parsed.sessionId ?? current
        openNarrowEditor({ path: parsed.path, line: resolveNavLine(params), column: resolveNavColumn(params), preview, ...(sessionId ? { sessionId } : {}) })
      }
      try {
        service.openResource = wrappedOpenResource
        if (service.openResource === wrappedOpenResource) {
          narrowPatches.push(() => { if (service.openResource === wrappedOpenResource) service.openResource = originalOpenResource })
        }
      } catch { /* 只读服务保持原样 */ }
    }
  }

  /** 撤下窄屏对官方服务的包装，恢复宽屏动态面板行为。 */
  const disposeNarrowPatches = (): void => {
    narrowPatchesInstalled = false
    for (const dispose of narrowPatches.splice(0)) {
      try { dispose() } catch { /* 收尾失败不阻断 */ }
    }
  }

  const installOfficialForm = (restoreTab = true): void => {
    const official = officialService
    if (officialDisposer !== null || !official) return
    if (sideDisposer !== null) { sideDisposer(); sideDisposer = null }
    if (legacyDisposer !== null) { legacyDisposer(); legacyDisposer = null }
    const outcome = installOfficial({
      tabs: official.tabs,
      service: official.service,
      slots: ctx.slots,
      renderTab: officialRenderTab,
      title: () => t('slot.fileEditor'),
      guide: {
        title: () => t('guide.title'),
        description: () => t('guide.description'),
      },
    })
    if (outcome === null) {
      // 官方类型注册失败（API 变更等）：撤下官方标记，回退旧形态链
      officialService = undefined
      applyWideForm()
      return
    }
    const extraCleanups: Array<() => void> = []
    officialDisposer = ctx.effect(() => () => {
      if (typeof outcome === 'function') outcome()
      for (const cleanup of extraCleanups.splice(0)) {
        try { cleanup() } catch { /* 形态撤下时的清理失败不阻断切换 */ }
      }
    }, 'vscode-mode: official sidebar editor tab')
    // 编辑 Tab 展开/激活态按工作区落 localStorage（镜像层写穿 host，重启/换端口后仍在）：
    // 冷启动据此自动回到上次的编辑 Tab；官方 openTab 幂等，已激活时不重复调用。
    setEditorTabScope(() => {
      const scope = readSessionScope(ctx)
      return workspaceScopeOf(scope.cwd, scope.sessionId)
    })
    const restoreActiveTab = (): void => {
      const saved = readSavedTab()
      const active = isEditorTabActive()
      reportUiStateEvent('编辑 Tab 恢复：本地存档=' + String(saved) + '、当前激活=' + String(active))
      if (!active && saved) markEditorActive(true)
      restoreEditorTab(official.service, schedule)
    }
    if (restoreTab) {
      restoreActiveTab()
      // 换 origin 时本地 localStorage 为空：镜像回填完成后重判一次，迟到的回填同样能恢复编辑 Tab
      const offHydration = onUiStateReady(restoreActiveTab)
      if (typeof offHydration === 'function') extraCleanups.push(offHydration)
    }
    // 官方打开器（下拉「官方侧边栏」选项）+ 原生打开 handler：随官方形态一起撤下，重进不重复注册。
    if (typeof official.service.openResource === 'function') {
      const offOpener = registry.register(officialSidebarOpener(official.service))
      if (typeof offOpener === 'function') extraCleanups.push(offOpener)
      setNativeOpenHandler((path) => {
        // 旧版/无官方 HTML 渲染器：不调 openResource，回退本插件文本编辑。
        if (isHtmlPath(path) && !hasOfficialHtmlPreview()) return false
        const scope = readSessionScope(ctx)
        if (!scope.sessionId) return false
        official.service.openResource?.(buildFileAddress(path, scope.sessionId))
        return typeof official.service.openResource === 'function'
      })
      extraCleanups.push(() => setNativeOpenHandler(null))
    }
    syncFileClaim()
  }
  const applyWideForm = (restoreTab = true): void => {
    if (officialService) {
      installOfficialForm(restoreTab)
      return
    }
    if (sideService) {
      if (sideDisposer !== null) return
      if (officialDisposer !== null) { officialDisposer(); officialDisposer = null }
      if (legacyDisposer !== null) { legacyDisposer(); legacyDisposer = null }
      sideDisposer = ctx.effect(() => installSideEditor({
        service: sideService as NonNullable<typeof sideService>,
        renderTab: (props: Record<string, unknown>) => React.createElement(SideEditorTab, Object.assign({}, props, { schedule, addToConversation, sidebarPanels, outlineSources, fileMenuItems, officialMenus: menuBridge, forge, fileOpeners: registry, sessions })),
        activeSession: () => {
          const scope = readSessionScope(ctx)
          if (!scope.sessionId) return undefined
          return { sessionId: scope.sessionId, cwd: scope.cwd }
        },
        registerLegacyFallback: registerLegacyTab,
      }), 'vscode-mode: sidebar editor tab')
      return
    }
    if (legacyDisposer !== null) return
    if (officialDisposer !== null) { officialDisposer(); officialDisposer = null }
    if (sideDisposer !== null) { sideDisposer(); sideDisposer = null }
    setEnsureSideEditor(null)
    legacyDisposer = registerLegacyTab()
  }

  /** 形态交接令牌：连续跨断点时只让最后一次生效。 */
  let narrowSwitchSeq = 0
  /** 正在等待保存的交接目标；跨断点回到当前形态时要让它作废。 */
  let narrowTransitionTarget: boolean | null = null
  /** 落盘失败后的有界重试次数。 */
  let narrowFlushRetries = 0

  /** 保存失败后等一拍重试形态选择，避免界面卡在与宽度不符的旧形态。 */
  const armFlushRetry = (): void => {
    if (narrowFlushRetries >= 2) return
    narrowFlushRetries += 1
    schedule(() => {
      const want = canUseNarrowMode(narrowQuery?.matches === true, layoutService !== undefined, officialService !== undefined)
      if (want !== narrow.getState().enabled) applySideForm()
    }, 1500)
  }

  /** 窄屏 ↔ 宽屏形态切换：先落盘，再撤旧形态注册，最后挂新形态。 */
  const syncNarrowTransition = async (want: boolean): Promise<void> => {
    const seq = ++narrowSwitchSeq
    narrowTransitionTarget = want
    try {
      const state = narrow.getState()
      if (want === state.enabled) return
      if (want) {
        if (hasOfficialEditorTabs() || isEditorTabActive()) {
          const flushed = await flushForModeSwitch()
          if (!flushed) { if (seq === narrowSwitchSeq) armFlushRetry(); return }
          if (seq !== narrowSwitchSeq) return
        }
        if (seq !== narrowSwitchSeq) return
        narrowFlushRetries = 0
        // 保存等待期间可能已切走/关闭编辑页，提交前重新读取活动态。
        const hadActiveEditor = hasActiveOfficialEditor()
        closeOfficialEditorTabs()
        disposeWideForms()
        narrow.setEnabled(true, { page: hadActiveEditor ? 'plugin' : 'conversation', pluginMounted: hadActiveEditor })
        installNarrowPatches()
        setEnsureSideEditor((path, focusDiff) => openNarrowEditor({ path, focusDiff }))
        log.info('进入窄屏模式：插件页改为主界面顶部切换（不注册右侧栏页签）')
        return
      }
      if (state.pluginMounted || isEditorTabActive()) {
        const flushed = await flushForModeSwitch()
        if (!flushed) { if (seq === narrowSwitchSeq) armFlushRetry(); return }
        if (seq !== narrowSwitchSeq) return
      }
      if (seq !== narrowSwitchSeq) return
      narrowFlushRetries = 0
      // 保存等待期间用户可能已切回对话，按最新页面决定是否恢复官方编辑页签。
      const wasPlugin = narrow.getState().page === 'plugin'
      disposeNarrowPatches()
      narrow.setEnabled(false)
      setEnsureSideEditor(null)
      markEditorActive(wasPlugin)
      applyWideForm(wasPlugin)
      log.info('退出窄屏模式：恢复官方侧边栏形态')
    } finally {
      if (seq === narrowSwitchSeq) narrowTransitionTarget = null
    }
  }

  /** 形态选择入口：宽度、服务变化与初始装配都走这里。 */
  const applySideForm = (): void => {
    const want = canUseNarrowMode(narrowQuery?.matches === true, layoutService !== undefined, officialService !== undefined)
    const enabled = narrow.getState().enabled
    if (want !== enabled) {
      if (narrowTransitionTarget !== want) void syncNarrowTransition(want)
      return
    }
    // 保存等待期间跨回当前形态：作废在途交接，避免旧目标稍后落地。
    if (narrowTransitionTarget !== null && narrowTransitionTarget !== want) {
      narrowSwitchSeq += 1
      narrowTransitionTarget = null
    }
    if (enabled) return
    applyWideForm(true)
  }
  applySideForm()
  // 跨过宽度分界（含横竖屏切换）时重新选择形态。
  ctx.effect(() => {
    if (!narrowQuery || typeof narrowQuery.addEventListener !== 'function') return undefined
    const onChange = (): void => { applySideForm() }
    narrowQuery.addEventListener('change', onChange)
    return () => { narrowQuery.removeEventListener('change', onChange) }
  }, 'vscode-mode: narrow breakpoint')
  // 订阅 DSH 主面板选择：其它全页面打开时让顶部切换栏，回到对话后恢复；layout 晚到时有界重试。
  ctx.effect(() => {
    let disposed = false
    let stop: (() => void) | null = null
    let attempts = 0
    const attach = (): void => {
      if (disposed || stop !== null) return
      layoutService = layoutService ?? detectNarrowLayout(ctx)
      // layout 服务存在但暂未带 panelInfo 时也要先启用窄屏形态。
      if (layoutService && narrowQuery?.matches === true) applySideForm()
      const info = layoutService?.panelInfo
      if (info && typeof info.subscribe === 'function') {
        const sync = (): void => {
          try { narrow.setPanelActive(Boolean(info.getSnapshot?.()?.activePanelId)) } catch { /* 订阅面异常忽略 */ }
        }
        sync()
        const off = info.subscribe(sync)
        stop = typeof off === 'function' ? off as () => void : () => {}
        if (narrowQuery?.matches === true) applySideForm()
        return
      }
      attempts += 1
      if (attempts < 15) schedule(attach, 2000)
    }
    attach()
    return () => { disposed = true; stop?.() }
  }, 'vscode-mode: narrow panel visibility')
  let sideRetries = 0
  const retrySideService = (): void => {
    if (officialService !== undefined || sideRetries >= 15) return
    sideRetries += 1
    schedule(() => {
      if (officialService !== undefined) return
      officialService = detectOfficial(ctx)
      if (officialService !== undefined) {
        log.info('检测到官方右侧 Sidebar（DSH 0.1.5+），切换官方侧边栏编辑形态')
        applySideForm()
        return
      }
      if (sideService === undefined) {
        sideService = detectSidebarService(ctx)
        if (sideService !== undefined) {
          log.info('检测到 ' + SIDEBAR_PLUGIN + '，切换侧边栏编辑形态（官方未探测到，后续仍优先官方）')
          applySideForm()
        }
      }
      retrySideService()
    }, 2000)
  }
  retrySideService()

  // 官方 MCP（DSH >= 0.2.3-alpha.3）：一份共享状态轮询器同时喂设置页与会话行；
  // 闸门探测先起步，晚到的结论经 subscribeOfficialMcp 通知已经挂上的界面。
  const officialStore = officialMcpState()
  ctx.effect(() => () => officialStore.dispose(), 'vscode-mode: official mcp status')
  void loadOfficialMcp()

  // 会话行 MCP 标记与悬浮详情：官方接管读官方台账，否则读插件自管的项目 MCP。
  ctx.effect(() => mountSessionMcp(ctx, officialStore), 'vscode-mode: session MCP status')

  // 对话输入框上方差异 dock：普通对话显示单文案按钮，文件编辑页由 EditorView 隐藏
  registerSlotSafely(ctx, {
    name: 'conversation.input.dock',
    id: 'edrv-diff-dock',
    order: 30,
    label: () => t('slot.diff'),
    inject: (sessionId: string) => ({ sessionId }),
  }, (props: unknown) => React.createElement(ConversationDiffDock, Object.assign({}, props)))

  // header 差异角标：仅当前工作区存在差异时渲染
  registerSlotSafely(ctx, { name: 'conversation.session.header.utilities', id: 'edrv-diff-badge', order: 90, label: () => t('slot.diff') },
    (props: unknown) => React.createElement(DiffBadge, Object.assign({}, props)))

  // header 会话体积指示器：当前会话持久化体积，超阈值提示新开会话（性能优化）
  registerSlotSafely(ctx, { name: 'conversation.session.header.utilities', id: 'edrv-perf-size', order: 89, label: () => t('slot.sessionSize') },
    (props: unknown) => React.createElement(PerfSizeBadge, Object.assign({}, props, { sessions })))

  // 设置页中的 VSCodeMode 专属页签：Agent 配置内置 MCP / 规则 / AI 配置二级工具栏；
  // MCP 保留官方连接器入口与只读状态，规则与侧边栏共用中央规则库界面。
  registerSlotSafely(ctx, {
    name: 'settings.section',
    id: 'vscode-mode',
    order: 30,
    label: () => t('slot.settings'),
  }, (ownerProps: unknown) => React.createElement(SettingsContext.Provider, { value: bridge.scope() }, React.createElement(McpSettings, {
    openerRegistry: registry,
    getMcpSession: () => readSessionScope(ctx).sessionId,
    getCurrentWorkspacePath: () => readSessionScope(ctx).cwd,
    // 快捷键统一走 DSH 官方配置：通用页只提供「打开官方快捷键配置」入口。
    // 服务运行时探测（自愈）：旧版 DSH 无该服务时按钮给出手动打开方式。
    getShortcuts: () => detectShortcuts(ctx),
    // 设置面板自己给的离开动作：跳官方连接器前先关掉设置，避免两层面板叠着。
    close: (ownerProps as { close?: () => void } | undefined)?.close,
    getOfficial: officialMcpView,
    onOfficialChange: subscribeOfficialMcp,
    officialStore,
    openConnectors: () => openConnectors(ctx),
  })))

  registerSlotSafely(ctx, { name: 'settings.section.icon', id: 'vscode-mode', order: 30 },
    (input: unknown) => {
      const props = input as { size?: number; active?: boolean }
      return React.createElement(IconCodeOutline16 as React.ComponentType<{ size?: number; className?: string }>, {
        size: props.size ?? 16, className: props.active ? 'edrv-settings-active' : undefined,
      })
    })

  // 快捷菜单悬浮按钮：挂在 shell.overlay（全框浮层，层本身 click-through，条目自己接管指针）。
  // 旧版 DSH 没有该槽时 slots.inject 会一直等待而不报错——按钮自然不出现即为「不支持」，
  // 因此这里不做版本号判断，只按能力探测。
  ctx.effect(() => {
    const dispose = registerSlotSafely(ctx, {
      name: 'shell.overlay',
      id: 'edrv-quick-menu',
      order: 120,
      label: '快捷菜单',
    }, () => React.createElement(QuickMenuLauncher, { host: quickMenuHost }))
    return () => {
      dispose?.()
      void quickMenuHost.store.flushLauncher()
    }
  }, 'vscode-mode: quick menu launcher')

  // 窄屏壳层：顶部「对话 / 插件」切换栏与主区域插件页（未启用时组件返回 null）。
  ctx.effect(() => {
    const dispose = registerSlotSafely(ctx, {
      name: 'shell.overlay',
      id: 'edrv-narrow-shell',
      order: 130,
      label: '窄屏模式',
    }, () => React.createElement(NarrowShell, {
      source: narrow.source,
      scope: narrowScopeSource,
      actions: narrowActions,
      renderEditor: (context: { visible: boolean; sessionId?: string; cwd?: string }) => React.createElement(EditorView, {
        key: context.sessionId ?? 'narrow',
        sessionId: context.sessionId,
        layout: NARROW_LAYOUT,
        visible: context.visible,
        schedule,
        addToConversation,
        sidebarPanels,
        outlineSources,
        fileMenuItems,
        officialMenus: menuBridge,
        forge,
        fileOpeners: registry,
        sessions,
      }),
      onEditorShown: narrow.markEditorShown,
    }))
    return () => { dispose?.() }
  }, 'vscode-mode: narrow shell')

  // 输入框顶部技能按钮：挂会话级浮层槽，只读取当前会话真实可用的技能。
  ctx.effect(() => {
    const dispose = registerSlotSafely(ctx, {
      name: 'conversation.input.overlay',
      id: 'edrv-skill-picker',
      order: 20,
      label: '技能选择',
    }, (props: unknown) => {
      const sessionId = (props as { sessionId?: string } | undefined)?.sessionId
      return React.createElement(SkillPicker, { host: skillPickerHost, sessionId })
    })
    return () => { dispose?.() }
  }, 'vscode-mode: composer skill picker')

  // 新会话首屏：官方工作区/模式那一行留了列表槽，技能按钮进这一行，不再另占卡片顶部。
  ctx.effect(() => {
    const dispose = registerSlotSafely(ctx, {
      name: 'conversation.hero.options',
      id: 'edrv-skill-picker-hero',
      order: 20,
      label: '技能选择',
    }, (props: unknown) => {
      const sessionId = (props as { sessionId?: string } | undefined)?.sessionId
      return React.createElement(SkillPicker, { host: skillPickerHost, sessionId, placement: 'hero-row' })
    })
    return () => { dispose?.() }
  }, 'vscode-mode: hero skill picker')

  // 切换会话/工作区后重算绑定状态（规则与技能都跟会话可见性有关）
  ctx.effect(() => subscribeScope(ctx, () => {
    void quickMenuHost.store.refreshBindings(true)
  }), 'vscode-mode: quick menu scope refresh')

  // 卸载收尾（G4，DSH 0.1.6-alpha.2 起支持运行时卸载/重载）：
  // 注销挂在存活的 window.monaco 上的全部 Monaco provider 并复位模块状态。
  // 不做会导致重载后重复注册（补全/跳转/hover 各翻倍）与陈旧开关残留。
  ctx.effect(() => () => {
    setPanelImport()
    try { disposeSnippets() } catch { /* 卸载异常不得阻断其余清理 */ }
    try { disposeLaunchJson() } catch { /* 同上 */ }
    try { disposeAiInline() } catch { /* 同上 */ }
    try { disposeLsp() } catch { /* 同上 */ }
    // 原生打开范围复位回默认集（handler 解绑已由其自身 ctx.effect disposer 承担）
    try { resetNativeOpen() } catch { /* 同上 */ }
  }, 'vscode-mode: monaco providers teardown')

  // 会话晚到补试：冷启动早期 `sessions` 未就绪时 host 答「会话不存在」，首次水合会失败重试；
  // 作用域变化（sid→ws）后同样补一次，保证界面状态尽早回填。
  ctx.effect(() => subscribeScope(ctx, () => {
    if (!uiStateSettled()) void hydrateUiState()
  }), 'vscode-mode: ui state rehydrate')

  // 争取「回填先于界面首次读 localStorage」：宿主若 await 本 apply，此处等到水合结束（或 1.2s 超时兜底）。
  // 失败/超时不抛：镜像内部自带重试与结束事件，界面侧还有迟到回填重跑。
  try {
    await Promise.race([
      hydrateUiState(),
      new Promise<void>((resolve) => { schedule(() => resolve(), 1200) }),
    ])
  } catch (error) { /* 水合失败已在镜像内降级 */ }
  reportUiStateEvent('客户端装配完成：水合' + (uiStateSettled() ? '已结束' : '仍在进行（界面稍后重跑恢复）'))
}

/**
 * 装配会话行的 MCP 标记与悬浮详情：官方接管读官方台账，否则读插件自管的项目 MCP。
 * 官方结论是异步的（启动期 RPC），所以两套槽在结论到达后才注册；卸载时取消并释放。
 * @author ddj 2026年11月30号
 * @param ctx 客户端上下文
 * @param officialStore 官方 MCP 状态轮询器
 * @returns 释放函数
 */
function mountSessionMcp(ctx: any, officialStore: OfficialMcpState): () => void {
  // 0.2.3-alpha.3 起 MCP 一律由官方管理：会话行只显示官方台账的健康摘要。
  void loadOfficialMcp()
  const icon = registerSlotSafely(ctx, { name: 'sidebar.session.row.leading', id: 'edrv-mcp-status', order: 20 },
    () => React.createElement(OfficialMcpIcon, { store: officialStore }))
  const hover = registerSlotSafely(ctx, { name: 'sidebar.session.row.hover', id: 'edrv-mcp-detail', order: 20 },
    () => React.createElement(OfficialMcpDetail, { store: officialStore }))
  return () => { icon?.(); hover?.() }
}

/**
 * 打开插件页主列表（官方连接器的入口页）；宿主没有该导航服务时返回 false，由界面给手动路径。
 * @author ddj 2026年11月30号
 * @param ctx 客户端上下文
 * @returns 是否真的发起了跳转
 */
function openConnectors(ctx: any): boolean {
  const navigation = ctx.get('pluginNavigation') as { openList?: () => void } | undefined
  if (typeof navigation?.openList !== 'function') return false
  try {
    navigation.openList()
    return true
  } catch {
    return false
  }
}
