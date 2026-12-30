/**
 * dsh-vscode-mode client — Mermaid 图渲染块。
 *
 * 通过 loadChunk 懒加载 `client.mermaid.js` 分包，主包不直接引入 mermaid；
 * 主题跟随 DSH 明暗，分包不可用或渲染失败时回退源码，不向外抛错。
 * @author ddj 2026年12月30号
 */
import React from 'react'
import { loadChunk } from '../lazyPanel.js'
import { detectColorScheme } from '../monaco/theme.js'

/** Mermaid 分包相对根模块的路径。 */
const MERMAID_CHUNK = './client.mermaid.js'
/** mermaid 安全级别：输出按严格策略生成。 */
const MERMAID_SECURITY = 'strict'

/** 当前明暗方案。 */
type MermaidScheme = 'dark' | 'light'

/** 渲染快照：加载中、成功（含可选交互绑定）或失败原因。 */
type MermaidView =
  | { status: 'loading' }
  | { status: 'ready'; svg: string; bind?: (element: Element) => void }
  | { status: 'error'; message: string }

/** Mermaid 静态方法子集（分包导出形状）。 */
interface MermaidApi {
  initialize(config: { startOnLoad: boolean; securityLevel: string; theme: string }): void
  render(id: string, code: string): Promise<{ svg?: string; bindFunctions?: (element: Element) => void }>
}

/** 图块输入。 */
export interface MermaidBlockProps {
  /** Mermaid 图源码（围栏内文本）。 */
  code: string
}

/** 模块级序号：保证同页每个图（及失败重试）的渲染 id 唯一。 */
let mermaidSeq = 0
/** 各 mermaid 实例最近一次 initialize 的主题；分包重载后实例变化会重新初始化。 */
const appliedThemes = new WeakMap<MermaidApi, string>()

/**
 * 明暗方案 → mermaid 主题名。
 * @author ddj 2026年12月30号
 * @param scheme 当前明暗方案
 * @returns 深色用 'dark'，浅色用 'default'
 */
export function mermaidThemeOf(scheme: MermaidScheme): string {
  return scheme === 'dark' ? 'dark' : 'default'
}

/**
 * 读取当前 DSH 明暗方案。
 * @author ddj 2026年12月30号
 * @returns 'dark' 或 'light'
 */
function currentScheme(): MermaidScheme {
  return detectColorScheme() === 'light' ? 'light' : 'dark'
}

/**
 * 生成唯一的 mermaid 渲染 id。
 * @author ddj 2026年12月30号
 * @returns 形如 `edrv-mmd-1` 的 id 前缀
 */
function nextMermaidId(): string {
  mermaidSeq += 1
  return 'edrv-mmd-' + mermaidSeq
}

/**
 * 提取可展示的错误文案。
 * @author ddj 2026年12月30号
 * @param error 捕获到的异常
 * @returns 错误消息或字符串化结果
 */
function errorTextOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : String(error)
}

/**
 * 加载 Mermaid 分包并校验导出。
 * @author ddj 2026年12月30号
 * @returns mermaid 实例
 * @throws 分包不可用或缺少预期导出时抛出
 */
async function loadMermaid(): Promise<MermaidApi> {
  const exports = await loadChunk(MERMAID_CHUNK)
  const api = exports.mermaid as MermaidApi | undefined
  if (!api || typeof api.render !== 'function' || typeof api.initialize !== 'function') {
    throw new Error('Mermaid 分包缺少 mermaid 导出')
  }
  return api
}

/**
 * 按当前主题初始化并渲染一份图源码，失败收敛为错误状态而非抛错。
 * @author ddj 2026年12月30号
 * @param id 本次渲染唯一 id
 * @param code 图源码
 * @param scheme 当前明暗方案
 * @returns 渲染结果快照
 */
async function renderMermaid(id: string, code: string, scheme: MermaidScheme): Promise<MermaidView> {
  try {
    const api = await loadMermaid()
    const theme = mermaidThemeOf(scheme)
    if (appliedThemes.get(api) !== theme) {
      api.initialize({ startOnLoad: false, securityLevel: MERMAID_SECURITY, theme })
      appliedThemes.set(api, theme)
    }

    const result = await api.render(id, code)
    const svg = String(result?.svg ?? '')
    if (svg === '') return { status: 'error', message: 'Mermaid 未返回图形内容' }
    return { status: 'ready', svg, bind: result.bindFunctions }
  } catch (error) {
    return { status: 'error', message: errorTextOf(error) }
  }
}

