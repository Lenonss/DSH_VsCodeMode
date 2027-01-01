// @ts-nocheck
/**
 * dsh-vscode-mode client — EditorView：中央 VSCode 式文件编辑器（编排层）。
 * 迁移自原 src/client/index.ts 的 EditorView，语义不改；差异自绘已抽到 monaco/diffRender。
 * 职责：页签/QuickOpen/Monaco 编辑器/差异审查（DiffBox/Launcher/Badge 事件装配）/状态栏/自动保存。
 * 状态作用域：页签/视图状态/侧边栏/展开树等 UI 状态按工作区作用域（cwd）隔离，
 * 同一工作区切换对话恢复同一份状态；无 cwd 会话回退按会话隔离（scopeStore）。
 * 作者 ddj 2026-08-20
 */
import React from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { EditorPane, EditorSplit, PassiveEditor, GroupPathbar } from './EditorPane.js'
import { FloatingEditor } from './FloatingEditor.js'
import { LargeTextView } from './LargeTextView.js'
import { TextCompatPanel } from './TextCompatPanel.js'
import { CompatTextView } from './CompatTextView.js'
import { probeText, repairText, undoRepair } from '../textCompat.js'
import { FloatingWindow } from './FloatingWindow.js'
import { createLayout, parseLayout, syncTabs, ownerOf, focusGroup, moveTab, returnGroup, GROUP_LIMIT, MAIN_GROUP } from '../state/editorLayout.js'
import { createTabDrag, hitTarget } from '../tabDrag.js'
import { createDocStore } from '../state/documentStore.js'
import { useOpenReceipt } from '../useOpenReceipt.js'
import { acceptsLoad, receiptErrorFor, receiptPath, receiptReadyFor, receiptTabPath } from '../receiptState.js'
import { bindPanelCommand } from '../panelCommands.js'
import { dbg, isDebug, rpc } from '../rpc.js'
import { refreshFeed, subscribeErrors, subscribeRecords } from '../state/recordsFeed.js'
import { subscribeReview, refreshReview } from '../state/reviewFeed.js'
import { runUndoAll } from '../reviewBatch.js'
import { runKeepAll } from '../reviewKeepAll.js'
import { toastDom } from '../externalOpen.js'
import { ReviewAllConfirm } from './ReviewAllConfirm.js'
import { reviewRegions } from '../../shared/reviewRegions.js'
import { applyPlacements, relocateTargets } from '../../shared/reviewRelocate.js'
import { PENDING_PREFIX } from '../../shared/pendingReview.js'
import { coveredPathKeys, diffPathKey, diffSummary, reviewPathOf } from '../state/diffSummary.js'
import { emitFileChanged, emitRefresh } from '../events.js'
import { handleCopyAsRef } from '../refCopy.js'
import { attachRefIntake } from '../refIntake.js'
import { featurePrefs } from '../featurePrefs.js'
import { FLUSH_ALL_EVENT } from '../editorFlush.js'
import { langOf, loadMonaco, snippetLanguageOf } from '../monaco/loader.js'
import { bindEditActions, runEditAction } from '../monaco/editActions.js'
import { addReloadGuard } from '../pageReload.js'
import { clearViewMem, dataUrlOf, isImagePath, isSvgPath } from '../imagePreview.js'
import { createImageViewer } from '../imageViewer.js'
import { isMarkdownPath } from '../markdownPreview.js'
import { hasOfficialHtmlPreview, isHtmlPath } from '../htmlPreview.js'
import { HtmlPlanPanel } from '../htmlPlan/HtmlPlanPanel.js'
import { HtmlResultPanel } from '../htmlResult/HtmlResultPanel.js'
import { TestCheckPanel } from '../testCheck/TestCheckPanel.js'
import { isExcelPath } from '../excel/model.js'
import { isUniverPath, isOfficePath } from '../../shared/univer.js'
import { routesUniver } from '../univer/routing.js'
import { UniverHost, useUniver } from '../univer/UniverHost.js'
import { excelState, loadExcel, allowClose, releaseExcel, renameExcel, unsafeExcel, notifyExcel } from '../excel/controller.js'
import { ExcelHost } from '../excel/ExcelHost.js'
import { setActiveEditorPath } from '../activePathStore.js'
import { MarkdownPanel } from '../md/mdPanel.js'
import { isPlanPath, planDocument } from '../planState.js'
import { MarkdownText, MarkdownDelegateProvider } from '@deepseek-ai/dsh-client-ui-primitives'
import { isComponentType } from '../md/componentType.js'
import { base64ToBytes, bytesToBase64, isPdfPath } from '../pdfPreview.js'
import { inNativePath, tryNativeOpen } from '../nativeOpenStore.js'
import { clearPendingNav, putPendingNav, readPendingNav } from '../pendingNav.js'
import { readBinaryPreview } from '../../shared/rpc.js'
import { monacoHint } from '../loadFailure.js'
import {
  clearBaseline,
  clearReadVersion,
  clearSync,
  markReadVersion,
  readSync,
  recordBaseline,
  type SyncFlag,
} from '../watchDecision.js'
import { useFileWatch } from './useFileWatch.js'
import { createPdfPanel } from '../pdf/pdfPanel.js'
import { isModelPath, modelFormatOf } from '../../shared/modelPreview.js'
import { isMediaPath, mediaInfoOf, mediaUrlOf } from '../../shared/mediaPreview.js'
import { mountModel } from '../model/mountModel.js'
import { mountMedia } from '../media/mountMedia.js'
import { SvnDiffPanel } from './SvnDiffPanel.js'
import { applyOfficial, editorFont, registerThemes, themeNameOf } from '../monaco/theme.js'
import { createDiffRenderer } from '../monaco/diffRender.js'
import { ST, callIdAttr, noopHunk, summarize } from '../state/records.js'
import { diffRegions } from '../state/regions.js'
import { goneStateOf, missingBatch, missingRegion } from '../missingReview.js'
import { QuickOpen } from './QuickOpen.js'
import { attachHorizontalWheel } from './horizontalWheel.js'
import { CommandPalette } from './CommandPalette.js'
import { closeCommandPalette } from '../commandPaletteStore.js'
import { DiffLauncher } from './DiffLauncher.js'
import { SidebarView } from '../sidebar/SidebarView.js'
import { clearDiffDock, dockInLayout, publishDiffDock } from '../diffDockStore.js'
import { DiffBox } from './DiffBox.js'
import { displayDiffTotal, editorDockMode } from '../diffDock.js'
import { editorHeight } from '../editorLayout.js'
import { revealInExplorer as revealPathInExplorer } from '../fileReveal.js'
import { setSidePending, SIDEBAR_INSTALL_CMD } from '../sidebarBridge.js'
import { createViewKeeper } from '../state/editorViewState.js'
import { mdPreviewLoad, mdPreviewSave } from '../state/mdPreviewCache.js'
import { onUiStateReady, reportUiStateEvent, uiStateSettled } from '../state/uiStatePersist.js'
import { migrateScopedKeys, workspaceScopeOf } from '../state/scopeStore.js'
import { modelsForScope, rememberModel, retainModels } from '../state/modelCache.js'
import { clearModelWarmer, setModelWarmer } from '../state/modelWarmer.js'
import { navSelectRangeOf } from '../navHighlight.js'
import { sameTextIgnoreEol } from '../../shared/lineEndings.js'
import { chordOf, useKeybindingsVersion } from '../keybindings.js'
import { getSidebarMinWidth } from '../sidebarMin.js'
import { navHistoryFor } from '../navHistory.js'
import { navStateLoad, navStateSave } from '../state/navStateCache.js'
import { applyRecentOpen, markRecentOpen, recentOpenOf } from '../state/recentOpen.js'
import { statusOfAdd } from '../addToConversation.js'
import { setSearchScope, setSearchSeed } from '../searchSeed.js'
import { CACHE_KEY } from '../paths.js'
import { runGoToDefinition, runFindReferences, hideReferencesOverlay, bindLuaKeyRefs } from '../monaco/lsp/providers.js'
import { isLuaTypeSlot } from '../monaco/lsp/keywords.js'
import { bindLspUnderline } from '../monaco/lsp/underline.js'
import { onLspProgress, refreshStatus, setSession as setLspSession } from '../monaco/lsp/index.js'
import { setupAiInline, trackAiEditor, aiInlineEnabled } from '../ai/inlineProvider.js'
import { SnippetsPicker } from './SnippetsPicker.js'
import { invalidateSnippets, setSnippetsSession, setupSnippets } from '../snippets/provider.js'
import { setupLaunchJson, prefetchSnippets } from '../dap/launchSnippetProvider.js'
import { findArrayPos, LAUNCH_JSON_RE } from '../dap/launchInsert.js'
import {
  absoluteOf, ancestorDirsOf, applyClose, baseNameOf, closeAll, closeOthers, closeRight, closeSaved,
  evictPlan, insertTab, isTreeRevealable, normalizeTabs, pickActive, relativeOf, remapPathOf, tabPathOf, togglePin,
} from '../tabActions.js'
import { getMaxOpenEditors } from '../editorLimit.js'
import { buildTabMenu } from '../tabMenu.js'
import { ensureSvnChanges, ensureSvnStatus, getSvnChanges, getSvnStatus, refreshSvnChanges, svnAdd, svnChangeMapOf, svnDiffBase, svnDiffLocalPair, svnEditorActions, svnRevert, svnTortoise } from '../svnStatus.js'
import { ensureSvnLog, getSvnLog, refreshSvnLog, svnDiffPair, svnDiffRev, svnDiffWorking, svnLogKeyOf, svnLogLoadedLimit, svnLogTruncated, svnWcRev, SVN_LOG_SHOW_ALL_LIMIT } from '../svnLog.js'
import { runSvnAction } from '../svnActions.js'
import { dshTrace } from '../svnStore.js'
import { SVN_ACTION_BY_ID, svnActionsFor } from '../../shared/svnActions.js'
import { isSvnDiffable } from '../../shared/svn.js'
import type { SvnAction } from '../../shared/svn.js'
import { createSaveTimer } from '../saveDebounce.js'
import { ContextMenu } from './ContextMenu.js'
import { promptName } from './PromptDialog.js'
import { openWithDialog } from '../openWithDialog.js'
import { copyText as copyClipText } from '../copyText.js'
import { SvnLogDialog } from './SvnLogDialog.js'
import { SvnCommitDialog } from './SvnCommitDialog.js'
import { SvnUpdateDialog } from './SvnUpdateDialog.js'
import { sameUpdateOwner, updateDone } from './svnUpdateModel.js'
import { IconRefreshOutline16 } from './icons.js'
import { SvnPatchDialog } from './SvnPatchDialog.js'
import { SvnSumDialog } from './SvnSumDialog.js'
import { LogDialog } from './LogDialog.js'
import { dapStore } from '../dap/store.js'
import { bpDisabledLinesOf, bpLinesOf } from '../dap/breakpoints.js'
import { applyBpDecorations, setEditingLine, setHintLine, setPausedLine } from '../dap/decorate.js'
import { hintLineFor } from '../dap/hintLine.js'
import { createBpWidget } from '../dap/BpWidget.js'
import { buildBpMenu } from '../dap/bpMenu.js'
import { clampToolbarPosition, loadToolbarPosition, saveToolbarPosition } from '../dap/toolbarDrag.js'
import { editorModelPathOf } from '../dap/modelPath.js'
import { dapTrace } from '../dap/trace.js'
import { isSessionMissingError, sessionErrorText, sessionMissingDetail, sessionMissingTitle } from '../sessionError.js'
import { emptyTextReview, officialDownView, SESSION_DOWN_NOTICE, SIDECAR_KEEP_DONE } from '../reviewBar.js'

/** 官方差异读取失败前缀：仅用于清理同源陈旧错误，不吞并保存类错误。@author ddj 2026年10月27号 */
const REVIEW_LOAD_ERROR = '官方差异读取失败：'

/**
 * 只在 Lua 注解类型槽开启注释自动建议；跨文件/离开类型槽立即恢复默认。
 * @author ddj 2026年09月24号
 * @param ed 当前 Monaco 编辑器
 * @param monaco Monaco API（读取 quickSuggestions 枚举）
 */
function syncTypeSuggest(ed, monaco) {
  const model = ed.getModel()
  const position = ed.getPosition()
  const typeSlot = model?.getLanguageId() === 'lua' && position
    && isLuaTypeSlot(model, position, model.getWordUntilPosition(position))
  const options = ed.getOption(monaco.editor.EditorOption.quickSuggestions)
  const comments = typeSlot ? 'on' : 'off'
  if (options.comments === comments) return
  ed.updateOptions({ quickSuggestions: { ...options, comments } })
}

/** 日志弹窗每次加载条数（「加载更多」按此步长递增；上限由 host 的 SVN_LOG_SHOW_ALL_CAP 约束）。 */
const SVN_LOG_PAGE = 100
/** Stable Markdown chrome for virtual plans; content stays in session-local memory. */
const PLAN_MD_LABELS = { code: { copyLabel: '复制', copiedLabel: '已复制' }, footnotes: '脚注' }

/**
 * 日志弹窗状态 → 取数选项（P1-4/P1-5/P1-6：soc/mrg/range 与状态层键保持同源）。
 * @author ddj 2026年09月17号 / 2026年09月18号
 * @param svnLog 日志弹窗状态（null = 关闭）
 * @returns 状态层取数选项
 */
function svnLogOptsOf(svnLog) {
  if (!svnLog) return {}
  return { stopOnCopy: svnLog.soc === true, showMerged: svnLog.merged === true, range: svnLog.range ?? null }
}

/**
 * 工作区相对路径 → 所在目录相对路径（W2-2 目录对比的默认目标；无目录 = 工作副本根）。
 * @author ddj 2026年09月20号
 * @param relPath 工作区相对路径（可空）
 * @returns 目录相对路径（'' = 工作副本根）
 */
function dirOfRel(relPath) {
  const value = String(relPath ?? '').replace(/\\/g, '/')
  const cut = value.lastIndexOf('/')
  return cut > 0 ? value.slice(0, cut) : ''
}

/** 二进制通道回退日志的一次性闸（整页仅报一次，避免每次读图/读 PDF 刷屏）。 */
let binFallbackLogged = false

/**
 * 二进制通道回退的一次性诊断日志：readBinaryPreview 本次尝试过新通道并失败时上报。
 * 有效期：随页面生命周期仅一条；dbg 本身受诊断开关控制（关=零输出零落盘）。
 * @author ddj 2026年09月22号
 * @param sid 会话 id
 * @param out readBinaryPreview 统一结果（带 probed 才说明本次尝试过新通道）
 */
const noteBinFallback = (sid, out) => {
  if (binFallbackLogged || !out?.probed) return
  binFallbackLogged = true
  dbg(sid, 'edrv.readBinary 不可用（host 未接线/旧版或网络失败），已回退 base64', 'debug')
}

/**
 * 从 Monaco 语言目录取可选语言 id 列表（代码片段新建时的语言下拉来源）。
 * 旧版 Monaco / 目录不可读时返回 undefined，由调用方回落 shared 的内置常量。
 * @author ddj 2026年09月10号
 * @param monaco window.monaco（可能未加载）
 * @returns 语言 id 数组或 undefined
 */
function snippetLanguageIds(monaco) {
  try {
    const languages = monaco?.languages?.getLanguages?.()
    if (!Array.isArray(languages) || !languages.length) return undefined
    return languages
      .map((item) => (item && typeof item.id === 'string' ? item.id : ''))
      .filter(Boolean)
  } catch (error) {
    return undefined
  }
}

/**
 * @private
 * @author ddj 2026年12月16日
 * @description: 轻量内容指纹：只用于区分同一条记录在不同文件内容下的 AI 定位请求。
 * @param text 当前文件全文
 * @returns 长度与 32 位 FNV-1a 指纹
 */
function contentStampOf(text) {
  let hash = 2166136261
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return text.length + ':' + (hash >>> 0).toString(36)
}

/**
 * 中央编辑区：文件页签（脏点/关闭/打开路径）+ Ctrl+P 搜索 + Monaco 编辑器 +
 * 底部差异条（DiffBox/空态）+ 全局差异下拉（DiffLauncher）+ 状态栏。
 * @param props.sessionId 会话 id
 * @param props.schedule 延时调度（ctx.timeout）
 * @param props.layout 布局形态：'tab'（中央页签，默认）| 'side'（侧边栏面板）
 * @param props.sideHint 旧页签形态下显示侧边栏引导（安装命令）
 */
export function EditorView(props) {
  const sessionId = props?.sessionId
  const schedule = props.schedule
  const addToConversation = props.addToConversation
  const layout = props?.layout === 'side' ? 'side' : props?.layout === 'narrow' ? 'narrow' : 'tab'
  const sideHint = props?.sideHint
  // 当前会话工作区 cwd（sessions 快照反应式读取；cwd 变化时作用域跟随刷新）
  const sessionsList = props?.sessions?.list
  const cwd = React.useSyncExternalStore(
    React.useCallback((onStoreChange) => (
      typeof sessionsList?.subscribe === 'function' ? sessionsList.subscribe(onStoreChange) : () => {}
    ), [sessionsList]),
    () => sessionsList?.getSnapshot?.()?.byId?.[sessionId]?.cwd ?? null,
    () => null,
  )
  // 状态作用域（scopeStore）：同工作区共享一份编辑区状态，无 cwd 回退会话隔离；
  // 迁移放渲染期（useMemo）——子面板恢复 effect 先于父 effect 执行，须先补齐工作区键
  const scope = React.useMemo(() => {
    const s = workspaceScopeOf(cwd, sessionId)
    migrateScopedKeys(s, sessionId)
    return s
  }, [cwd, sessionId])

  /**
   * 两个路径是否指向同一文件（归一化后比较）。
   *
   * 为什么需要：差异记录的 path 取自工具参数 `file_path`（多为**绝对路径**），而 `active`
   * 来自页签（多为**工作区相对路径**）；直接 `===` 会恒不相等，导致行内差异标记全部消失、
   * 「差异 N 文件」指示与实际文件对不上。统一经 relativeOf 归一再比即可消除形态差异。
   * @author ddj 2026年09月11号
   * @param a 路径（相对或绝对）
   * @param b 路径（相对或绝对）
   * @returns 是否同一文件
   */
  const sameFile = React.useCallback((a, b) => {
    if (!a || !b) return false
    return relativeOf(a, cwd).toLowerCase() === relativeOf(b, cwd).toLowerCase()
  }, [cwd])
  const [monaco, setMonaco] = React.useState(null)
  const [monacoErr, setMonacoErr] = React.useState(null)
  const [records, setRecords] = React.useState({})
  const [review, setReview] = React.useState({ page: null, error: '' })
  React.useEffect(() => { setReview({ page: null, error: '' }) }, [sessionId])
  React.useEffect(() => {
    if (!sessionId || props.visible === false) return undefined
    return subscribeReview(sessionId, setReview)
  }, [sessionId, props.visible])
  const [tabs, setTabs] = React.useState([])
  const [active, setDiskActive] = React.useState(null)
  const [planTabs, setPlanTabs] = React.useState([])
  const [planActive, setPlanActive] = React.useState(null)
  const planActiveRef = React.useRef(null)
  planActiveRef.current = planActive
  const planHostRef = React.useRef(null)
  // 进入只读计划预览前的磁盘选中页签，关闭该计划页签时恢复，避免跳到第一个页签。
  const planReturnRef = React.useRef(null)
  // HTML 结果页签：与计划页签同一套只读虚拟页签轨道（只存内存，不落磁盘）。
  const [resultTabs, setResultTabs] = React.useState([])
  const [resultActive, setResultActive] = React.useState(null)
  const resultActiveRef = React.useRef(null)
  resultActiveRef.current = resultActive
  const resultHostRef = React.useRef(null)
  const resultReturnRef = React.useRef(null)
  // 测试验收单：与计划页签同一套虚拟页签轨道（只存内存，不落磁盘、不进保存/差异/LSP 流程）。
  const [sheetTabs, setSheetTabs] = React.useState([])
  const [sheetActive, setSheetActive] = React.useState(null)
  const sheetActiveRef = React.useRef(null)
  sheetActiveRef.current = sheetActive
  const sheetHostRef = React.useRef(null)
  const sheetReturnRef = React.useRef(null)
  React.useEffect(() => { setPlanTabs([]); setPlanActive(null); setSheetTabs([]); setSheetActive(null); setResultTabs([]); setResultActive(null) }, [sessionId, cwd])
  /** @private @author ddj 2026年10月08号 @param path Disk tab selection. Leave read-only plan mode before any disk navigation. */
  function setActive(path) {
    setPlanActive(null)
    setSheetActive(null)
    setResultActive(null)
    setDiskActive(path)
    setWorkbench((current) => syncTabs(current, tabsRef.current, path))
  }
  const [workbench, setWorkbench] = React.useState(() => createLayout())
  const [layoutScope, setLayoutScope] = React.useState(null)
  const benchRef = React.useRef(workbench)
  benchRef.current = workbench
  // 页签行归属的分组：焦点落在浮窗时行仍留在页面主组上（浮窗自带标题栏），与 renderGroup 同一判据。
  // 行节点会随焦点在分组间迁移，绑定滚轮/滚入视野的 effect 必须跟着这个归属重跑。
  const rowOnFloat = workbench.floats.some((item) => item.group === workbench.focused)
  const rowOwner = rowOnFloat ? MAIN_GROUP : workbench.focused
  const [dragPreview, setDragPreview] = React.useState(null)
  const dragRef = React.useRef(null)
  const benchOps = React.useRef(null)
  const fullHost = React.useMemo(() => {
    const host = document.createElement('div')
    host.className = 'edrv-full-view'
    return host
  }, [])
  const pdfNodes = React.useRef(new Map())
  const paneEditors = React.useRef(new Map())
  const docRef = React.useRef(null)
  const docStores = React.useRef(new Map())
  const docOps = React.useRef(null)
  React.useEffect(() => {
    setWorkbench((current) => syncTabs(current, tabs, active))
  }, [tabs, active])
  React.useEffect(() => {
    dragRef.current?.cancel()
    return () => dragRef.current?.cancel()
  }, [sessionId, scope])

  const [dirtyMap, setDirtyMap] = React.useState({})
  const [content, setContent] = React.useState(null)
  const [contentPath, setContentPath] = React.useState(null)
  const [missingPreview, setMissingPreview] = React.useState(null)
  const missingRef = React.useRef(new Map())
  const missingNow = missingPreview?.path === active && missingPreview?.sessionId === sessionId ? missingPreview : null
  const [receiptLoad, setReceiptLoad] = React.useState(null) // { sessionId, path, sequence, status, error }
  const [imageSrc, setImageSrc] = React.useState(null) // 图片预览 data URL（图片 tab 专用，文本 tab 恒为 null）
  const [imgSize, setImgSize] = React.useState(null) // 图片自然尺寸 { w, h }（路径栏 meta）
  const [imgBroken, setImgBroken] = React.useState(false) // 图片解码失败（onError），显示占位与重试
  const imageHostRef = React.useRef(null) // 图片查看器外壳 div（命令式控制器接管）
  const imageViewRef = React.useRef(null) // 当前图片查看器句柄（打开回执检查就绪状态）
  const svgTextRef = React.useRef(new Set()) // 强制以文本打开的 SVG 路径集合（toggleSvgText 维护）
  const mdPreviewRef = React.useRef(new Set()) // 处于预览态的 Markdown 路径集合（toggleMdPreview 维护；不持久化）
  const [pdfBytes, setPdfBytes] = React.useState(null) // 当前 PDF tab 的原始字节（null=加载中/非 PDF）
  const pdfB64CacheRef = React.useRef(new Map()) // path → base64（tab 切回免重读；FIFO 上限防内存膨胀）
  const pdfCtlRef = React.useRef(new Map()) // path → PDF 面板控制器（mount 产出，关闭/卸载销毁）
  const pdfHostRef = React.useRef(null) // PDF 面板外壳 div（命令式控制器接管）
  const [modelLoad, setModelLoad] = React.useState(null) // { path, sessionId, sequence, bytes, format }：当前模型页签的原始字节
  const [modelReady, setModelReady] = React.useState(null) // { path, sessionId, sequence }：首个 3D 画面已渲染
  const modelHostRef = React.useRef(null) // 3D 查看器外壳 div（按需加载的模型脚本接管）
  const [mediaLoad, setMediaLoad] = React.useState(null) // { path, sessionId, sequence, kind, mime, label, streamUrl }：媒体流信息
  const [mediaReady, setMediaReady] = React.useState(null) // { path, sessionId, sequence }：媒体元数据已就绪
  const mediaHostRef = React.useRef(null) // 音视频播放器外壳 div（按需加载的媒体脚本接管）
  const [status, setStatus] = React.useState('')
  const [lspServers, setLspServers] = React.useState([])
  // AI 补全状态（底部状态栏段）：{ state: idle|busy|ok|error, detail, enabled }
  const [aiStatus, setAiStatus] = React.useState({ state: 'idle', detail: null, enabled: false })
  const aiStatusTimer = React.useRef(null)
  const [error, setError] = React.useState(null)
  const [loadError, setLoadError] = React.useState(null)
  // 非 UTF-8 兼容面板：读取失败后自动探测一次的判定与用户选择（决策 1/2/3）
  const [compat, setCompat] = React.useState(null)
  // 只读查看器开关：解码文本只进 Monaco 只读模型，不写盘（决策 3）
  const [compatView, setCompatView] = React.useState(false)
  // 缺失文件的终态：{ path, sessionId, title, message, official }。
  // 与 loadError 区分开——加载失败可以重试，磁盘删除是终态，不能一直卡在进度条 0%。
  const [goneFile, setGoneFile] = React.useState(null)
  const missingReadRef = React.useRef(new Map()) // path → 已重读次数（防 文件缺失↔重现 抖动死循环）
  const goneNow = goneFile && goneFile.path === active && goneFile.sessionId === sessionId ? goneFile : null
  const compatNow = compat && compat.path === active && compat.sessionId === sessionId ? compat : null
  const [largeCandidate, setLargeCandidate] = React.useState(null)
  const [pagedFile, setPagedFile] = React.useState(null)
  const [pageChanged, setPageChanged] = React.useState(null)
  const pageIdentity = JSON.stringify([scope, sessionId, active])
  const paging = pagedFile === pageIdentity
  const [loadStage, setLoadStage] = React.useState({ progress: 0, message: '准备加载编辑器…' })
  const [openInput, setOpenInput] = React.useState(false)
  const [pathDraft, setPathDraft] = React.useState('')
  const [cursor, setCursor] = React.useState('')
  const [launcherOpen, setLauncherOpen] = React.useState(false)
  const [launcherTab, setLauncherTab] = React.useState('pending')
  const [hoverAct, setHoverAct] = React.useState(null) // { region, top } 编辑区 hover 差异块的 Keep/Undo 浮层
  const [diffIdx, setDiffIdx] = React.useState(0) // 当前文件内差异位置（x/x 显示）
  const [fileIdx, setFileIdx] = React.useState(0) // 全局差异文件位置（x/x 文件 显示）
  const [tabMenu, setTabMenu] = React.useState(null) // Tab 右键菜单 { x,y,path }（编辑区右键走 Monaco 原生菜单，无此浮层）
  const [svnStatus, setSvnStatus] = React.useState(null) // SVN 能力状态（SvnStatusPayload；null=未加载，SVN 入口隐藏）
  const [svnChanges, setSvnChanges] = React.useState(null) // SVN 变更清单（null=未加载；徽标/菜单判定）
  const [svnDiff, setSvnDiff] = React.useState(null) // 差异视图 { path, base, working, reason, message, leftLabel, rightLabel, scheme, logTarget?, binary?, encodingHint? }（null=关闭；logTarget 存在 = 来自日志弹窗，差异条可返回日志）
  const [patchDialog, setPatchDialog] = React.useState(null) // W2-1 补丁对话框 { path, text, truncated, binary }（null = 关闭）
  const [sumDialog, setSumDialog] = React.useState(null) // W2-2 目录对比对话框 { path }（null = 关闭）
  const [svnLog, setSvnLog] = React.useState(null) // 日志弹窗 { target, limit, soc?, range? }（null=关闭；P1-4/P1-6 增选项维度）
  const [svnLogData, setSvnLogData] = React.useState(null) // 日志条目（null=未加载）
  const [svnLogBusy, setSvnLogBusy] = React.useState(false) // 日志在途
  const [svnLogError, setSvnLogError] = React.useState('') // 日志错误文案
  const [commitSeed, setCommitSeed] = React.useState(null) // 提交对话框 { paths?, message? }（null=关闭）
  const [svnLogWcRev, setSvnLogWcRev] = React.useState(null) // P1-9：文件目标的工作副本版号（null = 不加粗）
  const [dlogOpen, setDlogOpen] = React.useState(false) // 诊断日志弹窗（自取数据，null 语义无需状态层）
  const [svnUpdateDialog, setSvnUpdateDialog] = React.useState(null) // {path,sessionId,scope,resumeJobId?}；窗口内自取增量
  const [svnUpdateReturn, setSvnUpdateReturn] = React.useState(null) // 从日志/差异返回时恢复同一 job
  const [recentUpdate, setRecentUpdate] = React.useState(null) // {jobId,path,sessionId,scope}；只读恢复入口
  const [updateOpenWith, setUpdateOpenWith] = React.useState(false) // 二级弹窗 Esc 不联动关闭父窗口
  const svnUpdateDoneRef = React.useRef(new Set()) // job 终态刷新一次，往返日志/差异不重复刷新
  // @author ddj 2026年09月24号：切换作用域只关闭窗口，不取消旧工作副本中已启动的任务
  React.useEffect(() => {
    setSvnUpdateDialog(null)
    setSvnUpdateReturn(null)
    setRecentUpdate(null)
    setUpdateOpenWith(false)
  }, [sessionId, scope])
  // @author ddj 2026年09月24号：只读恢复原工作区的活动更新，不调用 updateStart
  React.useEffect(() => {
    if (!sessionId || svnStatus?.managed !== true) return undefined
    let alive = true
    void rpc('svn.updateActive', { sessionId }).then((outcome) => {
      if (!alive || !outcome.ok || !outcome.job) return
      const recovered = { path: outcome.job.target, sessionId, scope, resumeJobId: outcome.job.jobId }
      if (updateDone(outcome.job.phase)) setRecentUpdate(recovered)
      else setSvnUpdateDialog((current) => current ?? recovered)
    }).catch(() => {})
    return () => { alive = false }
  }, [sessionId, scope, svnStatus?.managed])
  const [sidebarOn, setSidebarOn] = React.useState(layout === 'tab') // 侧边栏显隐（侧栏/窄屏形态默认收起）
  const [sidebarW, setSidebarW] = React.useState(() => getSidebarMinWidth()) // 侧边栏宽度（初值 = 最小宽度，默认 300）
  const [activePanel, setActivePanel] = React.useState('explorer') // 激活面板 id
  const [focusRequest, setFocusRequest] = React.useState(0) // 外部差异聚焦请求版本
  const kbVersion = useKeybindingsVersion() // 快捷键配置版本（tooltip 文案随键位刷新）
  const [hintDismissed, setHintDismissed] = React.useState(() => {
    try { return localStorage.getItem(CACHE_KEY.sideHint) === '1' } catch { return false }
  }) // 侧边栏引导条是否已关闭
  const editorRef = React.useRef(null)
  const viewRootRef = React.useRef(null)
  const monacoRef = React.useRef(null)
  const modelsRef = React.useRef(null)
  // model 跨挂载缓存（按工作区作用域）：重挂载秒显内容，消除切换对话闪烁
  if (!modelsRef.current) modelsRef.current = modelsForScope(scope)
  // 视图/查找生命周期跟随实际绑定的 model，不能从新一帧 active/scope 猜旧模型归属。
  const viewKeeperRef = React.useRef(null)
  // 防抖保存槽（arm/flush/cancel；见 saveDebounce.ts 的缺陷说明，勿退回单一取消句柄）
  const saveTimerRef = React.useRef(createSaveTimer())
  const savingRef = React.useRef(new Set()) // 在途保存的路径（关闭前落盘去重，防同内容双发）
  const loadSeqRef = React.useRef(0)
  const programmaticRef = React.useRef(false)
  const restoredScopeRef = React.useRef(null) // 已恢复状态的作用域（cwd 晚到 sid→ws 时允许重恢复）
  // 界面状态镜像迟到回填的触发器（重启换 origin：首帧 localStorage 为空，回填后需重跑恢复）
  const [hydrateTick, setHydrateTick] = React.useState(0)
  const pendingFocusRef = React.useRef(null) // { path, region, line, column } 内容加载后跳转
  // 导航历史（后退/前进）：跨文件焦点位置；按会话隔离，会话切换重置
  const navRef = React.useRef(null)
  if (!navRef.current) navRef.current = navHistoryFor(scope)
  const navPendingRef = React.useRef(null) // { path,line,column,viewState } 待恢复条目（内容就绪后消费）
  const navCursorTimerRef = React.useRef(null) // 光标位置防抖记录计时器
  const navBackRef = React.useRef(null) // 后退动作最新闭包（窗口级键盘监听读取）
  const navForwardRef = React.useRef(null) // 前进动作最新闭包（窗口级键盘监听读取）
  // 后退/前进的同一次按键去重：官方快捷键、Monaco 动作、鼠标侧键三条通道可能对同一下
  // 输入各派发一次；连跑两次会「连退两步」，体感像跳错位置。用时间片吸收第二路派发。
  const navDedupeRef = React.useRef(0)
  const cycleTabRef = React.useRef(null) // 页签循环动作最新闭包（Ctrl+Alt+←/→、Ctrl+PgUp/PgDn）
  const toggleMdPreviewRef = React.useRef(null) // Markdown 预览切换动作最新闭包（窗口键位监听读取，防陈旧闭包）
  const rowNavColRef = React.useRef(null) // 整行上下移动的期望列（连续移动保持列位）
  const rowNavMoveRef = React.useRef(false) // 本次光标变化是否由整行移动触发（否则清空期望列）
  const activeRef = React.useRef(null) // 当前活动文件的最新值（空依赖闭包/指令回调读取）
  activeRef.current = active
  // 活动文件路径镜像到模块级 store：命令目录可用性判定读取（如 Markdown 预览切换仅 .md 吞键）
  setActiveEditorPath(active)
  React.useEffect(() => () => setActiveEditorPath(null), [])
  const tabsRef = React.useRef([]) // 当前页签表的最新值（菜单动作按 id 分派时读，防陈旧闭包）
  tabsRef.current = tabs
  const tabPathsRef = React.useRef([]) // 页签路径镜像（外部改动轮询读取）
  tabPathsRef.current = tabs.map((t) => t.path)
  retainModels(modelsRef.current, [...tabPathsRef.current, ...Object.keys(dirtyMap).filter((path) => dirtyMap[path])])
  const dirtyRef = React.useRef({}) // 脏标记最新值（菜单禁用判定与关闭时落盘读）
  dirtyRef.current = dirtyMap
  const tabsHostRef = React.useRef(null) // 页签栏容器（切换后把当前页签滚入可见区）
  // 页签上限与 LRU 使用序（超限淘汰最久未用者；见下方 tabTouchEffect / tabEvictEffect）
  const [tabLimit, setTabLimit] = React.useState(() => getMaxOpenEditors())
  const tabUseRef = React.useRef({ seq: 0, used: {} })
  const [navTick, setNavTick] = React.useState(0) // 历史可用性版本（按钮 disabled 重渲染）
  const hoverRegionsRef = React.useRef([]) // 当前 pending 区域镜像（稳定回调读取）
  const lineRegionMapRef = React.useRef(new Map()) // 行 → 区域 映射（hover 命中）
  const hoverKeyRef = React.useRef(null) // 当前 hover 区域 key（区域不变不重渲染）
  const hoverTopRef = React.useRef(null) // 当前 hover 浮窗 top（滚动后位置变化才重定位）
  const hoverRightRef = React.useRef(null) // 浮窗右侧避让 Monaco 缩略栏
  const hideTimerRef = React.useRef(null) // 延迟隐藏计时器（防闪烁）
  const hoverEditorRef = React.useRef(false) // 鼠标是否仍在编辑器命中区
  const hoverPanelRef = React.useRef(false) // 鼠标是否已进入 Keep/Undo 浮层
  const batchBusyRef = React.useRef(false) // 批量 Keep All/Undo All 防重入
  const [reviewBatchBusy, setReviewBatchBusy] = React.useState(false)
  const [reviewAllPrompt, setReviewAllPrompt] = React.useState(null)
  const reviewLifeRef = React.useRef(null)
  React.useEffect(() => {
    const token = { live: true }
    reviewLifeRef.current = token
    return () => { token.live = false }
  }, [sessionId])
  const menuHandlersRef = React.useRef(null) // 右键菜单动作的最新闭包（Monaco addAction 空依赖回调读取）
  const svnMenuDisposersRef = React.useRef([]) // Monaco 右键 SVN 组当前 disposables（同步时先注销旧组）
  // 调试（DAP）：store 订阅 tick 驱动重渲 + gutter/F9 切换闭包（ensureEditor 空依赖读取）
  const [dapTick, setDapTick] = React.useState(0)
  React.useEffect(() => dapStore.subscribe(() => setDapTick((t) => t + 1)), [])
  const dapSnap = dapStore.getSnapshot()
  const [dapBarPos, setDapBarPos] = React.useState(() => loadToolbarPosition(scope))
  const [dapBarDragging, setDapBarDragging] = React.useState(false)
  const dapBarRef = React.useRef(null)
  const dapDragRef = React.useRef(null)
  React.useEffect(() => {
    setDapBarPos(loadToolbarPosition(scope))
  }, [scope])
  React.useEffect(() => {
    const onMove = (event) => {
      const drag = dapDragRef.current
      const bar = dapBarRef.current
      const area = bar?.parentElement
      if (!drag || !bar || !area) return
      const areaRect = area.getBoundingClientRect()
      const barRect = bar.getBoundingClientRect()
      const next = clampToolbarPosition({
        left: event.clientX - areaRect.left - drag.offsetX,
        top: event.clientY - areaRect.top - drag.offsetY,
      }, {
        width: areaRect.width,
        height: areaRect.height,
        barWidth: barRect.width,
        barHeight: barRect.height,
      })
      setDapBarPos(next)
    }
    const onUp = () => {
      if (!dapDragRef.current) return
      dapDragRef.current = null
      setDapBarDragging(false)
      const latest = dapBarPosRef.current
      if (latest) saveToolbarPosition(scope, latest)
    }
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', onUp)
    return () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
    }
  }, [scope])
  const dapBarPosRef = React.useRef(dapBarPos)
  dapBarPosRef.current = dapBarPos
  const startDapBarDrag = (event) => {
    if (event.button !== 0 || !dapBarRef.current) return
    const rect = dapBarRef.current.getBoundingClientRect()
    event.preventDefault()
    event.stopPropagation()
    dapDragRef.current = { offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top }
    setDapBarDragging(true)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  // 进程选择器选中项（多候选附加时；候选集变化回落首个）
  const [dapPickPid, setDapPickPid] = React.useState(0)
  React.useEffect(() => { setDapPickPid(dapSnap.candidates?.[0]?.pid ?? 0) }, [dapSnap.candidates])
  // 断点右键菜单（glyph 区右键）与行内断点编辑浮层（Monaco content widget）
  const [dapBpMenu, setDapBpMenu] = React.useState(null)
  const bpWidgetRef = React.useRef(null) // { close, path, line } | null
  const dapScopeRef = React.useRef(scope)
  const dapCwdRef = React.useRef(cwd)
  dapScopeRef.current = scope
  dapCwdRef.current = cwd
  const dapToggleRef = React.useRef(null)
  dapToggleRef.current = (path, line) => {
    if (!cwd || !path || !line) return
    // 严格对齐 CodeBuddy：任意文件都可切换断点（不再限定 .lua 调试目标）
    dapStore.toggleAt(scope, cwd, path, line)
  }
  // 工作区变化同步调试 store（配置清单/启动基准）；有 cwd 时预拉 launch.json 配置
  React.useEffect(() => {
    dapStore.setWorkspace(cwd || '')
    if (cwd) void dapStore.ensureConfigs()
  }, [cwd])
  const svnStatusRef = React.useRef(null) // svnStatus 渲染值镜像（ensureEditor 空依赖闭包读取最新状态）
  const [snippetPicker, setSnippetPicker] = React.useState(null) // 'configure' | 'insert' | null（代码片段浮层）
  const doSaveRef = React.useRef(null) // 保存动作的最新闭包（窗口级保存监听读取）
  const onEditRef = React.useRef(null) // 编辑置脏的最新闭包（Monaco 内容变化监听经 ref 调用，防首帧 active=null 陈旧闭包）
  const saveViewStateRef = React.useRef(null) // 视图状态保存的最新闭包（卸载清理读取，避免过期 active）
  // 磁盘版本基线（path → 最后一次从磁盘读到的版本令牌）：外部改动检测与保存护栏共用
  const revRef = React.useRef({})
  // 外部改动回调的最新闭包（轮询 hook 经 ref 调用，避免把轮询写进 React 依赖数组）
  const diskChangeRef = React.useRef(null)
  // 当前展示的外部同步提示（冲突/文件被删除；随 active 切换派生显示）
  const [diskFlag, setDiskFlag] = React.useState(null)
  const diffRendererRef = React.useRef(null)
  const layoutRef = React.useRef(layout) // ensureEditor 空依赖闭包读取的稳定布局
  layoutRef.current = layout
  if (!diffRendererRef.current) diffRendererRef.current = createDiffRenderer((sid, t) => dbg(sid, t))

  // 已有权威通道（官方汇总 / 待审累计基线）在管的路径：旧工具记录不得再画出来，也不得被批量纳入
  const coveredPaths = React.useMemo(() => coveredPathKeys(review.page), [review.page])

  const currentRecords = React.useMemo(() => {
    const list = []
    for (const rec of Object.values(records)) {
      if (rec.archived === true || coveredPaths.has(diffPathKey(rec.path))) continue
      if (sameFile(rec.path, active)) list.push(rec)
    }
    return list
  }, [records, active, cwd, coveredPaths])

  const reviewOpsRef = React.useRef(new Map())
  // 已自动结案的记录 id：防止「改动已不在文件中」的记录在刷新期间被反复提交判定
  const settledRef = React.useRef(new Set())
  const [officialDetail, setOfficialDetail] = React.useState(null)
  const [officialRecords, setOfficialRecords] = React.useState([])
  const [selectedReview, setSelectedReview] = React.useState(null)
  // AI 重新定位：确定性定位失败后请任务模型确认差异块位置；结果仅作导航参考，不改差异内容或磁盘
  const [aiCheck, setAiCheck] = React.useState(null) // { key, placements, missing, unresolved, error }
  const [aiLocatingKey, setAiLocatingKey] = React.useState('')
  const aiGateRef = React.useRef('') // 正在等待 AI 的定位键：等待期间禁止自动结案
  const aiAttemptedRef = React.useRef(new Set()) // 已请求过的定位键：失败不自动重试，避免循环调用
  // Only switching file/session/selection invalidates the visible source immediately.
  // Background metadata refresh must not remove and recreate the current Monaco zones.
  React.useEffect(() => {
    setOfficialDetail(null)
    setOfficialRecords([])
  }, [sessionId, active, selectedReview])
  React.useEffect(() => {
    const controller = new AbortController()
    // 待审条目也走同一条行内差异通道：它由累计基线投影而来，形状与官方条目一致，
    // 因此编辑器里天然就能画行内差异与 Keep/Undo 药丸，不必另开一个窄面板。
    const reviewPath = reviewPathOf(active, review.page, sameFile)
    dbg(sessionId, `[DEBUG reviewPath] active=${active ?? '(null)'} resolved=${reviewPath ?? '(none)'}`
      + ` coveredCount=${review.page?.overview?.coveredPaths.length ?? -1}`
      + ` items=${review.page?.items?.length ?? -1} overview=${review.page?.overview ? 1 : 0}`)
    if (!active || !reviewPath) {
      setOfficialDetail(null)
      setOfficialRecords([])
      return () => controller.abort()
    }
    /** @private @author ddj 2026年10月27号 Load the active file independently of the global history page. */
    async function loadReview() {
      try {
        // Tabs use workspace-relative paths; the metadata index owns the backend identity.
        const page = await rpc('edrv.review.list', { sessionId, path: reviewPath }, controller.signal)
        if (controller.signal.aborted) return
        if (!page.ok) throw new Error(page.error)
        const selected = page.page.items.find((item) => item.id === selectedReview) ?? page.page.items[0]
        dbg(sessionId, `[DEBUG reviewList] path=${reviewPath} items=${page.page.items.length}`
          + ` waiting=${page.page.pending} selected=${selected?.id ?? '(none)'}`)
        if (!selected) { setOfficialRecords([]); setOfficialDetail(null); return }
        const result = await rpc('edrv.review.detail', { sessionId, id: selected.id }, controller.signal)
        if (controller.signal.aborted) return
        dbg(sessionId, `[DEBUG reviewDetail] id=${selected.id} ok=${result.ok ? 1 : 0}`
          + ` keep=${result.ok ? (result.detail.capability?.keep === true ? 1 : 0) : '-'}`
          + ` live=${result.ok ? String(result.detail.capability?.live) : '-'}`
          + ` err=${result.ok ? '' : String(result.error).slice(0, 120)}`)
        if (!result.ok) throw new Error(result.error)
        setOfficialRecords((previous) => JSON.stringify(previous) === JSON.stringify(page.page.items) ? previous : page.page.items)
        setOfficialDetail((previous) => JSON.stringify(previous) === JSON.stringify(result.detail) ? previous : result.detail)
        // 读取成功后清除同源陈旧错误，避免会话恢复后仍挂着上一次失败提示。
        setError((previous) => (typeof previous === 'string' && previous.startsWith(REVIEW_LOAD_ERROR) ? null : previous))
      } catch (cause) { if (!controller.signal.aborted) setError(REVIEW_LOAD_ERROR + String(cause)) }
    }
    void loadReview()
    return () => controller.abort()
  }, [sessionId, active, review.page, selectedReview, sameFile])

  const contentReady = content !== null && contentPath === active
  // AI 定位键：记录身份 + 文件内容指纹；内容一变就是一次新的确认，不复用旧位置
  const locateKey = React.useMemo(() => {
    if (!officialDetail || !contentReady || !active || typeof content !== 'string') return ''
    return [sessionId ?? '', active, officialDetail.item.id, officialDetail.item.revision, contentStampOf(content)].join('|')
  }, [sessionId, active, officialDetail, contentReady, content])
  const aiActive = aiCheck && locateKey && aiCheck.key === locateKey ? aiCheck : null
  // 当前 tab 是否处于图片预览模式（与 loadContent 的分派条件同源；SVG 文本模式时为 false）
  const isImageActive = !!active && isImagePath(active) && !svgTextRef.current.has(active)
  // 当前 tab 是否为 PDF 面板（与 loadContent 分派条件同源）
  const isPdfActive = !!active && isPdfPath(active)
  // 当前 tab 是否为 GLB/FBX/OBJ 只读 3D 模型（与 loadContent 分派条件同源）
  const isModelActive = !!active && isModelPath(active)
  // 当前 tab 是否为音频/视频只读播放器（与 loadContent 分派条件同源）
  const isMediaActive = !!active && isMediaPath(active)
  const univer = useUniver(sessionId ?? '')
  const [officeFallback, setOfficeFallback] = React.useState(new Set())
  const [officeExplicit, setOfficeExplicit] = React.useState(new Set())
  /** @private @author ddj 2026年11月12号 @param path File identity. @returns Optional Office route without taking ownership of existing dirty Excel buffers. */
  function useOffice(path) {
    if (isUniverPath(path)) return true
    const offered = routesUniver(path, univer.capability) || (officeExplicit.has(path) && univer.capability?.available)
    return offered && !officeFallback.has(path) && !(isExcelPath(path) && excelState(JSON.stringify([scope, sessionId]), path).dirty)
  }
  const isUniverActive = !!active && useOffice(active)
  const excelScope = JSON.stringify([scope, sessionId])
  const isExcelActive = !!active && isExcelPath(active) && !isUniverActive

  React.useEffect(() => {
    /** @private @author ddj 2026年10月28号 @param event Browser exit. @sideEffects Warns on all retained sessions; never silently saves or discards. */
    function warnExcel(event) { if (unsafeExcel()) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warnExcel)
    return () => window.removeEventListener('beforeunload', warnExcel)
  }, [])
  React.useEffect(() => {
    if (!isExcelActive) return
    const state = excelState(excelScope, active)
    /** @private @author ddj 2026年10月28号 @sideEffects Mirrors dirty to tabs only; workbook stays in shared controller across session/unmount. */
    function syncExcel() { setDirtyMap((prev) => ({ ...prev, [active]: state.dirty })); if (state.notice) setStatus(state.notice) }
    state.listeners.add(syncExcel)
    syncExcel()
    return () => state.listeners.delete(syncExcel)
  }, [excelScope, active, isExcelActive])
  // 当前 tab 是否为可预览的 Markdown，以及是否正处于预览态（预览态替换 Monaco host，只读）
  const isMdActive = !!active && isMarkdownPath(active)
  const isHtmlActive = !!active && isHtmlPath(active)
  const mdPreviewing = isMdActive && mdPreviewRef.current.has(active)
  const regions = React.useMemo(() => {
    // #region debug log
    const trace = isDebug() && contentReady && currentRecords.length > 0
    const start = trace ? performance.now() : 0
    // #endregion
    let next
    if (officialDetail) {
      next = reviewRegions(officialDetail.diff, officialDetail.item.id, officialDetail.blocks ?? [], contentReady ? content : null)
      if (aiActive && aiActive.placements.length) next = applyPlacements(next, aiActive.placements)
    } else if (missingNow && contentReady) {
      next = missingNow.resolved ? [] : [missingRegion(missingNow)]
    } else {
      next = diffRegions(currentRecords, contentReady ? content : null).filter((r) => !r.superseded)
    }
    // #region debug log
    if (trace) {
      try { dbg(sessionId, `[DEBUG diffRegions] records=${currentRecords.length} bytes=${content.length} regions=${next.length} ms=${(performance.now() - start).toFixed(1)}`) } catch (e) { /* 诊断不可影响渲染 */ }
    }
    // #endregion
    return next
  }, [currentRecords, content, contentPath, active, officialDetail, missingNow, aiActive])
  // useMemo 稳定引用：否则 hover 等重渲染会让 view zone effect 反复重建（- 号闪烁）
  React.useEffect(() => {
    editorRef.current?.updateOptions({ readOnly: !!missingNow })
  }, [missingNow, active, content, monaco])
  const pendingRegions = React.useMemo(() => regions.filter((r) => r.status === ST.PENDING && !r.stale), [regions])
  const staleRegions = React.useMemo(() => regions.filter((r) => r.status === ST.PENDING && r.stale), [regions])
  const staleMissing = staleRegions.filter((region) => region.staleReason === 'missing').length
  const staleAmbiguous = staleRegions.filter((region) => region.staleReason === 'ambiguous').length
  const noBlocks = !!officialDetail && (officialDetail.diff.kind !== 'text' || officialDetail.diff.hunks.length === 0)
  // 单文件 Keep/Undo 的作用域：可定位差异 + 无法定位的冲突差异（后者否则永久留在待处理列表）
  const decideRegions = React.useMemo(() => [...pendingRegions, ...staleRegions], [pendingRegions, staleRegions])
  // 切换文件/会话时丢弃上一次的 AI 定位结果与重试记录
  React.useEffect(() => {
    aiAttemptedRef.current.clear()
    aiGateRef.current = ''
    setAiCheck(null)
    setAiLocatingKey('')
  }, [sessionId, active])
  // 确定性定位失败的块：请任务模型确认它在当前文件中的位置；等待期间阻塞自动结案
  React.useEffect(() => {
    if (!officialDetail || !locateKey) return
    if (officialDetail.capability?.keep !== true) return
    if (dirtyRef.current[active]) return
    if (aiCheck?.key === locateKey || aiAttemptedRef.current.has(locateKey)) return
    const targets = relocateTargets(staleRegions)
    if (!targets.length) return

    aiAttemptedRef.current.add(locateKey)
    aiGateRef.current = locateKey
    setAiLocatingKey(locateKey)
    const controller = new AbortController()
    let cancelled = false
    void rpc('edrv.ai.relocateReview', { sessionId, path: active, content, blocks: targets }, controller.signal)
      .then((result) => {
        if (cancelled) return
        if (result.ok) {
          setAiCheck({ key: locateKey, placements: result.placements, missing: result.missing, unresolved: result.unresolved, error: '' })
        } else {
          setAiCheck({ key: locateKey, placements: [], missing: [], unresolved: targets.map((target) => target.id), error: result.error })
        }
      })
      .catch((cause) => {
        if (cancelled || controller.signal.aborted) return
        setAiCheck({ key: locateKey, placements: [], missing: [], unresolved: targets.map((target) => target.id), error: String(cause) })
      })
      .finally(() => {
        if (cancelled) return
        if (aiGateRef.current === locateKey) aiGateRef.current = ''
        setAiLocatingKey((previous) => (previous === locateKey ? '' : previous))
      })
    return () => {
      cancelled = true
      controller.abort()
      if (aiGateRef.current === locateKey) aiGateRef.current = ''
      setAiLocatingKey((previous) => (previous === locateKey ? '' : previous))
    }
  }, [officialDetail, locateKey, staleRegions, aiCheck, active, sessionId, content])
  // 记录的改动已全部不在当前文件中时没有可见差异可审：自动结案，不再让「改动已失效」占用差异栏。
  // 非空差异先由 AI 逐块确认「确实不存在」才允许结案；等待中、模型失败或拿不准时保留待审。
  React.useEffect(() => {
    if (!officialDetail || batchBusyRef.current) return
    // 空净差异只依赖权威快照，不依赖编辑器磁盘加载；定位失效仍须等待当前内容就绪。
    const emptyText = emptyTextReview(officialDetail)
    if (!emptyText && (contentReady !== true || pendingRegions.length > 0 || staleRegions.length === 0 || noBlocks)) return
    if (officialDetail.capability?.keep !== true) return
    if (dirtyRef.current[active]) return
    if (!emptyText) {
      if (!locateKey || aiGateRef.current === locateKey) return
      if (!aiActive || aiActive.placements.length > 0) return
      const confirmed = new Set(aiActive.missing)
      if (!staleRegions.every((region) => confirmed.has(region.id))) return
    }

    void settleInvisibleRecord(officialDetail)
  }, [officialDetail, contentReady, pendingRegions, staleRegions, noBlocks, active, locateKey, aiActive])
  hoverRegionsRef.current = pendingRegions
  // 行 → 差异区域 映射（hover O(1) 命中；每行归属其区域）
  const lineRegionMap = React.useMemo(() => {
    const map = new Map()
    for (const r of pendingRegions) {
      if (r.start === undefined || r.end === undefined) continue
      const last = Math.max(r.start, r.end - 1)
      for (let ln = r.start; ln <= last; ln++) if (!map.has(ln)) map.set(ln, r)
    }
    return map
  }, [pendingRegions])
  lineRegionMapRef.current = lineRegionMap
  const sum = React.useMemo(() => diffSummary(Object.values(records), review.page), [records, review.page])

  /** @private @author ddj 2026年10月08号 @param path Disk path. @param select Select tab. @param preview Optional explicit Markdown mode. */
  function addTab(path, select, preview) {
    setTabs((prev) => insertTab(prev, path))
    if (select) {
      // 窄屏打开文件后收起内部抽屉，让编辑区用满可用宽度
      if (layout === 'narrow') setSidebarOn(false)
      if (typeof preview === 'boolean' || isPlanPath(path, cwd, sessionId)) setMdPreview(path, typeof preview === 'boolean' ? preview : true)
      setActive(path)
    }
  }

  /**
   * 页签规范路径（G9）：统一收敛为工作区相对路径后再进页签。
   *
   * 差异记录路径取自工具结果 `target.displayPath`（官方恒绝对），而资源管理器树给相对路径；
   * 不归一会导致地址栏形态不一致、同文件出现两个页签（insertTab 按原串去重）、
   * 且绝对路径被 isTreeRevealable 判为不可定位（「在资源管理器视图中显示」失效）。
   * 工作区外文件由 relativeOf 回退原绝对路径，语义不变。
   * @author ddj 2026年09月18号
   * @param path 原始路径（绝对或相对）
   * @returns 页签规范路径
   */
  const tabPath = (path) => tabPathOf(path, cwd)
  /**
   * 打开文件入口的统一收敛（G9）：所有「进页签」路径都经此归一，避免逐点打补丁。
   * @author ddj 2026年09月18号
   * @param path 原始路径
   * @param select 是否设为活动页签
   * @returns 归一后的路径（空值返回 null）
   */
  const addTabNorm = (path, select, preview) => {
    if (!path) return null
    const normalized = tabPath(path)
    if (!normalized) return null
    addTab(normalized, select, preview)
    return normalized
  }

  /** @private @author ddj 2026年10月09号 @param path 可选预期文件路径。按已绑定模型归属保存，避免新 active 覆盖旧文件状态。 */
  const saveViewState = (path) => viewKeeperRef.current?.save(path)
  saveViewStateRef.current = saveViewState

  React.useEffect(() => {
    /** @private @author ddj 2026年10月12号 @returns Unsafe editor state without saving or discarding file content. */
    function checkReload() {
      if (unsafeExcel()) return '存在未导出的 Excel 编辑（不会自动保存原件）'
      if (Object.values(dirtyRef.current).some(Boolean)) return '存在未保存文件'
      if (saveTimerRef.current.isPending() || savingRef.current.size || docRef.current?.unsafe()) return '文件正在等待保存或保存中'
      for (const ctl of pdfCtlRef.current.values()) {
        if (ctl.isDirty?.()) return '存在未保存 PDF'
      }
      for (const path of tabPathsRef.current) {
        if (readSync(scope, path)) return '存在外部文件冲突'
      }
      return null
    }
    /** @private @author ddj 2026年10月12号 Captures view state only; never flushes file auto-save. */
    function prepareReload() { saveViewStateRef.current?.() }
    return addReloadGuard({ check: checkReload, prepare: prepareReload })
  }, [scope])

  /** @private @author ddj 2026年10月09号 ref 脱离与 effect 卸载共用：保存视图/查找后销毁，重复调用无副作用。 */
  const disposeEditor = React.useCallback(() => {
    viewKeeperRef.current?.dispose()
    viewKeeperRef.current = null
    editorRef.current = null
  }, [])

  /**
   * 采集当前焦点条目：路径从编辑器 model 实时读取（避免空依赖闭包读到过期 active），
   * 位置/viewState 从编辑器读取；编辑器或模型未就绪 → null。
   * @author ddj 2026年09月04号
   * @returns 导航历史条目或 null
   */
  const captureNavEntry = () => {
    const ed = editorRef.current
    const model = ed?.getModel?.()
    const uriPath = model?.uri?.path
    if (!ed || !uriPath) return null
    let line = null
    let column = null
    try {
      const pos = ed.getPosition?.()
      if (pos) { line = pos.lineNumber; column = pos.column }
    } catch (e) { /* 位置读取失败降级为仅路径 */ }
    let viewState = null
    try { viewState = ed.saveViewState() } catch (e) { /* 快照失败忽略 */ }
    return { path: decodeURIComponent(String(uriPath).replace(/^\//, '')), line, column, viewState }
  }

  /**
   * 记录当前位置到导航历史（同位置去重由历史模块处理；可用性变化时刷新按钮）。
   * @author ddj 2026年09月04号
   */
  const recordNav = () => {
    const entry = captureNavEntry()
    if (!entry) return
    const wasBack = navRef.current.canBack()
    const wasForward = navRef.current.canForward()
    navRef.current.record(entry)
    if (navRef.current.canBack() !== wasBack || navRef.current.canForward() !== wasForward) {
      setNavTick((v) => v + 1)
    }
  }

  /**
   * 跳到历史条目：保存当前视图状态后打开目标文件，内容就绪后恢复焦点。
   * @author ddj 2026年09月04号
   * @param entry 目标历史条目
   */
  const navigateTo = (entry) => {
    if (!entry || !entry.path) return
    flushSave()
    saveViewState(active)
    navPendingRef.current = entry
    addTabNorm(entry.path, true)
    setFocusRequest((value) => value + 1) // 目标已是活动文件时也触发恢复
  }

  /**
   * 立即落盘待记录的光标位置（后退/前进前调用：<500ms 内刚移动的光标也算入历史）。
   * @author ddj 2026年09月04号
   */
  const flushNavCursor = () => {
    if (!navCursorTimerRef.current) return
    clearTimeout(navCursorTimerRef.current)
    navCursorTimerRef.current = null
    recordNav()
  }

  /**
   * 后退：恢复上一处焦点（跨文件）。
   * @author ddj 2026年09月04号
   */
  /** @private @author ddj 2026年11月15号 @returns 本次输入是否可由导航历史处理（120ms 内重复派发判为同一次按键） */
  const claimNavGesture = () => {
    const now = Date.now()
    if (now - navDedupeRef.current < 120) return false
    navDedupeRef.current = now
    return true
  }

  const navBack = () => {
    if (!claimNavGesture()) return
    flushNavCursor()
    const entry = navRef.current.back()
    if (!entry) return
    navigateTo(entry)
    setNavTick((v) => v + 1)
  }

  /**
   * 前进：恢复下一处焦点（跨文件）。
   * @author ddj 2026年09月04号
   */
  const navForward = () => {
    if (!claimNavGesture()) return
    flushNavCursor()
    const entry = navRef.current.forward()
    if (!entry) return
    navigateTo(entry)
    setNavTick((v) => v + 1)
  }
  navBackRef.current = navBack
  navForwardRef.current = navForward

  /**
   * 关闭页签的收尾（不动作状态）：活动页签先存视图状态与导航历史；
   * PDF 页签销毁面板控制器并清 base64 缓存（未保存注释随之丢弃，脏点已提示）。
   * @author ddj 2026年09月11号
   * @param path 待关闭页签路径
   */
  const releaseTab = (path) => {
    if (path === activeRef.current) { saveViewState(path); recordNav() }
    if (isExcelPath(path)) releaseExcel(excelScope, path)
    const pdfCtl = pdfCtlRef.current.get(path)
    if (pdfCtl) { pdfCtl.destroy(); pdfCtlRef.current.delete(path) }
    pdfNodes.current.delete(path)
    docRef.current?.release(path)
    pdfB64CacheRef.current.delete(path)
    // 关闭即失去跟踪：清磁盘版本基线/已读台账/同步标记（重开时按最新内容重建）
    clearBaseline(scope, path)
    clearReadVersion(scope, path)
    clearSync(scope, path)
    delete revRef.current[path]
  }

  /**
   * 提交关闭结果：一次性更新页签与活动页签（补位规则见 tabActions.applyClose）。
   * @author ddj 2026年09月11号
   * @param result tabActions 产出的关闭结果
   */
  const commitClose = (result) => {
    setTabs((prev) => (prev === result.tabs ? prev : result.tabs))
    if (result.active !== activeRef.current) setActive(result.active)
  }

  /**
   * 立即关闭页签（页签 × 按钮与「关闭」菜单项共用；批量关闭走 closeTabs）。
   * @author ddj 2026年08月25号 / 2026年09月11号
   * @param path 待关闭页签路径
   */
  const closeTab = async (path) => {
    const lifetime = reviewLifeRef.current
    if (isExcelPath(path)) {
      const state = excelState(excelScope, path)
      const revision = state.editRevision
      if (!await allowClose(state, path)) return
      if (!lifetime?.live || lifetime !== reviewLifeRef.current || state.released || state.path !== path || state.editRevision !== revision) return
    }
    // 先静默落盘再关闭：flushSave 立即提交待执行的防抖保存（不是取消），
    // persistDirty 再对仍标脏者（保存失败/在途）用 model 当前文本补一次
    flushSave()
    persistDirty([path])
    releaseTab(path)
    commitClose(applyClose(tabsRef.current, new Set([path]), activeRef.current))
  }

  /**
   * 批量关闭：先落盘全部待关闭的脏页签，再逐个收尾并一次性提交。
   * @author ddj 2026年09月11号
   * @param result 关闭结果（来自 tabActions 的 closeOthers/closeRight/closeSaved/closeAll）
   * @param label 状态栏文案前缀（如「已关闭其他」）
   */
  const closeTabs = async (result, label) => {
    const lifetime = reviewLifeRef.current
    const targets = new Set(tabsRef.current.filter((tab) => !result.tabs.some((item) => item.path === tab.path)).map((tab) => tab.path))
    const approvals = []
    for (const path of targets) {
      if (!isExcelPath(path)) continue
      const state = excelState(excelScope, path)
      const revision = state.editRevision
      if (!await allowClose(state, path)) return
      if (!lifetime?.live || lifetime !== reviewLifeRef.current) return
      approvals.push({ state, revision, path })
    }
    if (approvals.some(({ state, revision, path }) => state.released || state.path !== path || state.editRevision !== revision)) return
    flushSave()
    const closing = tabsRef.current.filter((tab) => targets.has(tab.path))
    if (!closing.length) { setStatus('无可关闭的页签'); return }
    persistDirty(closing.map((t) => t.path))
    for (const tab of closing) releaseTab(tab.path)
    commitClose(applyClose(tabsRef.current, new Set(closing.map((tab) => tab.path)), activeRef.current))
    setStatus(label + '（' + closing.length + ' 个）')
  }

  /**
   * 删除落盘后的页签收尾：关闭目标及其子树页签。
   * 不走 closeTab 的「先落盘」：文件已删除，落盘会把删除的文件写回磁盘。
   * @author ddj 2026年09月22号
   * @param path 已删除的工作区相对路径
   */
  const dropDeletedTabs = (path) => {
    const doomed = tabsRef.current.filter((t) => t.path === path || t.path.startsWith(path + '/'))
    if (!doomed.length) return
    const retained = doomed.filter((tab) => isExcelPath(tab.path) && excelState(excelScope, tab.path).dirty)
    for (const tab of retained) { const state = excelState(excelScope, tab.path); state.notice = '原件已删除，未导出编辑保留。请导出副本或明确关闭放弃。'; notifyExcel(state) }
    const removable = doomed.filter((tab) => !retained.includes(tab))
    for (const tab of removable) releaseTab(tab.path)
    commitClose(applyClose(tabsRef.current, new Set(removable.map((t) => t.path)), activeRef.current))
  }

  /**
   * 重命名落盘后的页签改写：目标及其子树页签路径整体改写（含脏标与活动页签）。
   * @author ddj 2026年09月22号
   * @param from 原路径
   * @param to 新路径
   */
  const remapRenamedTabs = (from, to) => {
    renameExcel(excelScope, from, to)
    setTabs((prev) => prev.map((tab) => ({ ...tab, path: remapPathOf(tab.path, from, to) })))
    setDirtyMap((prev) => {
      const next = {}
      for (const key of Object.keys(prev)) next[remapPathOf(key, from, to)] = prev[key]
      return next
    })
    setWorkbench((current) => ({ ...current, groups: current.groups.map((group) => ({ ...group,
      tabs: group.tabs.map((tab) => ({ ...tab, path: remapPathOf(tab.path, from, to) })),
      active: group.active ? remapPathOf(group.active, from, to) : null,
    })) }))
    setPlanActive(null)
    setDiskActive((prev) => (prev ? remapPathOf(prev, from, to) : prev))
  }

  // 文件树右键的重命名/删除 → 页签同步（动作在 sidebar/menuItems.ts，经窗口事件桥接；
  // 经 ref 读最新闭包，避免空依赖 effect 捕获陈旧状态）
  const tabFsSyncRef = React.useRef({ rename: () => {}, drop: () => {} })
  tabFsSyncRef.current = { rename: remapRenamedTabs, drop: dropDeletedTabs }
  React.useEffect(() => {
    const onRenamed = (event) => {
      const from = event?.detail?.from
      const to = event?.detail?.to
      if (typeof from !== 'string' || !from || typeof to !== 'string' || !to || from === to) return
      tabFsSyncRef.current.rename(from, to)
    }
    const onDeleted = (event) => {
      const path = event?.detail?.path
      if (typeof path !== 'string' || !path) return
      tabFsSyncRef.current.drop(path)
    }
    window.addEventListener('edrv:path-renamed', onRenamed)
    window.addEventListener('edrv:path-deleted', onDeleted)
    return () => {
      window.removeEventListener('edrv:path-renamed', onRenamed)
      window.removeEventListener('edrv:path-deleted', onDeleted)
    }
  }, [])

  /**
   * 在已打开页签间循环切换（文件分页归编辑器自带页签栏）。
   * @author ddj 2026年09月10号
   * @param step 步进（+1 下一个 / -1 上一个）
   */
  const cycleTab = (step) => {
    const groupTabs = benchRef.current.groups.find((group) => group.id === benchRef.current.focused)?.tabs ?? tabs
    if (groupTabs.length < 2) return
    const idx = groupTabs.findIndex((t) => t.path === active)
    const next = groupTabs[(idx + step + groupTabs.length) % groupTabs.length]
    if (!next || next.path === active) return
    flushSave()
    saveViewState(active)
    recordNav()
    setActive(next.path)
  }
  cycleTabRef.current = cycleTab

  /**
   * 轮询去重：前后记录内容一致时返回原引用，React 跳过重渲染，
   * 阻断 5s 轮询 → memo 链 → diff 重渲染/日志 的空转。
   * @author ddj 2026年08月26号
   * @param prev 当前 records
   * @param next 轮询新结果
   * @returns 内容一致返回 true
   */
  const sameRecords = (prev, next) => {
    const pk = Object.keys(prev)
    const nk = Object.keys(next)
    if (pk.length !== nk.length) return false
    for (const k of pk) {
      if (!(k in next)) return false
      if (JSON.stringify(prev[k]) !== JSON.stringify(next[k])) return false
    }
    return true
  }

  /**
   * 把共享订阅拿到的记录落进组件状态（内容一致时保持引用不变，避免整树重渲染）。
   * @private @author ddj 2026年10月19号
   * @param list 差异记录数组
   */
  const applyRecords = (list) => {
    // #region debug log
    const trace = isDebug()
    const compareStart = trace ? performance.now() : 0
    // #endregion
    const map = {}
    for (const r of list) {
      if (r.archived === true) continue
      map[r.callId] = r
    }
    setRecords((prev) => {
      const equal = sameRecords(prev, map)
      // #region debug log
      if (trace) {
        try {
          const compareMs = performance.now() - compareStart
          if (compareMs > 20) dbg(sessionId, `[DEBUG diffList] count=${list.length} compareMs=${compareMs.toFixed(1)} changed=${!equal}`)
        } catch (e) { /* 诊断不可影响轮询 */ }
      }
      // #endregion
      return equal ? prev : map
    })
  }

  /**
   * 主动刷新一次差异记录（走会话级共享通道，同会话多消费方共享一次 RPC）。
   * @private @author ddj 2026年10月19号
   * @param skipStale 是否跳过过期判定
   */
  const refreshRecords = (skipStale) => {
    if (!sessionId) return
    void refreshFeed(sessionId, skipStale === true)
  }

  /**
   * Reject callbacks for a replaced file or loader generation.
   * @private @author ddj 2026年09月28号
   * @param path Normalized tab path.
   * @param sequence Loader generation.
   * @returns Whether this load still owns the active view.
   */
  function loadCurrent(path, sequence) {
    return sequence === loadSeqRef.current && path === activeRef.current
  }

  /**
   * Commit receipt metadata in the same React batch as loaded content.
   * @private @author ddj 2026年09月28号
   * @param path Loaded tab path.
   * @param sid Session owning the operation.
   * @param sequence Loader generation.
   * @param failure Optional target-specific read/render error.
   */
  function stampLoad(path, sid, sequence, failure) {
    if (!loadCurrent(path, sequence)) return
    setReceiptLoad({ path, cwd, sessionId: sid, sequence, status: failure ? 'error' : 'ready', error: failure })
  }

  /**
   * Report a read failure without attributing another operation's error to the file.
   * @private @author ddj 2026年09月28号
   * @param path Failed tab path.
   * @param sid Session owning the load.
   * @param sequence Loader generation.
   * @param message Read failure description.
   */
  function failLoad(path, sid, sequence, message) {
    if (!loadCurrent(path, sequence)) return
    stampLoad(path, sid, sequence, message)
    setLoadError(message)
    setError(message)
    setStatus('读取失败')
  }

  /**
   * Attribute a preview decoder failure only to its still-current byte generation.
   * @private @author ddj 2026年09月28号
   * @param path Rendered file path.
   * @param sid Rendering session.
   * @param sequence Byte-load generation captured by the renderer.
   * @param message Decoder failure.
   */
  function renderLoadFail(path, sid, sequence, message) {
    if (!loadCurrent(path, sequence)) return
    /** @author ddj 2026年09月28号 @param current Committed load state. @returns Correlated failure or unchanged state. */
    const reject = (current) => acceptsLoad(current, sid, path, sequence, loadSeqRef.current)
      ? { ...current, status: 'error', error: String(message) } : current
    setReceiptLoad(reject)
  }

  /**
   * Revalidate clean cached text without replacing edits made during the request.
   * @private @author ddj 2026年09月28号
   * @param model Cached text model.
   * @param path Normalized target path.
   * @param sid Session owning the read.
   * @param sequence Loader generation.
   * @param mark Existing disk-version bookkeeping callback.
   */
  function checkCached(model, path, sid, sequence, mark) {
    if (dirtyRef.current[path]) return
    const before = model.getValue()
    /** @author ddj 2026年09月28号 @param res Disk content for a still-clean cached model. */
    const accept = (res) => {
      if (!loadCurrent(path, sequence) || dirtyRef.current[path] || model.getValue() !== before) return
      if (res?.code === 'file-missing') { void loadMissing(path, sid, sequence); return }
      if (!res?.ok) return
      missingRef.current.delete(path)
      setMissingPreview(null)
      mark(res.version)
      // Monaco 会把模型文本统一成文件 EOL；磁盘原文含混合换行时仅换行不同，不得当成内容变化重写模型
      if (sameTextIgnoreEol(res.content, before)) return
      saveViewState(path)
      setContent(res.content)
      setStatus('已加载')
    }
    rpc('edrv.read', { sessionId: sid, path }).then(accept).catch(() => {})
  }

  /**
   * 加载文件内容（对齐 VSCode model 复用：会话内已打开的 model 直接秒显，
   * 后台静默 RPC 校验防陈旧；首次打开走原读取流程）。
   * 每条成功分支都记下磁盘版本基线：外部改动轮询据此判断缓冲是否已陈旧，
   * 保存时作为版本守卫令牌随 edrv.save 回传（读后被外部改过则拒绝写入）。
   * @author ddj 2026年08月28号 / 2026年09月15号
   * @param path 文件路径
   * @param sid 会话 id
   * @param force 强制走 RPC（reloadFile 用，跳过 model 复用）
   * @param version 已知磁盘版本（缺省走 RPC 返回值）
   */
  /**
   * 把「文件已在磁盘删除」记成终态面板：不占进度条、不反复重试，并允许直接关闭页签。
   * 只有确认删除的原因才走终态；会话/权限类失败仍回退通用加载失败，保留跨端提示。
   * @private @author ddj 2026年10月31号
   * @param path 目标文件
   * @param sid 会话 id
   * @param seq 加载序号（过期响应丢弃）
   * @param failure 宿主拒绝原因（可带稳定 code）
   */
  function settleGone(path, sid, seq, failure) {
    if (!loadCurrent(path, seq)) return
    const error = failure && typeof failure === 'object' ? failure : { error: failure }
    const gone = goneStateOf(error)
      ?? (error.deleted === true ? { title: '文件已在磁盘删除', official: false, message: String(error.error ?? '') } : null)
    if (!gone) { failLoad(path, sid, seq, String(error.error ?? error)); return }
    stampLoad(path, sid, seq, gone.message)
    setLoadError(null)
    setError(null)
    setGoneFile({ ...gone, path, sessionId: sid })
    setStatus(gone.official ? '文件已删除 · 差异栏可 Keep 结案' : '文件已删除')
  }

  /** @private @author ddj 2026年10月28号 / 2026年10月31号 @param path Missing text file. @param sid Owning session. @param seq Loader generation. @sideEffects Loads deletion evidence without creating or saving the file. */
  async function loadMissing(path, sid, seq) {
    try {
      const result = await rpc('edrv.missingReview', { sessionId: sid, path })
      if (!loadCurrent(path, seq)) return
      if (!result.ok) { settleGone(path, sid, seq, result); return }
      if (!result.review) {
        // 宿主观测到文件仍在磁盘（与读取时的 file-missing 竞态）：重读一次即可；
        // 同一文件反复抖动时收尾为终态，绝不再递归重读。
        const attempts = (missingReadRef.current.get(path) ?? 0) + 1
        missingReadRef.current.set(path, attempts)
        if (attempts <= 2) { loadContent(path, sid, true); return }
        settleGone(path, sid, seq, { deleted: true, error: '文件状态在磁盘上反复变化，请稍后重试，或关闭该标签页' })
        return
      }
      missingReadRef.current.delete(path)
      if (dirtyRef.current[path] || savingRef.current.has(path)) { failLoad(path, sid, seq, '文件已删除，但有未保存编辑；请先处理本地缓冲'); return }
      const preview = { ...result.review, sessionId: sid, keepId: crypto.randomUUID(), undoId: crypto.randomUUID() }
      missingRef.current.set(path, preview)
      setMissingPreview(preview)
      setGoneFile(null)
      setContent('')
      setContentPath(path)
      setLoadError(null)
      setError(null)
      stampLoad(path, sid, seq)
      setLoadStage({ progress: 100, message: '文件已删除 · 展示最后记录快照' })
      setStatus('文件已删除 · 展示最后记录快照（只读）')
    } catch (cause) { if (loadCurrent(path, seq)) failLoad(path, sid, seq, String(cause)) }
  }

  /**
   * 读取失败后探测编码：非 UTF-8 才停在兼容面板，其余仍走通用失败面板。
   * @private @author ddj 2026年11月21号
   * @param path 目标文件
   * @param sid 会话 id
   * @param seq 加载序号
   */
  function openCompat(path, sid, seq) {
    void probeText(sid, path).then((probed) => {
      if (!loadCurrent(path, seq)) return
      if (!probed.ok) { failLoad(path, sid, seq, probed.error); return }
      // 清掉上一个文件留下的正文，保证兼容面板稳定接管空态
      setContent(null)
      setContentPath(null)
      // 能解码就直接只读打开：先让人看见内容，再决定修不修（binary 无法解码，留在诊断页）
      const decodable = probed.state.verdict.kind !== 'binary'
      setCompatView(decodable)
      setCompat(probed.state)
      setStatus('文件不是 UTF-8 · 已按 ' + probed.state.verdict.kind + ' 只读打开')
    }, (error) => { if (loadCurrent(path, seq)) failLoad(path, sid, seq, String(error)) })
  }

  /** @private @author ddj 2026年11月21号 @param target 面板状态 @param patch 局部更新 @returns 仅当仍是同一文件时更新面板 */
  function patchCompat(target, patch) {
    setCompat((current) => (!current || current.path !== target.path ? current : { ...current, ...patch }))
  }

  /** @private @author ddj 2026年11月21号 @param target 面板状态 @returns 按推荐方式写盘；成功后停在已修复态并给出撤销 */
  function applyCompatFix(target) {
    patchCompat(target, { busy: true, error: null })
    void repairText(target.sessionId, target.path, target.version).then((result) => {
      if (!result.ok) { patchCompat(target, { busy: false, error: result.error }); return }
      setCompat({ ...target, busy: false, error: null, preview: null, backup: result.backup, repairedVersion: result.version })
      setStatus('已转为 UTF-8 · 备份 ' + result.backup)
    })
  }

  /** @private @author ddj 2026年11月21号 @param target 面板状态 @returns 把备份字节还原回文件并重新探测 */
  function undoCompatFix(target) {
    if (!target.repairedVersion) return
    patchCompat(target, { busy: true, error: null })
    void undoRepair(target.sessionId, target.path, target.repairedVersion).then((result) => {
      if (!result.ok) { patchCompat(target, { busy: false, error: result.error }); return }
      setCompatView(false)
      setCompat(null)
      setStatus('已撤销修复 · 原字节已还原')
      loadContent(target.path, target.sessionId, true)
    })
  }

  /** @private @author ddj 2026年11月21号 @param target 面板状态 @returns 暂不处理：回到通用失败面板 */
  function cancelCompat(target) {
    setCompatView(false)
    setCompat(null)
    setLoadError('文件不是 UTF-8（' + target.verdict.kind + '），已暂不处理')
    setStatus('文件不是 UTF-8 · 已暂不处理')
  }

  const loadContent = (path, sid, force, version) => {
    const seq = ++loadSeqRef.current
    setReceiptLoad({ path, cwd, sessionId: sid, sequence: seq, status: 'loading' })
    setLoadError(null)
    setGoneFile(null)
    setLargeCandidate(null)
    setPagedFile(null)
    setPageChanged(null)
    /**
     * 记下磁盘版本基线；markRead=true 表示本次真的从磁盘读了内容
     * （已读版本台账随之失效，下一轮轮询按新版本重新比对）。
     */
    const mark = (ver, markRead) => {
      if (typeof ver !== 'string' || !ver) return
      revRef.current[path] = ver
      recordBaseline(scope, path, ver)
      clearSync(scope, path)
      if (markRead === true) clearReadVersion(scope, path)
    }
    if (useOffice(path)) {
      setContent('')
      setContentPath(path)
      stampLoad(path, sid, seq)
      setStatus('Univer 文档 · 查看与审阅')
      return
    }
    if (isExcelPath(path)) {
      const state = excelState(excelScope, path)
      void loadExcel(state, async () => {
        const result = await readBinaryPreview(rpc, { sessionId: sid, path })
        if (!result.ok) throw new Error(result.error || '读取 Excel 失败')
        const bytes = result.via === 'binary' ? result.bytes : base64ToBytes(result.content)
        return { bytes, version: result.version }
      }, force === true).then(() => {
        if (!loadCurrent(path, seq)) return
        recordBaseline(scope, path, state.document?.baseline)
        setContent('')
        setContentPath(path)
        stampLoad(path, sid, seq)
        setLoadStage({ progress: 100, message: 'Excel 已就绪' })
        setStatus(state.notice || 'Excel 基础编辑 · 仅导出副本')
      }).catch((error) => { if (loadCurrent(path, seq)) failLoad(path, sid, seq, String(error)) })
      return
    }
    if (isOfficePath(path)) {
      failLoad(path, sid, seq, 'Office 二进制文件不能作为文本读取；请使用其他打开方式')
      return
    }
    // 图片文件走专用通道：base64 → data URL 预览，不建 Monaco model、不进文本/差异流程
    if (isImagePath(path) && !svgTextRef.current.has(path)) {
      loadImage(path, sid, seq, version)
      return
    }
    // PDF 文件走专用通道：base64 → PDF 面板（浏览 + 注释编辑），不建 Monaco model
    if (isPdfPath(path)) {
      loadPdf(path, sid, seq, force === true, version)
      return
    }
    // GLB/FBX 模型走只读 3D 查看器：原始字节交给按需加载的查看器，不建 Monaco model
    if (isModelPath(path)) {
      loadModelFile(path, sid, seq, version)
      return
    }
    // 音频/视频走 Range 流式播放器，不整文件读入，也不创建文本 model
    if (isMediaPath(path)) {
      loadMediaView(path, sid, seq)
      return
    }
    const cachedModel = force || missingRef.current.has(path) ? null : modelsRef.current.get(path)
    if (cachedModel) {
      // model 命中：直接显示其内容（切 tab 零等待），后台静默校验
      setContent(cachedModel.getValue())
      setContentPath(path)
      setLoadStage((prev) => ({ progress: Math.max(84, prev.progress), message: '文件已读取，准备创建编辑器…' }))
      setStatus('已加载')
      stampLoad(path, sid, seq)
      checkCached(cachedModel, path, sid, seq, mark)
      return
    }
    setLoadStage({ progress: monaco ? 72 : 12, message: '读取文件内容…' })
    // #region debug log
    const readStart = isDebug() ? performance.now() : 0
    // #endregion
    rpc('edrv.read', { sessionId: sid, path }).then((res) => {
      // #region debug log
      if (readStart) {
        try { dbg(sid, `[DEBUG diffRead] force=${force === true} ok=${res?.ok === true} bytes=${typeof res?.content === 'string' ? res.content.length : 0} rpcMs=${(performance.now() - readStart).toFixed(1)}`) } catch (e) { /* 诊断不可影响文件读取 */ }
      }
      // #endregion
      if (!loadCurrent(path, seq)) return
      if (res && res.ok) {
        missingRef.current.delete(path)
        setMissingPreview(null)
        mark(res.version, true)
        setContent(res.content)
        setContentPath(path)
        stampLoad(path, sid, seq)
        setLoadStage((prev) => ({ progress: Math.max(84, prev.progress), message: '文件已读取，准备创建编辑器…' }))
        setStatus('已加载')
      } else {
        if (res?.code === 'file-missing') { void loadMissing(path, sid, seq); return }
        if (res?.code === 'invalid-utf8') { openCompat(path, sid, seq); return }
        if (res?.code === 'file-too-large') setLargeCandidate(JSON.stringify([scope, sid, path]))
        const base = res?.error ? String(res.error) : '读取失败'
        dapTrace('read-failed', { path, error: base, resolvedPath: res?.resolvedPath, cwd })
        // 带出 host 解析后的真实路径：跳转失败时一眼看出是路径解析错还是目标不存在
        const message = res?.resolvedPath ? base + '：' + relativeOf(String(res.resolvedPath), cwd) : base
        failLoad(path, sid, seq, message)
      }
    }).catch((e) => {
      if (!loadCurrent(path, seq)) return
      const message = 'read异常:' + String(e)
      failLoad(path, sid, seq, message)
    })
  }

  /**
   * 加载图片文件为 data URL（编辑区只读预览）；失败走 loadError 面板（重试经 loadContent 分派回此）。
   * @author ddj 2026年09月08号 / 2026年09月15号
   * @param path 图片文件路径
   * @param sid 会话 id
   * @param seq 加载序号（过期响应丢弃）
   * @param version 已知磁盘版本（图片同走外部改动轮询，读到新版本即重取）
   */
  const loadImage = (path, sid, seq, version) => {
    setImageSrc(null)
    setImgSize(null)
    setImgBroken(false)
    setLoadStage({ progress: monaco ? 72 : 12, message: '读取图片…' })
    readBinaryPreview(rpc, { sessionId: sid, path }).then((out) => {
      if (!loadCurrent(path, seq)) return
      if (out.ok && out.via === 'binary') {
        // 新通道：原始字节本地组 data URL（线上省 base64，本地编码为 img src 所需不可省）
        recordBaseline(scope, path, out.version || version)
        clearReadVersion(scope, path) // 刚读过内容：已读版本台账失效，下一轮按新版本比对
        setImageSrc(dataUrlOf(bytesToBase64(out.bytes), out.mime))
        stampLoad(path, sid, seq)
        setLoadStage({ progress: 100, message: '图片已就绪' })
        setStatus('已加载')
        return
      }
      noteBinFallback(sid, out)
      if (out.ok && out.via === 'base64') {
        if (!out.mime) {
          failLoad(path, sid, seq, 'host 版本过旧：图片响应缺少 mime')
          return
        }
        const imgVersion = out.version ?? version
        recordBaseline(scope, path, imgVersion)
        clearReadVersion(scope, path) // 刚读过内容：已读版本台账失效，下一轮按新版本比对
        setImageSrc(dataUrlOf(out.content, out.mime))
        stampLoad(path, sid, seq)
        setLoadStage({ progress: 100, message: '图片已就绪' })
        setStatus('已加载')
        return
      }
      const base = out.error ? String(out.error) : '读取失败'
      // 带出 host 解析后的真实路径：跳转失败时一眼看出是路径解析错还是目标不存在
      const message = out.resolvedPath ? base + '：' + String(out.resolvedPath) : base
      failLoad(path, sid, seq, message)
    }).catch((e) => {
      if (!loadCurrent(path, seq)) return
      const message = 'read异常:' + String(e)
      failLoad(path, sid, seq, message)
    })
  }

  /**
   * 加载 PDF 文件为原始字节（编辑区 PDF 面板）；命中 base64 缓存秒切，force 绕过缓存重读。
   * 面板控制器由 pdf host mount effect 产出（per-path，关闭/卸载销毁）。
   * @author ddj 2026年09月22号
   * @param path PDF 文件路径
   * @param sid 会话 id
   * @param seq 加载序号（过期响应丢弃）
   * @param force true=绕过缓存强制 RPC 重读（刷新按钮）
   * @param version 已知磁盘版本（外部改动轮询触发时带入）
   */
  const loadPdf = (path, sid, seq, force, version) => {
    if (force && pdfCtlRef.current.get(path)?.isDirty()) { setStatus('PDF 含未保存批注，未覆盖'); return }
    setPdfBytes(null)
    setLoadStage({ progress: monaco ? 72 : 12, message: '读取 PDF…' })
    const cache = pdfB64CacheRef.current
    if (force && pdfCtlRef.current.has(path)) {
      const controller = pdfCtlRef.current.get(path)
      controller.destroy()
      pdfCtlRef.current.delete(path)
      pdfNodes.current.delete(path)
    }
    const hit = !force ? cache.get(path) : undefined
    if (typeof hit === 'string' && hit) {
      // 刷新插入序（Map 按插入序 FIFO 驱逐）后秒切
      cache.delete(path)
      cache.set(path, hit)
      setPdfBytes(base64ToBytes(hit))
      stampLoad(path, sid, seq)
      setLoadStage({ progress: 100, message: 'PDF 已就绪' })
      setStatus('已加载')
      return
    }
    readBinaryPreview(rpc, { sessionId: sid, path }).then((out) => {
      if (!loadCurrent(path, seq)) return
      if (out.ok && out.via === 'binary') {
        const pdfVersion = out.version || version
        recordBaseline(scope, path, pdfVersion)
        clearReadVersion(scope, path) // 刚读过内容：已读版本台账失效，下一轮按新版本比对
        // 缓存仍存 base64（pdfB64CacheRef 形状不变，命中路径零改动）；字节直通面板省一次解码
        cache.set(path, bytesToBase64(out.bytes))
        while (cache.size > 6) cache.delete(cache.keys().next().value)
        setPdfBytes(out.bytes)
        stampLoad(path, sid, seq)
        setLoadStage({ progress: 100, message: 'PDF 已就绪' })
        setStatus('已加载')
        return
      }
      noteBinFallback(sid, out)
      if (out.ok && out.via === 'base64') {
        const pdfVersion = out.version ?? version
        recordBaseline(scope, path, pdfVersion)
        clearReadVersion(scope, path) // 刚读过内容：已读版本台账失效，下一轮按新版本比对
        cache.set(path, out.content)
        while (cache.size > 6) cache.delete(cache.keys().next().value)
        setPdfBytes(base64ToBytes(out.content))
        stampLoad(path, sid, seq)
        setLoadStage({ progress: 100, message: 'PDF 已就绪' })
        setStatus('已加载')
        return
      }
      const base = out.error ? String(out.error) : '读取失败'
      const message = out.resolvedPath ? base + '：' + String(out.resolvedPath) : base
      failLoad(path, sid, seq, message)
    }).catch((e) => {
      if (!loadCurrent(path, seq)) return
      const message = 'read异常:' + String(e)
      failLoad(path, sid, seq, message)
    })
  }

  /**
   * 读取 GLB/FBX 原始字节并交给按需加载的 3D 查看器；不把模型当文本解析或保存。
   * @author ddj 2026年12月29号
   * @param path 模型文件路径
   * @param sid 会话 id
   * @param seq 加载序号（过期响应丢弃）
   * @param version 已知磁盘版本
   */
  const loadModelFile = (path, sid, seq, version) => {
    setModelLoad(null)
    setModelReady(null)
    setLoadStage({ progress: monaco ? 72 : 12, message: '读取 3D 模型…' })
    readBinaryPreview(rpc, { sessionId: sid, path }).then((out) => {
      if (!loadCurrent(path, seq)) return
      const format = modelFormatOf(path)
      if (!format) { failLoad(path, sid, seq, '仅支持 GLB、FBX 和 OBJ 模型预览'); return }
      let bytes = null
      if (out.ok && out.via === 'binary') bytes = out.bytes
      else {
        noteBinFallback(sid, out)
        if (out.ok && out.via === 'base64') bytes = base64ToBytes(out.content)
      }
      if (!bytes) {
        const base = out.error ? String(out.error) : '读取模型失败'
        const message = out.resolvedPath ? base + '：' + String(out.resolvedPath) : base
        failLoad(path, sid, seq, message)
        return
      }
      const modelVersion = out.version || version
      recordBaseline(scope, path, modelVersion)
      clearReadVersion(scope, path)
      setLoadError(null)
      setError(null)
      setModelLoad({ path, sessionId: sid, sequence: seq, bytes, format })
      stampLoad(path, sid, seq)
      setLoadStage({ progress: 90, message: '解析 3D 模型…' })
      setStatus('正在解析 3D 模型…')
    }).catch((error) => {
      if (!loadCurrent(path, seq)) return
      failLoad(path, sid, seq, '读取模型异常：' + String(error))
    })
  }

  /**
   * 准备音频/视频播放器信息；真实字节由宿主 Range 路由按需流式返回。
   * @author ddj 2026年12月29号
   * @param path 媒体文件路径
   * @param sid 会话 id
   * @param seq 加载序号
   */
  const loadMediaView = (path, sid, seq) => {
    setMediaLoad(null)
    setMediaReady(null)
    const info = mediaInfoOf(path)
    if (!info) { failLoad(path, sid, seq, '仅支持常见音频或视频文件'); return }
    setLoadError(null)
    setError(null)
    setLoadStage({ progress: 80, message: '加载' + info.label + '信息…' })
    setStatus('正在加载' + info.label + '…')
    setMediaLoad({
      path,
      sessionId: sid,
      sequence: seq,
      kind: info.kind,
      mime: info.mime,
      label: info.label,
      streamUrl: mediaUrlOf(sid, path),
    })
    stampLoad(path, sid, seq)
  }

  // 挂载：接入会话级共享订阅（单定时器由 recordsFeed 持有，本组件不再自建 interval）
  React.useEffect(() => {
    if (!sessionId || props.visible === false) return undefined
    const offRecords = subscribeRecords(sessionId, applyRecords)
    const offErrors = subscribeErrors(sessionId, (message) => setError('list异常:' + message))
    refreshRecords()
    return () => { offRecords(); offErrors() }
  }, [sessionId, props.visible])

  /**
   * 展示外部同步提示（按路径+类型去重：同一文件重复回调不重置已关闭的提示）。
   * @author ddj 2026年09月15号
   * @param flag 同步标记
   */
  const markDiskFlag = (flag) => {
    setDiskFlag((prev) => (prev && prev.path === flag.path && prev.kind === flag.kind ? prev : flag))
  }

  /**
   * 外部改动落地：干净缓冲直接刷入（含差异标记重算），脏缓冲只提示不覆盖。
   * 经 ref 暴露给轮询 hook（hook 只负责观测，IO/UI 全在这里）。
   * @author ddj 2026年09月15号
   * @param change 轮询判定出的外部变更
   */
  function onDiskChange(change) {
    if (!change || !change.path) return
    if (isExcelPath(change.path)) {
      const state = excelState(excelScope, change.path)
      state.notice = state.dirty ? '原件发生外部修改或删除，编辑已保留；不会覆盖原件。' : '原件已变化，请点击重新读取；不会自动覆盖当前视图。'
      notifyExcel(state)
      markDiskFlag({ path: change.path, kind: change.kind === 'deleted' ? 'deleted' : 'conflict', at: Date.now() })
      return
    }
    // 文件树同步：目录缓存按该路径失效并强制重列（外部新增/删除/改名都能看到）
    const eventId = emitFileChanged(change.path, { scope, kind: change.kind === 'deleted' ? 'structure' : 'text' })
    if (change.kind === 'modified' && change.path !== activeRef.current) {
      if (isModelPath(change.path) || isMediaPath(change.path)) return
      const currentScope = scope, map = modelsRef.current
      void rpc('edrv.read', { sessionId, path: change.path }).then((result) => {
        if (!result?.ok || map !== modelsRef.current || dirtyRef.current[change.path]) return
        const model = map.get(change.path)
        if (model && !model.isDisposed?.()) {
          programmaticRef.current = true
          try { model.setValue(result.content) } finally { programmaticRef.current = false }
        }
        revRef.current[change.path] = result.version
        docRef.current?.baseline(change.path, result.version, false)
        recordBaseline(currentScope, change.path, result.version)
        clearSync(currentScope, change.path)
      }).catch(() => {})
      return
    }
    if (change.kind === 'modified' && (paging || pageChanged === pageIdentity) && change.path === activeRef.current) {
      // Invalidates the old page cursor immediately; retain an identity-scoped notice until explicit reread.
      loadContent(change.path, sessionId, true)
      setPageChanged(pageIdentity)
      setStatus('文件已变化，请重新读取')
      emitRefresh({ scope, paths: [change.path], kind: 'text', eventId })
      return
    }
    if (change.kind === 'modified') {
      // 干净缓冲：强制从磁盘重读（跳过 model 复用），差异标记随之重算
      loadContent(change.path, sessionId, true)
      clearSync(scope, change.path)
      setDiskFlag((prev) => (prev && prev.path === change.path ? null : prev))
      setStatus('已同步外部修改 ' + new Date().toTimeString().slice(0, 8))
      emitRefresh({ scope, paths: [change.path], kind: 'text', eventId })
      return
    }
    if (change.kind === 'deleted' && change.path === activeRef.current && !dirtyRef.current[change.path] && !savingRef.current.has(change.path)) {
      loadContent(change.path, sessionId, true)
    }
    const kind = change.kind === 'deleted' ? 'deleted' : 'conflict'
    markDiskFlag(readSync(scope, change.path) ?? { path: change.path, kind, at: Date.now() })
    setStatus(kind === 'deleted' ? '文件已被外部删除' : '外部已修改（未保存的编辑保留）')
  }
  diskChangeRef.current = onDiskChange

  /**
   * 版本变化时读磁盘并与缓冲比对：内容相同 → 只推进基线（不做无意义重载）；
   * 内容不同 → 由判定表决定自动刷入还是冲突提示。
   * @author ddj 2026年09月15号
   * @param path 文件路径
   * @returns 比对结果；模型不可用/读失败 → null（按「需要重载」处理）
   */
  function readDiskCompare(path) {
    if (isExcelPath(path) || useOffice(path) || isModelPath(path) || isMediaPath(path)) return Promise.resolve({ equal: false })
    // A read-only page has no full Monaco buffer to compare. Acknowledge the observed
    // version as changed so polling advances its baseline instead of invalidating every reread.
    if (path === activeRef.current && (paging || pageChanged === pageIdentity)) return Promise.resolve({ equal: false })
    const model = modelsRef.current?.get(path)
    if (!model || typeof model.getValue !== 'function') return Promise.resolve(null)
    return rpc('edrv.read', { sessionId, path }).then((res) => {
      if (!res || !res.ok) return null
      return { equal: res.content === model.getValue() }
    }).catch(() => null)
  }

  // 外部改动轮询：观测交给 hook，动作落 onDiskChange（干净自动刷入 / 脏缓冲提示）
  useFileWatch({
    sessionId,
    scope,
    tabsRef: tabPathsRef,
    dirtyRef,
    onReadDisk: readDiskCompare,
    onDiskChange: (change) => diskChangeRef.current?.(change),
  })

  React.useEffect(() => {
    let alive = true
    let loading = false
    const publishLsp = (servers) => { if (alive) setLspServers(Array.isArray(servers) ? servers : []) }
    const refreshLsp = async () => {
      if (loading || props.visible === false || document.hidden) return
      loading = true
      try { publishLsp(await refreshStatus(true)) }
      finally { loading = false }
    }
    const unsubscribe = onLspProgress(publishLsp)
    void refreshLsp()
    const timer = setInterval(refreshLsp, 1500)
    document.addEventListener('visibilitychange', refreshLsp)
    return () => { alive = false; unsubscribe(); clearInterval(timer); document.removeEventListener('visibilitychange', refreshLsp) }
  }, [sessionId, props.visible])

  // LSP 会话：EditorView 持有权威 sessionId，直接写入 lspClient 并广播。
  // 直接调用不依赖事件时序（订阅可能晚于首次派发），广播供其它消费方复用。
  // @author ddj 2026年09月11号
  React.useEffect(() => {
    if (!sessionId) return
    setLspSession(sessionId)
    window.dispatchEvent(new CustomEvent('edrv:lsp-session', { detail: { sessionId } }))
  }, [sessionId])

  // AI 补全状态事件：busy/ok/error/idle 即时上栏；ok 3s、error 10s 后回落就绪
  React.useEffect(() => {
    const apply = (state, detail) => {
      if (aiStatusTimer.current) { clearTimeout(aiStatusTimer.current); aiStatusTimer.current = null }
      setAiStatus((prev) => ({ state, detail: detail ?? null, enabled: state === 'config' ? detail?.enabled === true : prev.enabled }))
      if (state === 'ok') aiStatusTimer.current = setTimeout(() => setAiStatus((p) => (p.state === 'ok' ? { ...p, state: 'idle' } : p)), 3000)
      else if (state === 'error') aiStatusTimer.current = setTimeout(() => setAiStatus((p) => (p.state === 'error' ? { ...p, state: 'idle' } : p)), 10000)
    }
    const onAiStatus = (e) => { if (e?.detail?.state) apply(e.detail.state, e.detail.detail) }
    const onAiConfig = (e) => apply('config', { enabled: e?.detail?.enabled === true })
    window.addEventListener('edrv:ai-status', onAiStatus)
    window.addEventListener('edrv:ai-config', onAiConfig)
    apply('config', { enabled: aiInlineEnabled() })
    return () => {
      window.removeEventListener('edrv:ai-status', onAiStatus)
      window.removeEventListener('edrv:ai-config', onAiConfig)
      if (aiStatusTimer.current) clearTimeout(aiStatusTimer.current)
    }
  }, [])

  // 代码片段：会话切换让补全按当前工作区叠加项目片段；配置文件保存后失效缓存即时生效
  React.useEffect(() => {
    setSnippetsSession(sessionId)
  }, [sessionId])
  React.useEffect(() => {
    const onChanged = () => invalidateSnippets()
    window.addEventListener('edrv:snippets-changed', onChanged)
    return () => window.removeEventListener('edrv:snippets-changed', onChanged)
  }, [])

  const fileOpenRef = React.useRef(null)
  /** @private @author ddj 2026年10月08号 @param e Routed file request. Always uses the current workspace and save/preview callbacks. */
  fileOpenRef.current = (e) => {
    if (e?.detail?.sessionId && e.detail.sessionId !== sessionId) return
    if (e?.detail?.ownerId && e.detail.ownerId !== props?.ownerId) return
    if (!e?.detail?.ownerId && props?.visible === false) return
    const p = e?.detail?.path
    if (!p) return
    // G9：入口统一归一为工作区相对路径（差异栏/对话链接/LSP 跳转等都经此事件）
    const normalized = tabPath(p)
    if (!normalized) return
    // 记为「最近打开」：随后触发的界面状态恢复要把这条算进去，否则滞后的存档会把刚点开的
    // 文件顶掉（2026-11-26 实测：链接打开 BootText.cs 后立刻被恢复成 GameInitState.cs）
    markRecentOpen(scope, normalized)
    if (e?.detail?.univer === true && (!e.detail.sessionId || e.detail.sessionId === sessionId)) {
      flushSave()
      setOfficeExplicit((previous) => new Set([...previous, normalized]))
      setOfficeFallback((previous) => { const next = new Set(previous); next.delete(normalized); return next })
    }
    if (e?.detail?.focusDiff === true) {
      recordNav()
      pendingFocusRef.current = { path: normalized, region: null }
      setFocusRequest((value) => value + 1)
      addTab(normalized, true, false)
      return
    }
    if (e?.detail?.line != null) {
      // LSP/搜索跳转：打开并定位到行列（endLine/endColumn 为目标区间，供落地高亮）
      openFileAt(normalized, e?.detail?.line, e?.detail?.column, e?.detail?.endLine, e?.detail?.endColumn)
      return
    }
    recordNav()
    addTab(normalized, true, e?.detail?.preview)
  }
  React.useEffect(() => {
    /** @private @author ddj 2026年10月08号 @param event File navigation event. Dispatch to the latest render closure. */
    const onOpen = (event) => fileOpenRef.current?.(event)
    const onShowLauncher = (event) => {
      const tab = event?.detail?.tab
      if (tab === 'pending' || tab === 'archive') setLauncherTab(tab)
      setLauncherOpen(true)
    }
    window.addEventListener('edrv:open-editor', onOpen)
    window.addEventListener('edrv:show-launcher', onShowLauncher)
    const onStatus = (e) => { if (e?.detail?.text) setStatus(e.detail.text) }
    window.addEventListener('edrv:status', onStatus)
    return () => {
      window.removeEventListener('edrv:open-editor', onOpen)
      window.removeEventListener('edrv:show-launcher', onShowLauncher)
      window.removeEventListener('edrv:status', onStatus)
    }
  }, [sessionId])

  // 对话输入区的唯一差异 dock 读取此会话快照；编辑器卸载时只清理自己的发布者令牌。
  const dockSourceRef = React.useRef({})
  React.useEffect(() => () => {
    clearDiffDock(sessionId, dockSourceRef.current)
    if (layout === 'side') setSidePending(sessionId, 0)
  }, [sessionId])

  // DSH composer 保持原生布局；编辑区只读取几何边界并同步自己的高度。
  // 侧栏形态：面板容器自带高度，跳过 composer 几何同步（面板内无会话滚动区）。
  React.useLayoutEffect(() => {
    if (layout === 'side' || layout === 'narrow') return
    const root = viewRootRef.current
    const scroll = root?.closest?.('[data-conversation-scroll]')
    if (!root || !scroll) return
    let seat = null
    let frame = null
    let resizeObserver = null
    const update = () => {
      frame = null
      const rootRect = root.getBoundingClientRect()
      const scrollRect = scroll.getBoundingClientRect()
      const seatRect = seat?.getBoundingClientRect?.()
      const height = editorHeight(rootRect.top, scrollRect.bottom, seatRect?.top)
      root.style.setProperty('--edrv-editor-height', height + 'px')
    }
    const scheduleUpdate = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(update)
    }
    const attachSeat = () => {
      const next = scroll.querySelector?.('[data-composer-seat]')
      if (next === seat) {
        scheduleUpdate()
        return
      }
      resizeObserver?.disconnect()
      seat = next
      resizeObserver = null
      if (seat && typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(scheduleUpdate)
        resizeObserver.observe(seat)
      }
      scheduleUpdate()
    }
    attachSeat()
    const mutationObserver = typeof MutationObserver === 'function'
      ? new MutationObserver(attachSeat)
      : null
    mutationObserver?.observe(scroll, { childList: true })
    const scrollObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleUpdate) : null
    scrollObserver?.observe(scroll)
    window.addEventListener('resize', scheduleUpdate)
    scheduleUpdate()
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      resizeObserver?.disconnect()
      scrollObserver?.disconnect()
      mutationObserver?.disconnect()
      window.removeEventListener('resize', scheduleUpdate)
      root.style.removeProperty('--edrv-editor-height')
    }
  }, [sessionId, layout])

  // localStorage 恢复页签（v3：页签带 pinned；按工作区作用域；cwd 晚到 sid→ws 切换时重恢复一次）
  React.useEffect(() => {
    if (!sessionId || restoredScopeRef.current === scope) return
    restoredScopeRef.current = scope
    setLayoutScope(scope)
    // model 缓存跟随作用域（切工作区释放旧作用域模型；同工作区跨挂载复用）
    modelsRef.current = modelsForScope(scope)
    // Markdown 预览态同样按作用域恢复（重启/换端口后由界面状态镜像回填，见 lateHydrateRef 分支）
    mdPreviewRef.current = mdPreviewLoad(String(scope))
    docRef.current = docStores.current.get(scope) ?? null
    for (const controller of pdfCtlRef.current.values()) controller.destroy()
    pdfCtlRef.current.clear()
    pdfNodes.current.clear()
    pdfB64CacheRef.current.clear()
    revRef.current = {}
    savingRef.current.clear()
    const restoredDirty = {}
    for (const path of modelsRef.current.keys()) {
      const item = docRef.current?.state(path)
      if (item?.dirty) restoredDirty[path] = true
      if (item?.rev) revRef.current[path] = item.rev
      if (item?.saving) savingRef.current.add(path)
    }
    setDirtyMap(restoredDirty)
    setTabs([])
    setDiskActive(null)
    setContent(null)
    setContentPath(null)
    // 恢复要把「刚发生的打开」算进来：存档滞后于事件，整份塞回会把刚点开的文件顶掉
    //（2026-11-26 实测：链接打开 BootText.cs 后，恢复又把它换回 GameInitState.cs）
    const pending = recentOpenOf(scope)
    try {
      const savedLayout = parseLayout(localStorage.getItem(CACHE_KEY.editorLayout + String(scope)), cwd)
      if (savedLayout) {
        const restored = savedLayout.groups.flatMap((group) => group.tabs)
        const selected = savedLayout.groups.find((group) => group.id === savedLayout.focused)?.active ?? null
        const merged = applyRecentOpen(restored, selected, pending)
        setWorkbench(savedLayout)
        setTabs(merged.tabs)
        setPlanActive(null)
        setDiskActive(merged.active)
        return
      }
      setWorkbench(createLayout())
      // v3 优先；缺失时回读 v2（旧版纯路径数组）——normalizeTabs 兼容两种形状
      const raw = localStorage.getItem(CACHE_KEY.editor + String(scope))
        ?? localStorage.getItem(CACHE_KEY.editorLegacy + String(scope))
      if (raw) {
        const saved = JSON.parse(raw)
        // G9：迁移历史持久化里的绝对路径页签（旧版差异入口写入），并顺带按新形态去重
        const restored = normalizeTabs(saved?.tabs, cwd)
        if (restored.length) {
          // 活动路径同形态归一，否则恢复后匹配不到任何页签（pickActive 回退首个）
          const wanted = typeof saved?.active === 'string' ? tabPathOf(saved.active, cwd) : saved?.active
          const activePath = pickActive(restored, wanted)
          // 上限已下调过（或历史存档超限）：恢复即收敛。此时页签均未编辑、无脏数据，
          // 故只做纯计算裁剪，不走 closeTabs（避免无谓的落盘探测与状态栏提示）。
          // evictPlan 已保护活动页签，无需额外 keep。
          const limit = getMaxOpenEditors()
          const plan = evictPlan(restored, limit, { active: activePath, used: {} })
          const dropped = new Set(plan)
          const kept = plan.length ? restored.filter((tab) => !dropped.has(tab.path)) : restored
          const baseActive = kept.some((tab) => tab.path === activePath) ? activePath : (kept[0]?.path ?? null)
          const merged = applyRecentOpen(kept, baseActive, pending)
          setTabs(merged.tabs)
          setActive(merged.active)
          reportUiStateEvent(
            '页签恢复（scope=' + String(scope) + '）：存档 ' + restored.length + ' 个、保留 ' + merged.tabs.length
            + ' 个、活动 ' + String(merged.active),
          )
        } else {
          // 存档归一化后没有页签：仍要保住刚发生的打开，别把编辑器清成空白
          if (pending) {
            setTabs(insertTab([], pending))
            setActive(pending)
          }
          reportUiStateEvent('页签恢复（scope=' + String(scope) + '）：存档非空但归一化后为 0 个')
        }
      } else {
        // 无存档时同理：本次挂载期间被事件点开的文件就是唯一页签
        if (pending) {
          setTabs(insertTab([], pending))
          setActive(pending)
        }
        reportUiStateEvent('页签恢复（scope=' + String(scope) + '）：localStorage 无存档')
      }
    } catch (e) {
      reportUiStateEvent('页签恢复失败（scope=' + String(scope) + '）: ' + String(e), 'warn')
    }
  }, [sessionId, scope, hydrateTick])

  // 镜像迟到回填：重启换 origin 时首帧读不到存档，host 回填完成后重跑一次恢复。
  // 仅在本页签尚未恢复出任何内容时重跑（用户已打开/关闭过页签则不打扰）。
  React.useEffect(() => onUiStateReady(() => {
    if (tabsRef.current.length) return
    restoredScopeRef.current = null
    setHydrateTick((v) => v + 1)
  }), [])

  // 导航历史按工作区作用域隔离：同工作区切换对话保留历史，跨工作区换实例
  React.useEffect(() => {
    const history = navHistoryFor(scope)
    // 空实例（首次创建/换作用域）才用存档恢复，避免覆盖本次会话已积累的历史；
    // 换 origin 时存档由镜像迟到回填，hydrateTick 变化后再跑一次本效应
    const current = history.snapshot()
    if (!current.past.length && !current.future.length) {
      const saved = navStateLoad(String(scope))
      if (saved) history.restore(saved)
      reportUiStateEvent(
        '导航历史恢复（scope=' + String(scope) + '）：'
        + (saved ? 'past=' + saved.past.length + ' future=' + saved.future.length : 'localStorage 无存档'),
      )
    }
    navRef.current = history
    navPendingRef.current = null
    if (navCursorTimerRef.current) { clearTimeout(navCursorTimerRef.current); navCursorTimerRef.current = null }
    setNavTick((v) => v + 1)
  }, [scope, hydrateTick])

  React.useEffect(() => {
    if (!sessionId || layoutScope !== scope || !uiStateSettled()) return
    try { localStorage.setItem(CACHE_KEY.editorLayout + String(scope), JSON.stringify(workbench)) } catch { /* Storage can be unavailable. */ }
  }, [workbench, layoutScope, sessionId, scope, hydrateTick])

  // 导航双栈落 localStorage（同原文去重写；镜像层负责跨重启）：刷新/重启后前进后退与当前位置仍在
  React.useEffect(() => {
    if (!sessionId || !uiStateSettled()) return
    navStateSave(String(scope), navRef.current?.snapshot?.() ?? null)
  }, [navTick, cursor, active, sessionId, scope, hydrateTick])

  React.useEffect(() => {
    if (!sessionId || !uiStateSettled()) return
    try {
      // v3 写入：页签带 pinned（只写有值字段，减小体积）；固定态随工作区作用域持久化
      const payload = { tabs: tabs.map((t) => (t.pinned ? { path: t.path, pinned: true } : { path: t.path })), active }
      localStorage.setItem(CACHE_KEY.editor + String(scope), JSON.stringify(payload))
    }
    catch (e) { /* 忽略 */ }
  }, [tabs, active, sessionId, scope, hydrateTick])

  /**
   * 标记页签为「最近使用」（LRU 序号单调递增；编辑动作也算使用，见 onEdit）。
   * @author ddj 2026年09月18号
   * @param path 页签路径
   */
  const touchTab = (path) => {
    if (!path) return
    const state = tabUseRef.current
    state.seq += 1
    state.used[path] = state.seq
  }

  // 页签上限设置变更（edrv:max-open-editors）→ 更新上限态并触发下方淘汰 effect 复算
  React.useEffect(() => {
    const onLimit = () => setTabLimit(getMaxOpenEditors())
    window.addEventListener('edrv:max-open-editors', onLimit)
    return () => window.removeEventListener('edrv:max-open-editors', onLimit)
  }, [])

  // LRU 使用序维护：活动页签变化即标记；顺带把 used 表裁剪到当前页签集合，
  // 否则长会话中已关闭页签的条目会永久堆积（内存无界增长）。
  // ⚠️ 本 effect 必须声明在淘汰 effect 之前：先标记再淘汰，才能保证「刚打开/刚切到的
  // 页签」不会在同一次 commit 里被当作最久未用者淘汰。
  React.useEffect(() => {
    if (active) touchTab(active)
    const alive = new Set(tabs.map((t) => t.path))
    const used = tabUseRef.current.used
    for (const path of Object.keys(used)) if (!alive.has(path)) delete used[path]
  }, [tabs, active])

  // 页签超限淘汰：关闭最久未使用的页签（固定页签与活动页签受保护；见 tabActions.evictPlan）。
  // 复用 closeTabs：它已实现 flushSave + persistDirty（脏页签先静默落盘）+ releaseTab + commitClose，
  // 故「超限淘汰脏页签」不会丢用户编辑。淘汰后 tabs 变化 → 本 effect 复算 evictPlan 返回空 → 自然收敛。
  React.useEffect(() => {
    const protectedPaths = new Set(benchRef.current.groups.map((group) => group.active).filter(Boolean))
    const plan = evictPlan(tabsRef.current, tabLimit, { active: activeRef.current, used: tabUseRef.current.used })
      .filter((path) => !protectedPaths.has(path) && !dirtyRef.current[path] && !savingRef.current.has(path))
    if (!plan.length) return
    closeTabs(applyClose(tabsRef.current, new Set(plan), activeRef.current), '已关闭最久未使用的页签')
  }, [tabs, tabLimit, active])

  // 侧边栏状态：恢复（显隐/宽度/激活面板）；侧栏与窄屏形态各自独立键（默认收起，不共享页签形态偏好）
  // 宽度下限来自通用设置 sidebarMinWidth（默认 300），恢复值按其重夹
  const sidebarKey = CACHE_KEY.sidebar + (layout === 'side' ? 'side.' : layout === 'narrow' ? 'narrow.' : '') + String(scope)
  React.useEffect(() => {
    if (!sessionId) return
    try {
      const raw = localStorage.getItem(sidebarKey)
      if (raw) {
        const saved = JSON.parse(raw)
        // 窄屏抽屉不恢复展开态，避免每次进入插件页都自动盖住编辑区
        if (typeof saved.on === 'boolean' && layout !== 'narrow') setSidebarOn(saved.on)
        if (typeof saved.width === 'number') setSidebarW(Math.max(getSidebarMinWidth(), Math.min(560, saved.width)))
        if (typeof saved.panel === 'string') setActivePanel(saved.panel)
        reportUiStateEvent(
          '侧栏恢复（键 ' + sidebarKey + '）：on=' + String(saved.on) + ' width=' + String(saved.width)
          + ' panel=' + String(saved.panel),
        )
      } else {
        reportUiStateEvent('侧栏恢复（键 ' + sidebarKey + '）：localStorage 无存档')
      }
    } catch (e) {
      reportUiStateEvent('侧栏恢复失败（键 ' + sidebarKey + '）: ' + String(e), 'warn')
    }
  }, [sessionId, sidebarKey, hydrateTick])

  // 侧边栏最小宽度设置变更（edrv:sidebar-min-width）→ 更新 minW 并重夹当前宽度
  const [sidebarMinW, setSidebarMinW] = React.useState(() => getSidebarMinWidth())
  React.useEffect(() => {
    const onMinChange = () => {
      setSidebarMinW(getSidebarMinWidth())
      setSidebarW((w) => Math.max(getSidebarMinWidth(), w))
    }
    window.addEventListener('edrv:sidebar-min-width', onMinChange)
    return () => window.removeEventListener('edrv:sidebar-min-width', onMinChange)
  }, [])

  // 侧边栏状态持久化（窄屏只保存面板与宽度，不把临时抽屉展开态写回存档）
  React.useEffect(() => {
    if (!sessionId || !uiStateSettled()) return
    const savedSidebar = layout === 'narrow'
      ? { width: sidebarW, panel: activePanel }
      : { on: sidebarOn, width: sidebarW, panel: activePanel }
    try { localStorage.setItem(sidebarKey, JSON.stringify(savedSidebar)) }
    catch (e) { /* 忽略 */ }
  }, [sidebarOn, sidebarW, activePanel, sessionId, sidebarKey, hydrateTick])
  // 编辑器键位（侧栏/保存/搜索/Markdown 预览/导航/页签循环）已归官方 shortcuts 机制派发：
  // 官方 resolve → 指令注册表 run → `edrv.command.*` 事件 → 下方「指令系统接线」表执行。
  // 历史 capture 监听移除（与官方派发并存会双执行）；Markdown 预览的「非 .md 不吞键」
  // 语义由命令 available()（activePathStore + isMarkdownPath）承载，可用性为假时官方派发放行。

  /**
   * 打开搜索面板（Ctrl+Shift+F 与命令栏「在工作区中搜索」的唯一动作）。
   *
   * 若编辑器有选区，把选区文本作为一次性种子交给搜索面板自动填入（需求 1）；
   * 无选区/无编辑器时种子为空，行为与改动前一致（仅展开并聚焦）。
   * 种子经 searchSeed 模块交棒而非事件 detail：侧栏原本收起时搜索面板尚未挂载，
   * 事件 detail 会丢；面板挂载后自行取走槽内种子。
   * @author ddj 2026年09月18号
   */
  const openSearchPanel = () => {
    const ed = editorRef.current
    const model = ed?.getModel?.()
    const sel = ed?.getSelection?.()
    let selected = ''
    if (model && sel && (sel.startLineNumber !== sel.endLineNumber || sel.startColumn !== sel.endColumn)) {
      // 选中区间文本（多行时 seedQueryOf 只取首行）
      selected = model.getValueInRange?.(sel) ?? ''
    }
    setSearchSeed(selected)
    setSidebarOn(true)
    setActivePanel('search')
    setTimeout(() => window.dispatchEvent(new CustomEvent('edrv:search-focus')), 0)
  }

  React.useEffect(() => bindPanelCommand('searchInFiles', { sessionId, cwd: cwd ?? undefined }, openSearchPanel), [sessionId, cwd])

  // Ctrl+Shift+F / Ctrl+Shift+V / Alt+←→ / Ctrl+Alt+←→ 的 capture 监听已随官方派发改造移除（见上）。

  // 整行上下移动的实现见下方「指令系统接线」effect（moveRow 单点定义，命令栏与键位共用）。

  // SVN 能力状态：scope 变化拉取 + `edrv:svn-status` 事件驱动刷新（菜单/页签/命令面板显隐数据源）
  React.useEffect(() => {
    ensureSvnStatus(sessionId, scope)
    const onSvnStatus = (event) => {
      if (!event?.detail?.scope || event.detail.scope === scope) setSvnStatus(getSvnStatus(scope))
    }
    window.addEventListener('edrv:svn-status', onSvnStatus)
    // 缓存命中时 ensure 直接 return、不广播事件，须同步读回当前 scope 的载荷：
    // 否则从非 SVN 工作区切回 SVN 工作区后，状态残留上一个工作区的 managed:false，
    // 右键菜单/页签菜单的 SVN 组会整组消失（与下方变更清单 effect 的同步语句同理）。
    setSvnStatus(getSvnStatus(scope))
    return () => window.removeEventListener('edrv:svn-status', onSvnStatus)
  }, [sessionId, scope])

  // SVN 变更清单：状态就绪且受管理时才拉取（非 SVN 工作区零请求）+ `edrv:svn-changes` 驱动刷新
  // 依赖里放 managed/svnCli：状态后到时会自动补拉（首次渲染时状态尚为 null）
  React.useEffect(() => {
    const ready = Boolean(svnStatus?.managed && svnStatus?.svnCli)
    if (ready) ensureSvnChanges(sessionId, scope)
    const onSvnChanges = (event) => {
      if (!event?.detail?.scope || event.detail.scope === scope) setSvnChanges(getSvnChanges(scope))
    }
    window.addEventListener('edrv:svn-changes', onSvnChanges)
    // 状态刚到达（同轮已拉到清单）时也同步一次当前值，避免事件早于监听错过
    setSvnChanges(getSvnChanges(scope))
    return () => window.removeEventListener('edrv:svn-changes', onSvnChanges)
  }, [sessionId, scope, svnStatus?.managed, svnStatus?.svnCli])

  // SVN 日志：弹窗打开期间订阅 `edrv:svn-log`（键经 svnLogKeyOf 统一拼装，含 P1-4/P1-5/P1-6 选项维度）
  React.useEffect(() => {
    if (!svnLog) return undefined
    const target = svnLog.target || ''
    const opts = svnLogOptsOf(svnLog)
    const key = svnLogKeyOf(scope, target, opts)
    const sync = (event) => {
      dshTrace('svnLog.syncEvent', { got: event?.detail?.key ?? null, expected: key })
      if (event?.detail?.key && event.detail.key !== key) return
      setSvnLogData(getSvnLog(scope, target, 0, opts))
      setSvnLogBusy(false)
    }
    window.addEventListener('edrv:svn-log', sync)
    // 打开时先同步一次（状态层可能已缓存）
    setSvnLogData(getSvnLog(scope, target, 0, opts))
    return () => window.removeEventListener('edrv:svn-log', sync)
  }, [svnLog, scope])

  // P1-9：文件目标拉取工作副本版号（目录/根不拉，官方对目录需 crawl 工作副本，本插件不做）
  React.useEffect(() => {
    if (!svnLog || !svnLog.target) { setSvnLogWcRev(null); return undefined }
    let live = true
    void svnWcRev(sessionId, svnLog.target).then((rev) => { if (live) setSvnLogWcRev(rev) })
    return () => { live = false }
  }, [svnLog?.target, sessionId])

  /**
   * 指令系统接线：命令栏/键位/第三方派发的 `edrv.command.*` 事件落到编辑器动作。
   * 全部动作经最新闭包执行（与窗口级键位监听同源）；事件名逐条字面书写，
   * 便于与指令目录（ui/commandCatalog）静态对照（tests/commands.test.ts 有断言）。
   * @author ddj 2026年09月10号
   */
  React.useEffect(() => {
    /** 整行上下移动：Monaco 内置 cursorUp/Down 会丢列位，故按期望列自行定位（连续移动保持同列）。 */
    const moveRow = (step) => {
      const ed = editorRef.current
      const model = ed?.getModel?.()
      const pos = ed?.getPosition?.()
      if (!ed || !model || !pos) return
      const col = rowNavColRef.current ?? pos.column
      const line = Math.max(1, Math.min(model.getLineCount(), pos.lineNumber + step))
      if (line === pos.lineNumber) return
      const maxCol = model.getLineMaxColumn(line)
      rowNavColRef.current = col
      rowNavMoveRef.current = true
      ed.setPosition({ lineNumber: line, column: Math.max(1, Math.min(col, maxCol)) })
      ed.revealLineInCenterIfOutsideViewport?.(line)
    }
    const handlers = [
      ['edrv.command.save', () => { if (editorRef.current?.getModel?.()) { flushSave(); doSaveRef.current?.(false) } }],
      // 快速打开由 QuickOpen 自己接该事件（它持有搜索框 ref），此处不重复实现
      ['edrv.command.toggleSidebar', () => setSidebarOn((v) => !v)],
      ['edrv.command.toggleMarkdownPreview', () => {
        const path = activeRef.current
        if (!isMarkdownPath(path)) { setStatus('当前文件不是 Markdown'); return }
        toggleMdPreviewRef.current?.(path)
      }],
      ['edrv.command.previewHtml', () => { previewHtmlOf(activeRef.current) }],
      ['edrv.command.navigateBack', () => navBackRef.current?.()],
      ['edrv.command.navigateForward', () => navForwardRef.current?.()],
      // LSP 跳转前的来源位置记录：同文件定义跳转走 Monaco 同模型快路径、不经 opener，
      // 只有这一步能保证「后退」回到跳转前的焦点（providers 在触发跳转前派发）。
      ['edrv:record-nav', () => recordNav()],
      ['edrv.command.nextTab', () => cycleTabRef.current?.(1)],
      ['edrv.command.prevTab', () => cycleTabRef.current?.(-1)],
      ['edrv.command.closeTab', () => closeActiveTab()],
      ['edrv.command.nextEditorRow', () => moveRow(1)],
      ['edrv.command.prevEditorRow', () => moveRow(-1)],
      ['edrv.command.goToDefinition', () => { const ed = editorRef.current; if (ed) void runGoToDefinition(ed) }],
      ['edrv.command.findReferences', () => { const ed = editorRef.current; if (ed) void runFindReferences(ed) }],
      ['edrv.command.triggerAi', () => editorRef.current?.trigger?.('edrv-ai', 'editor.action.inlineSuggest.trigger', null)],
      ['edrv.command.openInExplorer', () => {
        const path = activeRef.current
        if (!path) { setStatus('无活动文件'); return }
        menuHandlersRef.current?.openInExplorer?.(path)
      }],
      // 代码片段：配置（选择器）与插入（当前语言条目）；选区引用（Ctrl+U）。
      // 打开前先关命令栏：命令栏是「执行一条命令」的一次性入口，执行完即关，
      // 否则会残留一个已打开（可能被浮窗遮住）的命令栏，使后续 Ctrl+Shift+P 看似失效。
      ['edrv.command.configureSnippets', () => { closeCommandPalette(); setSnippetPicker('configure') }],
      ['edrv.command.insertSnippet', () => { closeCommandPalette(); setSnippetPicker('insert') }],
      ['edrv.command.addSelectionRef', () => {
        const ed = editorRef.current
        const sel = ed?.getSelection?.()
        const path = activeRef.current
        if (!path) { setStatus('无活动文件'); return }
        if (!sel || (sel.startLineNumber === sel.endLineNumber && sel.startColumn === sel.endColumn)) {
          setStatus('请先选中内容再添加引用')
          return
        }
        const range = { startLine: sel.startLineNumber, endLine: sel.endLineNumber }
        if (!addToConversation) { setStatus('添加到对话不可用'); return }
        addToConversation.appendReference(sessionId, path, range).then((o) => setStatus(statusOfAdd(o, '已添加选中内容为引用')))
      }],
      // SVN：命令面板动作（活动文件；无活动文件时 update/commit 用工作区根，其余提示）
      ['edrv.command.svnUpdate', () => runSvnUpdate(activeRef.current ?? '')],
      ['edrv.command.svnRefreshChanges', () => runSvnReload()],
      ['edrv.command.svnDiffBase', () => runSvnDiffBase(activeRef.current)],
      ['edrv.command.svnAdd', () => runSvnAdd(activeRef.current)],
      ['edrv.command.svnRevertCli', () => runSvnRevertCli(activeRef.current)],
      ['edrv.command.svnCommit', () => openSvnCommit({ paths: activeRef.current ? [activeRef.current] : [] })],
      ['edrv.command.svnLog', () => openSvnLog(activeRef.current || undefined)],
      ['edrv.command.svnCreatePatch', () => runSvnAction(SVN_ACTION_BY_ID['create-patch'], {
        sessionId,
        scope,
        path: activeRef.current ?? '',
        notify: (message) => setStatus(message),
        openPatchDialog: (payload) => setPatchDialog(payload),
      })],
      ['edrv.command.svnDiffSum', () => runSvnAction(SVN_ACTION_BY_ID['diff-summarize'], {
        sessionId,
        scope,
        path: dirOfRel(activeRef.current ?? ''),
        notify: (message) => setStatus(message),
        openSumDialog: (target) => setSumDialog({ path: target }),
      })],
      ['edrv.command.svnCleanup', () => runSvnAction(SVN_ACTION_BY_ID.cleanup, {
        sessionId,
        scope,
        notify: (message) => setStatus(message),
        refreshChanges: () => refreshSvnChanges(sessionId, scope),
      })],
      ['edrv.command.svnTortoiseCommit', () => runSvnTortoise('commit', activeRef.current ?? '')],
      ['edrv.command.svnTortoiseLog', () => runSvnTortoise('log', activeRef.current)],
      ['edrv.command.svnTortoiseDiff', () => runSvnTortoise('diff', activeRef.current)],
      ['edrv.command.svnTortoiseBlame', () => runSvnTortoise('blame', activeRef.current)],
      ['edrv.command.svnTortoiseRevert', () => runSvnTortoise('revert', activeRef.current)],
      ['edrv:reload-status', (event) => setStatus(event.detail)],
      ['edrv.command.toggleComment', () => runEditAction(editorRef.current, monacoRef.current, 'editor.action.commentLine')],
      ['edrv.command.duplicateLine', () => runEditAction(editorRef.current, monacoRef.current, 'editor.action.copyLinesDownAction')],
      // 转到行：转发 Monaco 原生 action（widget 本体/占位/跳转全原生，插件只补键位与命令栏入口）
      ['edrv.command.goToLine', () => {
        const ed = editorRef.current
        if (ed?.getModel?.()) ed.trigger('edrv-goto', 'editor.action.gotoLine', null)
      }],
      // 诊断日志弹窗（同片段选择器：执行一条命令即关命令栏，避免残浮层遮挡）
      ['edrv.command.showLogs', () => { closeCommandPalette(); setDlogOpen(true) }],
    ]
    const byName = new Map(handlers)
    const onCommand = (event) => {
      const action = byName.get(event.type)
      if (!action) return
      try { action(event) } catch (error) { dbg(sessionId, '指令 ' + event.type + ' 失败：' + String(error)) }
    }
    for (const [eventName] of handlers) window.addEventListener(eventName, onCommand)
    return () => {
      for (const [eventName] of handlers) window.removeEventListener(eventName, onCommand)
    }
  }, [sessionId])

  // 页签栏滚轮横向滚动（需求 3）：页签栏溢出时，鼠标滚轮（含触控板纵向手势）横滚页签栏，
  // 不溢出时不接管（保持页面垂直滚动）；Shift+滚轮交由浏览器原生横滚。详见 horizontalWheel.ts。
  React.useEffect(() => attachHorizontalWheel(tabsHostRef.current), [rowOwner])

  // 鼠标侧键后退/前进：Logitech 官方默认「后退/前进」= XButton 鼠标事件（button 3/4），不产生键盘事件。
  // pointerdown 触发导航（preventDefault 后兼容 mousedown 可能不再触发，避免双触发）；
  // mousedown 兜底仅取消浏览器历史导航默认动作（MDN：preventDefault mousedown/pointerdown 可抑制）。
  // @author ddj 2026年09月02号
  React.useEffect(() => {
    const onPointer = (e) => {
      if (e?.button !== 3 && e?.button !== 4) return
      e.preventDefault(); e.stopPropagation()
      const ref = e.button === 3 ? navBackRef : navForwardRef
      if (ref.current) ref.current()
    }
    const onMouse = (e) => {
      if (e?.button !== 3 && e?.button !== 4) return
      e.preventDefault(); e.stopPropagation()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('mousedown', onMouse, true)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('mousedown', onMouse, true)
    }
  }, [])

  // 文件 → 待处理差异数 映射（侧边栏角标）
  const pendingByPath = React.useMemo(() => {
    const out = {}
    for (const f of sum.files) if (f.pending > 0) out[f.path] = f.pending
    return out
  }, [sum])

  React.useEffect(() => {
    if (!active) return
    setContent(null)
    setContentPath(null)
    setImageSrc(null)
    setImgSize(null)
    setImgBroken(false)
    setPdfBytes(null)
    setModelLoad(null)
    setModelReady(null)
    setMediaLoad(null)
    setMediaReady(null)
    setLoadError(null)
    setLoadStage({ progress: 10, message: '准备读取文件…' })
    setStatus('加载中…')
    loadContent(active, sessionId)
  }, [active, sessionId, isUniverActive])

  /**
   * 切换焦点分组时同步重置内容状态（与 setWorkbench 同批渲染）。
   *
   * 为什么不能只靠上面的 active effect：它在本轮 commit **之后**才执行——而 mountFull 在 commit 阶段
   * 就把 fullHost 搬进新焦点组，导致新组先 paint 一帧旧组文件内容（用户所见「内容串组」闪烁）。
   *
   * 两个分支（ddj 2026年10月16号）：
   * - 新组文件 model 已缓存 → 直接用缓存内容 seed（同批渲染即最终内容，无 loading 帧 → 切组零空白）；
   * - 未缓存 → setContent(null)（loading 帧），避免旧内容串组。
   * 之后 active effect 的 loadContent 照常校验/接管（缓存分支 value 相同，React 不会多渲染）。
   */
  const resetContentForSwitch = (nextPath) => {
    const cached = nextPath ? modelsRef.current.get(nextPath) : null
    if (cached) {
      setContent(cached.getValue())
      setContentPath(nextPath)
      setLoadStage((prev) => ({ progress: Math.max(prev.progress, 84), message: '文件已读取，准备创建编辑器…' }))
      setStatus('已加载')
      return
    }
    setContent(null)
    setContentPath(null)
    setLoadStage({ progress: 10, message: '准备读取文件…' })
    setStatus('加载中…')
    setImageSrc(null)
    setImgSize(null)
    setImgBroken(false)
    setPdfBytes(null)
    setModelLoad(null)
    setModelReady(null)
    setMediaLoad(null)
    setMediaReady(null)
    setLoadError(null)
  }

  // 页签右键菜单的 Esc 关闭由 ContextMenu 组件自己处理（capture 监听），此处不再重复挂监听

  React.useEffect(() => {
    if (monaco || monacoErr) return
    let alive = true
    const onProgress = (stage) => {
      if (!alive) return
      const progress = stage.phase === 'ready' ? 70 : Math.round(10 + stage.progress * 0.6)
      setLoadStage((prev) => ({ progress: Math.max(prev.progress, progress), message: stage.message }))
    }
    loadMonaco(onProgress).then((m) => {
      if (!alive) return
      setMonaco(m)
      // AI 内联补全 provider 注册 + 开关初始化（幂等）
      setupAiInline(m)
      // 代码片段补全 provider 注册（幂等；条目按会话工作区懒加载）
      setupSnippets(m)
      // launch.json「添加配置」补全 provider 注册（幂等；仅 launch.json configurations 数组内出条目）
      setupLaunchJson(m)
    }).catch((e) => {
      if (alive) {
        setMonacoErr(String(e?.message ?? e))
        setStatus('Monaco 不可用')
      }
    })
    return () => { alive = false }
  }, [monaco, monacoErr])

  // 主题：Monaco 就绪后注册现役双套（幂等）+ 应用跟随官方的令牌主题；
  // 官方主题事件（edrv:theme-change，经 ctx.theme/属性观察广播）与系统明暗切换时跟随重刷。
  React.useEffect(() => {
    if (!monaco) return
    registerThemes(monaco)
    /** @private @author ddj 2026年10月09号 同步 Monaco 主题与行内删除代码着色。 */
    const apply = () => {
      const themeId = applyOfficial(monaco)
      diffRendererRef.current.refresh(themeId)
    }
    apply()
    window.addEventListener('edrv:theme-change', apply)
    const query = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null
    if (query) {
      if (typeof query.addEventListener === 'function') query.addEventListener('change', apply)
      else query.addListener(apply)
    }
    return () => {
      window.removeEventListener('edrv:theme-change', apply)
      if (!query) return
      if (typeof query.removeEventListener === 'function') query.removeEventListener('change', apply)
      else query.removeListener(apply)
    }
  }, [monaco])

  monacoRef.current = monaco

  /** 从编辑器实例 model URI 解析活动文件路径（工作区相对；无模型返回 null）。 */
  const modelPathOf = (edx) => editorModelPathOf(edx)

  /**
   * 同步 Monaco 右键菜单 SVN 组：先注销旧组，再按最新 svn 状态注册（空状态 = 全部移除）。
   * ensureEditor（编辑器创建）与 svn 状态变化两条通道都会调用，幂等。
   * @author ddj 2026年09月16号
   * @param ed Monaco 编辑器实例（未创建传 null）
   */
  const syncSvnMenuActs = (ed) => {
    const stale = svnMenuDisposersRef.current
    svnMenuDisposersRef.current = []
    for (const dispose of stale) {
      try { dispose?.() } catch { /* dispose 异常忽略，不阻塞重注册 */ }
    }
    if (!ed || typeof ed.addAction !== 'function') return
    const changeMap = svnChangeMapOf(scope)
    const activeEntry = activeRef.current ? changeMap[activeRef.current] : undefined
    for (const item of svnEditorActions(svnStatusRef.current, {
      versioned: activeEntry ? activeEntry.versioned : true,
      status: activeEntry?.status,
      diffable: activeRef.current ? isSvnDiffable(activeRef.current, activeEntry?.status) : true,
    })) {
      const handle = ed.addAction({
        id: item.id,
        label: item.label,
        contextMenuGroupId: '2_edrv',
        precondition: 'editorTextFocus',
        run: (edx) => {
          const relPath = modelPathOf(edx)
          if (item.kind === 'tortoise') { menuHandlersRef.current?.svnTortoise?.(item.tortoiseAction, relPath); return }
          // 自研动作经动作目录统一执行（与树/页签/命令栏同一执行器）
          const def = SVN_ACTION_BY_ID[item.actionId]
          if (!def) return
          runSvnAction(def, {
            sessionId,
            scope,
            path: def.id === 'update' ? (relPath ?? '') : relPath,
            openSvnUpdate: (p) => runSvnUpdate(p),
            notify: (message) => setStatus(message),
            openSvnDiff: (p) => runSvnDiffBase(p),
            openSvnLocalPair: runSvnDiffLocalPair,
            openSvnLog: (p) => openSvnLog(p ?? relPath),
            openCommitDialog: (seed) => openSvnCommit(seed),
            refreshChanges: () => refreshSvnChanges(sessionId, scope),
          })
        },
      })
      svnMenuDisposersRef.current.push(handle?.dispose ? () => handle.dispose() : null)
    }
  }

  // Monaco 右键 SVN 组随 svn 状态与变更清单增减；编辑器尚未创建时 no-op（创建时由 ensureEditor 补注册）
  React.useEffect(() => {
    syncSvnMenuActs(editorRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monaco, svnStatus, svnChanges])

  const getModel = (path, text) => {
    const cache = modelsRef.current
    let model = cache.get(path)
    if (!model) {
      // 注册表守卫：同 URI 已存在的 model 直接复用（HMR 换 bundle 后防重复创建抛错）
      // edrv URI 装「工作区相对路径」（对齐 toEdrvUri 约定）：绝对路径剥前导 /，
      // 否则 'edrv:///' + '/home/x' 拼出 edrv:////home/x（空 authority + // 开头）→
      // Monaco Uri.parse 抛 UriError → 官方侧栏/差异入口打开绝对路径文件白屏（issue #5/#6）
      const uri = window.monaco.Uri.parse('edrv:///' + encodeURI(String(path ?? '').replace(/^\/+/, '')))
      model = window.monaco.editor.getModel(uri) || window.monaco.editor.createModel(text ?? '', langOf(path), uri)
      rememberModel(cache, path, model)
    } else if (text !== undefined && !dirtyRef.current[path] && !sameTextIgnoreEol(model.getValue(), text)) {
      programmaticRef.current = true
      model.setValue(text)
      programmaticRef.current = false
    }
    return model
  }

  const warmRef = React.useRef(null)
  /**
   * 让目标文件的 Monaco model 存在（预热入口，供 Ctrl+hover 定义链接预览）。
   *
   * 为什么需要：Monaco 在渲染定义链接的源码预览时对目标 uri 调 `createModelReference`
   * 后只挂 then、没有 catch；本插件的定义目标是自造 `edrv://` uri，目标文件若从未打开过
   * 就没有已注册 model，会 reject("Model not found") 成为未捕获异常（见 state/modelWarmer.ts）。
   * 已缓存的路径直接返回成功：模型已在 Monaco 注册表里，无需再读盘。
   * 预热出的 model 走 modelsRef 常规 LRU（40 条、未附着超限被 dispose）；正式打开该文件时
   * 由 loadContent 的 cached-model 分支 + checkCached 后台校验接管，不会显示陈旧内容。
   * @private
   * @author ddj 2026年10月20号
   * @param path 工作区相对路径
   * @returns 模型是否已存在/成功建出（失败一律 false，绝不抛）
   */
  warmRef.current = (path) => {
    if (!path) return Promise.resolve(false)
    if (modelsRef.current.get(path)) return Promise.resolve(true)
    // 图片/PDF/3D 模型/音视频不建文本 model（各自走预览控件），预热对它们没有意义
    if (useOffice(path) || isExcelPath(path) || isImagePath(path) || isPdfPath(path) || isModelPath(path) || isMediaPath(path)) return Promise.resolve(false)
    const sid = sessionId
    if (!sid) return Promise.resolve(false)

    return rpc('edrv.read', { sessionId: sid, path }).then((res) => {
      if (!res?.ok || typeof res.content !== 'string') return false
      getModel(path, res.content)
      return true
    }).catch(() => false)
  }
  // 预热实现随挂载安装、卸载移除：编辑器未挂载时 warmModelFor 直接返回 false（退化为修复前行为）
  React.useEffect(() => {
    const warmImpl = (path) => warmRef.current?.(path) ?? Promise.resolve(false)
    setModelWarmer(warmImpl)
    return () => clearModelWarmer(warmImpl)
  }, [])

  /**
   * 提交待执行的防抖保存（**真正执行保存**，不是取消）。
   * 语义与缺陷背景见 saveDebounce.ts：`schedule` 的返回值是只 clearTimeout 的 disposer，
   * 旧实现把它当「立即保存」调用 → 防抖窗口内切页签/关闭文件会静默丢改动。
   * 外部改动待处理（冲突/文件被删）时跳过：切页签/卸载不得用陈旧缓冲覆盖磁盘，
   * 缓冲内容仍在 model 里，用户处理完冲突后再保存。
   * @author ddj 2026年09月11号 / 2026年09月15号
   * @param path 目标路径（缺省 = 当前活动文件）
   * @returns 是否执行了保存
   */
  const flushSave = (path) => {
    const target = path ?? active
    if (isExcelPath(target) || isModelPath(target) || isMediaPath(target)) return false
    if (target && readSync(scope, target)) return false
    saveTimerRef.current?.flush()
    if (docRef.current) void docRef.current.flush(target)
    return true
  }

  /**
   * 提交全部待保存内容（全局替换前置动作；见 editorFlush.ts 的成因说明）。
   * 不依赖 active：遍历所有文档存储各自 flush，再补一次活动页签的防抖槽。
   * @author ddj 2026年11月15号
   * @returns 全部落盘完成的 promise（单个文档失败不阻塞其他文档）
   */
  const flushAllDocuments = () => {
    saveTimerRef.current?.flush()
    const tasks = []
    for (const store of docStores.current.values()) {
      try { tasks.push(Promise.resolve(store.flush?.()).catch(() => {})) } catch (error) { /* 单文档异常不阻塞 */ }
    }
    return Promise.all(tasks).then(() => undefined)
  }

  // 外部（搜索面板的全局替换）要求落盘时必须能等到真正写完，否则会用旧内容覆盖磁盘。
  React.useEffect(() => {
    /** @private @author ddj 2026年11月15号 @description 把本编辑器的落盘 promise 注册给请求方 */
    const onFlush = (event) => {
      const detail = event?.detail
      if (!detail || typeof detail.register !== 'function') return
      detail.register('editor:' + String(sessionId ?? ''), flushAllDocuments())
    }
    window.addEventListener(FLUSH_ALL_EVENT, onFlush)
    return () => window.removeEventListener(FLUSH_ALL_EVENT, onFlush)
    // flushAllDocuments 只读 ref，闭包无陈旧状态
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 引用接入：拖文件 / 粘贴文件 / 粘贴 @路径 落成对话引用 chip（composer 内才生效）。
  React.useEffect(() => {
    if (!addToConversation) return undefined
    let disposed = false
    /** @private @author ddj 2026年11月15号 @description 路径片段交给 host 解析成工作区相对路径 */
    const resolveRef = async (ref, activePathValue) => {
      try {
        const body = { sessionId, ref, ...(activePathValue ? { activePath: activePathValue } : {}) }
        const res = await rpc('edrv.resolveRef', body)
        if (disposed) return { ok: false }
        return res && typeof res === 'object' ? res : { ok: false }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    }
    const detach = attachRefIntake({
      sessionId: () => sessionId,
      activePath: () => activeRef.current ?? null,
      appendReference: (targetSession, path, range) => addToConversation.appendReference(targetSession, path, range),
      appendText: (targetSession, text) => addToConversation.appendText(targetSession, text),
      resolve: resolveRef,
      notify: (text) => setStatus(text),
    })
    return () => { disposed = true; detach() }
    // 依赖 sessionId：换会话要重新绑定到新会话的输入框
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  // 复制选区 → 会话引用文本：只在编辑器根节点内拦截（终端/输入框/其他插件不受影响）。
  React.useEffect(() => {
    const host = viewRootRef.current ?? document
    /** @private @author ddj 2026年11月15号 @description 跨行或整行单行选区复制为 @路径 Lx-Ly */
    const onCopy = (event) => {
      if (!featurePrefs().refIntake) return
      handleCopyAsRef(event, editorRef.current, activeRef.current)
    }
    host.addEventListener('copy', onCopy, true)
    return () => host.removeEventListener('copy', onCopy, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])


  /**
   * Apply a save completion only to the unchanged model that supplied its text.
   * @private @author ddj 2026年09月28号
   * @param path Saved tab path.
   * @param text Text actually sent to disk.
   * @param model Model captured before the save request.
   */
  function acceptSaved(path, text, model) {
    if (!model || modelsRef.current.get(path) !== model || model.isDisposed?.() || model.getValue() !== text) return
    setDirtyMap((current) => ({ ...current, [path]: false }))
    if (activeRef.current !== path) return
    setContent(text)
    setContentPath(path)
    setStatus('已保存 ' + new Date().toTimeString().slice(0, 8))
    setDiskFlag((prev) => (prev && prev.path === path ? null : prev))
  }

  /** @private @author ddj 2026年10月14号 @returns One document save owner using latest workspace callbacks. */
  function documents() {
    if (!docRef.current) {
      const documentScope = scope
      const store = createDocStore({
        save: (request) => rpc('edrv.save', { sessionId, ...request }),
        changed: (path, item) => { if (docRef.current === store) docOps.current.changed(path, item) },
        saved: (path, text, model, result) => {
          recordBaseline(documentScope, path, result.rev)
          if (docRef.current === store) docOps.current.saved(path, text, model, result)
        },
        failed: (path, result) => { if (docRef.current === store) docOps.current.failed(path, result) },
        blocked: (path) => !!readSync(documentScope, path),
      })
      docRef.current = store
      docStores.current.set(scope, store)
    }
    return docRef.current
  }
  docOps.current = {
    save: (request) => rpc('edrv.save', { sessionId, ...request }),
    changed: (path, item) => {
      if (item.saving) savingRef.current.add(path)
      else savingRef.current.delete(path)
      setDirtyMap((current) => current[path] === item.dirty ? current : { ...current, [path]: item.dirty })
    },
    saved: (path, text, model, result) => {
      if (result.rev) revRef.current[path] = result.rev
      if (/\.code-snippets$/i.test(path)) window.dispatchEvent(new CustomEvent('edrv:snippets-changed'))
      recordBaseline(scope, path, result.rev)
      markReadVersion(scope, path, result.rev, true)
      clearSync(scope, path)
      acceptSaved(path, text, model)
      refreshRecords()
      emitRefresh({ scope, paths: [path], kind: 'text' })
    },
    failed: (path, result) => {
      if (result.conflict) markDiskFlag({ path, kind: 'conflict', at: Date.now() })
      setStatus(result.conflict ? '保存被拒：文件已被外部修改' : '保存失败')
      if (result.error) setError(result.error)
    },
  }
  /** @private @author ddj 2026年10月14号 @param path Canonical path. @param manual Explicit save. @returns Guarded save, never another pane's content. */
  function saveDocument(path, manual) {
    if (isExcelPath(path)) return Promise.resolve({ ok: false })
    if (useOffice(path)) return Promise.resolve({ ok: false })
    if (missingRef.current.has(path)) { setStatus('删除预览只读；请使用 Keep / Undo'); return Promise.resolve({ ok: false }) }
    const model = modelsRef.current.get(path)
    if (!model) return Promise.resolve({ ok: false })
    const store = documents()
    store.bind(path, model, revRef.current[path])
    store.state(path).dirty = !!dirtyRef.current[path]
    store.baseline(path, revRef.current[path], !!readSync(scope, path))
    return store.save(path, manual)
  }

  const doSave = (silent) => {
    if (!active) return
    if (useOffice(active)) { if (!silent) setStatus('Univer 文档请在文档内编辑与审阅；不会作为文本保存'); return }
    if (isExcelPath(active)) { if (!silent) setStatus('Excel 不写原件；请使用「基础 · 导出副本」'); return }
    // 外部改动待处理：自动保存（silent）直接放弃，避免陈旧缓冲覆盖磁盘；
    // 手工保存（Ctrl+S / 命令栏）继续走版本守卫，由 host 判定并给冲突提示。
    if (silent && readSync(scope, active)) { setStatus('外部已修改（未保存的编辑保留）'); return }
    // PDF tab：保存委托给面板控制器（saveDocument → base64 → edrv.saveBinary）
    if (isPdfPath(active)) {
      const ctl = pdfCtlRef.current.get(active)
      if (!ctl) { if (!silent) setStatus('PDF 未就绪'); return }
      if (!ctl.isDirty()) { if (!silent) setStatus('PDF 无未保存修改'); return }
      void ctl.savePdf()
      return
    }
    if (isImageActive) { setStatus('图片只读预览'); return }
    if (isModelActive) { if (!silent) setStatus('3D 模型只读预览'); return }
    if (isMediaActive) { if (!silent) setStatus('音频/视频只读预览'); return }
    if (!silent) setStatus('保存中…')
    void saveDocument(active, !silent)
  }
  doSaveRef.current = doSave

  /**
   * 关闭前落盘：把「待关闭且仍标脏」的页签静默保存。
   *
   * 调用方须先 `flushSave()`：它已把活动页签的待执行保存真正提交（见 saveDebounce 的缺陷说明）。
   * 这里再处理**仍标脏**的页签 —— 包括活动页签（其保存可能在途或失败），
   * 用 model 里的当前文本补一次，保证关闭前内容一定写到磁盘。
   * 保存失败只保留脏标记（不丢用户编辑），并在状态栏给出提示。
   * 外部改动待处理的页签跳过（版本守卫下必被拒绝；缓冲仍在 model 里，不丢内容）。
   * @author ddj 2026年09月11号 / 2026年09月15号
   * @param paths 即将关闭的页签路径
   */
  const persistDirty = (paths) => {
    for (const path of paths) {
      if (isExcelPath(path)) continue
      if (useOffice(path)) continue
      if (!dirtyRef.current[path]) continue
      // 外部改动未处理：不落盘（避免覆盖），脏内容仍保留在 model 中
      if (readSync(scope, path)) { setStatus('未落盘（外部已修改）：' + baseNameOf(path)); continue }
      // 已有在途保存（flushSave 刚提交的防抖保存）：同一 tick 内容必然一致，跳过重复提交
      if (savingRef.current.has(path)) continue
      const pdfCtl = pdfCtlRef.current.get(path)
      if (pdfCtl) { if (pdfCtl.isDirty()) void pdfCtl.savePdf(); continue }
      void saveDocument(path, false)
    }
  }

  const onEdit = () => {
    const ed = editorRef.current
    const model = ed?.getModel()
    const path = [...modelsRef.current].find(([, item]) => item === model)?.[0]
    if (!ed || !path || missingRef.current.has(path)) return
    setDirtyMap((d) => Object.assign({}, d, { [path]: true }))
    // 编辑即「使用」：需求 2 的淘汰口径是「最近没有改动」，故有改动时刷新 LRU 序号，
    // 使长时间只在某文件里编辑的页签不会被其它文件的打开动作挤出。
    touchTab(path)
    setStatus('编辑中…')
    // 外部改动尚未处理（冲突/文件被删）：抑制自动保存，避免用陈旧缓冲反复覆盖磁盘；
    // 手工 Ctrl+S 不受抑制（doSave 会走版本守卫并给冲突提示）。
    const store = documents()
    store.bind(path, model, revRef.current[path])
    store.edit(path)
    if (readSync(scope, path)) setStatus('外部已修改（未保存的编辑保留）')
  }
  // @author ddj 2026年09月09号 空依赖监听只持有首帧 onEdit（active 恒 null→提前返回，星号与自动保存从未生效）：每次渲染同步最新闭包
  onEditRef.current = onEdit

  // model 同步（当前内容）
  // ⚠️ 必须以 contentReady（contentPath === active）为门，不能用 `content !== null`：
  // 切页签的那一帧 content 仍是**上一个文件**的内容，据此建 model 会先塞入陈旧文本，
  // 待真实内容到达再由 getModel→setValue 覆盖，光标随之被重置（见下方跳转 effect 注释）。
  // ⚠️ 依赖必须含 mdPreviewing：Markdown 预览态不渲染 Monaco host（见 body 分派的 mdPreviewing 分支），
  // 切回源码时 ensureEditor 会**新建**编辑器实例，而 active/content 都没变；缺此依赖则本 effect
  // 不重跑 → 空 model、行内差异标记消失。同款原因见下方差异自绘 effect。
  React.useEffect(() => {
    if (!monaco || !editorRef.current || !active || !contentReady || useOffice(active)) return
    const ed = editorRef.current
    const model = getModel(active, content)
    viewKeeperRef.current?.bind(String(scope), active, model, findKeyOf(scope, focusedGroupOf(active)))
    syncTypeSuggest(ed, monaco)
    setLoadStage((prev) => ({ progress: Math.max(96, prev.progress), message: '创建编辑器视图…' }))
  }, [monaco, scope, active, content, contentReady, mdPreviewing, svnDiff])

  // PDF 面板外壳 ref 回调（div 仅在 PDF 分支渲染，refs 先于 effect 就绪）
  /** @private @author ddj 2026年10月14号 @param path PDF document. @returns Stable panel container across groups and focus switches. */
  function pdfNode(path) {
    let node = pdfNodes.current.get(path)
    if (!node) { node = document.createElement('div'); node.className = 'edrv-pdf-host'; pdfNodes.current.set(path, node) }
    return node
  }
  const ensurePdfHost = (node) => {
    if (!node || !active) { pdfHostRef.current = null; return }
    const stable = pdfNode(active)
    node.appendChild(stable)
    pdfHostRef.current = stable
  }

  // PDF 面板装配：控制器挂进外壳 div，切换 tab/卸载即销毁（重开重挂，base64 缓存兜底秒切）
  React.useEffect(() => {
    const host = pdfHostRef.current
    if (!isPdfActive || !pdfBytes || !host) return
    const path = active
    const sequence = receiptLoad?.sequence
    if (!acceptsLoad(receiptLoad, sessionId, path, sequence, loadSeqRef.current)) return
    let mounting = true
    /** @author ddj 2026年09月28号 @param message PDF error; only startup failures affect an open receipt. */
    const pdfError = (message) => {
      setError(message)
      if (mounting && message) renderLoadFail(path, sessionId, sequence, message)
    }
    /** @author ddj 2026年09月28号 End startup error attribution before later save operations. */
    const mounted = () => { mounting = false }
    if (pdfCtlRef.current.has(path)) { mounting = false; return }
    const ctl = createPdfPanel({
      sessionId,
      path,
      setStatus,
      setError: pdfError,
      onDirtyChange: (d) => setDirtyMap((prev) => Object.assign({}, prev, { [path]: d })),
      onReload: () => loadContent(path, sessionId, true),
    })
    pdfCtlRef.current.set(path, ctl)
    void ctl.mount(host, pdfBytes).then(mounted, pdfError)
    return () => {
      mounting = false
      // The document owns this controller. Reparenting/focus changes must retain unsaved annotations.
    }
  }, [isPdfActive, pdfBytes, active, receiptLoad?.sequence])

  // 3D 查看器装配：只给活动模型页签挂一个画布；切页签/关闭/重新加载时销毁并释放资源。
  React.useEffect(() => {
    const host = modelHostRef.current
    const data = modelLoad
    if (!isModelActive || !data || !host || data.path !== active || data.sessionId !== sessionId) return
    if (!acceptsLoad(receiptLoad, sessionId, data.path, data.sequence, loadSeqRef.current)) return
    let alive = true
    let handle = null
    setModelReady(null)
    /** @author ddj 2026年12月29号 @param message 3D 解析或画布失败的原因。 */
    function onModelError(message) {
      if (!alive || !loadCurrent(data.path, data.sequence)) return
      setModelLoad(null)
      failLoad(data.path, sessionId, data.sequence, message)
    }
    void mountModel(host, {
      path: data.path,
      format: data.format,
      sessionId,
      bytes: data.bytes,
      onStatus: (text) => { if (alive) setStatus(text) },
      onReady: () => {
        if (!alive || !loadCurrent(data.path, data.sequence)) return
        setModelReady({ path: data.path, sessionId, sequence: data.sequence })
        setLoadStage({ progress: 100, message: '模型已就绪' })
      },
      onError: onModelError,
    }).then((mounted) => {
      if (!alive) { mounted.destroy(); return }
      handle = mounted
    }, (error) => {
      onModelError('3D 查看器加载失败：' + String(error))
    })
    return () => {
      alive = false
      handle?.destroy()
      handle = null
    }
  }, [isModelActive, active, sessionId, modelLoad, receiptLoad?.sequence])

  // 音视频播放器装配：只给活动媒体页签挂一个原生播放器；切页签/关闭时停止播放并释放。
  React.useEffect(() => {
    const host = mediaHostRef.current
    const data = mediaLoad
    if (!isMediaActive || !data || !host || data.path !== active || data.sessionId !== sessionId) return
    if (!acceptsLoad(receiptLoad, sessionId, data.path, data.sequence, loadSeqRef.current)) return
    let alive = true
    let handle = null
    setMediaReady(null)
    /** @author ddj 2026年12月29号 @param message 媒体加载或解码失败的原因。 */
    function onMediaError(message) {
      if (!alive || !loadCurrent(data.path, data.sequence)) return
      setMediaLoad(null)
      failLoad(data.path, sessionId, data.sequence, message)
    }
    void mountMedia(host, {
      path: data.path,
      sessionId,
      kind: data.kind,
      mime: data.mime,
      label: data.label,
      streamUrl: data.streamUrl,
      onStatus: (text) => { if (alive) setStatus(text) },
      onReady: () => {
        if (!alive || !loadCurrent(data.path, data.sequence)) return
        setMediaReady({ path: data.path, sessionId, sequence: data.sequence })
        setLoadStage({ progress: 100, message: data.label + '已就绪' })
      },
      onError: onMediaError,
    }).then((mounted) => {
      if (!alive) { mounted.destroy(); return }
      handle = mounted
    }, (error) => {
      onMediaError('媒体播放器加载失败：' + String(error))
    })
    return () => {
      alive = false
      handle?.destroy()
      handle = null
    }
  }, [isMediaActive, active, sessionId, mediaLoad, receiptLoad?.sequence])

  // 图片查看器装配：只给活动图片页签挂一个画布；切页签、解码失败或重新加载时销毁监听与手势。
  React.useEffect(() => {
    const host = imageHostRef.current
    const sequence = receiptLoad?.sequence
    if (!isImageActive || !imageSrc || !host || imgBroken) return
    if (!acceptsLoad(receiptLoad, sessionId, active, sequence, loadSeqRef.current)) return
    const handle = createImageViewer(host, {
      src: imageSrc,
      path: active,
      sessionId,
      showTextToggle: isSvgPath(active),
      onSize: (nextSize) => setImgSize(nextSize),
      onError: () => imageFailed(),
      onReload: () => reloadFile(),
      onToggleText: () => toggleSvgText(active),
    })
    imageViewRef.current = handle
    return () => {
      if (imageViewRef.current === handle) imageViewRef.current = null
      handle.destroy()
    }
  }, [isImageActive, imageSrc, active, sessionId, imgBroken, receiptLoad?.sequence, receiptLoad?.status, receiptLoad?.path])

  // 行内差异自绘（decorations / view zones / minus overlay）→ diffRenderer
  // ⚠️ 依赖含 mdPreviewing：切回源码时编辑器实例被重建（见上方 model 同步 effect 的说明），
  // 不重跑则新实例上没有任何差异装饰，表现为「差异标记全部消失」。
  React.useEffect(() => {
    if (!monaco || !editorRef.current || !active || content === null) return
    diffRendererRef.current.render(monaco, editorRef.current, pendingRegions, sessionId)
    setLoadStage({ progress: 100, message: '编辑器已就绪' })
  }, [monaco, active, content, pendingRegions, mdPreviewing, svnDiff])

  React.useEffect(() => () => {
    flushSave()
    for (const store of docStores.current.values()) void store.flush().finally(() => store.dispose())
    // 卸载即切作用域/重挂载：先把待记录光标落进历史，再存当前文件视图状态
    //（经 ref 取最新闭包，修正旧实现捕获挂载时 active 的问题）
    flushNavCursor()
    // 关页面/切作用域前把双栈落到 localStorage（镜像层 flush 负责写穿 host）
    navStateSave(String(scope), navRef.current?.snapshot?.() ?? null)
    saveViewStateRef.current?.()
    diffRendererRef.current?.dispose?.()
    hideReferencesOverlay()
    disposeEditor()
    // model 不在此销毁：跨挂载缓存按作用域存活（modelCache 切作用域时统一释放）
    for (const ctl of pdfCtlRef.current.values()) ctl.destroy()
    pdfCtlRef.current.clear()
    clearViewMem() // 图片查看位置记忆随 EditorView 卸载清空（会话级生命周期，不持久化）
    const root = editorRef.current && editorRef.current.getDomNode ? editorRef.current.getDomNode() : null
    if (root) {
      const ov = root.querySelector('.edrv-minus-overlay')
      if (ov) ov.remove()
    }
  }, [])

  // 普通 Monaco 编辑器（可编辑、单列行号）+ 自绘行内差异（decoration 绿底+ / view zone 删除块）
  const ensureEditor = React.useCallback((node) => {
    if (!node) {
      disposeEditor()
      return
    }
    if (editorRef.current || !monacoRef.current) return
    const m = monacoRef.current
    // 侧栏与窄屏形态共用紧凑参数：收起缩略图、收紧顶部留白
    const side = layoutRef.current === 'side' || layoutRef.current === 'narrow'
    const ed = m.editor.create(node, {
      value: '',
      readOnly: missingRef.current.has(activeRef.current),
      language: 'plaintext',
      theme: themeNameOf(),
      fontFamily: 'var(--ds-font-family-code, ui-monospace, monospace)',
      ...editorFont(),
      minimap: { enabled: !side, scale: 1 },
      glyphMargin: true,
      lineDecorationsWidth: 16,
      automaticLayout: true,
      scrollBeyondLastLine: false,
      wordWrap: 'off',
      tabSize: 2,
      renderWhitespace: 'selection',
      smoothScrolling: true,
      cursorBlinking: 'smooth',
      padding: { top: side ? 6 : 8 },
      // AI 内联补全（ghost text）：开关经 edrv.ai.configGet 拉取；provider 见 client/ai/inlineProvider
      inlineSuggest: { enabled: true },
    })
    bindEditActions(ed, m)
    // 保存改由窗口级快捷键监听执行（键位可配置；见上方 edrv.save 监听）
    ed.onDidChangeModelContent(() => {
      if (!ed.getModel() || programmaticRef.current) return
      syncTypeSuggest(ed, m)
      onEditRef.current?.()
    })
    ed.onDidChangeCursorPosition((e) => {
      syncTypeSuggest(ed, m)
      setCursor('Ln ' + e.position.lineNumber + ', Col ' + e.position.column)
      // 整行移动（↓↑）刚定位时保留期望列；其余光标移动（点击/打字/方向键）清空期望列
      if (rowNavMoveRef.current) rowNavMoveRef.current = false
      else rowNavColRef.current = null
      // 导航历史：同文件内光标移动防抖记录（程序化恢复触发的位置与栈顶去重，无副作用）
      if (navCursorTimerRef.current) clearTimeout(navCursorTimerRef.current)
      navCursorTimerRef.current = setTimeout(() => {
        navCursorTimerRef.current = null
        recordNav()
      }, 500)
    })
    // Ctrl/Cmd+点击触发原生「转到定义」时，同文件目标走 Monaco 同模型快路径（不经 opener），
    // 若不在这里记录，后退只能退到更早的位置而不是跳转前的焦点。按下瞬间当前焦点即来源。
    const navNode = ed.getDomNode?.()
    const onNavClick = (event) => {
      if (event.button !== 0 || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      recordNav()
    }
    if (navNode) navNode.addEventListener('mousedown', onNavClick, true)
    ed.onDidDispose(() => { if (navNode) navNode.removeEventListener('mousedown', onNavClick, true) })
    // 编辑区右键 → 注入 Monaco 原生 context menu（与 Go to Definition 等同菜单，避免分离浮层）。
    // 有选区时额外显示「选中内容」项：context key edrvSelection 由光标选区变化驱动。
    // 路径/选区在点击时从 model/editor 实时读取（不依赖闭包里的过期 active）。
    const menuHandlers = () => menuHandlersRef.current
    const pathOf = modelPathOf
    const selectionOf = (edx) => {
      const s = edx?.getSelection?.()
      if (!s) return null
      if (s.startLineNumber === s.endLineNumber && s.startColumn === s.endColumn) return null
      return { startLine: s.startLineNumber, endLine: s.endLineNumber }
    }
    const selKey = ed.createContextKey('edrvSelection', false)
    ed.onDidChangeCursorSelection((e) => {
      const s = e?.selection
      selKey.set(!!(s && (s.startLineNumber !== s.endLineNumber || s.startColumn !== s.endColumn)))
    })
    ed.addAction({
      id: 'edrv.addFileRef', label: '添加文件到对话', contextMenuGroupId: '1_edrv',
      precondition: 'editorTextFocus',
      run: (edx) => menuHandlers()?.addRefToChat(pathOf(edx)),
    })
    ed.addAction({
      id: 'edrv.addSelectionRef', label: '添加选中内容为引用', contextMenuGroupId: '1_edrv',
      precondition: 'edrvSelection',
      run: (edx) => {
        const s = selectionOf(edx)
        const p = pathOf(edx)
        if (s && p) menuHandlers()?.addRefToChat(p, { startLine: s.startLine, endLine: s.endLine })
      },
    })
    // 在 OS 文件浏览器中打开/定位当前活动文件（与文件管理栏右键菜单同源能力）。
    ed.addAction({
      id: 'edrv.revealInExplorer', label: '在文件浏览器中打开', contextMenuGroupId: '1_edrv',
      precondition: 'editorTextFocus',
      run: (edx) => menuHandlers()?.openInExplorer(pathOf(edx)),
    })
    // 语言智能（LSP）：转到定义 / 查找所有引用（右键 + F12/Shift+F12 键位）。
    ed.addAction({
      id: 'edrv.goToDefinition', label: '转到定义', contextMenuGroupId: '1_edrv',
      keybindings: m.KeyMod.CtrlCmd | m.KeyCode.F12,
      precondition: 'editorTextFocus',
      run: (edx) => { void runGoToDefinition(edx) },
    })
    ed.addAction({
      id: 'edrv.findReferences', label: '查找所有引用', contextMenuGroupId: '1_edrv',
      keybindings: m.KeyMod.Shift | m.KeyCode.F12,
      precondition: 'editorTextFocus',
      run: (edx) => { void runFindReferences(edx) },
    })
    // 导航历史（后退/前进）：右键菜单 + 编辑器内键位双保险。
    // 桌面版可能把 Alt+ArrowLeft/Right 当窗口级「返回」吞掉、或官方快捷键服务尚未就绪，
    // 绑定在 Monaco 动作上仍能从编辑器内命中；同一次按键的重复派发由 claimNavGesture 吸收。
    ed.addAction({
      id: 'edrv.navBack', label: '后退（返回上一处焦点）', contextMenuGroupId: '0_edrv', contextMenuOrder: 1,
      keybindings: [m.KeyMod.Alt | m.KeyCode.LeftArrow, m.KeyMod.CtrlCmd | m.KeyMod.Alt | m.KeyCode.Minus],
      precondition: 'editorTextFocus',
      run: () => navBackRef.current?.(),
    })
    ed.addAction({
      id: 'edrv.navForward', label: '前进（回到下一处焦点）', contextMenuGroupId: '0_edrv', contextMenuOrder: 2,
      keybindings: [m.KeyMod.Alt | m.KeyCode.RightArrow, m.KeyMod.CtrlCmd | m.KeyMod.Shift | m.KeyCode.Minus],
      precondition: 'editorTextFocus',
      run: () => navForwardRef.current?.(),
    })
    ed.addCommand(m.KeyCode.F12, () => { void runGoToDefinition(ed) })
    // 整行上下移动 + 命令栏：只登记 Monaco 右键菜单入口（不绑键位）。
    // 键位由指令桥统一 capture 派发 `edrv.command.*`，此处再绑一次会双执行。
    ed.addAction({
      id: 'edrv.prevEditorRow', label: '上一编辑行', contextMenuGroupId: '1_edrv',
      run: () => window.dispatchEvent(new CustomEvent('edrv.command.prevEditorRow')),
    })
    ed.addAction({
      id: 'edrv.nextEditorRow', label: '下一编辑行', contextMenuGroupId: '1_edrv',
      run: () => window.dispatchEvent(new CustomEvent('edrv.command.nextEditorRow')),
    })
    ed.addAction({
      id: 'edrv.showCommands', label: '显示所有命令', contextMenuGroupId: '1_edrv',
      run: () => window.dispatchEvent(new CustomEvent('edrv.command.showCommands')),
    })
    // SVN 组按创建时的最新状态注册（此后由 [monaco, svnStatus] effect 随状态增减）
    syncSvnMenuActs(ed)
    bindLspUnderline(ed, m)
    const unbindLuaKeyRefs = bindLuaKeyRefs(ed, m)
    ed.onDidDispose(unbindLuaKeyRefs)
    // AI 补全：编辑器实例登记（差异静默判定用）+ Alt+\ 手动触发 ghost text
    trackAiEditor(ed)
    ed.addCommand(m.KeyMod.Alt | m.KeyCode.Backslash, () => {
      ed.trigger('edrv-ai', 'editor.action.inlineSuggest.trigger', null)
    })
    // hover 差异块 → 浮出 Keep/Undo（req：鼠标移到编辑区差异块时显示）
    // 防闪烁：① 区域不变不 setState（浮窗锚定差异块起始行，不跟随鼠标）；② 延迟隐藏；
    // ③ 浮窗自身 onMouseEnter 取消隐藏计时（鼠标在浮窗与编辑器间移动不闪）。
    const hideSoon = () => {
      if (hoverEditorRef.current || hoverPanelRef.current || hideTimerRef.current) return
      hideTimerRef.current = setTimeout(() => {
        hideTimerRef.current = null
        if (hoverEditorRef.current || hoverPanelRef.current) return
        hoverKeyRef.current = null
        hoverTopRef.current = null
        setHoverAct(null)
      }, 180)
    }
    ed.onMouseMove((e) => {
      hoverEditorRef.current = true
      const line = e?.target?.position?.lineNumber
      const map = lineRegionMapRef.current
      if (!line || !map.size) { hoverEditorRef.current = false; hideSoon(); return }
      const hit = map.get(line)
      if (!hit) { hoverEditorRef.current = false; hideSoon(); return }
      const key = hit.sourceKind === 'official' ? hit.recordId + ':' + hit.id : callIdAttr(hit.callId, hit.idx)
      const top = Math.max(0, ed.getTopForLineNumber(Math.max(1, hit.start)) - ed.getScrollTop())
      const layout = ed.getLayoutInfo()
      const minimapLeft = layout.minimap?.minimapLeft || 0
      const right = minimapLeft > 0 ? Math.max(12, layout.width - minimapLeft + 8) : Math.max(12, layout.verticalScrollbarWidth + 8)
      if (hoverKeyRef.current === key && hoverTopRef.current === top && hoverRightRef.current === right) return // 同区域同位置不重复更新
      hoverKeyRef.current = key
      hoverTopRef.current = top
      hoverRightRef.current = right
      if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null }
      setHoverAct({ region: hit, top, right })
    })
    // 调试断点：行首 glyph 圆点区**左键**点击切换（右键走下方 contextmenu 菜单，
    // 必须区分按键——否则右键会既 toggle 断点又弹菜单）。
    // ⚠️ 枚举在 monaco.editor 子命名空间（monaco.editor.MouseTargetType，值为 2）；
    //    取顶层 m.MouseTargetType 是 undefined，会让点击永远静默返回（实测踩坑）。
    ed.onMouseDown((e) => {
      const target = e?.target
      if (!e?.event?.leftButton) return
      const GUTTER = m.editor?.MouseTargetType?.GUTTER_GLYPH_MARGIN ?? 2
      if (!target || target.type !== GUTTER) return
      const line = target.position?.lineNumber
      const path = pathOf(ed)
      if (line && path) dapToggleRef.current?.(path, line)
    })
    // 断点 hover 预览（对齐 VS Code `ensureBreakpointHintDecoration`）：
    // 鼠标移到 glyph 区（type=2）或行号区（type=3）的可下断点行 → 半透明红点 + pointer 光标；
    // 移开/离开编辑器 → 清除。已有断点的行不显示预览（避免与实心红点重叠）。
    ed.onMouseMove((e) => {
      const target = e?.target
      const path = pathOf(ed)
      const list = path ? (dapStore.bpMapOf(dapScopeRef.current)[path] ?? []) : []
      const line = hintLineFor(target?.type, target?.position?.lineNumber, list.map((it) => it.line))
      setHintLine(ed, line || null)
    })
    ed.onMouseLeave(() => setHintLine(ed, null))
    // 断点右键菜单：glyph 区右键**始终**由本插件接管（严格对齐 CodeBuddy：任意文件都出菜单，
    // 不再限定 .lua）。命中行改用 Monaco 官方 getTargetAtClientPoint——
    // 手算 floor((relY+scrollTop)/lineHeight)+1 **未扣编辑器 padding-top**（实测 6px），
    // 点在某行框下半部会被算成下一行 → 对空行显示"添加"菜单（实测踩坑）。
    const glyphHitLine = (ev) => {
      const edi = editorRef.current
      if (!edi?.getTargetAtClientPoint) return null
      const rect = edi.getDomNode?.()?.getBoundingClientRect?.()
      if (!rect) return null
      const layout = edi.getLayoutInfo?.()
      if (!layout) return null
      const relX = ev.clientX - rect.left
      if (relX < layout.glyphMarginLeft || relX > layout.glyphMarginLeft + layout.glyphMarginWidth) return null
      const GUTTER = m.editor?.MouseTargetType?.GUTTER_GLYPH_MARGIN ?? 2
      const target = edi.getTargetAtClientPoint(ev.clientX, ev.clientY)
      if (!target || target.type !== GUTTER) return null
      return target.position?.lineNumber ?? null
    }
    const onBpCtxCapture = (ev) => {
      const line = glyphHitLine(ev)
      if (!line) return
      const path = pathOf(editorRef.current)
      if (!path) return
      const entry = (dapStore.bpMapOf(dapScopeRef.current)[path] ?? []).find((it) => it.line === line)
      ev.preventDefault()
      ev.stopPropagation()
      setDapBpMenu({
        x: ev.clientX,
        y: ev.clientY,
        path,
        line,
        hasBp: !!entry,
        enabled: entry ? entry.enabled !== false : true,
        isLogpoint: !!(entry && entry.logMessage),
      })
    }
    node.addEventListener('contextmenu', onBpCtxCapture, true)
    editorRef.current = ed
    viewKeeperRef.current = createViewKeeper(ed)
  }, [])

  // 调试断点装饰：断点表/活动文件变化时全量替换行首圆点（独立 collection，与差异/下划线互不干扰）；
  // 适配器真实回执 verified:false 的行渲染空心红圈（对齐 VS Code 未验证语义）
  React.useEffect(() => {
    const ed = editorRef.current
    if (!ed || !active) return
    const map = dapStore.bpMapOf(scope)
    const unverified = bpLinesOf(map, active).filter((line) => dapStore.ackOf(active, line)?.verified === false)
    applyBpDecorations(ed, bpLinesOf(map, active), bpDisabledLinesOf(map, active), unverified)
  }, [scope, active, contentPath, dapSnap.bpVersion, dapSnap.bpAckVersion, monaco])

  // 行内断点编辑浮层：切换文件 / 编辑器重建时关闭（浮层锚定旧 model 的行号，留着会错位）
  React.useEffect(() => {
    closeBpWidget()
  }, [active, contentPath])

  // 编辑浮层的目标断点被删除（如 agent 清理埋点/用户在面板删除）→ 浮层自动关闭
  React.useEffect(() => {
    const held = bpWidgetRef.current
    if (!held) return
    const entry = (dapStore.bpMapOf(scope)[held.path] ?? []).some((it) => it.line === held.line)
    if (!entry) closeBpWidget()
  }, [scope, dapSnap.bpVersion])

  // 编辑器卸载时移除浮层（content widget 不随 React 树回收）
  React.useEffect(() => () => closeBpWidget(), [])

  // 调试停帧行：paused 且首帧属于当前文件时高亮该行；继续/停止/切走自动清除
  React.useEffect(() => {
    const ed = editorRef.current
    if (!ed) return
    const top = dapSnap.topFrame
    const hit = top && top.file && sameFile(top.file, active)
    setPausedLine(ed, hit ? top.line : null)
  }, [dapSnap.phase, dapSnap.topFrame, active, contentPath, sameFile])

  /**
   * 跳转落地后选中目标单词并保留选区，长文件里一眼能看到落点。
   *
   * Monaco 原生跳转会先把选区折叠到起点，本插件又接管了打开动作；这里按
   * navSelectRangeOf 推导目标区间（零宽区间回落到单词/整行）直接设选区。
   * 连续跳转直接替换选区，不残留旧装饰或计时器。
   * @author ddj 2026年09月17号 / 2026年12月17号
   * @param ed Monaco 编辑器
   * @param target 目标位置 { line, column, endLine?, endColumn? }（均 1-based）
   * @returns 是否成功设置选区
   */
  const selectNavTarget = (ed, target) => {
    const model = ed?.getModel?.()
    if (!model || !target) return false
    const range = navSelectRangeOf(model, target)
    if (!range) return false
    ed.setSelection(range)
    return true
  }

  // 打开文件后的跳转（导航历史恢复/差异聚焦/搜索与 LSP 行列跳转，目标内容就绪后执行一次）
  //
  // ⚠️ 依赖必须含 monaco：contentReady 在**文本到达**时即为真，可能早于 Monaco 就绪；
  // 那一帧 editorRef.current 仍是 null → 本 effect 提前返回并保留 pendingFocus，随后
  // Monaco 载入、ensureEditor 建好编辑器，若 effect 不因 monaco 变化重跑，pendingFocus
  // 就永久滞留 —— 观感是「首次跳转只打开文件不定位，手动再触发一次才落到目标行」
  // （实测复现：Monaco 未就绪时派发 line=500，首次停在 1:1，二次触发才到 500）。
  // ⚠️ 依赖也必须含 mdPreviewing：预览态切换会替换 Monaco host 并**重建**编辑器实例，
  // 而 active/content 都没变；缺此依赖同样不重跑（同下方 model 同步 effect）。
  //
  // ⚠️ 门控必须用 contentReady（contentPath === active），不能用 `content === null`：
  // 跨文件跳转时切页签的那一帧 content 仍是**上一个文件**的内容（非 null），据此判定
  // 「已就绪」会提前定位；随后真实内容到达触发 model 重设/内容写入，Monaco 会重置光标，
  // 落点丢失且 pendingFocus 已消费，最终停在 {1,1}。实测（v0.4.6，Ctrl+点击枚举成员）：
  // opener 正确派发 line=349，落地后编辑器实际停在 1:1 且无高亮；同文件跳转不换内容故不复现。
  //
  // ⚠️ 第三次事故（2026-09-23 实测取证）：并行改码触发插件 client HMR 热重载
  // （保留 console 装配日志重复 6-7 轮为证）→ 本组件被重挂载 → 挂载级 pendingFocusRef
  // 随旧实例销毁 → 「首开只打开文件不落行、热重载平息后第二次才正常」。
  // 修复：openFileAt 同步写 window.__edrvPendingNav__ 槽（跨热重载存活），本 effect 取
  // ref || 槽、成功落点后一并清；并加模型身份守卫（模型不是目标文件时不清、等重跑）。
  React.useEffect(() => {
    const ed = editorRef.current
    if (!ed || !contentReady) return
    // 导航历史恢复优先：viewState 快照恢复滚动/折叠，行列补定位
    const nav = navPendingRef.current
    if (nav && sameFile(nav.path, active)) {
      navPendingRef.current = null
      if (nav.viewState) {
        try { ed.restoreViewState(nav.viewState) } catch (e) { /* 非法快照忽略（行号越界自动兜底） */ }
      }
      if (nav.line != null) {
        ed.revealLineInCenter(Math.max(1, nav.line))
        ed.setPosition({ lineNumber: Math.max(1, nav.line), column: Math.max(1, nav.column ?? 1) })
      }
      ed.focus()
      return
    }
    // 快路径 = 挂载级 ref；交接路径 = window 槽（热重载重挂载后 ref 已丢、槽仍在）
    const refPf = pendingFocusRef.current
    const slotNav = refPf ? null : readPendingNav()
    const pf = refPf || (slotNav
      ? { path: slotNav.path, region: null, line: slotNav.line ?? null, column: slotNav.column ?? 1, endLine: slotNav.endLine ?? null, endColumn: slotNav.endColumn ?? null }
      : null)
    if (!pf || !sameFile(pf.path, active)) return
    // 单一清除点：ref 与 window 槽一并处理，防残留二次跳
    const dropPending = () => {
      pendingFocusRef.current = null
      if (pf.line != null) clearPendingNav()
    }
    // 模型身份守卫：编辑器模型必须已是目标文件才落点；不匹配则保留 pending（不清），
    // 依赖变化后的下一次运行再落（model 同步 effect 声明在本 effect 之前、同帧先执行）。
    if (pf.line != null) {
      if (!sameFile(modelPathOf(ed), pf.path)) return
      // 搜索命中 / LSP 跳转：直接定位到行/列（不依赖差异区域）并高亮目标区域
      dropPending()
      const line = Math.max(1, pf.line)
      const column = Math.max(1, pf.column ?? 1)
      ed.revealLineInCenter(line)
      ed.focus()
      if (!selectNavTarget(ed, { line, column, endLine: pf.endLine, endColumn: pf.endColumn })) {
        ed.setPosition({ lineNumber: line, column })
      }
      return
    }
    const target = pf.region || pendingRegions[0]
    if (!target) return
    if (!sameFile(modelPathOf(ed), pf.path)) return
    dropPending()
    ed.revealLineInCenter(Math.max(1, target.start ?? 1))
    ed.setPosition({ lineNumber: Math.max(1, target.start ?? 1), column: 1 })
    ed.focus()
  }, [active, content, contentReady, pendingRegions, focusRequest, monaco, mdPreviewing, svnDiff])

  const jumpTo = (region) => {
    if (editorRef.current) {
      editorRef.current.revealLineInCenter(Math.max(1, region?.start ?? 1))
      editorRef.current.setPosition({ lineNumber: Math.max(1, region?.start ?? 1), column: 1 })
      editorRef.current.focus()
    } else {
      pendingFocusRef.current = { path: active, region }
    }
  }

  // 索引校正：差异/文件被处理后 pending 列表变化，clamp 到有效范围
  React.useEffect(() => {
    if (diffIdx >= pendingRegions.length && pendingRegions.length > 0) setDiffIdx(pendingRegions.length - 1)
    else if (pendingRegions.length === 0) setDiffIdx(0)
  }, [pendingRegions.length])
  React.useEffect(() => {
    const i = sum.pendingFiles.findIndex((f) => sameFile(f.path, active))
    if (i >= 0) { if (i !== fileIdx) setFileIdx(i) }
  }, [sum.pendingFiles, active, sameFile])

  // 上下箭头：当前文件内差异切换（x/x）
  const gotoDiff = (delta) => {
    if (!pendingRegions.length) return
    const next = (diffIdx + delta + pendingRegions.length) % pendingRegions.length
    setDiffIdx(next)
    jumpTo(pendingRegions[next])
  }
  // 左右箭头：全局差异文件切换（x/x 文件），打开并跳转
  const gotoFile = (delta) => {
    if (!sum.pendingFiles.length) return
    const next = (fileIdx + delta + sum.pendingFiles.length) % sum.pendingFiles.length
    setFileIdx(next)
    openFile(sum.pendingFiles[next].path, true)
  }

  const openNextFile = () => {
    if (!sum.pendingFiles.length) return
    if (sum.pendingFiles.some((file) => sameFile(file.path, active))) gotoFile(1)
    else openFile(sum.pendingFiles[0].path, true)
  }

  /**
   * 重新从磁盘加载当前文件（工具栏 ⟳ / 冲突提示「重新加载」/ 差异决策后刷新）。
   * 一律强制重读（跳过 model 复用）：这才是「用户要看到磁盘真实内容」的语义。
   * @author ddj 2026年09月15号
   * @param skipStale 差异记录刷新是否跳过 stale 清理
   */
  const reloadFile = (skipStale) => {
    if (!active) return
    const path = active
    loadContent(path, sessionId, true)
    clearSync(scope, path)
    setDiskFlag((prev) => (prev && prev.path === path ? null : prev))
    refreshRecords(skipStale === true)
  }

  /**
   * 冲突处理：用编辑器内容覆盖磁盘（在缓冲内容为权威时用户显式选择）。
   * 覆盖不带版本令牌（host 无条件写入），成功后以返回的新版本重记基线。
   * @author ddj 2026年09月15号
   */
  const overwriteDisk = () => {
    const path = diskFlag?.path
    const model = path ? modelsRef.current.get(path) : null
    if (!path || !model) { setStatus('无法覆盖：文件未打开'); return }
    rpc('edrv.save', { sessionId, path, content: model.getValue() }).then((res) => {
      if (res && res.ok) {
        if (res.rev) revRef.current[path] = res.rev
        recordBaseline(scope, path, res.rev)
        markReadVersion(scope, path, res.rev, true) // 缓冲即磁盘内容：同版本无需再读盘
        clearSync(scope, path)
        setDirtyMap((d) => Object.assign({}, d, { [path]: false }))
        setDiskFlag((prev) => (prev && prev.path === path ? null : prev))
        setStatus('已覆盖磁盘')
        emitRefresh({ scope, paths: [path], kind: 'text' })
        return
      }
      setStatus('覆盖失败')
      setError(res?.error ? String(res.error) : '覆盖失败')
    }).catch((e) => setError('覆盖异常:' + String(e)))
  }

  /**
   * 冲突处理：保留本地编辑（关掉提示），磁盘内容不取用。
   * 基线推进到磁盘当前版本，避免同一外部改动被反复提示；缓冲仍标脏，
   * 之后的手工保存会被版本守卫拒绝并再次给出选择。
   * @author ddj 2026年09月15号
   */
  const keepLocal = () => {
    const path = diskFlag?.path
    if (!path) return
    rpc('edrv.versions', { sessionId, paths: [path] }).then((res) => {
      const item = res && res.ok && Array.isArray(res.items) ? res.items[0] : null
      if (item && item.version) {
        recordBaseline(scope, path, item.version)
        // 该版本已判定为「与缓冲不同」：记入已读台账，避免下一轮轮询再读一次并重复弹提示
        markReadVersion(scope, path, item.version, false)
        revRef.current[path] = item.version
      }
      clearSync(scope, path)
      setDiskFlag((prev) => (prev && prev.path === path ? null : prev))
      setStatus('已保留本地编辑（磁盘内容未取用）')
    }).catch(() => {
      clearSync(scope, path)
      setDiskFlag(null)
    })
  }

  /**
   * SVG 在图片预览与文本编辑间切换（按路径记忆；重载分派随集合状态自动路由）。
   * @author ddj 2026年09月08号
   * @param path SVG 文件路径
   */
  const toggleSvgText = (path) => {
    const next = new Set(svgTextRef.current)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    svgTextRef.current = next
    setContent(null)
    setContentPath(null)
    setImageSrc(null)
    setImgSize(null)
    setImgBroken(false)
    setLoadError(null)
    setStatus(next.has(path) ? '已切换为文本模式' : '已切换为图片预览')
    loadContent(path, sessionId, true)
  }

  /**
   * Markdown 在源码编辑与预览之间切换（按路径记忆，不持久化）。
   *
   * ⚠️ 进入预览前必须 flushSave()：预览态会替换 Monaco host，切回时编辑器实例是新建的；
   * 若此刻还有未到期的 700ms 防抖保存，定时器到点时 editorRef.current 已被清空
   * （见 EditorView 卸载清理），doSave 会静默 return —— 用户改动永不落盘。
   * 同时保存视图状态，保证切回源码后光标/滚动位置不丢。
   * @author ddj 2026年09月18号
   * @param path Markdown 文件路径
   */
  /** @private @author ddj 2026年10月08号 @param path Markdown disk path. @param preview Desired mode; explicit line opens always select source. */
  function setMdPreview(path, preview) {
    if (!isMarkdownPath(path) || mdPreviewRef.current.has(path) === preview) return
    toggleMdPreview(path)
  }
  /** @private @author ddj 2026年10月08号 @param path Markdown file. Toggle preview after flushing the active file's save and view state. */
  const toggleMdPreview = (path) => {
    if (!path) return
    const next = new Set(mdPreviewRef.current)
    const entering = !next.has(path)
    if (entering) {
      flushSave()
      saveViewState(active)
      next.add(path)
    } else {
      next.delete(path)
    }
    mdPreviewRef.current = next
    // 预览态按作用域落 localStorage（镜像层写穿 host）：刷新/重启后仍以预览打开
    mdPreviewSave(String(scope), next)
    setStatus(entering ? '已切换为 Markdown 预览' : '已切换为源码编辑')
  }
  toggleMdPreviewRef.current = toggleMdPreview

  /**
   * 用官方 HTML 渲染器预览当前网页（按钮/快捷键/命令栏同一动作）。
   *
   * 先 flushSave：官方预览读的是磁盘内容，防抖窗口内未落盘的改动必须先生效；
   * 再交给原生打开 handler（session 域 file 地址 → 官方 documentpreviews 的 html body）。
   * 旧版 DSH 无官方渲染器时只提示，不改动当前文本编辑态。
   * @author ddj 2026年11月21号
   * @param path 当前文件路径
   */
  function previewHtmlOf(path) {
    if (!isHtmlPath(path)) { setStatus('当前文件不是 HTML'); return }
    if (!hasOfficialHtmlPreview()) { setStatus('当前 DSH 不支持 HTML 渲染预览'); return }

    flushSave()
    saveViewState(path)
    if (!tryNativeOpen(path)) { setStatus('打开官方 HTML 预览失败，请在对话中打开该文件'); return }
    setStatus('已在官方查看器打开网页预览')
  }
  /**
   * Preserve image UI behavior while attributing decoder failure to its rendered load.
   * @private @author ddj 2026年09月28号
   */
  function imageFailed() {
    if (!receiptLoad || !loadCurrent(receiptLoad.path, receiptLoad.sequence)) return
    setImgBroken(true)
    renderLoadFail(receiptLoad.path, receiptLoad.sessionId, receiptLoad.sequence, '图片解码失败')
  }

  /**
   * 图片解码失败时的占位面板，保留 SVG 文本切换与重新加载入口。
   * @author ddj 2026年12月29号
   * @returns 错误占位元素
   */
  function brokenImagePanel() {
    return React.createElement('div', { className: 'edrv-imgview' },
      React.createElement('div', { className: 'edrv-imgview-bar' },
        React.createElement('span', { className: 'edrv-imgview-meta' }, '图片无法显示'),
        React.createElement('span', { className: 'edrv-imgview-spacer' }),
        (isSvgPath(active) ? React.createElement('button', {
          className: 'edrv-pill edrv-pill-ghost', title: '以文本方式查看/编辑（SVG 为文本格式）',
          onClick: () => toggleSvgText(active),
        }, '以文本打开') : null),
        React.createElement('button', { className: 'edrv-pill edrv-pill-ghost', title: '重新加载图片', onClick: () => reloadFile() }, '⟳ 刷新')),
      React.createElement('div', { className: 'edrv-imgview-stage edrv-imgview-broken-stage' },
        React.createElement('div', { className: 'edrv-imgview-broken' },
          React.createElement('div', null, '图片解码失败，文件可能已损坏'),
          React.createElement('button', { className: 'edrv-pill edrv-pill-ghost', onClick: () => reloadFile() }, '重试'))))
  }

  /**
   * 关闭当前差异浮窗并清理 hover 锚点。
   * @author ddj 2026年08月21号
   */
  const dismissHover = () => {
    hoverKeyRef.current = null
    hoverTopRef.current = null
    hoverRightRef.current = null
    hoverEditorRef.current = false
    hoverPanelRef.current = false
    if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null }
    setHoverAct(null)
  }

  /**
   * 对单个差异区域执行采纳/不采纳。
   * @author ddj 2026年08月20号
   * @param region 差异区域（callId/idx/create）
   * @param reject true=不采纳（回滚），false=采纳
   * @param silent 批量时抑制中间 reload/报错，由批量方统一收尾
   * @returns Promise<boolean> 是否成功
   */
  const actHunk = (region, reject, silent) => {
    if (region.sourceKind === 'missing') return decideMissing(reject)
    if (region.sourceKind === 'official') return decideOfficial(reject, region.id)
    const method = reject ? 'edrv.reject' : 'edrv.accept'
    // #region debug log
    const trace = isDebug()
    const start = trace ? performance.now() : 0
    const traceId = trace ? `${Date.now()}-${Math.floor(Math.random() * 1000)}` : ''
    if (trace) {
      try { dbg(sessionId, `[DEBUG diffAction] stage=start trace=${traceId} method=${method} scope=${region.create ? 'call' : 'hunk'}`) } catch (e) { /* 诊断不可影响决策 */ }
    }
    // #endregion
    return rpc(method, { sessionId, callId: region.callId, scope: region.create ? 'call' : 'hunk', hunkIndex: region.idx }).then((res) => {
      // #region debug log
      if (trace) {
        try { dbg(sessionId, `[DEBUG diffAction] stage=reply trace=${traceId} method=${method} ok=${res?.ok === true} rpcMs=${(performance.now() - start).toFixed(1)}`) } catch (e) { /* 诊断不可影响决策 */ }
      }
      // #endregion
      if (res && res.ok) {
        setRecords((prev) => Object.assign({}, prev, { [region.callId]: res.record }))
        if (!silent) { reloadFile(); emitRefresh({ scope, paths: [res.record?.path || active], kind: 'structure' }) }
        return true
      }
      if (!silent) setError(res?.error ? String(res.error) : '操作失败')
      return false
    }).catch((e) => {
      if (!silent) setError('操作异常:' + String(e))
      return false
    })
  }

  /**
   * 批量采纳/不采纳：一次 RPC 处理多个差异（Keep 整文件 / Keep All / Undo All）。
   * 单次 setRecords 合并全部结果，避免逐条往返读写整个 sidecar。
   * @author ddj 2026年08月25号
   * @param items 决策项数组（callId/scope/hunkIndex/decision）
   * @returns Promise<{ok:number; fail:number; stale:number}> 成功/失败/已不存在计数
   */
  const actMany = (items) => {
    if (!items.length) return Promise.resolve({ ok: 0, fail: 0, stale: 0 })
    // #region debug log
    const trace = isDebug()
    const start = trace ? performance.now() : 0
    const rejected = trace ? items.filter((item) => item.decision === 'rejected').length : 0
    const traceId = trace ? `${Date.now()}-${Math.floor(Math.random() * 1000)}` : ''
    if (trace) {
      try { dbg(sessionId, `[DEBUG diffAction] stage=start trace=${traceId} method=decideBatch items=${items.length} rejected=${rejected}`) } catch (e) { /* 诊断不可影响决策 */ }
    }
    // #endregion
    return rpc('edrv.decideBatch', { sessionId, items }).then((res) => {
      // #region debug log
      if (trace) {
        try { dbg(sessionId, `[DEBUG diffAction] stage=reply trace=${traceId} method=decideBatch items=${items.length} rpcMs=${(performance.now() - start).toFixed(1)} ok=${res?.ok === true}`) } catch (e) { /* 诊断不可影响决策 */ }
      }
      // #endregion
      if (!res || !res.ok || !Array.isArray(res.results)) {
        const failure = res?.error ? String(res.error) : '批量处理失败'
        setError(failure)
        // 真实原因要一路带到调用处：调用方按计数兜底会把 Host 原文盖掉，用户只看得到泛化文案
        return { ok: 0, fail: items.length, stale: 0, error: failure }
      }
      let ok = 0
      let fail = 0
      let stale = 0
      const next = {}
      for (const item of res.results) {
        if (item && item.ok) {
          ok++
          if (item.stale === true) stale++
          if (item.record) next[item.callId] = item.record
        } else {
          fail++
        }
      }
      // 合并结果无变化（批量全部失败/重复点击）时不 setRecords：避免 records 换引用
      // → pendingRegions 换引用 → diff 全量重渲染（内容相同，纯空转）
      if (Object.keys(next).length) setRecords((prev) => Object.assign({}, prev, next))
      return { ok, fail, stale }
    }).catch((e) => {
      const failure = '批量处理异常:' + String(e)
      setError(failure)
      return { ok: 0, fail: items.length, stale: 0, error: failure }
    })
  }

  /**
   * 批量决策状态文案（含"差异已不存在于文件"提示）。
   * @author ddj 2026年09月15号
   * @param prefix 动作前缀（已采纳/已不采纳）
   * @param result 批量决策计数
   * @returns 状态栏文案
   */
  const decideStatus = (prefix, result) => {
    const text = prefix + result.ok + ' 处差异' + (result.fail ? '，' + result.fail + ' 处失败' : '')
    return result.stale ? text + '（其中 ' + result.stale + ' 处已不存在于文件，未改动）' : text
  }

  /**
   * 决策项构造（与单条 actHunk 的 scope 语义一致：create 记录走 call 作用域）。
   * @author ddj 2026年08月25号
   * @param r 差异区域/待处理项（callId/idx/create）
   * @param reject true=不采纳
   * @returns decideBatch items 元素
   */
  const itemOf = (r, reject) => ({ callId: r.callId, scope: r.create ? 'call' : 'hunk', hunkIndex: r.idx, decision: reject ? 'rejected' : 'accepted' })

  /**
   * @private
   * @author ddj 2026年10月31号
   * @description: 提交一条官方记录的判定；operationId 按决策键复用，网络重试保持幂等。
   * @param detail 目标记录（含冻结的 seq / revision）
   * @param reject true=Undo
   * @param blockId 可选的连续块；缺省为整文件
   * @returns 成功返回提交结果，失败抛出 host 给出的原因
   */
  async function submitOfficialDecision(detail, reject, blockId) {
    const source = detail.item
    // 撤销白名单：非 agent 来源（编辑器保存 / 版本库基线 / 外部写入）先确认一次再写盘
    if (reject && detail.capability?.confirmUndo && !window.confirm(
      `「${source.display || source.path}」的改动来自 ${source.sourceLabel || '外部来源'}，不是本会话工具写的。\n确认撤销并写回修改前内容？`)) {
      throw new Error('已取消撤销')
    }
    const opKey = JSON.stringify([sessionId, source.id, source.seq, source.revision, blockId, reject])
    let operationId = reviewOpsRef.current.get(opKey)
    if (!operationId) { operationId = crypto.randomUUID(); reviewOpsRef.current.set(opKey, operationId) }

    const result = await rpc('edrv.review.decide', { sessionId, id: source.id, seq: source.seq,
      revision: source.revision, operationId, scope: blockId ? 'hunk' : 'file', blockId,
      decision: reject ? 'rejected' : 'accepted' })
    if (!result.ok) throw new Error(result.error)

    reviewOpsRef.current.delete(opKey)
    return result
  }

  /**
   * @private
   * @author ddj 2026年10月31号
   * @description: 结案一条改动已不在当前文件中的官方记录：等价于 Keep（只标记已采纳，不改写磁盘）。
   * 这类记录没有可见差异可审，留在差异栏只会让用户去处理一个不存在的东西。
   * @param detail 待结案的记录
   */
  async function settleInvisibleRecord(detail) {
    if (batchBusyRef.current) return

    const settled = settledRef.current
    if (settled.has(detail.item.id)) return
    settled.add(detail.item.id)

    batchBusyRef.current = true
    try {
      await submitOfficialDecision(detail, false)
      refreshReview(sessionId)
    } catch (cause) {
      // 结案失败不打扰用户：记录仍留在待审列表，下次打开该文件再试
      settled.delete(detail.item.id)
      dbg(sessionId, `[DEBUG settleInvisible] id=${detail.item.id} err=${String(cause).slice(0, 160)}`)
    } finally { batchBusyRef.current = false }
  }

  /** @private @author ddj 2026年10月27号 @param reject Undo instead of Keep. @param blockId Optional contiguous block. @returns Persisted decision result; never reloads over a dirty buffer. */
  async function decideOfficial(reject, blockId) {
    dbg(sessionId, `[DEBUG decideOfficial] reject=${reject ? 1 : 0} detail=${officialDetail ? 1 : 0}`
      + ` busy=${batchBusyRef.current ? 1 : 0} active=${active ?? '(null)'}`)
    if (!officialDetail || batchBusyRef.current) {
      // 详情缺失时按钮仍可点（能力位来自列表数据），必须给可读原因而不是静默返回
      if (!officialDetail && !batchBusyRef.current) setError('官方差异详情尚未加载完成，请稍后重试；若一直如此，请切换文件或刷新页面。')
      return false
    }
    if (reject && (dirtyRef.current[active] || savingRef.current.has(active) || saveTimerRef.current.isPending())) {
      setError('存在未保存或正在保存的修改，请等待完成后重试'); return false
    }
    batchBusyRef.current = true
    const detail = officialDetail
    const undoPath = active
    const undoModel = editorRef.current?.getModel?.()
    const undoVersion = undoModel?.getVersionId?.()
    try {
      await submitOfficialDecision(detail, reject, blockId)
      if (reject && activeRef.current === undoPath && !dirtyRef.current[undoPath]
        && !savingRef.current.has(undoPath) && undoModel?.getVersionId?.() === undoVersion) reloadFile(true)
      else if (reject) setError('Undo 已完成，编辑器在等待期间变化；未覆盖当前缓冲区，请核对磁盘后刷新')
      refreshReview(sessionId)
      setStatus(reject ? '已 Undo 选中差异' : '已 Keep 选中差异')
      return true
    } catch (cause) {
      dbg(sessionId, `[DEBUG decideOfficialFail] id=${detail.item.id} reject=${reject ? 1 : 0} err=${String(cause).slice(0, 160)}`)
      setError(String(cause)); return false
    }
    finally { batchBusyRef.current = false }
  }

  /** @private @author ddj 2026年10月28号 @param reject Restore the shown snapshot instead of keeping absence. @returns Safe whole-file decision, never a hunk reversal. */
  async function decideMissing(reject) {
    if (batchBusyRef.current || !missingNow || missingNow.resolved) return false
    const preview = missingNow
    const lifetime = reviewLifeRef.current
    batchBusyRef.current = true
    setReviewBatchBusy(true)
    try {
      guardReviewAll(reject, lifetime)
      const result = await rpc('edrv.missingDecide', { sessionId, token: preview.token, operationId: reject ? preview.undoId : preview.keepId, undo: reject })
      if (!lifetime?.live) return false
      if (!result.ok) { setError(result.error); return false }
      setRecords((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !result.callIds.includes(id))))
      missingRef.current.set(preview.path, { ...preview, resolved: true })
      if (activeRef.current === preview.path) {
        if (reject) loadContent(preview.path, sessionId, true)
        else setMissingPreview({ ...preview, resolved: true })
      }
      refreshRecords()
      emitRefresh({ scope, paths: [preview.path], kind: 'structure' })
      setStatus(reject ? '已恢复展示的完整历史快照' : '已保留文件删除')
      setError(null)
      return true
    } catch (cause) { if (lifetime?.live) setError(String(cause)); return false }
    finally { batchBusyRef.current = false; if (lifetime?.live) setReviewBatchBusy(false) }
  }

  /**
   * 批量失败提示：Host 原文优先，只有拿不到原因时才按计数兜底。
   * @author ddj 2026年11月3号
   * @param result actMany 的结果
   * @returns 提示文案；没有失败返回 null
   */
  const batchError = (result) => {
    if (!result.error) return batchFailText(result)
    // 会话没在当前端激活：写类 RPC 一律被 requireSession 拒绝（冷读列表却正常），
    // 只把「会话不存在」原文丢给用户会像新故障，这里改说清「没执行、记录没动、怎么恢复」。
    if (isSessionMissingError(result.error)) return '这个会话没在当前端激活，Keep/Undo 没有执行（记录未改动）；在会话里发一条消息激活后重试'
    return result.error
  }

  /**
   * 批量结果没有 Host 原文时的计数兜底文案。
   * @author ddj 2026年11月3号
   * @param result actMany 的结果
   * @returns 提示文案；没有失败返回 null
   */
  const batchFailText = (result) => {
    if (!result.fail) return null
    return result.stale
      ? `${result.fail} 处未处理（其中 ${result.stale} 处已不在文件中，只更新了记录），可刷新后重试`
      : `${result.fail} 处未处理，可刷新后重试`
  }

  const acceptFile = () => {
    if (missingNow && !officialDetail) return decideMissing(false)
    if (officialDetail) return decideOfficial(false)
    if (batchBusyRef.current || !decideRegions.length) return
    batchBusyRef.current = true
    actMany(decideRegions.map((r) => itemOf(r, false))).then((result) => {
      batchBusyRef.current = false
      reloadFile(true)
      emitRefresh({ scope, paths: active ? [active] : undefined, kind: 'structure' })
      // 能走到这里的都是「历史改动」通道：Keep 只把记录标成已看过，不写盘，
      // 用「已采纳」会让人以为文件被改过，这里必须换成准确措辞
      setStatus(result.ok ? `${SIDECAR_KEEP_DONE}（${result.ok} 处）` : decideStatus('已采纳 ', result))
      const message = batchError(result)
      if (message) setError(message)
    }).catch(() => { batchBusyRef.current = false })
  }
  const undoFile = () => {
    if (missingNow && !officialDetail) return decideMissing(true)
    if (officialDetail) return decideOfficial(true)
    if (batchBusyRef.current || !decideRegions.length) return
    batchBusyRef.current = true
    actMany([...decideRegions].reverse().map((r) => itemOf(r, true))).then((result) => {
      batchBusyRef.current = false
      reloadFile(true)
      emitRefresh({ scope, paths: active ? [active] : undefined, kind: 'structure' })
      setStatus(decideStatus('已不采纳 ', result))
      const message = batchError(result)
      if (message) setError(message)
    }).catch(() => { batchBusyRef.current = false })
  }

  // 所有差异文件的待处理 hunk 列表（二级菜单 Keep All / Undo All 用）
  const allPending = React.useMemo(() => {
    const out = []
    for (const rec of Object.values(records)) {
      if (rec.archived === true || rec.superseded === true || coveredPaths.has(diffPathKey(rec.path))) continue
      const perHunk = Array.isArray(rec.decisions?.perHunk) ? rec.decisions.perHunk : []
      const hunks = Array.isArray(rec.hunks) ? rec.hunks : []
      for (let i = 0; i < hunks.length; i++) {
        const st = perHunk.length ? perHunk[i] : rec.decisions.call
        if (st === 'pending' && !noopHunk(rec, hunks[i])) out.push({ callId: rec.callId, idx: i, create: rec.create === true, at: rec.at })
      }
    }
    return out
  }, [records, review.page])

  /**
   * 批量处理所有差异文件：采纳全部 / 不采纳全部。不采纳按 at 降序（新改先回滚）排序后一次 RPC。
   * @author ddj 2026年08月20号
   * @param reject true=全部不采纳（回滚），false=全部采纳
   */
  const actAllPending = async (reject) => {
    if (batchBusyRef.current || !allPending.length) return
    const lifetime = reviewLifeRef.current
    batchBusyRef.current = true
    const list = reject ? [...allPending].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.idx - a.idx)) : allPending
    const paths = [...new Set(list.map((r) => records[r.callId]?.path).filter(Boolean))]
    try {
      const handled = await missingBatch(paths, {
        query: async (path) => {
          // The active deletion must use exactly the evidence the user saw.
          const cached = missingRef.current.get(path)
          if (cached?.sessionId === sessionId && !cached.resolved) return { ok: true, review: cached }
          const result = await rpc('edrv.missingReview', { sessionId, path })
          if (result.ok && result.review) {
            const preview = { ...result.review, sessionId, keepId: crypto.randomUUID(), undoId: crypto.randomUUID() }
            missingRef.current.set(path, preview)
            return { ok: true, review: preview }
          }
          return result
        },
        decide: (preview, operationId) => rpc('edrv.missingDecide', { sessionId, token: preview.token, operationId, undo: reject }),
        guard: () => guardReviewAll(reject, lifetime),
        operation: (preview) => reject ? preview.undoId : preview.keepId,
        committed: (preview, callIds) => {
          if (!lifetime?.live) return
          missingRef.current.set(preview.path, { ...preview, resolved: true })
          setRecords((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !callIds.includes(id))))
          if (!reject && sameFile(activeRef.current, preview.path)) setMissingPreview({ ...preview, path: activeRef.current, sessionId, resolved: true })
          emitRefresh({ scope, paths: [preview.path], kind: 'structure' })
        },
      })
      guardReviewAll(reject, lifetime)
      const remaining = list.filter((item) => !handled.has(records[item.callId]?.path))
      const result = await actMany(remaining.map((item) => itemOf(item, reject)))
      if (!lifetime?.live) return
      if (reject || !missingNow) reloadFile(true)
      emitRefresh({ scope, paths, kind: 'structure' })
      setStatus(decideStatus(reject ? '已不采纳 ' : '已采纳 ', result) + `；删除文件 ${handled.size} 个`)
      const message = batchError(result)
      if (message) setError(message)
    } catch (cause) { if (lifetime?.live) setError(String(cause)) }
    finally { batchBusyRef.current = false; if (lifetime?.live) refreshRecords() }
  }
  /** @private @author ddj 2026年10月27号 @param reject Undo requires every local buffer to be saved. @param token Starting session lifetime. @returns Throws before the next mutation when unsafe. */
  function guardReviewAll(reject, token) {
    if (!token?.live) throw new Error('编辑器或会话已切换，批量操作已停止')
    if (reject && (Object.values(dirtyRef.current).some(Boolean) || savingRef.current.size || saveTimerRef.current.isPending())) {
      throw new Error('存在未保存或正在保存的文件，未执行下一项 Undo，请保存后重试')
    }
  }

  /** @private @author ddj 2026年10月27号 @param detail Frozen official revision. @param reject Undo action. @returns Stable retry ID shared with single-file decisions. */
  function batchOperation(detail, reject) {
    const source = detail.item
    const key = JSON.stringify([sessionId, source.id, source.seq, source.revision, undefined, reject])
    let operationId = reviewOpsRef.current.get(key)
    if (!operationId) { operationId = crypto.randomUUID(); reviewOpsRef.current.set(key, operationId) }
    return operationId
  }

  /**
   * @private
   * @author ddj 2026年10月31号
   * @description: 批量操作要求官方待审列表已就绪；切换会话后列表还在载入时，
   * 先触发一次刷新并给出可读提示，而不是直接报错中止（用户看到红色「尚未就绪」会以为功能坏了）。
   * @param action 面向用户的动作名
   * @returns 列表已就绪时为 true
   */
  function reviewReadyForBatch(action) {
    if (review.page?.overview) return true

    refreshReview(sessionId)
    setStatus(`官方待审列表正在载入，载入完成后请再次点击${action}`)
    return false
  }

  /** @private @author ddj 2026年11月03号 @description 批量通道的一次性完整快照（分页口径的 pending 只是页内计数）。 @returns 完整待审页 */
  async function batchSnapshot() {
    const res = await rpc('edrv.review.list', { sessionId, all: true })
    if (!res.ok) throw new Error(res.error)
    return res.page
  }

  /** @private @author ddj 2026年11月03号 / 2026年11月25号 @param token 起批时的会话寿命 @returns 一次往返的批量 Undo（遇冲突即停） */
  function undoAllBatch(token) {
    return runUndoAll({
      snapshot: batchSnapshot,
      undoAll: (items, batchId, confirmed) => rpc('edrv.review.undoAll', { sessionId, batchId, items, confirmed }),
      confirmExternal: (count) => window.confirm(
        `这批修改里有 ${count} 条不是本会话工具写入的来源（例如编辑器保存、版本库基线或外部脚本）。\n确认整批撤销并写回修改前内容？`),
      guard: () => guardReviewAll(true, token),
    })
  }

  /** @private @author ddj 2026年11月03号 @param token 起批时的会话寿命 @returns 一次 RPC 的批量 Keep 结果（跳过项不算失败） */
  function keepAllBatch(token) {
    return runKeepAll({
      snapshot: batchSnapshot,
      keepAll: (items, batchId) => rpc('edrv.review.keepAll', { sessionId, batchId, items }),
      guard: () => guardReviewAll(false, token),
    })
  }

  /**
   * @private
   * @author ddj 2026年11月03号
   * @description: 批量结果落界面：刷新列表、状态栏计数；Keep 的跳过只做提示不当错误，
   * Undo 保持「遇冲突停止」口径。
   * @param result 批量结果
   * @param reject 本次是 Undo 还是 Keep
   * @param undoPath 起批时的活动文件
   * @param undoModel 起批时的编辑器模型
   * @param undoVersion 起批时的模型版本
   * @returns 官方段是否完全成功（legacy 通道是否继续）
   */
  function finishReviewAll(result, reject, undoPath, undoModel, undoVersion) {
    refreshReview(sessionId)
    if (result.paths.length) emitRefresh({ scope, paths: result.paths, kind: 'structure' })
    if (reject) {
      if (result.paths.some((path) => sameFile(path, undoPath)) && activeRef.current === undoPath
        && !dirtyRef.current[undoPath] && !savingRef.current.has(undoPath) && undoModel?.getVersionId?.() === undoVersion) reloadFile(true)
      setStatus(`Undo All：官方记录已完成 ${result.completed} / ${result.total}`)
      if (result.error) setError(`批量已停止，已完成 ${result.completed} 项，其余未处理。${result.error}`)
      return !result.error
    }

    const skipped = result.skipped ?? []
    setStatus(`Keep All：已保留 ${result.completed} / ${result.total}` + (skipped.length ? `，跳过 ${skipped.length} 条` : ''))
    if (result.error) setError(`Keep All 未全部完成：${result.error}`)
    if (skipped.length) toastDom(skippedTip(skipped))
    return !result.error
  }

  /** @private @author ddj 2026年11月03号 @param skipped 被跳过的条目 @returns 最多 3 条、余量汇总的提示文案 */
  function skippedTip(skipped) {
    const head = skipped.slice(0, 3).map((item) => `${item.display}：${item.reason}`).join('；')
    return skipped.length > 3 ? `${head}；等 ${skipped.length} 条` : head
  }

  /** @private @author ddj 2026年10月27号 @param reject Undo or Keep all workspace pending records, including previous rounds. @returns Explicit partial results; legacy proceeds only when official stage fully succeeds. */
  async function actReviewAll(reject) {
    if (batchBusyRef.current) return
    if (!reviewReadyForBatch(reject ? 'Undo All' : 'Keep All')) return
    if (!sum.pendingFiles.length) return
    const token = reviewLifeRef.current
    const undoPath = activeRef.current
    const undoModel = editorRef.current?.getModel?.()
    const undoVersion = undoModel?.getVersionId?.()
    batchBusyRef.current = true; setReviewBatchBusy(true)
    setStatus(reject ? '正在检查并 Undo 全部待审记录…' : '正在 Keep 全部待审记录…')
    try {
      const result = reject ? await undoAllBatch(token) : await keepAllBatch(token)
      if (!token?.live) return
      if (!finishReviewAll(result, reject, undoPath, undoModel, undoVersion)) return
      guardReviewAll(reject, token)
      // Official-owned paths are excluded from allPending; never run legacy writes for official history.
      if (allPending.length) { batchBusyRef.current = false; await actAllPending(reject) }
    } catch (cause) { if (token?.live) setError(String(cause)) }
    finally { batchBusyRef.current = false; if (token?.live) setReviewBatchBusy(false) }
  }
  /** @private @author ddj 2026年10月27号 @param reject Whether to undo pending files. @description Open a DSH confirmation without starting any mutations. */
  function askReviewAll(reject) {
    if (batchBusyRef.current || !sum.pendingFiles.length) return
    if (!reviewReadyForBatch(reject ? 'Undo All' : 'Keep All')) return
    setReviewAllPrompt({ reject, count: sum.pendingFiles.length, token: reviewLifeRef.current })
  }

  /** @private @author ddj 2026年10月27号 @description Dismiss the pending confirmation without changing review state. */
  function cancelReviewAll() {
    setReviewAllPrompt(null)
  }

  /** @private @author ddj 2026年10月27号 @description Confirm only within the session lifetime that opened the modal. @returns The guarded batch operation, if still valid. */
  function confirmReviewAll() {
    const prompt = reviewAllPrompt
    setReviewAllPrompt(null)
    if (!prompt?.token?.live || prompt.token !== reviewLifeRef.current) return
    return actReviewAll(prompt.reject)
  }

  const acceptAllFiles = () => askReviewAll(false)
  const undoAllFiles = () => askReviewAll(true)
  const rollbackFile = () => {
    if (!active) return
    if (!window.confirm('回滚当前文件到修改前状态？（相关差异将归档）')) return
    rpc('edrv.rollback', { sessionId, path: active }).then((res) => {
      if (res && res.ok) {
        setStatus('已回滚'); reloadFile()
        emitRefresh({ scope, paths: [active], kind: 'structure' })
      } else setError(res?.error ? String(res.error) : '回滚失败')
    }).catch((e) => setError('回滚异常:' + String(e)))
  }

  /**
   * 关闭 Tab 右键菜单。
   * @author ddj 2026年08月25号
   */
  const dismissMenus = () => {
    setTabMenu(null)
  }

  /** 添加文件/选中区引用到对话（异步，状态栏反馈；状态文案走共享 statusOfAdd）。 */
  const addRefToChat = (path, range) => {
    if (!path) { setStatus('无活动文件'); return }
    if (!addToConversation) { setStatus('添加到对话不可用'); return }
    addToConversation.appendReference(sessionId, path, range).then((o) => setStatus(statusOfAdd(o, '已添加文件引用')))
  }

  /**
   * 在 OS 文件浏览器中打开/定位路径（Monaco 右键菜单用，状态栏反馈）。
   * @author ddj 2026年08月27号
   * @param path 工作区相对路径（可能为 null）
   */
  const openInExplorer = (path) => {
    if (!path) { setStatus('无活动文件'); return }
    if (!sessionId) { setStatus('无活动会话'); return }
    setStatus('正在打开文件浏览器…')
    revealPathInExplorer(sessionId, path).then((outcome) => {
      setStatus(outcome.ok ? '已在文件浏览器中打开' : '打开失败')
      if (!outcome.ok && outcome.error) setError(outcome.error)
    })
  }

  // 供 Monaco 原生右键菜单 addAction 读取的最新动作闭包（空依赖回调不随渲染重建）
  /**
   * 四入口共用的更新窗口：仅显式点击触发，不在背景静默更新。
   * @author ddj 2026年09月24号
   * @param relPath 工作区相对目标；空串代表根
   */
  const runSvnUpdate = (relPath) => {
    closeCommandPalette()
    setSvnUpdateReturn(null)
    setRecentUpdate(null)
    setSvnUpdateDialog({ path: relPath ?? '', sessionId, scope })
  }
  /** 强制重查 SVN 变更清单（命令栏「SVN 刷新变更」）。 */
  const runSvnReload = () => {
    refreshSvnChanges(sessionId, scope)
    setStatus('已刷新 SVN 变更')
  }

  /**
   * 打开基线差异视图（BASE 左 / 工作区右，只读）。
   * 编辑区右上差异视图以活动文件为语义：无活动文件直接提示，不猜目标。
   * @author ddj 2026年09月16号
   * @param relPath 目标工作区相对路径
   */
  const runSvnDiffBase = (relPath) => {
    if (!relPath) { setStatus('无活动文件'); return }
    setStatus('读取基线…')
    void svnDiffBase(sessionId, relPath).then((outcome) => {
      if (!outcome.ok) { setStatus(outcome.message); return }
      setSvnDiff({
        path: relPath,
        base: outcome.base,
        working: outcome.working,
        reason: outcome.reason,
        message: outcome.base === null ? '' : outcome.message,
        leftLabel: 'BASE',
        rightLabel: '工作区',
        scheme: 'edrv-svn-base',
        binary: outcome.binary === true,
        encodingHint: outcome.encodingHint === true,
      })
      setStatus(outcome.message)
    })
  }

  /**
   * 打开某版本的差异视图（REV-1 ↔ REV 只读并排）。
   * 左侧缺失（该版本尚无此文件 = 新增）属正常语义，不改文案为错误。
   * @author ddj 2026年09月16号
   * @param relPath 目标工作区相对路径
   * @param revision 目标版本
   * @param logTarget 来自日志弹窗时的日志目标（不传 = 非日志入口）
   */
  const runSvnDiffRev = (relPath, revision, logTarget) => {
    if (!relPath) { setStatus('无目标文件'); return }
    setStatus('读取 r' + revision + ' 差异…')
    void svnDiffRev(sessionId, relPath, revision).then((outcome) => {
      if (!outcome.ok) { setStatus('读取版本差异失败：' + (outcome.error ?? '未知错误')); return }
      const isAdd = outcome.left === null
      setSvnDiff({
        path: relPath,
        base: outcome.left,
        working: outcome.right,
        reason: outcome.reason,
        message: isAdd ? '该版本新增此文件（无上一版可比）' : '',
        leftLabel: 'r' + Math.max(1, revision - 1),
        rightLabel: 'r' + revision,
        scheme: 'edrv-svn-rev' + revision,
        binary: outcome.binary === true,
        encodingHint: outcome.encodingHint === true,
        logTarget,
      })
      setStatus('已打开 r' + revision + ' 差异')
    })
  }

  /**
   * 打开两个版本的差异视图（P1-2 比较两个修订；左右标签按传入顺序，不自动排序）。
   * 左右任一侧缺失（新增/删除）属正常语义，渲染为空而非报错。
   * @author ddj 2026年09月17号
   * @param relPath 目标工作区相对路径
   * @param revA 左侧版本（选中顺序在前）
   * @param revB 右侧版本（选中顺序在后）
   * @param logTarget 来自日志弹窗时的日志目标（不传 = 非日志入口）
   */
  const runSvnDiffPair = (relPath, revA, revB, logTarget) => {
    if (!relPath) { setStatus('仅文件目标支持比较两个修订'); return }
    setStatus('读取 r' + revA + ' ↔ r' + revB + ' 差异…')
    void svnDiffPair(sessionId, relPath, revA, revB).then((outcome) => {
      if (!outcome.ok) { setStatus('读取版本差异失败：' + (outcome.error ?? '未知错误')); return }
      const notes = []
      if (outcome.left === null) notes.push('r' + revA + ' 无此文件')
      if (outcome.right === null) notes.push('r' + revB + ' 无此文件')
      setSvnDiff({
        path: relPath,
        base: outcome.left,
        working: outcome.right,
        reason: outcome.reason,
        message: notes.join('；'),
        leftLabel: 'r' + revA,
        rightLabel: 'r' + revB,
        scheme: 'edrv-svn-pair-' + revA + '-' + revB,
        binary: outcome.binary === true,
        encodingHint: outcome.encodingHint === true,
        logTarget,
      })
      setStatus('已打开 r' + revA + ' ↔ r' + revB + ' 差异')
    })
  }

  /**
   * 打开「某版本 ↔ 工作副本」差异视图（P1-1 Compare with working copy，只读并排）。
   * 左侧缺失（该版本尚无此文件）属正常语义，渲染为空而非报错。
   * @author ddj 2026年09月17号
   * @param relPath 目标工作区相对路径
   * @param revision 左侧版本
   * @param logTarget 来自日志弹窗时的日志目标（不传 = 非日志入口）
   * @param onOpened 差异视图成功打开后触发（更新结果返回用）
   */
  const runSvnDiffWorking = (relPath, revision, logTarget, onOpened) => {
    if (!relPath) { setStatus('仅文件目标支持与工作副本比较'); return }
    setStatus('读取 r' + revision + ' ↔ 工作副本 差异…')
    void svnDiffWorking(sessionId, relPath, revision).then((outcome) => {
      if (!outcome.ok) { setStatus('读取工作副本差异失败：' + (outcome.error ?? '未知错误')); return }
      setSvnDiff({
        path: relPath,
        base: outcome.left,
        working: outcome.right,
        reason: outcome.reason,
        message: outcome.left === null ? '该版本尚无此文件（右侧为工作副本内容）' : '',
        leftLabel: 'r' + revision,
        rightLabel: '工作区',
        scheme: 'edrv-svn-work-' + revision,
        binary: outcome.binary === true,
        encodingHint: outcome.encodingHint === true,
        logTarget,
      })
      setStatus('已打开 r' + revision + ' ↔ 工作副本 差异')
      onOpened?.()
    })
  }

  /**
   * 打开双侧本地文件差异（W2-4 冲突副本 `.rN` ↔ `.mine`，只读并排；resolve 由用户自行执行）。
   * @author ddj 2026年09月20号
   * @param left 左侧工作区相对路径
   * @param right 右侧工作区相对路径
   * @param leftLabel 左侧标签（如 `.r293524`）
   * @param rightLabel 右侧标签（如 `.mine`）
   * @param title 标题（冲突文件路径）
   */
  const runSvnDiffLocalPair = (left, right, leftLabel, rightLabel, title) => {
    setStatus('读取冲突副本差异…')
    void svnDiffLocalPair(sessionId, left, right).then((outcome) => {
      if (!outcome.ok) { setStatus(outcome.message); return }
      setSvnDiff({
        path: title,
        base: outcome.leftText ?? null,
        working: outcome.rightText ?? '',
        message: '解决后执行 svn resolve --accept working（本插件不自动执行）',
        leftLabel,
        rightLabel,
        scheme: 'edrv-svn-local',
        binary: outcome.binary === true,
        encodingHint: outcome.encodingHint === true,
      })
      setStatus('已打开冲突副本对比')
    })
  }

  /**
   * 打开日志弹窗（P3）：加载该目标的提交历史。
   * @author ddj 2026年09月16号
   * @param relPath 目标相对路径（缺省 = 工作区根）
   */
  /**
   * 打开原生提交对话框（种子 = 预选路径/预填信息；来自 AI 逐组提交或动作入口）。
   * @author ddj 2026年11月15号
   * @param seed 预填载荷（缺省 = 按面板默认勾选）
   */
  const openSvnCommit = (seed) => {
    setCommitSeed(seed && typeof seed === 'object' ? seed : {})
  }

  const openSvnLog = (relPath) => {
    const target = relPath || ''
    dshTrace('svnLog.open', { target, scope, hasSession: Boolean(sessionId) })
    setSvnLog({ target, limit: SVN_LOG_PAGE })
    setSvnLogData(getSvnLog(scope, target, SVN_LOG_PAGE))
    setSvnLogError('')
    setSvnLogBusy(true)
    ensureSvnLog(sessionId, scope, target, SVN_LOG_PAGE)
  }

  /**
   * 从日志弹窗打开的差异视图返回日志：按打开时记录的日志目标重开弹窗。
   * 日志数据走 scope 缓存（openSvnLog → ensureSvnLog 命中即不重查）；选中项不复原。
   * @author ddj 2026年09月18号
   */
  const backToSvnLog = () => {
    const target = svnDiff?.logTarget ?? ''
    setSvnDiff(null)
    openSvnLog(target)
  }

  /** 加入版本控制（活动文件；未纳入版本控制的文件才有意义，host 侧会再校验）。 */
  const runSvnAdd = (relPath) => {
    if (!relPath) { setStatus('无活动文件'); return }
    void svnAdd(sessionId, [relPath]).then((o) => {
      setStatus(o.message)
      refreshSvnChanges(sessionId, scope)
    })
  }

  /** 还原（活动文件，CLI）：confirm 守卫，避免误触丢弃本地改动。 */
  const runSvnRevertCli = (relPath) => {
    if (!relPath) { setStatus('无活动文件'); return }
    if (!window.confirm('确认还原「' + relPath + '」的本地改动？新增（A）文件在磁盘上会保留，仅取消登记。')) return
    void svnRevert(sessionId, [relPath]).then((o) => {
      setStatus(o.message)
      refreshSvnChanges(sessionId, scope)
      // 当前打开的文件被还原：重载磁盘内容，避免编辑器仍显示已丢弃的改动
      if (o.ok && activeRef.current === relPath) reloadFile()
    })
  }

  /** TortoiseSVN 动作（Windows）：需要文件/目录目标（编辑区右键无活动文件时提示）。 */
  const runSvnTortoise = (action: SvnAction, relPath) => {
    if (!relPath) { setStatus('无活动文件'); return }
    void svnTortoise(sessionId, action, relPath).then((o) => setStatus(o.message))
  }

  // 渲染期镜像（赋值在被引用 const 定义之后，防 TDZ）：Monaco addAction 空依赖回调读取最新动作与 svn 状态
  svnStatusRef.current = svnStatus
  menuHandlersRef.current = {
    addRefToChat,
    openInExplorer,
    svnUpdate: runSvnUpdate,
    svnDiffBase: runSvnDiffBase,
    svnAdd: runSvnAdd,
    svnRevertCli: runSvnRevertCli,
    svnTortoise: runSvnTortoise,
  }

  /**
   * 复制文本到剪贴板（状态栏反馈；浏览器拒绝时提示，不抛异常）。
   * 剪贴板写入与降级文案收敛到 client/copyText.ts（文件树菜单同源共用）。
   * @author ddj 2026年09月11号 / 2026年09月22号
   * @param text 待复制文本
   * @param okText 成功文案
   */
  const copyText = (text, okText) => {
    const value = String(text ?? '')
    if (!value) { setStatus('无可复制内容'); return }
    void copyClipText(value, okText + '：' + value, setStatus)
  }

  /**
   * 在资源管理器视图中显示：展开侧栏文件树到目标文件并高亮。
   * 工作区外文件（片段/全局规则）无树节点，判定为不可定位并给出提示。
   * @author ddj 2026年09月11号
   * @param path 工作区相对路径
   */
  const revealTabInView = (path) => {
    if (!isTreeRevealable(path)) { setStatus('该文件不在工作区内，无法在资源管理器中定位'); return }
    setSidebarOn(true)
    setActivePanel('explorer')
    // 面板可能刚展开（FileExplorer 尚未挂载），故用窗口事件而非直接调用
    window.dispatchEvent(new CustomEvent('edrv:reveal-path', { detail: { path } }))
    setStatus('已在资源管理器中定位：' + baseNameOf(path))
  }

  /**
   * 切换页签固定态（固定页签整体前移；固定后隐藏 ×，仅可经菜单取消固定）。
   * @author ddj 2026年09月11号
   * @param path 目标页签路径
   */
  const toggleTabPin = (path) => {
    const target = tabsRef.current.find((t) => t.path === path)
    if (!target) return
    setTabs((prev) => togglePin(prev, path))
    setStatus(target.pinned ? '已取消固定：' + baseNameOf(path) : '已固定：' + baseNameOf(path))
  }

  /** 关闭当前活动页签（Ctrl+F4 与菜单动作共用；无页签时提示）。 */
  const closeActiveTab = () => {
    if (sheetActiveRef.current) { closeSheet(sheetActiveRef.current); return }
    if (planActiveRef.current) { closePlan(planActiveRef.current); return }
    if (resultActiveRef.current) { closeResult(resultActiveRef.current); return }
    if (!activeRef.current) { setStatus('无打开的文件'); return }
    closeTab(activeRef.current)
  }

  /**
   * 页签菜单的 SVN 动作分派（由 shared 动作目录生成，与树菜单/命令栏共用执行器与显隐规则）。
   * @author ddj 2026年09月16号
   * @param path 右键目标页签路径
   * @returns id → 动作
   */
  const svnTabActions = (path) => {
    const out = {}
    for (const action of svnActionsFor('tab')) {
      out['svn-' + action.id] = () => runSvnAction(action, {
        sessionId,
        scope,
        path,
        openSvnUpdate: (p) => runSvnUpdate(p),
        notify: (message) => setStatus(message),
        openSvnDiff: (p) => runSvnDiffBase(p),
        openSvnLocalPair: runSvnDiffLocalPair,
        openSvnLog: (p) => openSvnLog(p ?? path),
        openCommitDialog: (seed) => openSvnCommit(seed),
        refreshChanges: () => refreshSvnChanges(sessionId, scope),
      })
    }
    return out
  }

  /**
   * 页签右键菜单动作表（按菜单条目 id 分派；全部读 ref 取最新状态，防陈旧闭包）。
   * @author ddj 2026年09月11号
   * @param path 右键目标页签路径
   * @returns id → 动作
   */
  /** @private @author ddj 2026年10月14号 @param path Menu target. @param kind Close operation. Close only tabs in the owning group, using visible order. */
  function closeInGroup(path, kind) {
    const group = ownerOf(benchRef.current, path)
    if (!group) return
    const actions = {
      others: () => closeOthers(group.tabs, path, group.active),
      right: () => closeRight(group.tabs, path, group.active),
      saved: () => closeSaved(group.tabs, dirtyRef.current, group.active),
      all: () => closeAll(group.tabs, group.active),
    }
    const result = actions[kind]?.()
    if (!result) return
    const kept = new Set(result.tabs.map((tab) => tab.path))
    const closing = new Set(group.tabs.filter((tab) => !kept.has(tab.path)).map((tab) => tab.path))
    closeTabs(applyClose(tabsRef.current, closing, activeRef.current), '已关闭编辑组页签')
  }
  const tabMenuActions = (path) => ({
    'add-to-conversation': () => addRefToChat(path),
    'forge-open': () => props.forge?.open(sessionId),
    'forge-local': () => props.forge?.open(sessionId, true),
    'split-left': () => splitTab(path, 'left'),
    'split-right': () => splitTab(path, 'right'),
    'split-top': () => splitTab(path, 'top'),
    'split-bottom': () => splitTab(path, 'bottom'),
    'move-new-window': () => dropTab(path, { kind: 'float', rect: { left: 80, top: 80, width: 600, height: 400 } }),
    'return-main': () => dropTab(path, { kind: 'group', group: MAIN_GROUP }),
    close: () => closeTab(path),
    'close-others': () => closeInGroup(path, 'others'),
    'close-right': () => closeInGroup(path, 'right'),
    'close-saved': () => closeInGroup(path, 'saved'),
    'close-all': () => closeInGroup(path, 'all'),
    'copy-path': () => copyText(absoluteOf(path, cwd), '已复制路径'),
    'copy-relative-path': () => copyText(relativeOf(path, cwd), '已复制相对路径'),
    'reveal-in-os': () => openInExplorer(path),
    'reveal-in-view': () => revealTabInView(path),
    'toggle-pinned': () => toggleTabPin(path),
    ...svnTabActions(path),
  })

  /**
   * 构建页签右键菜单条目（数据来自 tabMenu 纯函数；此处只注入键位与可用性快照）。
   * @author ddj 2026年09月11号
   * @returns ContextMenu 的 entries
   */
  const tabMenuEntries = () => {
    if (!tabMenu) return []
    const actions = tabMenuActions(tabMenu.path)
    const changeMap = svnChangeMapOf(scope)
    return buildTabMenu({
      path: tabMenu.path,
      tabs: ownerOf(workbench, tabMenu.path)?.tabs ?? tabsRef.current,
      active: ownerOf(workbench, tabMenu.path)?.active ?? activeRef.current,
      dirty: dirtyRef.current,
      cwd,
      hasSession: Boolean(sessionId),
      canAddToConversation: Boolean(addToConversation),
      forgeReady: props.forge?.available() === true,
      canSplit: workbench.groups.length < GROUP_LIMIT && !workbench.floats.some((item) => item.group === ownerOf(workbench, tabMenu.path)?.id),
      canFloat: workbench.groups.length < GROUP_LIMIT,
      canReturn: ownerOf(workbench, tabMenu.path)?.id !== MAIN_GROUP,
      svnReady: Boolean(svnStatus?.managed && svnStatus?.svnCli),
      tortoiseReady: Boolean(svnStatus?.managed && svnStatus?.tortoise),
      // 自研替换时间线：自研就绪的能力对应 Tortoise 项不出现
      svnFeatures: svnStatus?.svnFeatures,
      // 目标文件的 SVN 状态：CLI 三项（比较/加入/还原）按它显隐
      svnStatusOfTarget: changeMap[tabMenu.path]?.status,
      closeChord: chordOf('edrv.closeTab'),
    }).map((entry) => Object.assign({}, entry, { onClick: actions[entry.id] }))
  }

  /**
   * 在光标处按片段语法展开插入（Monaco 原生 snippet 控制器解析 ${1:占位} 与 $TM_* 变量）。
   * @author ddj 2026年09月10号
   * @param entry 片段条目
   */
  const insertSnippetAtCursor = (entry) => {
    const ed = editorRef.current
    if (!ed || !entry) { setStatus('无活动编辑器'); return }
    try {
      ed.focus()
      const controller = ed.getContribution?.('snippetController2')
      if (controller?.insert) controller.insert(String(entry.body ?? ''))
      else ed.executeEdits('edrv-snippet', [{ range: ed.getSelection(), text: String(entry.body ?? '') }])
      setStatus('已插入代码片段：' + (entry.prefix || entry.key))
    } catch (error) {
      setStatus('插入代码片段失败')
      setError('插入代码片段失败：' + String(error))
    }
  }

  const openFile = (path, focusDiff) => {
    if (!path) return
    // 原生打开范围（nativeOpenExts 设置）：命中且非差异跳转 → 走官方渲染器
    //（focusDiff=true 跳过：差异审查对象必为本插件编辑的文本文件，审查优先）；
    // handler 缺失/失败（旧版无 openResource / seat 未挂）→ 回退现状页签打开，不阻断
    if (!useOffice(path) && !focusDiff && !isExcelPath(path) && inNativePath(path) && tryNativeOpen(path)) return
    // 对比浮窗独立保留，允许同时打开并编辑其他文件。
    recordNav()
    // G9：统一归一为页签规范形态（差异栏/启动器/树/命令栏等入口一致）
    const normalized = addTabNorm(path, true)
    if (focusDiff && normalized) pendingFocusRef.current = { path: normalized, region: null }
  }

  /**
   * 打开文件并跳转到指定行列（搜索面板命中 / LSP 定义与引用跳转）。
   * 落地后会把选区留在目标单词（见 selectNavTarget），便于在长文件中一眼看到落点。
   * @author ddj 2026年08月26号 / 2026年09月17号
   * @param path 文件路径
   * @param line 目标行（缺省仅打开不跳转）
   * @param column 目标列（缺省 1）
   * @param endLine 目标区间结束行（LSP 定义选区，可空 = 按单词/整行推定）
   * @param endColumn 目标区间结束列（可空）
   */
  const openFileAt = (path, line, column, endLine, endColumn) => {
    if (!path) return
    const tracePath = tabPathOf(path, cwd)
    dapTrace('open-file-at', { input: path, normalized: tracePath, line, cwd })
    recordNav()
    // G9：同 openFile，先归一再进页签，保证待跳转路径与 active 同形态
    const normalized = addTabNorm(path, true, false)
    if (!normalized) return
    stageFileAt(normalized, line, column, endLine, endColumn)
  }

  /**
   * Stage a normalized navigation target using the existing reload-safe handoff.
   * @private @author ddj 2026年09月28号
   * @param normalized Exact tab path.
   * @param line Optional line.
   * @param column Optional column.
   * @param endLine Optional range end line.
   * @param endColumn Optional range end column.
   */
  function stageFileAt(normalized, line, column, endLine, endColumn) {
    pendingFocusRef.current = { path: normalized, region: null, line: line ?? null, column: column ?? 1, endLine: endLine ?? null, endColumn: endColumn ?? null }
    putPendingNav({ path: normalized, line: line ?? null, column: column ?? 1, endLine: endLine ?? null, endColumn: endColumn ?? null })
    setFocusRequest((value) => value + 1)
  }

  /** @private @author ddj 2026年10月08号 @param plan Complete virtual document. Keeps virtual addresses out of all disk/save/LSP/SVN flows. */
  function openPlanDoc(plan) {
    const document = planDocument(plan?.address, plan)
    if (!document) return
    flushSave()
    saveViewState(active)
    if (!planActiveRef.current) planReturnRef.current = active
    setDiskActive(null)
    setResultActive(null)
    setPlanTabs((prev) => [...prev.filter((item) => item.address !== document.address), document].slice(-32))
    setPlanActive(document.address)
    setError(null)
    setStatus('计划预览 · 只读')
  }
  /** @private @author ddj 2026年10月08号 @param address Virtual tab. @param event Optional close click. Removes only in-memory plan content. */
  function closePlan(address, event) {
    event?.stopPropagation()
    setPlanTabs((prev) => prev.filter((item) => item.address !== address))
    if (planActiveRef.current !== address) return
    const previous = planReturnRef.current
    planReturnRef.current = null
    setActive(tabsRef.current.some((tab) => tab.path === previous) ? previous : (tabsRef.current[0]?.path ?? null))
  }
  /** @private @author ddj 2026年11月25号 @param sheet 验收单身份。打开只读虚拟页签，不碰磁盘/保存/LSP。 */
  function openSheetDoc(sheet) {
    const id = typeof sheet?.id === 'string' ? sheet.id.trim() : ''
    if (!id) return
    flushSave()
    saveViewState(active)
    if (!sheetActiveRef.current) sheetReturnRef.current = active
    setDiskActive(null)
    setResultActive(null)
    const title = typeof sheet?.title === 'string' && sheet.title ? sheet.title : '验收单 · ' + id
    setSheetTabs((prev) => [...prev.filter((item) => item.id !== id), { id, title }].slice(-8))
    setSheetActive(id)
    setError(null)
    setStatus('验收单 · 数据自动刷新')
  }
  /** @private @author ddj 2026年11月25号 @param id 验收单 id。 @param event 可选的关闭点击。只移除内存页签。 */
  function closeSheet(id, event) {
    event?.stopPropagation()
    setSheetTabs((prev) => prev.filter((item) => item.id !== id))
    if (sheetActiveRef.current !== id) return
    const previous = sheetReturnRef.current
    sheetReturnRef.current = null
    setActive(tabsRef.current.some((tab) => tab.path === previous) ? previous : (tabsRef.current[0]?.path ?? null))
  }
  /** @private @author ddj 2026年12月31号 @param result 结果页文档。打开只读虚拟页签，不碰磁盘/保存/LSP。 */
  function openResultDoc(result) {
    const address = typeof result?.address === 'string' ? result.address.trim() : ''
    const title = typeof result?.title === 'string' ? result.title.trim() : ''
    const htmlPath = typeof result?.htmlPath === 'string' ? result.htmlPath.trim() : ''
    if (!address || !title || !htmlPath) return
    flushSave()
    saveViewState(active)
    if (!resultActiveRef.current) resultReturnRef.current = active
    setDiskActive(null)
    setPlanActive(null)
    setSheetActive(null)
    setResultTabs((prev) => [...prev.filter((item) => item.address !== address), { address, title, htmlPath }].slice(-8))
    setResultActive(address)
    setError(null)
    setStatus('结果页 · 只读')
  }
  /** @private @author ddj 2026年12月31号 @param address 结果页地址。 @param event 可选关闭点击。只移除内存页签。 */
  function closeResult(address, event) {
    event?.stopPropagation()
    setResultTabs((prev) => prev.filter((item) => item.address !== address))
    if (resultActiveRef.current !== address) return
    const previous = resultReturnRef.current
    resultReturnRef.current = null
    setActive(tabsRef.current.some((tab) => tab.path === previous) ? previous : (tabsRef.current[0]?.path ?? null))
  }
  /** @private @author ddj 2026年10月08号 @param request Claimed disk or virtual open. Flushes saves without replacing dirty models. */
  function openReceiptFile(request) {
    if (request.sheet) { openSheetDoc(request.sheet); return }
    if (request.plan) { openPlanDoc(request.plan); return }
    if (request.result) { openResultDoc(request.result); return }
    if (!request.path) return
    let path = receiptTabPath(request.path, cwd)
    const existing = tabsRef.current.find((tab) => receiptPath(tab.path, cwd) === receiptPath(path, cwd))
    if (existing) path = existing.path
    flushSave()
    saveViewState(active)
    recordNav()
    const positioned = request.line != null || request.column != null
    if (positioned && mdPreviewRef.current.has(path)) toggleMdPreview(path)
    setError(null)
    if (monacoErr) setMonacoErr(null)
    addTab(path, true, positioned ? false : request.preview)
    if (positioned) stageFileAt(path, request.line ?? 1, request.column ?? 1)
    const moved = receiptLoad && receiptPath(receiptLoad.path, receiptLoad.cwd) !== receiptPath(path, cwd)
    if (path !== active || !(loadError || receiptLoad?.status === 'error' || moved)) return
    if (pdfCtlRef.current.get(path)?.isDirty?.()) return
    pdfB64CacheRef.current.delete(path)
    loadContent(path, sessionId, false)
  }

  /**
   * Build facts from the current render; model identity is the exact cached instance.
   * @private @author ddj 2026年09月28号
   * @param request Claimed target and optional position.
   * @returns State consumed by the tested receipt predicates.
   */
  function receiptView(request) {
    const ed = editorRef.current
    const model = ed?.getModel?.()
    const modelMatches = Boolean(model && modelsRef.current.get(active) === model)
    let positionMatches = false
    if (modelMatches && (request.line != null || request.column != null)) {
      const expected = model.validatePosition({ lineNumber: request.line ?? 1, column: request.column ?? 1 })
      const actual = ed.getPosition()
      positionMatches = actual?.lineNumber === expected.lineNumber && actual?.column === expected.column
    }
    return {
      sessionId, cwd, active, sequence: loadSeqRef.current, load: receiptLoad,
      mounted: Boolean(viewRootRef.current), blocked: false,
      kind: isImageActive ? 'image' : isPdfActive ? 'pdf' : isModelActive ? 'model' : isMediaActive ? 'media' : mdPreviewing ? 'markdown' : 'text',
      contentPath, contentReady, modelMatches, positionMatches,
      imageLoaded: Boolean(imageSrc && !imgBroken && imageViewRef.current?.isReady()),
      pdfLoaded: Boolean(pdfBytes && pdfHostRef.current?.querySelector('.page[data-loaded="true"]')),
      modelLoaded: Boolean(modelReady && modelReady.path === active && modelReady.sessionId === sessionId
        && modelReady.sequence === receiptLoad?.sequence && modelHostRef.current?.querySelector('canvas.edrv-model-canvas')),
      mediaLoaded: Boolean(mediaReady && mediaReady.path === active && mediaReady.sessionId === sessionId
        && mediaReady.sequence === receiptLoad?.sequence && mediaHostRef.current?.querySelector('.edrv-media-el')),
      engineError: monacoErr ? String(monacoErr) : null,
    }
  }

  /** @private @author ddj 2026年09月28号 @param request Claimed target. @returns Correlated actual readiness. */
  function receiptReady(request) {
    if (request.path && useOffice(request.path)) {
      const host = viewRootRef.current?.querySelector('.edrv-uv-host')
      return request.sessionId === sessionId && sameFile(active, request.path) && host?.getAttribute('data-univer-path') === active
    }
    if (request.sheet) return request.sessionId === sessionId && sheetActive === request.sheet.id
      && sheetHostRef.current?.getAttribute('data-sheet-id') === request.sheet.id
    if (request.plan) return request.sessionId === sessionId && planActive === request.plan.address
      && planTabs.some((item) => item.address === request.plan.address && item.markdown === request.plan.markdown)
      && planHostRef.current?.getAttribute('data-plan-address') === request.plan.address
    if (request.result) return request.sessionId === sessionId && resultActive === request.result.address
      && resultHostRef.current?.getAttribute('data-result-address') === request.result.address
    return receiptReadyFor(request, receiptView(request))
  }
  /** @private @author ddj 2026年09月28号 @param request Claimed target. @returns Only its current load/render error. */
  function receiptError(request) {
    if (request.sheet) return request.sheet.id ? null : '验收单 id 无效'
    if (request.plan) return planDocument(request.plan.address, request.plan) ? null : '计划内容或资源地址无效'
    if (request.result) {
      const row = request.result
      const valid = typeof row.address === 'string' && row.address.trim()
        && typeof row.title === 'string' && row.title.trim()
        && typeof row.htmlPath === 'string' && row.htmlPath.trim()
      return valid ? null : '结果页地址、标题或路径无效'
    }
    return receiptErrorFor(request, receiptView(request))
  }
  useOpenReceipt({ sessionId, open: openReceiptFile, ready: receiptReady, error: receiptError })

  // 停帧跳转/调试命令监听（openFileAt 每渲染重建，经 ref 让空依赖监听读最新闭包）
  const dapOpenRef = React.useRef(null)
  dapOpenRef.current = openFileAt
  React.useEffect(() => {
    const onStopped = (e) => {
      const detail = e?.detail
      dapTrace('debug-stopped', detail)
      if (!detail?.file) {
        // 适配器只给了 chunkname 且工作区未定位到源文件：明确告知，不留静默无反应
        setStatus('已暂停：未定位到源文件')
        return
      }
      dapOpenRef.current?.(detail.file, detail.line, 1)
    }
    const onToggle = () => {
      const ed = editorRef.current
      const path = modelPathOf(ed)
      const line = ed?.getPosition?.()?.lineNumber
      if (path && line) dapToggleRef.current?.(path, line)
      else setStatus('无活动文件，无法切换断点')
    }
    const onToggleEvt = () => onToggle()
    const onStart = () => dapStore.startOrContinue()
    const onStop = () => { void dapStore.stop() }
    const onStepOver = () => { void dapStore.action('next') }
    const onStepIn = () => { void dapStore.action('stepIn') }
    const onStepOut = () => { void dapStore.action('stepOut') }
    window.addEventListener('edrv:debug-stopped', onStopped)
    window.addEventListener('edrv.command.debugToggleBreakpoint', onToggleEvt)
    window.addEventListener('edrv.command.debugStartContinue', onStart)
    window.addEventListener('edrv.command.debugStepOver', onStepOver)
    window.addEventListener('edrv.command.debugStepInto', onStepIn)
    window.addEventListener('edrv.command.debugStepOut', onStepOut)
    window.addEventListener('edrv.command.debugStop', onStop)
    return () => {
      window.removeEventListener('edrv:debug-stopped', onStopped)
      window.removeEventListener('edrv.command.debugToggleBreakpoint', onToggleEvt)
      window.removeEventListener('edrv.command.debugStartContinue', onStart)
      window.removeEventListener('edrv.command.debugStepOver', onStepOver)
      window.removeEventListener('edrv.command.debugStepInto', onStepIn)
      window.removeEventListener('edrv.command.debugStepOut', onStepOut)
      window.removeEventListener('edrv.command.debugStop', onStop)
    }
  }, [])

  /** @private @author ddj 2026年10月22号 @description Probe a typed path; let oversized files enter the existing read-only paging flow. @returns Probe completion. */
  function openPath() {
    const p = (pathDraft || '').trim()
    if (!p) return
    // 图片/PDF/3D 模型/音视频跳过文本读探测（二进制会被 host 拒绝），直接进 tab 由专用预览接管
    if (isExcelPath(p) || isImagePath(p) || isPdfPath(p) || isModelPath(p) || isMediaPath(p)) {
      openFile(p, false)
      setOpenInput(false); setPathDraft(''); setStatus('已打开'); setError(null)
      return
    }
    setStatus('打开中…')
    return rpc('edrv.read', { sessionId, path: p }).then((res) => {
      // Only the explicit size-limit response may bypass the probe; other failures must remain visible.
      if (res && (res.ok || res.code === 'file-too-large')) {
        openFile(p, false)
        setOpenInput(false); setPathDraft(''); setStatus('已打开'); setError(null)
      } else { setStatus('打开失败'); setError(res?.error ? String(res.error) : '打开失败') }
    }).catch((e) => { setStatus('打开失败'); setError('打开异常:' + String(e)) })
  }

  // --region Workbench drag and independent views
  /** @private @author ddj 2026年10月14号 @param group Group id. @param path Optional selection. Route global actions only to this group. */
  function selectGroup(group, path) {
    saveViewState()
    recordNav()
    const next = focusGroup(benchRef.current, group, path)
    const nextActive = next.groups.find((item) => item.id === group)?.active ?? null
    // 新焦点组文件与当前 contentPath 不同才重置：同文件聚焦无内容切换；缓存命中同步 seed（零空白），未命中清空防串组
    if (nextActive && nextActive !== activeRef.current) resetContentForSwitch(nextActive)
    setWorkbench(next)
    setPlanActive(null)
    setDiskActive(nextActive)
  }
  /** @private @author ddj 2026年10月14号 @param next Atomic layout. Accept ownership without close/save side effects. */
  function acceptLayout(next) {
    saveViewState()
    const nextActive = next.groups.find((group) => group.id === next.focused)?.active ?? null
    if (nextActive && nextActive !== activeRef.current) resetContentForSwitch(nextActive)
    setWorkbench(next)
    setPlanActive(null)
    setDiskActive(nextActive)
  }
  /** @private @author ddj 2026年10月14号 @param path File. @param edge Split direction. Move the file into a new group. */
  function splitTab(path, edge) {
    const group = ownerOf(benchRef.current, path)
    if (group) dropTab(path, { kind: 'split', group: group.id, edge })
  }
  /** @private @author ddj 2026年10月14号 @param path File. @param target Valid destination. Move only after acceptance. */
  function dropTab(path, target) {
    if (!ownerOf(benchRef.current, path)) return
    if (target.kind === 'reference') { addRefToChat(path); return }
    acceptLayout(moveTab(benchRef.current, path, target))
  }
  /** @private @author ddj 2026年10月14号 @param point Viewport pointer. @returns Current same-workbench geometry; ambiguous composers rejected. */
  function dragHit(point) {
    const root = viewRootRef.current
    const groups = [...(root?.querySelectorAll('[data-edrv-group]') ?? []), ...document.querySelectorAll('[data-edrv-float][data-edrv-owner="' + String(scope).replace(/["\\]/g, '') + '"] [data-edrv-group]')]
    const regions = groups.map((node) => ({
      group: node.getAttribute('data-edrv-group'), rect: node.getBoundingClientRect(), floating: !!node.closest('[data-edrv-float]'),
      tabRect: node.querySelector('[data-edrv-group-tabs]')?.getBoundingClientRect(),
      tabs: [...node.querySelectorAll('[data-edrv-tab-path]')].map((tab) => ({ path: tab.getAttribute('data-edrv-tab-path'), rect: tab.getBoundingClientRect() })),
    })).filter((region) => region.rect.width && region.rect.height).reverse()
    const scroll = root?.closest('[data-conversation-scroll]')
    const seats = [...(scroll ?? document).querySelectorAll('[data-composer-seat]')].filter((node) => { const rect = node.getBoundingClientRect(); return rect.width > 0 && rect.height > 0 })
    const element = document.elementFromPoint(point.x, point.y)
    const composer = seats.length === 1 && seats[0].contains(element) ? seats[0].getBoundingClientRect() : null
    const hitGroup = element?.closest('[data-edrv-group]')?.getAttribute('data-edrv-group')
    const visibleRegions = regions.filter((region) => region.group === hitGroup)
    const blank = !!element && !element.closest('button,input,textarea,a,[contenteditable],.monaco-editor,[role="dialog"]')
      && (element === document.body || element.matches('[data-conversation-scroll], [data-edrv-view], .edrv-editor-row, .edrv-workbench, .edrv-group-body'))
    return hitTarget({ point, viewport: { width: window.innerWidth, height: window.innerHeight }, regions: visibleRegions, composer, blank, allowCreate: benchRef.current.groups.length < GROUP_LIMIT })
  }
  benchOps.current = { hit: dragHit, drop: dropTab }
  React.useEffect(() => {
    const controller = createTabDrag({ hit: (point) => benchOps.current.hit(point), drop: (path, target) => benchOps.current.drop(path, target), preview: setDragPreview }, window)
    dragRef.current = controller
    return () => { controller.cancel(); if (dragRef.current === controller) dragRef.current = null }
  }, [])
  /** @private @author ddj 2026年10月14号 @param path Trusted file. @param event Tab press. */
  function dragTab(path, event) { dragRef.current?.start(path, event) }
  /** @private @author ddj 2026年10月14号 @returns Whether pointer release completed a drag. */
  function consumeDrag() { return dragRef.current?.consumeClick() ?? false }
  /** @private @author ddj 2026年10月14号 @param path File. @param event Context trigger. */
  function paneMenu(path, event) { setTabMenu({ path, x: event.clientX, y: event.clientY }) }
  const menuOwner = React.useRef({ sessionId, scope, alive: true })
  menuOwner.current.sessionId = sessionId
  menuOwner.current.scope = scope
  const menuValid = React.useRef(null)
  React.useEffect(() => {
    menuOwner.current.alive = props.visible !== false
    return () => { menuOwner.current.alive = false; if (menuValid.current) props.officialMenus?.invalidate(menuValid.current) }
  }, [sessionId, scope, props.visible, props.officialMenus])
  React.useEffect(() => {
    if (!tabMenu || !props.officialMenus || !sessionId) return
    const capturedSession = sessionId
    const capturedScope = scope
    const path = tabMenu.path
    const groupId = ownerOf(benchRef.current, path)?.id
    const valid = () => menuOwner.current.alive && menuOwner.current.sessionId === capturedSession && menuOwner.current.scope === capturedScope && ownerOf(benchRef.current, path)?.id === groupId && tabsRef.current.some((tab) => tab.path === path)
    menuValid.current = valid
    const items = tabMenuEntries().map((entry) => ({ ...entry, run: entry.onClick ?? (() => {}) }))
    if (props.officialMenus.open('tab', sessionId, path, { x: tabMenu.x, y: tabMenu.y }, items, valid)) setTabMenu(null)
  }, [tabMenu, props.officialMenus, sessionId, scope])
  /** @private @author ddj 2026年10月14号 @param group Auxiliary group. Return documents rather than closing them. */
  function returnPane(group) { acceptLayout(returnGroup(benchRef.current, group)) }
  /** @private @author ddj 2026年10月14号 @param group Float id. @param rect Viewport-safe bounds. */
  function floatBounds(group, rect) {
    setWorkbench((current) => ({ ...current, floats: current.floats.map((item) => item.group === group ? { ...rect, group } : item) }))
  }
  /** @private @author ddj 2026年10月14号 @param host Group body. Keep the full editor subtree stable while changing group/window ownership. */
  function mountFull(host) { if (host && fullHost.parentElement !== host) { host.appendChild(fullHost); editorRef.current?.layout() } }
  /** @private @author ddj 2026年10月16号 @param editor Passive editor instance. @param host Passive view container. @param path Canonical file of this group. @returns Gutter cleanup（断点装饰订阅 + 右键捕获解除）. 断点 glyph 列每分页可用：装饰/左键切换/hover 预览/右键菜单与焦点编辑器同语义。 */
  function bindBpGutter(editor, host, path) {
    const m = window.monaco
    const GUTTER = m.editor?.MouseTargetType?.GUTTER_GLYPH_MARGIN ?? 2
    const bpListOf = () => (dapStore.bpMapOf(dapScopeRef.current)[path] ?? [])

    const applyBp = () => {
      const map = dapStore.bpMapOf(dapScopeRef.current)
      const unverified = bpLinesOf(map, path).filter((line) => dapStore.ackOf(path, line)?.verified === false)
      applyBpDecorations(editor, bpLinesOf(map, path), bpDisabledLinesOf(map, path), unverified)
    }
    applyBp()
    const unsubscribeBp = dapStore.subscribe(applyBp)

    editor.onMouseDown((e) => {
      if (!e?.event?.leftButton) return
      const target = e?.target
      if (!target || target.type !== GUTTER) return
      const line = target.position?.lineNumber
      if (line) dapToggleRef.current?.(path, line)
    })
    editor.onMouseMove((e) => {
      const target = e?.target
      const line = hintLineFor(target?.type, target?.position?.lineNumber, bpListOf().map((it) => it.line))
      setHintLine(editor, line || null)
    })
    editor.onMouseLeave(() => setHintLine(editor, null))

    const glyphHit = (ev) => {
      if (!editor.getTargetAtClientPoint) return null
      const rect = editor.getDomNode?.()?.getBoundingClientRect?.()
      const layout = editor.getLayoutInfo?.()
      if (!rect || !layout) return null
      const relX = ev.clientX - rect.left
      if (relX < layout.glyphMarginLeft || relX > layout.glyphMarginLeft + layout.glyphMarginWidth) return null
      const target = editor.getTargetAtClientPoint(ev.clientX, ev.clientY)
      if (!target || target.type !== GUTTER) return null
      return target.position?.lineNumber ?? null
    }
    const onCtx = (ev) => {
      const line = glyphHit(ev)
      if (!line) return
      const entry = bpListOf().find((it) => it.line === line)
      ev.preventDefault()
      ev.stopPropagation()
      setDapBpMenu({
        x: ev.clientX, y: ev.clientY, path, line,
        hasBp: !!entry, enabled: entry ? entry.enabled !== false : true, isLogpoint: !!(entry && entry.logMessage),
      })
    }
    host.addEventListener('contextmenu', onCtx, true)
    return () => { unsubscribeBp?.(); host.removeEventListener('contextmenu', onCtx) }
  }
  /** @private @author ddj 2026年10月22号 @param args Read-only page request. @returns Current Host capability result. */
  function loadTextPage(args) { return rpc('edrv.textPage', args) }
  /** @private @author ddj 2026年10月22号 @description Never replace a dirty or saving document with partial text. */
  function openTextPages() {
    if (largeCandidate !== pageIdentity || dirtyRef.current[active] || savingRef.current.has(active)) return
    flushSave()
    if (useOffice(active)) return
    if (dirtyRef.current[active] || savingRef.current.has(active)) return
    setPageChanged(null)
    setPagedFile(pageIdentity)
  }
  /** @private @author ddj 2026年10月16号 @param host Passive body. @param path Canonical file. @param groupId Owning group id（find 快照按组隔离）. @returns View-only cleanup, models remain workbench-owned. */
  function mountPassive(host, path, groupId) {
    let disposed = false, keeper = null, subscription = null, observer = null, unbindGutter = null, pageRoot = null
    const focus = () => { const owner = ownerOf(benchRef.current, path); if (owner) selectGroup(owner.id, path) }
    host.addEventListener('pointerdown', focus)
    if (useOffice(path)) {
      host.textContent = 'Univer · 点击此编辑组继续查看与审阅'
      return () => host.removeEventListener('pointerdown', focus)
    }
    if (isExcelPath(path)) {
      host.textContent = 'Excel · 点击此编辑组继续查看和编辑（同一文件共享编辑状态）'
      return () => host.removeEventListener('pointerdown', focus)
    }
    if (isPdfPath(path) && pdfNodes.current.has(path)) {
      host.appendChild(pdfNode(path))
      return () => host.removeEventListener('pointerdown', focus)
    }
    if (isModelPath(path)) {
      host.textContent = '3D 模型 · 点击此编辑组继续查看'
      return () => host.removeEventListener('pointerdown', focus)
    }
    if (isMediaPath(path)) {
      host.textContent = '音频/视频 · 点击此编辑组继续查看'
      return () => host.removeEventListener('pointerdown', focus)
    }
    host.textContent = '加载中…'
    const binary = isImagePath(path) || isPdfPath(path)
    const cached = modelsRef.current.get(path)
    const request = binary ? readBinaryPreview(rpc, { sessionId, path }) : cached ? Promise.resolve({ ok: true, content: cached.getValue() }) : rpc('edrv.read', { sessionId, path })
    void request.then((result) => {
      if (disposed) return
      host.textContent = ''
      if (!result?.ok) {
        host.textContent = result?.error || '文件加载失败'
        if (result?.code === 'file-too-large' && !binary) {
          const button = document.createElement('button')
          button.textContent = '只读分段查看'
          /** @author ddj 2026年10月22号 @param event Pointer event. @description Do not focus and unmount the passive group before click. */
          button.onpointerdown = (event) => event.stopPropagation()
          /** @author ddj 2026年10月22号 @description Keep partial text out of passive models, autosave and editing commands. */
          button.onclick = () => {
            if (disposed || dirtyRef.current[path] || savingRef.current.has(path)) return
            flushSave()
            if (dirtyRef.current[path] || savingRef.current.has(path)) return
            host.textContent = ''
            host.removeEventListener('pointerdown', focus)
            pageRoot = createRoot(host)
            pageRoot.render(React.createElement(LargeTextView, { sessionId, path, loadPage: loadTextPage }))
          }
          host.appendChild(button)
        }
        return
      }
      if (binary) {
        const image = document.createElement(isPdfPath(path) ? 'div' : 'img')
        if (isPdfPath(path)) image.textContent = 'PDF · 点击此编辑组继续查看和编辑'
        else { image.src = dataUrlOf(result.via === 'binary' ? bytesToBase64(result.bytes) : result.content, result.mime); image.alt = path; image.style.maxWidth = '100%' }
        host.appendChild(image)
        return
      }
      if (!window.monaco) { host.textContent = '编辑器正在加载'; return }
      const model = cached || getModel(path, result.content)
      if (result.version) { revRef.current[path] = result.version; recordBaseline(scope, path, result.version) }
      const editor = window.monaco.editor.create(host, { model, automaticLayout: true, minimap: { enabled: false }, scrollBeyondLastLine: false, glyphMargin: true,
        // 与焦点编辑器（ensureEditor）同观感参数：字号/行高/顶部留白（side 形态 6，tab 形态 8）/装饰宽度，切分页行号位置不跳变（ddj 2026-10-16）
        fontFamily: 'var(--ds-font-family-code, ui-monospace, monospace)', ...editorFont(),
        lineDecorationsWidth: 16, padding: { top: layoutRef.current === 'side' || layoutRef.current === 'narrow' ? 6 : 8 } })
      const unbindGutter = bindBpGutter(editor, host, path)
      keeper = createViewKeeper(editor)
      keeper.bind(scope, path, model, groupId ? findKeyOf(scope, groupId) : undefined)
      paneEditors.current.set(path, editor)
      const store = documents()
      store.bind(path, model, revRef.current[path])
      subscription = editor.onDidChangeModelContent(() => { if (!programmaticRef.current) store.edit(path) })
      observer = new ResizeObserver(() => editor.layout())
      observer.observe(host)
    }).catch((failure) => { if (!disposed) host.textContent = '文件加载失败：' + String(failure) })
    return () => { disposed = true; pageRoot?.unmount(); host.removeEventListener('pointerdown', focus); unbindGutter?.(); observer?.disconnect(); subscription?.dispose(); keeper?.dispose(); paneEditors.current.delete(path) }
  }
  const passiveOps = React.useRef(mountPassive)
  passiveOps.current = mountPassive
  const passiveMount = React.useCallback((host, path, groupId) => passiveOps.current(host, path, groupId), [])
  /** @private @author ddj 2026年10月16号 @param scope Workspace scope. @param groupId Editor group id. @returns Ctrl+F snapshot bucket key isolating find state per group. */
  function findKeyOf(scope, groupId) { return String(scope) + '\u0000' + String(groupId) }
  /** @private @author ddj 2026年10月16号 @param active Active file path. @returns Owning group id, falling back to the focused group. */
  function focusedGroupOf(active) { return ownerOf(benchRef.current, active)?.id ?? benchRef.current.focused }
  /** @private @author ddj 2026年10月14号 @param node Split branch. @param ratio Updated branch ratio. */
  function changeRatio(node, ratio) {
    const replace = (current) => current === node ? { ...current, ratio } : 'group' in current ? current : { ...current, first: replace(current.first), second: replace(current.second) }
    setWorkbench((current) => ({ ...current, tree: replace(current.tree) }))
  }
  /** @private @author ddj 2026年10月14号 @param id Leaf id. @returns Tabs and either focused full-feature editor or independent passive view. */
  function renderGroup(id, floating) {
    const group = workbench.groups.find((item) => item.id === id)
    if (!group) return null
    const focused = id === workbench.focused
    // 同一行：计划预览页签并入该组自己的页签行（extras），与磁盘页签共用一条滚动区，
    // 页面工具列固定在行尾（滚动区之外，横滚不带走）。焦点落在浮窗时，这一行仍留在页面分组上，
    // 避免整条工具栏跟着搬进浮窗；页签缓存 ref 只认页面上的这条行。
    const chrome = !floating && id === rowOwner
    // 计划预览 / 验收单占用的正文只会在焦点组里；承载页签行的组同时收起磁盘选中态，保证整屏只有一条下划线。
    const resultOwned = typeof resultActive === 'undefined' ? null : resultActive
    const hideDiskActive = Boolean(planActive || sheetActive || resultOwned) && (chrome || focused)
    return React.createElement(EditorPane, { key: id, group, focused, dirty: dirtyMap, suppressActive: hideDiskActive, previewActive: chrome ? (planActive ?? sheetActive ?? resultOwned) : undefined, tabsRef: chrome ? tabsHostRef : undefined, extras: chrome ? tabExtras : undefined, tools: chrome ? rowTools : undefined, onSelect: selectGroup, onClose: closeTab, onMenu: paneMenu, onDrag: dragTab, consumeClick: consumeDrag },
      focused ? React.createElement('div', { className: 'edrv-full-slot', ref: mountFull }) : React.createElement(React.Fragment, null,
        React.createElement(GroupPathbar, { path: group.active, onFocus: () => selectGroup(id) }),
        React.createElement(PassiveEditor, { key: JSON.stringify([scope, sessionId, group.active]), path: group.active, groupId: id, mount: passiveMount })))
  }
  /** @private @author ddj 2026年10月14号 @param node Layout subtree. @returns Recursive resizable panes. */
  function renderTree(node) {
    if ('group' in node) return renderGroup(node.group)
    return React.createElement(EditorSplit, { axis: node.axis, ratio: node.ratio, first: renderTree(node.first), second: renderTree(node.second), onRatio: (ratio) => changeRatio(node, ratio) })
  }
  // --endregion

  // 计划预览页签不再是独立一行的工具条：它作为焦点分组页签行的尾部内容（EditorPane 的 extras）渲染，
  // 与磁盘页签同处一条滚动区，因此整块工作台只有一行页签。
  const planTabExtras = planTabs.length
    ? planTabs.map((plan) => React.createElement('div', {
      key: plan.address, className: 'edrv-tab edrv-tab-plan' + (plan.address === planActive ? ' edrv-tab-active' : ''),
      title: plan.title + '（计划预览 · 只读）', onClick: () => openPlanDoc(plan),
    }, React.createElement('span', { className: 'edrv-group-tab-name' }, plan.title),
    React.createElement('span', { className: 'edrv-tab-x', title: '关闭', onClick: (event) => closePlan(plan.address, event) }, '×')))
    : null
  const sheetTabExtras = sheetTabs.length
    ? sheetTabs.map((sheet) => React.createElement('div', {
      key: 'sheet:' + sheet.id, className: 'edrv-tab edrv-tab-plan edrv-tab-sheet' + (sheet.id === sheetActive ? ' edrv-tab-active' : ''),
      title: sheet.title + '（测试验收单 · 数据自动刷新）', onClick: () => openSheetDoc(sheet),
    }, React.createElement('span', { className: 'edrv-group-tab-name' }, sheet.title),
    React.createElement('span', { className: 'edrv-tab-x', title: '关闭', onClick: (event) => closeSheet(sheet.id, event) }, '×')))
    : null
  const resultTabExtras = resultTabs.length
    ? resultTabs.map((result) => React.createElement('div', {
      key: 'result:' + result.address, className: 'edrv-tab edrv-tab-plan edrv-tab-result' + (result.address === resultActive ? ' edrv-tab-active' : ''),
      title: result.title + '（结果页 · 只读）', onClick: () => openResultDoc(result),
    }, React.createElement('span', { className: 'edrv-group-tab-name' }, result.title),
    React.createElement('span', { className: 'edrv-tab-x', title: '关闭', onClick: (event) => closeResult(result.address, event) }, '×')))
    : null
  // 计划页签与验收单页签共用同一条滚动区（EditorPane 的 extras）：整块工作台仍然只有一行页签。
  const tabExtras = (planTabExtras || sheetTabExtras || resultTabExtras)
    ? React.createElement(React.Fragment, null, planTabExtras, sheetTabExtras, resultTabExtras)
    : null
  const openControl = openInput
    ? React.createElement('input', { className: 'edrv-path-input', autoFocus: true, placeholder: '输入工作区相对/绝对路径，回车打开', value: pathDraft, onChange: (e) => setPathDraft(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') openPath(); if (e.key === 'Escape') setOpenInput(false) } })
    : React.createElement('button', { className: 'edrv-tab-add', title: '打开文件（输入路径）', onClick: () => setOpenInput(true) }, '+')

  const activePlan = planTabs.find((plan) => plan.address === planActive)
  const activeSheet = sheetTabs.find((sheet) => sheet.id === sheetActive)
  const activeResult = resultTabs.find((result) => result.address === resultActive)
  const pathBar = activeSheet ? React.createElement('div', { className: 'edrv-pathbar', title: 'test-check://' + activeSheet.id },
    React.createElement('span', { className: 'edrv-pb-name' }, activeSheet.title),
    React.createElement('span', { className: 'edrv-pb-meta' }, '测试验收单 · 结果随 events/ 自动刷新'))
    : activePlan ? React.createElement('div', { className: 'edrv-pathbar', title: activePlan.address },
    React.createElement('span', { className: 'edrv-pb-name' }, activePlan.title),
    React.createElement('span', { className: 'edrv-pb-meta' }, '计划预览 · 只读 · 审批请使用对话中的官方控件'))
    : activeResult ? React.createElement('div', { className: 'edrv-pathbar', title: activeResult.address },
    React.createElement('span', { className: 'edrv-pb-name' }, activeResult.title),
    React.createElement('span', { className: 'edrv-pb-meta' }, '结果页 · 只读'))
    : React.createElement('div', { className: 'edrv-pathbar', title: active || '' },
    React.createElement('span', { className: 'edrv-pb-name' }, active ? String(active).split(/[\\/]/).pop() : '未打开文件'),
    React.createElement('span', { className: 'edrv-pb-full' }, active || '使用右上搜索框 (' + (chordOf('edrv.quickOpen') ?? 'Ctrl+P') + ') 打开文件'),
    (recentUpdate && !svnUpdateDialog && sameUpdateOwner(recentUpdate, sessionId, scope)
      ? React.createElement('button', {
          className: 'edrv-pb-update', type: 'button', title: '查看最近 SVN 更新结果（不重新更新）',
          onClick: () => setSvnUpdateDialog(recentUpdate),
        }, React.createElement(IconRefreshOutline16, { size: 14 }), '最近更新')
      : null),
    // Markdown 预览/源码切换（需求 4）：仅 .md 文件出现；命令栏与 Ctrl+Shift+V 为同一动作
    (isMdActive ? React.createElement('button', {
      className: 'edrv-pill edrv-pill-ghost edrv-pb-mdbtn',
      title: (mdPreviewing ? '切回源码编辑' : '预览 Markdown') + '（' + (chordOf('edrv.toggleMarkdownPreview') ?? '未绑定') + '）',
      onClick: () => toggleMdPreview(active),
    }, mdPreviewing ? '源码' : '预览') : null),
    (mdPreviewing ? React.createElement('span', { className: 'edrv-pb-meta' }, '预览') : null),
    // HTML 网页预览：交给官方 HTML 渲染器；按钮在渲染器不可用时禁用并说明原因。
    (isHtmlActive ? React.createElement('button', {
      className: 'edrv-pill edrv-pill-ghost edrv-pb-mdbtn',
      title: (hasOfficialHtmlPreview() ? '用官方渲染器预览网页' : '当前 DSH 不支持 HTML 渲染预览') + '（' + (chordOf('edrv.previewHtml') ?? '未绑定') + '）',
      disabled: !hasOfficialHtmlPreview(),
      onClick: () => previewHtmlOf(active),
    }, '预览网页') : null),    (active && !isImageActive && langOf(active) ? React.createElement('span', { className: 'edrv-pb-meta' }, langOf(active)) : null),
    (isImageActive && imgSize ? React.createElement('span', { className: 'edrv-pb-meta' }, imgSize.w + '×' + imgSize.h) : null),
    (cursor ? React.createElement('span', { className: 'edrv-pb-meta' }, cursor) : null),
    (status ? React.createElement('span', { className: 'edrv-pb-meta edrv-pb-status' }, status) : null))

  const lspLanguage = active ? langOf(active) : ''
  const lspServer = lspServers.find((item) => item.languageId === lspLanguage)
  const lspPhaseText = { idle: '未启动', starting: '启动中', ready: '已就绪', indexing: '解析中', unavailable: '不可用', stopped: '已停止' }
  const lspSourceText = { bundled: '内置', extension: '扩展', discover: '自动发现', manual: '手动配置', none: '未配置' }
  const lspLabel = lspServer
    ? 'LSP ' + lspLanguage + ' · ' + (lspPhaseText[lspServer.phase] ?? lspServer.phase) + ' · ' + (lspSourceText[lspServer.source] ?? lspServer.source)
    : 'LSP ' + lspLanguage + ' · 未启动'
  const lspProgress = typeof lspServer?.progress === 'number' ? Math.round(lspServer.progress) : null
  // 状态段行内样式：单行状态栏内的一段；LSP 段弹性占满空闲宽度，把后续段推到行尾
  const lspSegStyle = { display: 'inline-flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 auto' }
  const lspSeg = (lspLanguage === 'lua' || lspLanguage === 'csharp' || lspLanguage === 'go')
    ? React.createElement('span', { className: 'edrv-status-seg', style: lspSegStyle, title: lspServer?.progressMessage || lspLabel },
        React.createElement('span', { className: 'edrv-lsp-status-dot ' + (lspServer?.phase === 'ready' ? 'ready' : lspServer?.phase === 'indexing' || lspServer?.phase === 'starting' ? 'busy' : 'idle') }),
        React.createElement('span', { className: 'edrv-sp-lsp' }, lspLabel),
        lspServer?.progressMessage ? React.createElement('span', { className: 'edrv-sp-progress-message' }, lspServer.progressMessage) : null,
        lspProgress !== null ? React.createElement('span', { className: 'edrv-sp-progress' }, lspProgress + '%') : null)
    : null

  // AI 补全状态段（全语言可用，不随 LSP 语言过滤）：就绪/请求中/完成·耗时/失败原因
  const aiEnabled = aiStatus.enabled
  const aiState = aiStatus.state
  const aiDotCls = aiState === 'busy' ? 'busy' : aiState === 'ok' ? 'ready' : aiState === 'error' ? 'idle' : 'ready'
  const aiMsText = aiStatus.detail && aiStatus.detail.ms != null ? (aiStatus.detail.ms / 1000).toFixed(1) + 's' : ''
  const aiNote = aiStatus.detail && aiStatus.detail.note ? String(aiStatus.detail.note) : ''
  const aiLabel = !aiEnabled ? 'AI 补全 · 关'
    : aiState === 'busy' ? 'AI 补全请求中…'
    : aiState === 'ok' ? 'AI 补全完成' + (aiMsText ? ' · ' + aiMsText : '')
    : aiState === 'error' ? 'AI 补全失败 · ' + aiNote.slice(0, 48)
    : 'AI 补全就绪'
  const aiSegStyle = { display: 'inline-flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '0 0 auto' }
  const aiSeg = (active && aiEnabled !== null)
    ? React.createElement('span', { className: 'edrv-status-seg', style: aiSegStyle, title: aiState === 'error' && aiNote ? aiNote : 'AI 自动补全（设置页「AI 补全」可配置）' },
        React.createElement('span', { className: 'edrv-lsp-status-dot ' + (!aiEnabled ? 'idle' : aiDotCls) }),
        React.createElement('span', { className: 'edrv-sp-lsp' }, aiLabel))
    : null

  // 外部改动段：仅当前文件有未处理的外部变更时出现（点「重新加载」即消解）
  const diskSeg = (active && diskFlag && sameFile(diskFlag.path, active))
    ? React.createElement('span', {
        className: 'edrv-status-seg',
        style: { display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: '0 0 auto', cursor: 'pointer' },
        title: '磁盘内容已被外部修改：重新加载 = 取磁盘版本；保留本地 = 继续编辑（保存时会被版本守卫拒绝）',
        onClick: () => reloadFile(),
      }, React.createElement('span', { className: 'edrv-sp-lsp' }, diskFlag.kind === 'deleted' ? '⚠ 外部已删除' : '⚠ 外部已修改'))
    : null

  // 底部状态栏：单行多段——LSP 段居左（弹性吸收空闲宽度），外部改动段与 AI 段固定右对齐
  const statusBar = (lspSeg || aiSeg || diskSeg)
    ? React.createElement('div', { className: 'edrv-statusbar' }, lspSeg, diskSeg, aiSeg)
    : null

  // 导航历史按钮：目标条目名（tooltip 提示下一步会回到哪个文件）
  const navBackTarget = navRef.current.peekBack()
  const navForwardTarget = navRef.current.peekForward()
  const navNameOf = (entry) => (entry && entry.path ? String(entry.path).split(/[\\/]/).pop() : '')
  // 行尾固定工具列：位于焦点分组页签行的滚动区右侧，横滚页签时不跟着滚走。
  const rowTools = React.createElement('div', { className: 'edrv-tabs-tools' },
    openControl,
    (sum.totalFiles > 0
      ? React.createElement('button', { className: 'edrv-diffchip', title: '打开差异总览/归档', onClick: () => setLauncherOpen((o) => !o) }, '⚠ 差异 ' + sum.totalFiles + ' 文件')
      : null),
    React.createElement('button', {
      className: 'edrv-chip-btn',
      title: '后退（' + (chordOf('edrv.navigateBack') ?? '未绑定') + '）' + (navBackTarget ? ' · ' + navNameOf(navBackTarget) : ''),
      disabled: !navRef.current.canBack(),
      'aria-label': '后退',
      onClick: navBack,
    }, '←'),
    React.createElement('button', {
      className: 'edrv-chip-btn',
      title: '前进（' + (chordOf('edrv.navigateForward') ?? '未绑定') + '）' + (navForwardTarget ? ' · ' + navNameOf(navForwardTarget) : ''),
      disabled: !navRef.current.canForward(),
      'aria-label': '前进',
      onClick: navForward,
    }, '→'),
    React.createElement('button', { className: 'edrv-chip-btn' + (sidebarOn ? ' edrv-chip-on' : ''), title: '切换面板区 (' + (chordOf('edrv.toggleSidebar') ?? 'Ctrl+B') + ')，图标列常显', onClick: () => setSidebarOn((v) => !v) }, '☰'),
    React.createElement('button', { className: 'edrv-chip-btn', title: '刷新', onClick: reloadFile }, '⟳'),
    React.createElement(QuickOpen, { sessionId, onOpen: (p) => openFile(p, false) }))

  /**
   * 外部同步提示条（冲突 / 文件被删）：仅在提示对象就是当前活动文件时显示。
   * 不复用 error 面板：内容照常可编辑，提示条只是把「磁盘已变、怎么处理」摆在眼前。
   * @author ddj 2026年09月15号
   * @returns 提示条元素或 null
   */
  const diskBanner = () => {
    const flag: SyncFlag | null = diskFlag && sameFile(diskFlag.path, active) ? diskFlag : null
    if (!flag) return null
    const deleted = flag.kind === 'deleted'
    const text = deleted
      ? '该文件已被外部删除（缓冲内容保留，保存会失败）'
      : '磁盘内容已被外部修改（当前有未保存编辑，未覆盖）'
    return React.createElement('div', {
      className: 'edrv-diskbar',
      style: {
        display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0,
        padding: '4px 8px', fontSize: '12px',
        background: 'var(--dsw-alias-bg-layer-1, rgba(255,193,7,.12))',
        borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(255,193,7,.35))',
      },
    },
      React.createElement('span', { title: flag.path }, '⚠ ' + text),
      React.createElement('span', { style: { flex: 1 } }),
      React.createElement('button', {
        className: 'edrv-pill edrv-pill-keep', title: '放弃缓冲内容，重新加载磁盘版本',
        onClick: () => reloadFile(),
      }, '重新加载'),
      (deleted ? null : React.createElement('button', {
        className: 'edrv-pill edrv-pill-undo', title: '用编辑器内容覆盖磁盘（放弃磁盘上的外部修改）',
        onClick: overwriteDisk,
      }, '覆盖磁盘')),
      (deleted ? null : React.createElement('button', {
        className: 'edrv-pill edrv-pill-ghost', title: '保留编辑器内容，不取用磁盘版本',
        onClick: keepLocal,
      }, '保留本地')))
  }

  // G9：记录路径为绝对、active 为页签规范形态（相对），必须经 sameFile 归一比较，
  // 否则当前活动文件会被误列入「其他差异文件」。
  const otherFiles = sum.pendingFiles.filter((f) => !sameFile(f.path, active))

  /**
   * 渲染编辑器/文件加载进度面板。
   * @author ddj 2026年08月22号
   * @param message 当前加载阶段
   * @param progress 阶段进度
   * @param retry 可选重试回调
   * @returns 加载面板 React 元素
   */
  const loadingBody = (message, progress, retry) => React.createElement('div', { className: 'edrv-empty edrv-loading', 'aria-live': 'polite' },
    React.createElement('div', { className: 'edrv-loading-title' }, message),
    React.createElement('div', {
      className: 'edrv-progress',
      role: 'progressbar',
      'aria-label': '编辑器加载进度',
      'aria-valuemin': 0,
      'aria-valuemax': 100,
      'aria-valuenow': progress,
    }, React.createElement('div', { className: 'edrv-progress-value', style: { width: Math.max(0, Math.min(100, progress)) + '%' } })),
    React.createElement('div', { className: 'edrv-loading-percent' }, Math.round(progress) + '%'),
    retry ? React.createElement('button', { className: 'edrv-pill edrv-pill-ghost', onClick: retry }, '重试') : null)

  /**
   * 渲染缺失文件终态面板：说明 + 重试 + 关闭页签（不显示进度条，避免卡在 0%）。
   * @private @author ddj 2026年10月31号
   * @param gone 终态信息
   * @param retry 重新读取回调
   * @param close 关闭该标签页回调
   * @returns 终态面板 React 元素
   */
  const goneBody = (gone, retry, close) => React.createElement('div', { className: 'edrv-empty edrv-loading', 'aria-live': 'polite', role: 'status' },
    React.createElement('div', { className: 'edrv-loading-title' }, gone.title),
    React.createElement('div', { style: { fontSize: 12, maxWidth: 460, lineHeight: 1.6 } }, gone.message),
    gone.official
      ? React.createElement('div', { style: { fontSize: 12, maxWidth: 460, lineHeight: 1.6, opacity: 0.8 } },
        '待审改动在差异栏：Keep 保留删除结果并结案；Undo 需要该文件的原始内容，磁盘已删除时不可用。')
      : null,
    React.createElement('div', { style: { display: 'flex', gap: 8 } },
      React.createElement('button', { className: 'edrv-pill edrv-pill-ghost', onClick: retry }, '重试'),
      React.createElement('button', { className: 'edrv-pill edrv-pill-ghost', onClick: close }, '关闭标签页')))

  /**
   * 计划页的 Markdown 渲染（HTML 计划页缺失/未声明时的回退）。
   * @author ddj 2026年11月21号
   * @param plan 计划文档
   * @returns 只读 Markdown 元素
   */
  function planMarkdownBody(plan) {
    const text = plan.markdown
    const render = isComponentType(MarkdownText)
      ? React.createElement(MarkdownDelegateProvider, {
          openFile: (path, options) => options?.line != null ? openFileAt(path, options.line) : openFile(path, false),
        }, React.createElement(MarkdownText, { text, streaming: false, labels: PLAN_MD_LABELS, variant: 'body' }))
      : React.createElement('pre', { className: 'edrv-mdview-pre' }, text)
    return React.createElement('div', { className: 'edrv-mdview-stage' }, React.createElement('div', { className: 'edrv-mdview-doc' }, render))
  }

  /** HTML 计划模式：自动页/作者页都失败时，按计划地址回落到官方 Markdown 预览。 */
  const [planMarkdownFallback, setPlanMarkdownFallback] = React.useState('')

  let body
  if (activeSheet) {
    body = React.createElement('div', { className: 'edrv-testcheck-host', ref: sheetHostRef, 'data-sheet-id': activeSheet.id },
      React.createElement(TestCheckPanel, {
        key: activeSheet.id,
        sessionId,
        cwd,
        id: activeSheet.id,
        title: activeSheet.title,
      }))
  } else if (activePlan) {
    const planPanelAllowed = Boolean(activePlan.htmlPath || activePlan.htmlPlanMode)
    const planFallenBack = planMarkdownFallback === activePlan.address
    body = React.createElement('div', { className: 'edrv-mdview', ref: planHostRef, 'data-plan-address': activePlan.address },
      planPanelAllowed && !planFallenBack
        ? React.createElement(HtmlPlanPanel, {
            key: activePlan.address,
            sessionId,
            cwd,
            address: activePlan.address,
            title: activePlan.title,
            htmlPath: activePlan.htmlPath,
            htmlPlanMode: activePlan.htmlPlanMode,
            markdown: activePlan.markdown,
            onMarkdownFallback: () => setPlanMarkdownFallback(activePlan.address),
          })
        : planMarkdownBody(activePlan))
  } else if (activeResult) {
    body = React.createElement('div', { className: 'edrv-mdview', ref: resultHostRef, 'data-result-address': activeResult.address },
      React.createElement(HtmlResultPanel, {
        key: activeResult.address,
        sessionId,
        cwd,
        title: activeResult.title,
        htmlPath: activeResult.htmlPath,
      }))
  } else if (pageChanged === pageIdentity && largeCandidate === pageIdentity) {
    body = React.createElement('div', { className: 'edrv-empty', role: 'status' },
      React.createElement('div', null, '文件已变化，请重新读取'),
      React.createElement('button', { className: 'edrv-pill edrv-pill-ghost', onClick: openTextPages }, '重新读取首段'))
  } else if (paging) {
    body = React.createElement(LargeTextView, { key: pageIdentity, sessionId, path: active, loadPage: loadTextPage })
  } else if (!monaco && !monacoErr) {
    body = loadingBody(loadStage.message, loadStage.progress)
  } else if (monacoErr) {
    body = React.createElement('div', { className: 'edrv-empty' },
      React.createElement('div', null, 'Monaco 编辑器加载失败：' + String(monacoErr)),
      React.createElement('div', { style: { fontSize: 11 } }, monacoHint(String(monacoErr))),
      React.createElement('button', { className: 'edrv-pill edrv-pill-ghost', onClick: () => { setMonacoErr(null); setLoadStage({ progress: 0, message: '准备重试 Monaco…' }) } }, '重试'))
  } else if (!active) {
    body = React.createElement('div', { className: 'edrv-empty' },
      React.createElement('div', null, '暂无打开的文件'),
      React.createElement('div', { style: { fontSize: 12 } }, '使用右上搜索框 (' + (chordOf('edrv.quickOpen') ?? 'Ctrl+P') + ') 打开工作区文件；' + (chordOf('edrv.showCommands') ?? 'Ctrl+Shift+P') + ' 打开命令栏；agent 修改文件后顶部会出现差异角标'))
  } else if (goneNow) {
    // 终态：文件已在磁盘删除且没有可用预览。不再显示 0% 进度条，也不无限重试。
    body = goneBody(goneNow, () => {
      missingReadRef.current.delete(goneNow.path)
      loadContent(active, sessionId, true)
    }, () => { void closeTab(goneNow.path) })
  } else if (content === null && loadError && isSessionMissingError(loadError)) {
    // 跨端会话缺失：终态提示而非加载失败卡死（会话仅在一端激活，本端 RPC 均被拒）
    body = React.createElement('div', { className: 'edrv-empty edrv-loading', 'aria-live': 'polite' },
      React.createElement('div', { className: 'edrv-loading-title' }, sessionMissingTitle()),
      React.createElement('div', { style: { fontSize: 12, maxWidth: 420, lineHeight: 1.6 } }, sessionMissingDetail()),
      React.createElement('button', { className: 'edrv-pill edrv-pill-ghost', onClick: () => {
        setLoadError(null)
        setContent(null)
        setContentPath(null)
        setLoadStage({ progress: 10, message: '重新读取文件…' })
        loadContent(active, sessionId)
      } }, '重试'))
  } else if (content === null && compatNow && compatView) {
    body = React.createElement(CompatTextView, {
      key: 'compat-view-' + compatNow.path,
      sessionId,
      path: compatNow.path,
      verdict: compatNow.verdict,
      version: compatNow.version,
      canRepair: compatNow.verdict.kind === 'gb18030',
      onBack: () => setCompatView(false),
      onSaved: () => {
        setCompat(null)
        setCompatView(false)
        setStatus('已保存为 UTF-8 · 备份 ' + compatNow.path + '.utf8bak')
        loadContent(compatNow.path, sessionId, true)
      },
      onRepair: () => { setCompatView(false); applyCompatFix(compatNow) },
    })
  } else if (content === null && compatNow) {
    body = React.createElement(TextCompatPanel, {
      state: compatNow,
      onOpen: () => setCompatView(true),
      onRepair: () => applyCompatFix(compatNow),
      onUndo: () => undoCompatFix(compatNow),
      onReload: () => { setCompat(null); setCompatView(false); loadContent(active, sessionId, true) },
      onCancel: () => cancelCompat(compatNow),
    })
  } else if (content === null && loadError) {
    body = React.createElement(React.Fragment, null, loadingBody('文件加载失败：' + loadError, 0, () => {
      setLoadError(null)
      setContent(null)
      setContentPath(null)
      setLoadStage({ progress: 10, message: '重新读取文件…' })
      loadContent(active, sessionId)
    }), largeCandidate === pageIdentity && React.createElement('button', { className: 'edrv-pill edrv-pill-ghost', onClick: openTextPages }, '只读分段查看'))
  } else if (isUniverActive) {
    const cachedDocument = [...univer.documents.values()].find((document) => sameFile(document.file, active))
    body = React.createElement(UniverHost, { key: sessionId + active, path: active, sessionId,
      source: cachedDocument?.source,
      sourceChanged: cachedDocument?.sourceChanged,
      onOpen: (path) => openFile(path, false),
      onFallback: () => {
        if (isUniverPath(active)) { setStatus('Univer 容器不能作为文本打开'); return }
        flushSave()
        if (isExcelPath(active)) { setOfficeFallback((previous) => new Set([...previous, active])); return }
        if (props.fileOpeners) openWithDialog(props.fileOpeners, { sessionId, cwd: cwd ?? undefined }, active)
        else setStatus('没有可用的其他打开方式')
      } })
  } else if (isExcelActive && contentPath === active && excelState(excelScope, active).document) {
    body = React.createElement(ExcelHost, { key: excelScope + active, state: excelState(excelScope, active), path: active, cwd })
  } else if (isExcelActive) {
    body = loadingBody(loadStage.message || '读取 Excel…', loadStage.progress)
  } else if (isImageActive && imageSrc && !imgBroken) {
    body = React.createElement('div', { className: 'edrv-imgview-host', ref: imageHostRef })
  } else if (isImageActive && imgBroken) {
    body = brokenImagePanel()
  } else if (isImageActive) {
    body = loadingBody(loadStage.message || '读取图片…', loadStage.progress)
  } else if (isPdfActive && pdfBytes) {
    body = React.createElement('div', { className: 'edrv-pdf-host', ref: ensurePdfHost, key: active + ':' + (receiptLoad?.sequence ?? 0) })
  } else if (isPdfActive) {
    body = loadingBody(loadStage.message || '读取 PDF…', loadStage.progress)
  } else if (isModelActive && modelLoad && modelLoad.path === active && modelLoad.sessionId === sessionId) {
    body = React.createElement('div', {
      className: 'edrv-model-host',
      ref: modelHostRef,
      key: active + ':' + modelLoad.sequence,
    })
  } else if (isModelActive) {
    body = loadingBody(loadStage.message || '读取 3D 模型…', loadStage.progress)
  } else if (isMediaActive && mediaLoad && mediaLoad.path === active && mediaLoad.sessionId === sessionId) {
    body = React.createElement('div', {
      className: 'edrv-media-host',
      ref: mediaHostRef,
      key: active + ':' + mediaLoad.sequence,
    })
  } else if (isMediaActive) {
    body = loadingBody(loadStage.message || '加载媒体…', loadStage.progress)
  } else if (mdPreviewing && contentReady) {
    // Markdown 预览（需求 4）：复用已加载的文本内容渲染，不额外请求；编辑仍在源码态完成
    body = React.createElement(MarkdownPanel, {
      key: 'edrv-md-' + active,
      text: content,
      docPath: absoluteOf(active, cwd),
      onToggleSource: () => toggleMdPreview(active),
      onReload: () => reloadFile(),
      onOpenFile: (path, options) => openFileAt(path, options?.line ?? 1),
    })
  } else if (mdPreviewing) {
    body = loadingBody(loadStage.message || '读取 Markdown…', loadStage.progress)
  } else if (content === null) {
    body = loadingBody(loadStage.message || '读取文件内容…', loadStage.progress)
  } else {
    body = React.createElement('div', { className: 'edrv-monaco-host' },
      React.createElement('div', { ref: ensureEditor }))
  }

  const hoverEl = (hoverAct && !launcherOpen)
    ? React.createElement('div', {
        className: 'edrv-hoveract',
        style: { top: hoverAct.top, right: hoverAct.right ?? 12 },
        onMouseEnter: () => { hoverPanelRef.current = true; if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null } },
        onMouseMove: () => { hoverPanelRef.current = true; if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null } },
        onMouseLeave: () => {
          hoverPanelRef.current = false
          if (hoverEditorRef.current || hideTimerRef.current) return
          hideTimerRef.current = setTimeout(() => {
            hideTimerRef.current = null
            if (hoverEditorRef.current || hoverPanelRef.current) return
            hoverKeyRef.current = null
            hoverTopRef.current = null
            setHoverAct(null)
          }, 420)
        },
      },
        React.createElement('button', { className: 'edrv-pill edrv-pill-keep', onClick: () => { dismissHover(); actHunk(hoverAct.region, false) } }, '✓ Keep'),
        React.createElement('button', { className: 'edrv-pill edrv-pill-undo',
          disabled: hoverAct.region.sourceKind === 'official' && !officialDetail?.capability.undo,
          title: hoverAct.region.sourceKind === 'official' ? officialDetail?.capability.reason : undefined,
          onClick: () => { dismissHover(); actHunk(hoverAct.region, true) } }, '↩ Undo'))
    : null

  /**
   * 组装当前编辑器的差异上下文，供侧栏本地与会话 dock 共用。
   * @author ddj 2026年09月29号
   * @returns 含布局及操作回调的差异快照
   */
  const officialFile = reviewPathOf(active, review.page, sameFile)
  // 官方通道自身的失败（list 失败 / 缺 overview）只影响官方栏，不能混进保存类错误。
  const officialDown = officialFile ? null : officialDownView(review.error)
  const rawReviewError = review.error || error
  // 会话未在当前端激活属于环境提示，不是需要用户处置的错误：降级为中性说明，避免整栏红字。
  const sessionDown = isSessionMissingError(rawReviewError)
  const reviewErrorTone = sessionDown ? 'info' : 'error'
  const reviewErrorText = !rawReviewError ? undefined : sessionDown ? SESSION_DOWN_NOTICE : sessionErrorText(rawReviewError)
  // 官方元数据未到位且没有报错 = 首次载入中：此时还不知道哪些历史记录会被官方通道接管，
  // 直接按历史记录报数会在每次重启时闪出几十个「待处理文件」，故先显示占位、批量也先不放开。
  const reviewLoading = review.page === null && !review.error
  const aiLocating = aiLocatingKey !== '' && aiLocatingKey === locateKey
  let aiNotice = ''
  if (aiLocating) aiNotice = 'AI 正在确认无法定位的差异块…'
  else if (aiActive) {
    if (aiActive.error) aiNotice = 'AI 定位失败：' + aiActive.error + '（记录已保留，未自动结案）'
    else if (aiActive.placements.length > 0) aiNotice = `AI 已重新定位 ${aiActive.placements.length} 处差异（仅供参考，请核对后处理）`
    else if (aiActive.unresolved.length > 0) aiNotice = `AI 无法确认 ${aiActive.unresolved.length} 处差异的位置，记录保持待审，请手动处理`
  }
  const buildDockSnapshot = () => ({
    mode: editorDockMode(active),
    missingDeletion: !!missingNow,
    official: officialFile ? { sessionId, page: review.page, path: officialFile,
      pending: sum.files.find((file) => sameFile(file.path, active))?.pending ?? 0,
      detail: officialDetail, records: officialRecords, onSelect: setSelectedReview } : null,
    officialDown: officialDown ?? undefined,
    onRetryOfficial: () => refreshReview(sessionId),
    reviewError: reviewErrorText,
    reviewErrorTone,
    layout,
    pendingRegions,
    staleRegions,
    staleMissing,
    staleAmbiguous,
    noBlocks,
    aiNotice: aiNotice || undefined,
    onAct: actHunk,
    onAcceptFile: acceptFile,
    onUndoFile: undoFile,
    onAcceptAllFiles: acceptAllFiles,
    onUndoAllFiles: undoAllFiles,
    allPendingCount: reviewLoading ? 0 : allPending.length + (review.page?.pending ?? 0),
    reviewBatchBusy,
    batchUnavailable: !review.page?.overview ? '官方待审列表尚未就绪' : undefined,
    onRollback: rollbackFile,
    onJump: jumpTo,
    otherFiles,
    onOpenOther: (path) => openFile(path, true),
    onOpenLauncher: (tab) => { setLauncherTab(tab || 'pending'); setLauncherOpen(true) },
    onRefresh: reloadFile,
    activePath: active,
    diffIdx: contentReady ? diffIdx : 0,
    contentReady,
    diffTotal: displayDiffTotal(contentReady, pendingRegions.length, sum.files.find((file) => sameFile(file.path, active))?.pending ?? 0),
    fileIdx,
    fileTotal: reviewLoading ? null : sum.pendingFiles.length,
    onPrevDiff: () => gotoDiff(-1),
    onNextDiff: () => gotoDiff(1),
    onPrevFile: () => gotoFile(-1),
    onNextFile: () => gotoFile(1),
    onOpenNextFile: openNextFile,
  })

  const dockSnapshot = buildDockSnapshot()
  React.useEffect(() => {
    if (!sessionId) return
    publishDiffDock(sessionId, dockSnapshot, dockSourceRef.current)
    // 侧栏形态同步 Tab 角标计数（仅本形态写入；页签形态清零避免残留）
    if (layout === 'side') setSidePending(sessionId, sum.totalFiles)
    else setSidePending(sessionId, 0)
  })

  const overlay = launcherOpen
    ? React.createElement(React.Fragment, null,
        React.createElement('div', { style: { position: 'fixed', inset: 0, zIndex: 30 }, onClick: () => setLauncherOpen(false) }),
        React.createElement(DiffLauncher, { sessionId, sum, tab: launcherTab, onClose: () => setLauncherOpen(false), onOpenFile: (p) => { openFile(p, true); setLauncherOpen(false) } }))
    : null

  // 页签右键菜单：改用通用 ContextMenu 浮层（portal + data-edrv-view + 实测尺寸 clamp +
  // Esc/外部点击关闭），与侧栏文件树同一套原语。编辑区右键仍走 Monaco 原生菜单。
  // @author ddj 2026年09月11号
  const tabMenuEl = tabMenu
    ? React.createElement(ContextMenu, {
        key: 'edrv-tab-menu',
        x: tabMenu.x,
        y: tabMenu.y,
        entries: tabMenuEntries(),
        onClose: dismissMenus,
      })
    : null

  // 代码片段浮层（命令栏「代码片段：配置代码片段」/「插入代码片段」）：portal 到 body，随会话注入 cwd/语言
  const snippetPickerEl = snippetPicker
    ? React.createElement(SnippetsPicker, {
        mode: snippetPicker,
        sessionId,
        cwd: cwd ?? null,
        // 片段文件本身的语言要按 `<语言>.code-snippets` 命名约定推导（不能用 langOf：
        // 那会把 .code-snippets 当成 json 源文件，默认名会错成 json.code-snippets）
        language: active ? snippetLanguageOf(active) : '',
        languages: snippetLanguageIds(monacoRef.current),
        // 显式给 line=1：走 openFileAt 的直接定位分支（并清掉 pendingFocus，不残留跳转意图）
        onOpenFile: (absPath) => { openFileAt(absPath, 1); setStatus('已打开代码片段文件') },
        onInsert: insertSnippetAtCursor,
        onClose: () => setSnippetPicker(null),
      })
    : null

  const sidebarPanels = props.sidebarPanels
  // SVN 变更查表（文件树徽标 O(1) 查表用）：O(n) 建表只随数据/作用域变化重算，
  // 不再随编辑区每轮渲染重建（条目多时每帧新建几千键的 Record 徒增 GC 压力）。
  // @author ddj 2026年09月23号
  const svnChangeMapMemo = React.useMemo(() => svnChangeMapOf(scope), [scope, svnChanges])
  const sidebarCtx = {
    sessionId,
    // 当前会话工作区（反应式 cwd；规则面板项目 Tab 自动匹配）
    cwd: cwd ?? null,
    // 编辑器里正开着的验收单：测试验收面板据此认定「当前验收项」
    testCheckId: activeSheet?.id,
    // 状态作用域键（工作区优先，无 cwd 回退会话；面板持久化统一走它）
    scope,
    openFile: (p) => openFile(p, false),
    openFileAt,
    activePath: active,
    pendingByPath,
    sum: { totalFiles: sum.totalFiles, files: sum.files },
    refreshRecords: () => refreshRecords(),
    editor: () => editorRef.current,
    outlineSources: props.outlineSources,
    fileMenuItems: props.fileMenuItems,
    officialMenus: props.officialMenus,
    visible: props.visible,
    forge: props.forge,
    addToConversation,
    svn: svnStatus,
    // SVN 变更：面板列表 + 文件树徽标查表（客户端合成，不改 listDir 契约）
    svnChanges,
    svnChangeMap: svnChangeMapMemo,
    openSvnDiff: (p) => runSvnDiffBase(p),
    openSvnUpdate: (p) => runSvnUpdate(p),
    openSvnLocalPair: runSvnDiffLocalPair,
    refreshSvnChanges: () => refreshSvnChanges(sessionId, scope),
    openSvnLog: (p) => openSvnLog(p),
    openSvnCommit: (seed) => openSvnCommit(seed),
    confirm: (message) => (typeof window === 'undefined' ? false : window.confirm(message)),
    notify: (message) => setStatus(message),
    // 名称输入弹窗（资源管理器右键的新建文件/新建文件夹/重命名）
    prompt: promptName,
    // 「打开方式…」（资源管理器右键、文件目标）：打开器选择弹窗（注册表由 index 装配传入）
    openWith: (p) => {
      const openers = props.fileOpeners
      if (!openers) return
      openWithDialog(openers, { sessionId, cwd: cwd ?? undefined }, p, (opener) => {
        if (opener) setStatus('已用「' + opener.label + '」打开：' + baseNameOf(p))
      })
    },
    // 「在文件夹中查找…」（资源管理器右键、目录目标）：目录过滤种子 + 跳搜索面板
    searchInFolder: (dir) => {
      setSearchScope(dir)
      openSearchPanel()
    },
  }

  // 调试工具条（VS Code 浮动条紧凑版，图2 形态）：配置下拉 + 启动/继续 + 单步组 + 停止 + 相位。
  // 配置来自工作区 .dsh/launch.json（插件专属，与 VS Code 互不干扰）；无配置时下拉提示且按钮禁用。
  const dapPhaseTextOf = () => ({
    idle: '', starting: '启动中…', waiting: '等待目标…', running: '运行中', paused: '已暂停', terminated: '已结束',
  }[dapSnap.phase] || '')
  const dapActive = dapSnap.phase !== 'idle' && dapSnap.phase !== 'terminated'
  const dapPaused = dapSnap.phase === 'paused'
  const dapBtn = (label, title, disabled, onClick) => React.createElement('button', {
    key: title, className: 'edrv-dapbar-btn', title, disabled: disabled === true, onClick,
  }, label)
  const dapBarVisible = dapActive || Boolean(dapSnap.candidates)
  const dapBarStyle = dapBarPos
    ? { left: dapBarPos.left, top: dapBarPos.top, right: 'auto' }
    : undefined
  const dapBar = dapBarVisible ? React.createElement('div', {
    ref: dapBarRef,
    className: 'edrv-dapbar' + (dapBarVisible ? ' on' : '') + (dapBarDragging ? ' dragging' : ''),
    style: dapBarStyle,
  },
    React.createElement('span', {
      className: 'edrv-dapbar-grip',
      role: 'button',
      tabIndex: 0,
      title: '拖动调试工具条',
      'aria-label': '拖动调试工具条',
      onPointerDown: startDapBarDrag,
    }, '⠿'),
    (dapSnap.candidates
      ? [
          React.createElement('select', {
            key: 'pick', className: 'edrv-dapbar-cfg', title: '选择附加目标进程（processName 命中多个候选）',
            value: String(dapPickPid || dapSnap.candidates[0]?.pid || ''),
            onChange: (e) => setDapPickPid(Number(e.target.value)),
          },
            dapSnap.candidates.map((it) => React.createElement('option', { key: it.pid, value: String(it.pid) },
              it.pid + ' : ' + it.name + (it.title ? ' — ' + it.title.slice(0, 44) : '')))),
          dapBtn('✓', '附加到选中进程', false, () => dapStore.confirmPick(dapPickPid || dapSnap.candidates![0]?.pid || 0)),
          dapBtn('✕', '取消', false, () => dapStore.cancelPick()),
        ]
      : React.createElement('select', {
          className: 'edrv-dapbar-cfg',
          title: '调试配置（读取工作区 .dsh/launch.json；适配器由扩展清单 contributes.debuggers 提供）',
          value: dapSnap.selectedConfig ?? '',
          onChange: (e) => dapStore.selectConfig(e.target.value),
        },
          dapSnap.configs.length
            ? dapSnap.configs.map((c) => {
                // 旧 host 无 adapters 数据时视为全部可用（保持兼容）；有数据则按可用性置灰并给原因
                const adapter = dapSnap.adapters.find((a) => a.type === c.type)
                const ready = dapSnap.adapters.length === 0 || adapter?.available === true
                const suffix = ready ? '' : '（' + (adapter?.reason || '未发现该类型适配器') + '）'
                return React.createElement('option', { key: c.name, value: c.name, disabled: !ready }, c.name + suffix)
              })
            : React.createElement('option', { value: '' }, '无可用调试配置'))),
    dapBtn(dapPaused ? '▶' : '▶', '启动 / 继续（F5）', !dapPaused && (!dapSnap.configs.some((c) => dapSnap.adapters.length === 0 || dapSnap.adapters.find((a) => a.type === c.type)?.available === true) || dapActive), () => dapStore.startOrContinue()),
    dapBtn('⏸', '暂停', !dapActive, () => { void dapStore.action('pause') }),
    dapBtn('⤵', '单步跳过（F10）', !dapPaused, () => { void dapStore.action('next') }),
    dapBtn('↓', '单步步入（F11）', !dapPaused, () => { void dapStore.action('stepIn') }),
    dapBtn('↑', '单步步出（Shift+F11）', !dapPaused, () => { void dapStore.action('stepOut') }),
    dapBtn('⏹', '停止（Shift+F5）', !dapActive, () => { void dapStore.stop() }),
    (dapPhaseTextOf()
      ? React.createElement('span', { className: 'edrv-dapbar-phase' + (dapPaused ? ' paused' : '') },
          dapPhaseTextOf() + (dapSnap.pid ? ' · pid ' + dapSnap.pid : ''))
      : null),
    (dapSnap.error
      ? React.createElement('span', { className: 'edrv-dapbar-err', title: dapSnap.error }, '⚠ ' + dapSnap.error.slice(0, 40))
      : null)) : null

  /**
   * 「添加配置」按钮点击：定位 configurations 数组插入点（数组开头行首），
   * 显式拉起 Monaco 补全下拉选择调试配置片段插入。
   * @author ddj 2026年09月22号
   */
  const addLaunchConfig = async () => {
    const ed = editorRef.current
    if (!ed) { setStatus('无活动编辑器'); return }
    const path = modelPathOf(ed)
    if (!path || !LAUNCH_JSON_RE.test(String(path).replace(/\\/g, '/'))) {
      setStatus('请先打开 .dsh/launch.json')
      return
    }
    const model = ed.getModel && ed.getModel()
    const pos = model ? findArrayPos(model.getValue()) : null
    if (!pos) { setStatus('未找到 configurations 数组'); return }
    // 预拉片段并预检可用条数：全不可用时不弹空 suggest（否则按钮点了无反馈）
    const snippets = await prefetchSnippets().catch(() => [])
    if (!snippets.some((snip) => snip.available !== false)) {
      setStatus('无可用适配器的配置模板（适配器入口缺失或未发现该类型适配器）')
      return
    }
    ed.focus()
    ed.setPosition({ lineNumber: pos.line, column: pos.column })
    if (typeof ed.revealPositionInCenterIfOutsideViewport === 'function') {
      ed.revealPositionInCenterIfOutsideViewport({ lineNumber: pos.line, column: pos.column })
    }
    ed.trigger('edrv-addcfg', 'editor.action.triggerSuggest', null)
    setStatus('选择要插入的调试配置')
  }

  // 「添加配置」按钮（VSCode 同款形态，编辑区右下角）：仅插件专属 launch.json 打开且非差异审阅态显示
  const addCfgBtn = (active && LAUNCH_JSON_RE.test(String(active).replace(/\\/g, '/')))
    ? React.createElement('button', {
        className: 'edrv-addcfg',
        title: '添加调试配置（插入到 configurations 数组开头）',
        onClick: addLaunchConfig,
      }, '添加配置…')
    : null

  // 侧栏/窄屏差异栏悬浮在编辑区底部；中央页签仍使用对话 dock。
  const sideDock = !isUniverActive && (layout === 'narrow'
    ? dockInLayout(dockSnapshot, 'narrow')
    : dockInLayout(dockSnapshot, 'side'))
    ? React.createElement('div', {
        className: 'edrv-side-diff-dock edrv-diff-dock-shell',
        'data-edrv-diff-dock-shell': '1',
      }, React.createElement(DiffBox, { ...dockSnapshot, dock: true }))
    : null
  // 编辑区容器：pathBar 和页签行现在都由焦点分组自己渲染，这里只放编辑正文与各种浮层。

  const editorArea = React.createElement('div', { className: 'edrv-editor-area' },
    dapBar,
    addCfgBtn,
    body,
    hoverEl,
    sideDock,
    overlay)
  // 侧边栏引导条（仅旧页签形态且未装 betterSidebar 时显示；可复制安装命令、可关闭）
  const dismissHint = () => {
    setHintDismissed(true)
    try { localStorage.setItem(CACHE_KEY.sideHint, '1') } catch (e) { /* 忽略 */ }
  }
  const copyInstallCmd = () => {
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(SIDEBAR_INSTALL_CMD).catch(() => {})
  }
  const sideHintEl = (layout === 'tab' && sideHint && !hintDismissed)
    ? React.createElement('div', { className: 'edrv-side-hint' },
        React.createElement('span', { className: 'edrv-side-hint-text' }, 'DSH 0.1.5+ 自带官方右侧侧边栏（升级即用）；旧版可安装 dsh-better-sidebar 启用侧边栏编辑（对话+编辑同屏）：'),
        React.createElement('code', { className: 'edrv-side-hint-cmd' }, SIDEBAR_INSTALL_CMD),
        React.createElement('button', { className: 'edrv-pill edrv-pill-ghost', title: '复制安装命令', onClick: copyInstallCmd }, '复制命令'),
        React.createElement('button', { className: 'edrv-side-hint-close', title: '关闭提示', 'aria-label': '关闭提示', onClick: dismissHint }, '×'))
    : null
  // 底部状态栏共用一整条：挂在 mainCol 层级（所有分组之下），不随焦点分组搬家（ddj 2026-10-16）
  const fullView = createPortal(React.createElement(React.Fragment, null, pathBar, sideHintEl, diskBanner(), editorArea), fullHost, 'edrv-full-editor')
  // 页签行已并入焦点分组自身（EditorPane 内一行），不再有独立的顶部工具条。
  const mainCol = React.createElement('div', { className: 'edrv-main-col edrv-workbench', style: { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' } },
    renderTree(workbench.tree), fullView,
    statusBar,
    workbench.floats.map((item, layer) => React.createElement(FloatingEditor, { key: item.group, owner: String(scope), group: item.group, rect: item, layer, focused: item.group === workbench.focused, onBounds: floatBounds, onFocus: selectGroup, onReturn: returnPane }, renderGroup(item.group, true))),
    dragPreview ? createPortal(React.createElement(React.Fragment, null,
      dragPreview.rect ? React.createElement('div', { className: 'edrv-drag-overlay', style: dragPreview.rect }, React.createElement('span', { className: 'edrv-drop-label' }, dragPreview.label)) : null,
      React.createElement('div', { className: 'edrv-drag-ghost', style: { left: dragPreview.point.x + 12, top: dragPreview.point.y + 12 } }, baseNameOf(dragPreview.path) + ' · ' + dragPreview.label)), document.body) : null)
  // 编辑器根节点按 composer 顶部边界动态限高，底部对话区域继续由 DSH 原生渲染。
  // 侧栏与窄屏形态由父容器给高（100%），不做 composer 几何同步。
  const editorRow = React.createElement('div', { className: 'edrv-editor-row' },
    (sidebarPanels
      ? React.createElement(SidebarView, {
          registry: sidebarPanels,
          ctx: sidebarCtx,
          activePanel,
          onActive: setActivePanel,
          visible: sidebarOn,
          onShow: () => setSidebarOn(true),
          width: sidebarW,
          onWidth: setSidebarW,
          onHide: () => setSidebarOn(false),
          minWidth: sidebarMinW,
          narrow: layout === 'narrow',
        })
      : null),
    mainCol)

  const baseStyle = { minHeight: 0, display: 'flex', flexDirection: 'column', background: 'var(--dsw-alias-bg-base,transparent)', overflow: 'hidden' }
  // 命令栏浮层（Ctrl+Shift+P / F1）：portal 到 body，但需挂在插件自己的 React 树里；
  // 三种布局形态都渲染 EditorView，故这里挂载即可，多宿主由 store 单实例认领兜底。
  const paletteEl = React.createElement(CommandPalette, { key: 'edrv-palette', sessionId })
  // SVN 日志弹窗（P3）：portal 到 body，与命令栏/片段选择器同一挂载方式
  const svnLogEl = svnLog
    ? React.createElement(SvnLogDialog, {
        key: 'edrv-svnlog',
        target: svnLog.target,
        entries: svnLogData,
        wcRev: svnLogWcRev,
        truncated: svnLogTruncated(scope, svnLog.target || '', svnLog.limit || SVN_LOG_PAGE, svnLogOptsOf(svnLog)),
        error: svnLogError,
        busy: svnLogBusy,
        stopOnCopy: svnLog.soc === true,
        includeMerged: svnLog.merged === true,
        rangeActive: Array.isArray(svnLog.range),
        onShowRange: (start, end) => {
          const next = { ...svnLog, range: [start, end], limit: SVN_LOG_PAGE }
          setSvnLog(next)
          setSvnLogBusy(true)
          // 换键取数（range 维度隔离缓存）
          ensureSvnLog(sessionId, scope, next.target || '', SVN_LOG_PAGE, false, svnLogOptsOf(next))
        },
        onRangeReset: () => {
          const next = { ...svnLog, range: null, limit: SVN_LOG_PAGE }
          setSvnLog(next)
          setSvnLogBusy(true)
          ensureSvnLog(sessionId, scope, next.target || '', SVN_LOG_PAGE, false, svnLogOptsOf(next))
        },
        onStopCopy: (on) => {
          const next = { ...svnLog, soc: on }
          setSvnLog(next)
          setSvnLogBusy(true)
          // 换键取数（soc 维度隔离缓存）；已加载过默认窗口时无需 force
          ensureSvnLog(sessionId, scope, next.target || '', next.limit || SVN_LOG_PAGE, false, svnLogOptsOf(next))
        },
        onShowMerged: (on) => {
          const next = { ...svnLog, merged: on }
          setSvnLog(next)
          setSvnLogBusy(true)
          // 换键取数（mrg 维度隔离缓存，P1-5）；与 soc 同口径
          ensureSvnLog(sessionId, scope, next.target || '', next.limit || SVN_LOG_PAGE, false, svnLogOptsOf(next))
        },
        onRefresh: () => {
          setSvnLogError('')
          setSvnLogBusy(true)
          refreshSvnLog(sessionId, scope, svnLog.target || '', svnLog.limit || SVN_LOG_PAGE, svnLogOptsOf(svnLog))
        },
        onLoadMore: () => {
          // P1-8：按已加载上限递增（防旧 limit 倒退），force 绕过缓存命中后原地替换同键数据
          const opts = svnLogOptsOf(svnLog)
          const loaded = svnLogLoadedLimit(scope, svnLog.target || '', opts) || SVN_LOG_PAGE
          setSvnLogBusy(true)
          setSvnLog({ ...svnLog, limit: loaded + SVN_LOG_PAGE })
          ensureSvnLog(sessionId, scope, svnLog.target || '', loaded + SVN_LOG_PAGE, true, opts)
        },
        onShowAll: () => {
          setSvnLogBusy(true)
          setSvnLog({ ...svnLog, limit: SVN_LOG_SHOW_ALL_LIMIT })
          ensureSvnLog(sessionId, scope, svnLog.target || '', SVN_LOG_SHOW_ALL_LIMIT, true, svnLogOptsOf(svnLog))
        },
        onOpenDiff: (relPath, revision) => { setSvnLog(null); runSvnDiffRev(relPath, revision, svnLog.target || '') },
        onComparePair: (revA, revB) => { setSvnLog(null); runSvnDiffPair(svnLog.target || '', revA, revB, svnLog.target || '') },
        onCompareWorking: (revision) => { setSvnLog(null); runSvnDiffWorking(svnLog.target || '', revision, svnLog.target || '') },
        onOpenFile: (relPath) => { setSvnLog(null); openFile(relPath, false) },
        onClose: () => {
          setSvnLog(null)
          setSvnLogError('')
          if (svnUpdateReturn?.from === 'log') {
            setSvnUpdateDialog(svnUpdateReturn.dialog)
            setSvnUpdateReturn(null)
          }
        },
      })
    : null
  // 原生提交对话框（22-agent-tools-and-commit）：portal 到 body，与日志/更新弹窗同一挂载方式
  const svnCommitEl = commitSeed
    ? React.createElement(SvnCommitDialog, {
        key: 'edrv-svn-commit',
        sessionId,
        seed: commitSeed,
        notify: (message) => setStatus(message),
        onClose: () => setCommitSeed(null),
        onCommitted: (result) => {
          refreshSvnChanges(sessionId, scope)
          setStatus(result?.revision !== undefined ? '提交成功：r' + result.revision : '提交完成')
        },
        // 行右键：比较/日志/打开在提交窗口之上打开，不关窗（关窗会丢勾选与信息草稿）
        onChanged: () => refreshSvnChanges(sessionId, scope),
        onCompare: (path) => runSvnDiffBase(path),
        onShowLog: (path) => openSvnLog(path),
        onOpenFile: (path) => openFile(path, false),
        onOpenParent: (path) => {
          void revealPathInExplorer(sessionId, path).then((outcome) => {
            setStatus(outcome.ok ? '已打开父目录' : '打开父目录失败：' + (outcome.error ?? '未知错误'))
          })
        },
      })
    : null
  /**
   * 更新终态只刷新一次目录树与变更缓存，切到日志再返回不重复执行。
   * @author ddj 2026年09月24号
   * @param result 已结束的更新任务
   */
  const onSvnUpdateDone = (result) => {
    if (svnUpdateDoneRef.current.has(result.jobId)) return
    svnUpdateDoneRef.current.add(result.jobId)
    const message = result.phase === 'completed' ? 'SVN 更新完成'
      : result.phase === 'cancelled' ? 'SVN 更新已取消（可能部分完成）' : 'SVN 更新失败：' + result.error
    setStatus(message)
    setRecentUpdate({ path: result.target, sessionId, scope, resumeJobId: result.jobId })
    refreshSvnChanges(sessionId, scope)
    emitRefresh({ scope, kind: 'svn', eventId: 'svn-update-' + result.jobId })
  }
  const svnUpdateEl = sameUpdateOwner(svnUpdateDialog, sessionId, scope)
    ? React.createElement(SvnUpdateDialog, {
        key: 'edrv-svn-update:' + svnUpdateDialog.path + ':' + (svnUpdateDialog.resumeJobId || ''),
        sessionId, cwd, path: svnUpdateDialog.path, resumeJobId: svnUpdateDialog.resumeJobId,
        childOverlay: updateOpenWith,
        onDone: onSvnUpdateDone, onNote: (message) => setStatus(message),
        onClose: () => setSvnUpdateDialog(null),
        onShowLog: (target, jobId) => {
          setSvnUpdateReturn({ from: 'log', dialog: { ...svnUpdateDialog, resumeJobId: jobId } })
          setSvnUpdateDialog(null)
          openSvnLog(target)
        },
        onCompare: (path, revision, jobId) => runSvnDiffWorking(path, revision, undefined, () => {
          setSvnUpdateReturn({ from: 'diff', dialog: { ...svnUpdateDialog, resumeJobId: jobId } })
          setSvnUpdateDialog(null)
        }),
        onOpenFile: (path) => openFile(path, false),
        onOpenWith: (path) => {
          if (!props.fileOpeners) { setStatus('打开方式不可用'); return }
          setUpdateOpenWith(true)
          openWithDialog(props.fileOpeners, { sessionId, cwd: cwd ?? undefined }, path, (opener) => {
            setUpdateOpenWith(false)
            if (opener) setStatus('已用「' + opener.label + '」打开：' + baseNameOf(path))
          })
        },
        onOpenParent: (path) => {
          void revealPathInExplorer(sessionId, path).then((outcome) => {
            setStatus(outcome.ok ? '已打开父目录' : '打开父目录失败：' + (outcome.error ?? '未知错误'))
          })
        },
      })
    : null
  /** @private @author ddj 2026年10月14号 关闭对比浮窗，按原 job 恢复来源更新窗口。 */
  function closeSvnDiff() {
    setSvnDiff(null)
    if (svnUpdateReturn?.from === 'diff') {
      setSvnUpdateDialog(svnUpdateReturn.dialog)
      setSvnUpdateReturn(null)
    }
  }
  const svnDiffEl = svnDiff ? React.createElement(FloatingWindow, {
    key: 'edrv-svndiff-window:' + scope,
    title: '文件对比 · ' + baseNameOf(svnDiff.path), width: 1100, height: 680,
    owner: String(scope), onClose: closeSvnDiff,
  }, React.createElement(SvnDiffPanel, {
    ...svnDiff, key: 'edrv-svndiff:' + svnDiff.scheme + ':' + svnDiff.path, monaco,
    onBack: svnDiff.logTarget !== undefined ? backToSvnLog : undefined,
    onClose: closeSvnDiff,
  })) : null
  // W2-1 补丁对话框 / W2-2 目录对比对话框：portal 到 body，与日志弹窗同一挂载方式
  const patchDialogEl = patchDialog
    ? React.createElement(SvnPatchDialog, {
        key: 'edrv-svn-patch',
        path: patchDialog.path,
        text: patchDialog.text,
        truncated: patchDialog.truncated === true,
        binary: patchDialog.binary === true,
        onNote: (message) => setStatus(message),
        onClose: () => setPatchDialog(null),
      })
    : null
  const sumDialogEl = sumDialog
    ? React.createElement(SvnSumDialog, {
        key: 'edrv-svn-sum',
        sessionId,
        path: sumDialog.path,
        onNote: (message) => setStatus(message),
        onClose: () => setSumDialog(null),
      })
    : null
  // 诊断日志弹窗：portal 到 body，与命令栏/SVN 日志弹窗同一挂载方式
  const dlogEl = dlogOpen
    ? React.createElement(LogDialog, { key: 'edrv-dlog', sessionId, onClose: () => setDlogOpen(false) })
    : null
  // 断点右键菜单（逐条对齐 CodeBuddy：4 项添加类 / 删除·编辑·启停 / 记录点名词 / 暂停追加运行到行）
  const runBpMenuAction = (action) => {
    const scope = dapScopeRef.current
    const cwd = dapCwdRef.current
    const menu = dapBpMenu
    if (!menu) return
    const { path, line } = menu
    if (action === 'add') { dapStore.toggleAt(scope, cwd, path, line); return }
    if (action === 'delete') { if (menu.hasBp) dapStore.toggleAt(scope, cwd, path, line); return }
    if (action === 'disable' || action === 'enable') { dapStore.setBpEnabled(scope, cwd, path, line, action === 'enable'); return }
    if (action === 'edit') { openBpEditor(path, line); return }
    if (action === 'run-to-line') { dapStore.runTo(cwd, path, line); return }
    if (action === 'add-triggered') { setStatus('当前 Lua 调试器不支持触发的断点'); return }
    // 添加条件断点 / 添加记录点：先建点，再开浮层并选中对应模式（0 表达式 / 2 日志消息）
    dapStore.toggleAt(scope, cwd, path, line)
    openBpEditor(path, line, action === 'add-logpoint' ? 2 : 0)
  }
  const openBpEditor = (path, line, mode) => {
    const entry = (dapStore.bpMapOf(dapScopeRef.current)[path] ?? []).find((it) => it.line === line)
    if (!entry) return
    const ed = editorRef.current
    if (!ed?.changeViewZones) return
    // 行内浮层（View Zone，整编辑区宽 + 推开内容，对齐 VS Code breakpointWidget）：同一时刻只挂一个
    closeBpWidget()
    bpWidgetRef.current = { ...createBpWidget(ed, {
      line,
      entry,
      mode,
      onSave: (fields) => {
        dapStore.applyBpFields(dapScopeRef.current, dapCwdRef.current, path, line, fields)
        setStatus('断点已更新')
        closeBpWidget()
      },
      onClose: () => closeBpWidget(),
    }), path, line }
  }
  const closeBpWidget = () => {
    const held = bpWidgetRef.current
    if (!held) return
    bpWidgetRef.current = null
    try { held.close() } catch { /* 编辑器可能已销毁 */ }
  }
  const dapBpMenuEl = dapBpMenu
    ? React.createElement(ContextMenu, {
        x: dapBpMenu.x,
        y: dapBpMenu.y,
        onClose: () => setDapBpMenu(null),
        entries: buildBpMenu({
          hasBreakpoint: dapBpMenu.hasBp,
          enabled: dapBpMenu.enabled,
          isLogpoint: dapBpMenu.isLogpoint,
          paused: dapSnap.phase === 'paused',
          canRunTo: true,
          canTriggered: false,
        }).map((item) => ({
          id: 'dap-bp-' + item.id,
          label: item.label,
          hint: item.hint,
          separator: item.separator,
          onClick: () => runBpMenuAction(item.id),
        })),
      })
    : null
  const dapBpEditEl = null
  const rootEl = layout === 'side' || layout === 'narrow'
    ? React.createElement('div', {
        ref: viewRootRef,
        'data-edrv-view': '1',
        'data-edrv-layout': layout,
        className: layout === 'side' ? 'edrv-view-side' : 'edrv-view-narrow',
        style: Object.assign({}, baseStyle, { height: '100%' }),
      },
        editorRow,
        tabMenuEl,
        paletteEl,
        svnLogEl,
        svnCommitEl,
        svnUpdateEl,
        svnDiffEl,
        patchDialogEl,
        sumDialogEl,
        dlogEl,
        snippetPickerEl,
        dapBpMenuEl,
        dapBpEditEl)
    : React.createElement('div', { ref: viewRootRef, 'data-edrv-view': '1', style: Object.assign({}, baseStyle, { height: 'var(--edrv-editor-height, 100%)', maxHeight: 'var(--edrv-editor-height, 100%)' }) },
        editorRow,
        tabMenuEl,
        paletteEl,
        svnLogEl,
        svnCommitEl,
        svnUpdateEl,
        svnDiffEl,
        patchDialogEl,
        sumDialogEl,
        dlogEl,
        snippetPickerEl,
        dapBpMenuEl,
        dapBpEditEl)
  const reviewAllEl = reviewAllPrompt?.token?.live && reviewAllPrompt.token === reviewLifeRef.current
    ? React.createElement(ReviewAllConfirm, {
        reject: reviewAllPrompt.reject, count: reviewAllPrompt.count,
        onCancel: cancelReviewAll, onConfirm: confirmReviewAll,
      })
    : null
  return React.createElement(React.Fragment, null, rootEl, reviewAllEl)
}
