/**
 * 窄屏模式状态控制器：维护「对话 / 插件」页面、插件页挂载与延迟打开请求。
 * 只负责客户端显示状态和打开队列；DSH 右侧栏注册、文件路由与断点交接由入口装配协调。
 * 作者 ddj 2026年12月30号
 */
import type { ReactNode } from 'react'

/** 与 DSH 官方侧栏抽屉、右侧栏全屏一致的窄屏宽度分界。 */
export const NARROW_QUERY = '(max-width: 767px)'
/** 窄屏下 EditorView 的布局标记。 */
export const NARROW_LAYOUT = 'narrow'

/** 窄屏主界面当前显示页面。 */
export type NarrowPage = 'conversation' | 'plugin'

/** 当前会话作用域（无会话时字段可为空）。 */
export interface NarrowScope {
  sessionId?: string
  cwd?: string
}

/** 可订阅快照来源。 */
export interface NarrowObservable<T> {
  getSnapshot: () => T
  subscribe: (listener: () => void) => () => void
}

/** 窄屏壳层渲染所需的显示状态。 */
export interface NarrowViewState {
  /** 是否处于窄屏形态（宽度、layout、sidebarRight 都满足时由入口打开）。 */
  enabled: boolean
  /** 顶部切换栏是否可以显示（其它 DSH 主页面打开时让开）。 */
  shellVisible: boolean
  /** 当前窄屏页面。 */
  page: NarrowPage
  /** 编辑页是否已挂载（首次进入插件页后保持挂载）。 */
  pluginMounted: boolean
  /** 编辑页是否可见（决定 EditorView 的 visible 与页面 hidden）。 */
  pluginVisible: boolean
}

/** 进入窄屏模式时的初始页面与挂载意图。 */
export interface NarrowEnterOptions {
  page?: NarrowPage
  pluginMounted?: boolean
}

/** 窄屏下投递给 EditorView 的打开请求（与 edrv:open-editor detail 对齐）。 */
export interface NarrowOpenDetail {
  path?: string | null
  focusDiff?: boolean
  line?: number
  column?: number
  preview?: boolean
  sessionId?: string
}

/** 顶部切换栏动作。 */
export interface NarrowShellActions {
  selectPage: (page: NarrowPage) => void
  toggleSidebar: () => void
}

/** 窄屏编辑页渲染上下文。 */
export interface NarrowEditorContext {
  visible: boolean
  sessionId?: string
  cwd?: string
}

/** 编辑页渲染函数。 */
export type NarrowEditorRenderer = (context: NarrowEditorContext) => ReactNode

/** 窄屏壳层组件 props（Topbar 与插件页面层由 UI 组件消费）。 */
export interface NarrowShellProps {
  source: NarrowObservable<NarrowViewState>
  scope: NarrowObservable<NarrowScope>
  actions: NarrowShellActions
  renderEditor: NarrowEditorRenderer
  /** 编辑页变为可见后调用；控制器借此送出排队中的打开请求。 */
  onEditorShown: () => void
}

/** 创建窄屏控制器时的可选依赖。 */
export interface NarrowModeOptions {
  /** 把打开请求派发到窗口事件；测试可捕获调用。 */
  dispatchOpen?: (detail: NarrowOpenDetail) => void
  /** 延迟调度（默认 setTimeout）；用于等 React 提交完成再派发。 */
  schedule?: (fn: () => void, ms: number) => void
  log?: (message: string) => void
}

/** 窄屏模式控制器对外面。 */
export interface NarrowModeController {
  source: NarrowObservable<NarrowViewState>
  actions: NarrowShellActions
  getState: () => NarrowViewState
  setEnabled: (enabled: boolean, initial?: NarrowEnterOptions) => void
  setPanelActive: (active: boolean) => void
  selectPage: (page: NarrowPage) => void
  openEditor: (detail: NarrowOpenDetail) => boolean
  markEditorShown: () => void
  markEditorHidden: () => void
  dispose: () => void
}

/**
 * 是否具备窄屏模式条件：宽度命中、布局服务可用且官方右侧栏服务存在。
 * 缺任一条件时继续走现有回退形态，避免旧版 DSH 整块界面缺失。
 * @author ddj 2026年12月30号
 * @param queryMatches 媒体查询是否命中
 * @param hasLayout layout 服务是否可用
 * @param hasSidebarRight sidebarRight 服务是否可用
 * @returns 是否允许进入窄屏形态
 */
export function canUseNarrowMode(queryMatches: boolean, hasLayout: boolean, hasSidebarRight: boolean): boolean {
  return queryMatches && hasLayout && hasSidebarRight
}

/**
 * 判断一次保存等待是否成功：无失败项且未超时。
 * @author ddj 2026年12月30号
 * @param result flushEditors 的返回结果
 * @returns 是否可以继续切换形态
 */
export function flushSucceeded(result: { failures: string[]; timedOut: boolean }): boolean {
  return result.timedOut !== true && result.failures.length === 0
}

/** 比较两份窄屏显示状态是否一致。 */
function sameView(a: NarrowViewState, b: NarrowViewState): boolean {
  return a.enabled === b.enabled && a.shellVisible === b.shellVisible && a.page === b.page
    && a.pluginMounted === b.pluginMounted && a.pluginVisible === b.pluginVisible
}