/**
 * 监听主题切换并回读当前明暗；挂载时立即同步一次。
 * @author ddj 2026年12月30号
 * @param apply 方案变化回调
 * @returns 卸载时移除监听
 */
function watchScheme(apply: (scheme: MermaidScheme) => void): () => void {
  const onChange = (): void => apply(currentScheme())
  window.addEventListener('edrv:theme-change', onChange)
  onChange()
  return () => window.removeEventListener('edrv:theme-change', onChange)
}

/**
 * 渲染副作用：重新加载并渲染当前源码，清理时标记过期结果。
 * @author ddj 2026年12月30号
 * @param code 图源码
 * @param scheme 当前明暗方案
 * @param apply 结果应用回调
 * @returns 取消标记的清理函数
 */
function renderEffect(code: string, scheme: MermaidScheme, apply: (view: MermaidView) => void): () => void {
  let cancelled = false
  const id = nextMermaidId()
  apply({ status: 'loading' })
  void renderMermaid(id, code, scheme).then((view) => {
    if (!cancelled) apply(view)
  })
  return () => { cancelled = true }
}

/**
 * 渲染成功后的交互绑定（仅扩展图提供 bindFunctions 时调用）。
 * @author ddj 2026年12月30号
 * @param view 当前渲染快照
 * @param host 承载 svg 的节点
 * @sideEffects 在节点上挂载 mermaid 扩展交互；失败忽略不影响图形
 */
function bindInteractions(view: MermaidView, host: HTMLDivElement | null): void {
  if (view.status !== 'ready' || !view.bind || !host) return
  try {
    view.bind(host)
  } catch (_error) {
    /* 交互绑定失败不影响图形显示 */
  }
}

/**
 * 图形节点：mermaid 返回的 svg 经严格安全级别生成后写入容器。
 * @author ddj 2026年12月30号
 * @param view 当前渲染快照
 * @param hostRef svg 容器引用
 * @returns svg 容器元素
 */
function svgNode(view: MermaidView, hostRef: React.RefObject<HTMLDivElement | null>): React.ReactElement {
  const html = view.status === 'ready' ? view.svg : ''
  return React.createElement('div', {
    ref: hostRef,
    dangerouslySetInnerHTML: { __html: html },
  })
}

/**
 * 加载中占位或失败回退：展示中文错误提示与纯代码。
 * @author ddj 2026年12月30号
 * @param view 当前渲染快照
 * @param code 图源码
 * @returns 占位或回退元素
 */
function fallbackNode(view: MermaidView, code: string): React.ReactElement {
  if (view.status === 'loading') {
    return React.createElement('div', { className: 'edrv-mdview-mermaid-loading', role: 'status' }, '正在渲染 Mermaid 图…')
  }
  const message = view.status === 'error' ? view.message : ''
  return React.createElement(React.Fragment, null,
    React.createElement('div', { role: 'alert' }, 'Mermaid 渲染失败：' + message),
    React.createElement('pre', { className: 'edrv-mdview-mermaid-fallback' }, code))
}

/**
 * Mermaid 图渲染块：懒加载分包、跟随主题重渲染，代码变化时取消过期结果。
 * @author ddj 2026年12月30号
 * @param props 图源码
 * @returns 外框容器（加载、图形或失败回退三态之一）
 * @sideEffects 懒加载 mermaid 分包、监听主题事件、写入 svg 节点
 */
export function MermaidBlock(props: MermaidBlockProps): React.ReactElement {
  const [view, setView] = React.useState<MermaidView>({ status: 'loading' })
  const [scheme, setScheme] = React.useState<MermaidScheme>(currentScheme)
  const hostRef = React.useRef<HTMLDivElement | null>(null)

  React.useEffect(() => watchScheme(setScheme), [])
  React.useEffect(() => renderEffect(props.code, scheme, setView), [props.code, scheme])
  React.useEffect(() => { bindInteractions(view, hostRef.current) }, [view])

  const body = view.status === 'ready' ? svgNode(view, hostRef) : fallbackNode(view, props.code)
  return React.createElement('div', { className: 'edrv-mdview-mermaid' }, body)
}
