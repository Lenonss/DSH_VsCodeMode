/**
 * dsh-vscode-mode client — HTML 结果页桥：监听当前会话工具结果，自动打开结果页签。
 *
 * 只认 live 追加的结果页工具成功回执；历史回放、切会话或换工作区都不打开旧页面。
 * @author ddj 2026年12月31号
 */
import { requestOpen } from '../openReceipt.js'
import { readSessionScope, subscribeScope } from '../sessionScope.js'
import { log } from '../log.js'
import { rpc } from '../rpc.js'
import { sendPlanMessage } from '../htmlPlan/planActions.js'
import { resolvePlanPagePath } from '../htmlPlan/planPage.js'
import { createResultFeed, resultMessageOf, resultPageVerified, type ResultDocument, type ResultWindow } from './resultDocument.js'

/** 客户端上下文最小面。 */
export interface ResultBridgeCtx {
  get: (name: string) => unknown
}

/** 会话事件窗口最小面。 */
interface EventSourceLike {
  getSnapshot: () => ResultWindow
  subscribe: (listener: () => void) => unknown
}

/** 会话服务最小面。 */
interface SessionsLike {
  binding?: (id: string) => { eventSource?: EventSourceLike } | undefined
}

/** 桥接安装选项。 */
export interface HtmlResultBridgeOptions {
  /** 打开回执超时（毫秒）。 */
  timeoutMs?: number
}

/** 取当前会话的事件窗口（服务缺失或异常返回 undefined）。 */
function sourceOf(ctx: ResultBridgeCtx, sessionId: string): EventSourceLike | undefined {
  try {
    const sessions = ctx.get('sessions') as SessionsLike | undefined
    if (!sessionId || typeof sessions?.binding !== 'function') return undefined
    const feed = sessions.binding(sessionId)?.eventSource
    return typeof feed?.getSnapshot === 'function' && typeof feed.subscribe === 'function' ? feed : undefined
  } catch {
    return undefined
  }
}

/**
 * 安装结果页自动打开桥。
 * @author ddj 2026年12月31号
 * @param ctx 客户端上下文
 * @param options 安装选项
 * @returns 幂等卸载函数
 */
export function installResultTab(ctx: ResultBridgeCtx, options: HtmlResultBridgeOptions = {}): () => void {
  let disposed = false
  let source: EventSourceLike | undefined
  let owner = ''
  let workspace = ''
  let offFeed: (() => void) | undefined

  /** 记录打开失败，不影响会话事件发布。 */
  function report(error: unknown): void {
    log.warn('结果页自动打开失败：' + String(error))
  }

  /** 打开一个结果页（仅当前会话；不等待回执）。 */
  function openResult(result: ResultDocument): void {
    if (disposed || !owner || readSessionScope(ctx).sessionId !== owner) return
    const openOptions: { result: ResultDocument; timeoutMs?: number } = { result }
    if (options.timeoutMs !== undefined) openOptions.timeoutMs = options.timeoutMs
    void requestOpen(null, undefined, undefined, owner, openOptions).catch(report)
  }

  /** 绑定当前会话的事件窗口；切会话或换工作区时重建。 */
  function attach(): void {
    if (disposed) return
    const scope = readSessionScope(ctx)
    const sessionId = scope.sessionId ?? ''
    const cwd = scope.cwd ?? ''
    const next = sourceOf(ctx, sessionId)
    if (next === source && sessionId === owner && cwd === workspace) return

    offFeed?.()
    offFeed = undefined
    source = next
    owner = sessionId
    workspace = cwd
    if (!next || !sessionId) return

    const feed = createResultFeed(sessionId)
    try {
      feed.consume(next.getSnapshot())
    } catch (error) {
      source = undefined
      report(error)
      return
    }
    /** 消费一次窗口增量；只在 live 追加里打开结果页。 */
    function consume(): void {
      try {
        for (const result of feed.consume(next!.getSnapshot())) openResult(result)
      } catch (error) {
        report(error)
      }
    }
    try {
      const off = next.subscribe(consume)
      offFeed = typeof off === 'function' ? off as () => void : undefined
    } catch (error) {
      source = undefined
      report(error)
    }
  }

  /** 找到消息来源的官方 HTML 预览 iframe。 */
  function previewFrameOf(origin: MessageEventSource | null): HTMLIFrameElement | null {
    if (!origin || typeof document === 'undefined') return null
    const frames = document.querySelectorAll<HTMLIFrameElement>('iframe[data-html-preview]')
    for (const frame of Array.from(frames)) if (frame.contentWindow === origin) return frame
    return null
  }

  /** 向官方预览页面回执。 */
  function postFrame(frame: HTMLIFrameElement, payload: Record<string, unknown>): void {
    try { frame.contentWindow?.postMessage({ source: 'edrv-html-result-host', ...payload }, '*') } catch { /* 页面已卸载 */ }
  }

  /** 在宿主窗口写剪贴板（页面桥拦截复制后交给这里）。 */
  async function copyText(text: string): Promise<void> {
    try { await navigator.clipboard.writeText(text); return } catch { /* 回落 execCommand */ }
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    } catch { /* 复制失败忽略 */ }
  }

  /** 校验来源页面并处理页面内嵌桥的回复。 */
  async function onPreviewMessage(event: MessageEvent): Promise<void> {
    const frame = previewFrameOf(event.source)
    if (!frame) return
    const message = resultMessageOf(event.data)
    if (!message) return
    if (message.type === 'copy') { void copyText(message.text); return }

    const scope = readSessionScope(ctx)
    const sessionId = scope.sessionId ?? ''
    if (!sessionId) { postFrame(frame, { type: 'respond-result', ok: false, message: '当前没有活动会话' }); return }
    if (!/^results\/[a-z0-9][a-z0-9-]*\/result\.html$/i.test(message.pagePath)) {
      postFrame(frame, { type: 'respond-result', ok: false, message: '结果页路径不合法' })
      return
    }
    const absolute = resolvePlanPagePath(scope.cwd ?? '', message.pagePath)
    let verified = false
    try {
      const raw = await rpc('edrv.read', { sessionId, path: absolute }) as { ok?: boolean; content?: unknown }
      verified = raw?.ok === true && resultPageVerified(raw.content, message.nonce)
    } catch { verified = false }
    if (!verified) {
      postFrame(frame, { type: 'respond-result', ok: false, message: '结果页校验失败，请刷新页面后重试' })
      return
    }
    let result: { ok?: boolean; error?: string }
    try { result = await sendPlanMessage(sessionId, message.text) } catch (cause) { result = { ok: false, error: String(cause) } }
    postFrame(frame, { type: 'respond-result', ok: result.ok === true, message: result.ok === true ? '' : String(result.error ?? '发送失败') })
  }

  /** 安全包装：异常不抛进 window。 */
  function onMessage(event: MessageEvent): void {
    void onPreviewMessage(event).catch((error) => log.warn('结果页回复处理失败：' + String(error)))
  }
  if (typeof window !== 'undefined') window.addEventListener('message', onMessage)

  attach()
  const offScope = subscribeScope(ctx, attach)

  let removed = false
  return () => {
    if (removed) return
    removed = true
    disposed = true
    if (typeof window !== 'undefined') window.removeEventListener('message', onMessage)
    offScope()
    offFeed?.()
    offFeed = undefined
    source = undefined
    owner = ''
    workspace = ''
  }
}