/** 创建窄屏模式控制器；状态只在内部变化时发布新快照。
 * @author ddj 2026年12月30号
 * @param options 可选派发/调度/日志依赖
 * @returns 控制器对外面
 */
export function createNarrowMode(options: NarrowModeOptions = {}): NarrowModeController {
  const listeners = new Set<() => void>()
  const pending: NarrowOpenDetail[] = []
  const schedule = options.schedule ?? ((fn: () => void, ms: number) => { setTimeout(fn, ms) })
  let enabled = false
  let panelActive = false
  let page: NarrowPage = 'conversation'
  let pluginMounted = false
  let editorShown = false
  let drainScheduled = false

  /** 根据内部状态生成对外快照。 */
  function build(): NarrowViewState {
    const shellVisible = enabled && !panelActive
    return { enabled, shellVisible, page, pluginMounted, pluginVisible: shellVisible && page === 'plugin' && pluginMounted }
  }

  let snapshot = build()

  /** 状态有变化时通知订阅者。 */
  function publish(): void {
    const next = build()
    if (sameView(next, snapshot)) return
    snapshot = next
    for (const listener of listeners) listener()
  }

  /** 把队列里的打开请求逐个交给派发器。 */
  function drain(): void {
    if (!editorShown || !snapshot.pluginVisible || pending.length === 0) return
    const batch = pending.splice(0, pending.length)
    for (const detail of batch) {
      try { options.dispatchOpen?.(detail) } catch (error) { options.log?.('窄屏打开请求派发失败：' + String(error)) }
    }
  }

  /** 等组件提交后再派发，避免请求早于 EditorView 挂载。 */
  function scheduleDrain(): void {
    if (drainScheduled || pending.length === 0) return
    drainScheduled = true
    schedule(() => { drainScheduled = false; drain() }, 0)
  }

  /** 选择窄屏页面；首次进入插件页时标记挂载。 */
  function selectPageNext(next: NarrowPage): void {
    if (!enabled) return
    if (next === 'plugin') pluginMounted = true
    page = next
    if (next !== 'plugin' || !snapshot.shellVisible) editorShown = false
    publish()
  }

  /** 切换窄屏形态；关闭时清空排队请求并卸载标记。 */
  function setEnabled(next: boolean, initial?: NarrowEnterOptions): void {
    enabled = next
    editorShown = false
    pending.length = 0
    drainScheduled = false
    if (next) {
      page = initial?.page ?? 'conversation'
      pluginMounted = initial?.pluginMounted ?? page === 'plugin'
    } else {
      page = 'conversation'
      pluginMounted = false
    }
    publish()
  }

  /** DSH 其它主页面打开时让开顶部切换栏；回到对话后恢复。 */
  function setPanelActive(active: boolean): void {
    if (panelActive === active) return
    panelActive = active
    if (active) editorShown = false
    publish()
  }

  /** 排队并立即切到插件页；编辑页可见后由 markEditorShown 触发派发。 */
  function openEditor(detail: NarrowOpenDetail): boolean {
    if (!enabled) return false
    pending.push({ ...detail })
    const changed = page !== 'plugin' || !pluginMounted
    page = 'plugin'
    pluginMounted = true
    if (changed) editorShown = false
    publish()
    if (editorShown) scheduleDrain()
    return true
  }

  /** 编辑页变为可见：允许送出之前排队的打开请求。 */
  function markEditorShown(): void {
    if (!snapshot.pluginVisible) return
    editorShown = true
    scheduleDrain()
  }

  /** 编辑页隐藏：停止向隐藏中的 EditorView 送请求。 */
  function markEditorHidden(): void {
    editorShown = false
  }

  const source: NarrowObservable<NarrowViewState> = {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }

  return {
    source,
    actions: { selectPage: selectPageNext, toggleSidebar: () => {} },
    getState: () => snapshot,
    setEnabled,
    setPanelActive,
    selectPage: selectPageNext,
    openEditor,
    markEditorShown,
    markEditorHidden,
    dispose: () => { listeners.clear(); pending.length = 0; editorShown = false },
  }
}

/**
 * 创建会话作用域快照源：订阅延迟到首个监听者，回调重复时不重复通知。
 * @author ddj 2026年12月30号
 * @param read 读取当前会话作用域
 * @param subscribe 订阅会话切换，返回取消函数
 * @returns 可供 React useSyncExternalStore 使用的快照源
 */
export function createScopeSource(
  read: () => NarrowScope,
  subscribe: (listener: () => void) => () => void,
): NarrowObservable<NarrowScope> {
  const listeners = new Set<() => void>()
  let current = read()
  let stop: (() => void) | null = null

  /** 读取最新作用域；内容不变时保留旧对象，避免无意义重渲染。 */
  function sync(): NarrowScope {
    const next = read()
    if (next.sessionId === current.sessionId && next.cwd === current.cwd) return current
    current = { ...(next.sessionId ? { sessionId: next.sessionId } : {}), ...(next.cwd ? { cwd: next.cwd } : {}) }
    return current
  }

  /** 会话变化时刷新快照并通知。 */
  function refresh(): void {
    const before = current
    if (sync() === before) return
    for (const listener of listeners) listener()
  }

  return {
    getSnapshot: () => sync(),
    subscribe: (listener) => {
      listeners.add(listener)
      if (stop === null) stop = subscribe(refresh)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && stop !== null) { stop(); stop = null }
      }
    },
  }
}
