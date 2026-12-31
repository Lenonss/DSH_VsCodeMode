/**
 * dsh-vscode-mode client — HTML 结果页签面板：只读工具栏 + 沙箱 iframe + 消息桥。
 *
 * 读取结果页；页面还引用未内联的运行时则调用宿主打包后再渲染。
 * 页面只读展示，回复与复制经消息桥交回当前会话，不出现计划模式的审批按钮。
 * @author ddj 2026年12月31号
 */
import React from 'react'
import { rpc } from '../rpc.js'
import { detectColorScheme } from '../monaco/theme.js'
import { buildPlanSrcDoc, resolvePlanPagePath, unresolvedRuntimeRefs } from '../htmlPlan/planPage.js'
import { fillComposer, sendPlanMessage, type PlanActionResult } from '../htmlPlan/planActions.js'

/** 结果页签面板输入。 */
export interface HtmlResultPanelProps {
  sessionId?: string
  cwd?: string
  title?: string
  htmlPath?: string
}

/** 取异常的展示文案。 */
function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error ?? '未知错误')
}

/**
 * HTML 结果面板。
 * @author ddj 2026年12月31号
 * @param props 会话/工作区/标题/结果页路径
 * @returns 结果页签正文
 */
export function HtmlResultPanel(props: HtmlResultPanelProps) {
  const sessionId = String(props.sessionId ?? '')
  const absPath = resolvePlanPagePath(props.cwd, String(props.htmlPath ?? ''))
  const title = String(props.title ?? '结果页')

  const [html, setHtml] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState('')
  const [copied, setCopied] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [reloadToken, setReloadToken] = React.useState(0)
  const [scheme, setScheme] = React.useState<'light' | 'dark'>(() => detectColorScheme() === 'light' ? 'light' : 'dark')
  const frameRef = React.useRef<HTMLIFrameElement | null>(null)
  const sessionRef = React.useRef(sessionId)
  sessionRef.current = sessionId
  const schemeRef = React.useRef<'light' | 'dark'>(scheme)
  schemeRef.current = scheme

  /** 读结果页；有未内联运行时引用时先打包。 */
  async function loadPage(alive: () => boolean): Promise<void> {
    if (!absPath) {
      setError('结果页路径为空')
      return
    }
    try {
      const raw = await rpc('edrv.read', { sessionId, path: absPath }) as { ok?: boolean; content?: unknown; error?: unknown }
      if (!alive()) return
      if (raw?.ok !== true || typeof raw.content !== 'string') {
        setError('读取结果页失败：' + String(raw?.error ?? '文件不存在'))
        return
      }
      let page = raw.content
      if (unresolvedRuntimeRefs(page).length > 0) {
        const packed = await rpc('edrv.planPage.pack', { sessionId, path: absPath }) as { ok?: boolean; html?: unknown; error?: unknown }
        if (!alive()) return
        if (packed?.ok !== true || typeof packed.html !== 'string') {
          setError('打包结果页失败：' + String(packed?.error ?? '未知原因'))
          return
        }
        page = packed.html
      }
      setHtml(page)
    } catch (cause) {
      if (alive()) setError('读取结果页失败：' + messageOf(cause))
    }
  }

  // 读取/打包结果页；换页或点「重新读取」时重跑。
  React.useEffect(() => {
    let mounted = true
    const isAlive = (): boolean => mounted
    setHtml(null)
    setError(null)
    setNotice('')
    void loadPage(isAlive)
    return () => { mounted = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [absPath, sessionId, reloadToken])

  /** 把当前主题推给页面。 */
  function postTheme(): void {
    try {
      frameRef.current?.contentWindow?.postMessage({ source: 'edrv-plan-host', type: 'theme', scheme: schemeRef.current }, '*')
    } catch {
      /* 页面未加载 */
    }
  }

  /** 把只读状态与主题推给页面（ready/pong 时调用）。 */
  function postState(): void {
    try {
      frameRef.current?.contentWindow?.postMessage({ source: 'edrv-plan-host', type: 'state', reviewPending: false }, '*')
    } catch {
      /* 页面未加载 */
    }
    postTheme()
  }

  /** 把回复结果回给页面。 */
  function postResult(ok: boolean, message: string): void {
    try {
      const payload = ok
        ? { source: 'edrv-plan-host', type: 'respond-result', ok: true }
        : { source: 'edrv-plan-host', type: 'respond-result', ok: false, message }
      frameRef.current?.contentWindow?.postMessage(payload, '*')
    } catch {
      /* 页面已卸载 */
    }
  }

  /** 把页面回复直接发回当前会话。 */
  async function respond(text: string): Promise<void> {
    let result: PlanActionResult
    try {
      result = await sendPlanMessage(sessionRef.current, text)
    } catch (cause) {
      result = { ok: false, error: '发送失败：' + messageOf(cause) }
    }
    setNotice(result.ok ? (result.notice ?? '已发送给当前会话') : String(result.error ?? '发送失败'))
    postResult(result.ok, result.error ?? '')
    if (result.ok) setCopied('')
  }

  /** 把已复制的页面文本填入对话输入框（不自动发送）。 */
  async function fill(): Promise<void> {
    if (busy || !copied) return
    setBusy(true)
    let result: PlanActionResult
    try {
      result = await fillComposer(sessionId, copied)
    } catch (cause) {
      result = { ok: false, error: '填入失败：' + messageOf(cause) }
    } finally {
      setBusy(false)
    }
    setNotice(result.ok ? '已填入对话输入框（未发送）' : String(result.error ?? '填入失败'))
  }

  // 主题跟随宿主；切换时同步给页面。
  React.useEffect(() => {
    function onTheme(event: Event): void {
      const next = (event as CustomEvent<{ scheme?: unknown }>).detail?.scheme
      const value: 'light' | 'dark' = next === 'light' ? 'light' : next === 'dark' ? 'dark' : (detectColorScheme() === 'light' ? 'light' : 'dark')
      setScheme((current) => current === value ? current : value)
    }
    window.addEventListener('edrv:theme-change', onTheme)
    return () => window.removeEventListener('edrv:theme-change', onTheme)
  }, [])

  React.useEffect(() => { postTheme() }, [scheme])

  // 页面桥接：只接受来自本 iframe 且来源标记正确的消息。
  React.useEffect(() => {
    function onMessage(event: MessageEvent): void {
      if (event.source !== frameRef.current?.contentWindow) return
      const data = event.data
      if (!data || data.source !== 'edrv-htmlplan') return
      if (data.type === 'copy' && typeof data.text === 'string') {
        setCopied(data.text)
        setNotice('已复制页面内容，可点「填入对话输入框」')
        return
      }
      if (data.type === 'respond' && typeof data.text === 'string') {
        void respond(data.text)
        return
      }
      if (data.type === 'ready' || data.type === 'pong') postState()
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  const chrome = React.createElement('div', { className: 'edrv-htmlplan-bar' },
    React.createElement('span', { className: 'edrv-htmlplan-title', title: absPath }, title),
    React.createElement('span', { className: 'edrv-htmlplan-src' }, '结果页'),
    React.createElement('span', { style: { flex: 1 } }),
    React.createElement('button', {
      className: 'edrv-pill edrv-pill-ghost', title: '重新读取结果页',
      onClick: () => { setCopied(''); setReloadToken((value) => value + 1) },
    }, '重新读取'),
    React.createElement('button', {
      className: 'edrv-pill edrv-pill-ghost', disabled: busy || !copied,
      title: copied ? '把页面内容填入对话输入框（不自动发送）' : '先在页面里复制内容',
      onClick: () => { void fill() },
    }, '填入对话输入框'))

  const hintLine = React.createElement('div', { className: 'edrv-htmlplan-notice' },
    React.createElement('span', null, notice || '结果页只读展示；页面里的「回复」会直接发回当前会话。'))

  let stage
  if (error) {
    stage = React.createElement('div', { className: 'edrv-empty', role: 'alert' },
      React.createElement('div', null, error),
      React.createElement('button', {
        className: 'edrv-pill edrv-pill-ghost', style: { marginTop: 10 },
        onClick: () => { setReloadToken((value) => value + 1) },
      }, '重新读取'))
  } else if (html === null) {
    stage = React.createElement('div', { className: 'edrv-empty' }, '读取结果页…')
  } else {
    stage = React.createElement('iframe', {
      ref: frameRef,
      className: 'edrv-htmlplan-frame',
      title,
      sandbox: 'allow-scripts allow-forms allow-popups allow-downloads',
      srcDoc: buildPlanSrcDoc(html),
      onLoad: () => { postState() },
    })
  }

  return React.createElement('div', { className: 'edrv-htmlplan' }, chrome, hintLine, stage)
}
