/**
 * dsh-vscode-mode client — 编辑区 Markdown 预览面板。
 *
 * 需求 4：.md 文件支持预览。渲染复用官方 UI 原语 MarkdownText（GFM + KaTeX，走 --dsw-*
 * 令牌自动跟随 DSH 主题与皮肤），不引入任何第三方 Markdown 依赖。
 *
 * 与既有图片 / PDF 面板的形态保持一致：工具条（meta + 切换按钮 + 刷新）+ 内容区。
 * 本面板为**只读**视图（编辑仍在 Monaco 文本态完成），故不接收编辑回调、不参与脏标记。
 *
 * 相对路径图片/链接按当前 Markdown 文件所在目录解析；外链新窗口打开；开头 frontmatter
 * 单独展示为字段表；mermaid 围栏交给懒加载的 MermaidBlock，其余围栏仍用官方代码块。
 *
 * ⚠️ 兼容降级：旧版 DSH 的 primitives 可能没有 MarkdownText。此时渲染只读 <pre> 并给出
 * 提示，绝不抛错白屏（与 pdf.js / Monaco 加载失败的降级口径一致）。
 * 作者 ddj 2026年09月18号 / 2026年12月30号
 */
import React from 'react'
import type { ComponentType, ReactNode } from 'react'
import { FenceCodeBlock, FenceMathBlock, MarkdownDelegateProvider, MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives'
import type { MarkdownCodeLabels, MarkdownFileMentions, MarkdownLabels, MarkdownPathImages } from '@deepseek-ai/dsh-client-ui-primitives'
import { isComponentType } from './componentType.js'
import { docImageUrl, localImagePathOf, resolveDocTarget } from './mdDocPaths.js'
import { frontmatterFields, splitFrontmatter } from './mdFrontmatter.js'
import { MermaidBlock } from './MermaidBlock.js'

/**
 * 渲染 chrome 常量。必须是模块级稳定引用：MarkdownText 的 memo 以 labels 身份
 * 参与缓存判定，每次渲染新建对象会让渲染缓存在流式场景反复失效。
 */
const MD_LABELS: MarkdownLabels = {
  code: { copyLabel: '复制', copiedLabel: '已复制' },
  footnotes: '脚注',
}

/** 行内代码 token 像文件路径才当作文件链接：带路径分隔符，或文件名带字母开头的扩展名。 */
const PATH_TOKEN = /^(?:.*[\\/])?[^\\/\s]+\.[A-Za-z][A-Za-z0-9]{0,7}$/

/**
 * 官方原语声明在 client-primitives.d.ts 的手写垫片里，组件返回值只能声明为 unknown
 * （该虚拟模块不入本地 node_modules，无法在环境声明中引用 react 类型）。
 * 故在此把垫片面收敛成 react 可接受的组件类型，仅本文件承担这层转换；
 * 原语在运行时缺失时由下方 hasMarkdownPrimitive 守卫降级。
 */
type FenceInfo = { lang: string; code: string; streaming: boolean; meta?: string }
type MdTextProps = {
  text: string
  streaming?: boolean
  labels: MarkdownLabels
  variant?: 'body' | 'compact'
  pathImages?: MarkdownPathImages
  fileMentions?: MarkdownFileMentions
}
type MdProviderProps = {
  children?: ReactNode
  openFile?: (path: string, options?: { line?: number }) => void
  openExternalLink?: (href: string) => void
  renderCode?: (fence: FenceInfo) => ReactNode
}

const MdText = MarkdownText as unknown as ComponentType<MdTextProps>
const MdProvider = MarkdownDelegateProvider as unknown as ComponentType<MdProviderProps>
const FenceCode = FenceCodeBlock as unknown as ComponentType<{ lang?: string; code: string; streaming: boolean; labels: MarkdownCodeLabels }>
const FenceMath = FenceMathBlock as unknown as ComponentType<{ code: string }>

/** 官方 Markdown 原语是否可用（旧版 DSH 缺该导出时为 false）。 */
const hasMarkdownPrimitive = isComponentType(MarkdownText)

/**
 * 判断行内代码 token 是否像文件路径。
 * @author ddj 2026年12月30号
 * @param value 行内代码原文
 * @returns 像文件路径时为 true
 */
function isFilePathToken(value: string): boolean {
  if (!value || /\s/.test(value)) return false
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(value)) return false
  return PATH_TOKEN.test(value)
}

/**
 * 在新窗口打开外部链接；弹窗被拦截时保持当前页面不动。
 * @author ddj 2026年12月30号
 * @param href 已由原语校验过的 http(s) 地址
 */
function openExternal(href: string): void {
  try {
    window.open(href, '_blank', 'noopener,noreferrer')
  } catch {
    // 弹窗被拦截时保持当前页面不动
  }
}

/**
 * 文本行数（meta 展示用；空文本计 0 行）。
 * @author ddj 2026年09月18号
 * @param text Markdown 原文
 * @returns 行数
 */
function lineCountOf(text: string): number {
  const value = String(text ?? '')
  return value ? value.split(/\r?\n/).length : 0
}

/**
 * 开头 YAML frontmatter 的字段表；无效或非映射内容原样展示为文本块。
 * @author ddj 2026年12月30号
 * @param props 两个分隔线之间的 frontmatter 原文
 * @returns 字段表元素；原文为空时为 null
 */
function FrontmatterView(props: { source: string }): ReactNode {
  const fields = React.useMemo(() => frontmatterFields(props.source), [props.source])
  const [open, setOpen] = React.useState(true)
  if (!props.source.trim()) return null

  const content = fields === undefined
    ? React.createElement('pre', { className: 'edrv-mdview-fm-raw' }, props.source)
    : React.createElement('div', { className: 'edrv-mdview-fm-list' },
        fields.map((field, index) => React.createElement('div', { key: index, className: 'edrv-mdview-fm-row' },
          React.createElement('span', { className: 'edrv-mdview-fm-key' }, field.key),
          React.createElement('span', { className: field.block ? 'edrv-mdview-fm-block' : 'edrv-mdview-fm-value' }, field.value))))
  const count = fields === undefined ? '原文' : String(fields.length) + ' 个字段'

  return React.createElement('div', { className: 'edrv-mdview-fm' },
    React.createElement('button', {
      type: 'button', className: 'edrv-mdview-fm-head', 'aria-expanded': open,
      onClick: () => setOpen((value) => !value),
    }, 'frontmatter · ' + count + (open ? ' ▾' : ' ▸')),
    open ? content : null)
}

/**
 * 组装本地链接打开与行内代码文件链接解析（按文档目录解析路径）。
 * @author ddj 2026年12月30号
 * @param docPath 当前 Markdown 文件的绝对路径
 * @param onOpenFile 编辑器提供的打开文件回调
 * @returns 交给原语 provider 的 openFile 与 fileMentions
 */
function useDocLinks(docPath: string | undefined, onOpenFile: MarkdownPanelProps['onOpenFile']) {
  const openFile = React.useMemo(() => typeof onOpenFile !== 'function' ? undefined : (
    (path: string, options?: { line?: number }) => {
      onOpenFile(resolveDocTarget(docPath, path) ?? path, options)
    }
  ), [docPath, onOpenFile])

  const fileMentions = React.useMemo<MarkdownFileMentions | undefined>(() => {
    if (typeof onOpenFile !== 'function') return undefined
    return {
      resolve: (value: string) => {
        if (!isFilePathToken(value)) return undefined
        const target = resolveDocTarget(docPath, value)
        if (target === undefined) return undefined
        return { label: value, title: target, open: () => onOpenFile(target) }
      },
    }
  }, [docPath, onOpenFile])

  return { openFile, fileMentions }
}

/**
 * 代码围栏渲染：mermaid 走懒加载块，math 走公式块，其余走官方代码块。
 * @author ddj 2026年12月30号
 * @param fence 围栏描述
 * @returns 对应的 React 元素
 */
function renderFence(fence: FenceInfo): ReactNode {
  if (fence.lang === 'mermaid') return React.createElement(MermaidBlock, { code: fence.code })
  if (fence.lang === 'math') return React.createElement(FenceMath, { code: fence.code })
  return React.createElement(FenceCode, {
    lang: fence.lang, code: fence.code, streaming: fence.streaming, labels: MD_LABELS.code,
  })
}

/**
 * 面板内容区点击：本地图片打开图片页签，外链图片新窗口打开，其余点击忽略。
 * @author ddj 2026年12月30号
 * @param event React 点击事件
 * @param onOpenFile 打开本地文件回调
 */
function handleDocClick(event: React.MouseEvent<HTMLDivElement>, onOpenFile: MarkdownPanelProps['onOpenFile']): void {
  const target = event.target as Element | null
  if (!target || typeof target.closest !== 'function' || target.closest('a')) return
  const img = target.closest('img')
  if (!img) return
  const src = img.getAttribute('src') || ''
  const local = localImagePathOf(src)
  if (local !== undefined) {
    event.preventDefault()
    onOpenFile?.(local)
    return
  }
  if (/^https?:/i.test(src)) {
    event.preventDefault()
    openExternal(src)
  }
}

/** 预览面板 props（面板由 EditorView 装配，故用宽松形状避免跨文件类型耦合）。 */
interface MarkdownPanelProps {
  /** Markdown 原文（取自编辑器已加载内容，无需额外 RPC）。 */
  text?: string
  /** 当前 Markdown 文件的绝对路径；用于按文档目录解析相对图片与链接。 */
  docPath?: string
  /** 切回源码编辑（工具条按钮）。 */
  onToggleSource?: () => void
  /** 重新读取文件（工具条刷新按钮）。 */
  onReload?: () => void
  /** 打开 Markdown 内的本地文件链接（路径已按文档目录解析为绝对路径）。 */
  onOpenFile?: (path: string, options?: { line?: number }) => void
}

/**
 * Markdown 预览面板。
 * @author ddj 2026年09月18号 / 2026年12月30号
 * @param props 面板输入（原文、文档路径与动作回调）
 * @returns 预览面板元素
 */
export function MarkdownPanel(props: MarkdownPanelProps) {
  const text = String(props?.text ?? '')
  const docPath = typeof props?.docPath === 'string' ? props.docPath : undefined
  const onOpenFile = props?.onOpenFile
  const split = React.useMemo(() => splitFrontmatter(text), [text])
  const bodyText = split === undefined ? text : split.body
  const { openFile, fileMentions } = useDocLinks(docPath, onOpenFile)

  const pathImages = React.useMemo<MarkdownPathImages>(() => ({
    resolve: (value: string) => docImageUrl(docPath, value, document.baseURI),
  }), [docPath])

  const onDocClick = React.useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => handleDocClick(event, onOpenFile),
    [onOpenFile],
  )

  const body = hasMarkdownPrimitive
    ? React.createElement(MdProvider, { openFile, openExternalLink: openExternal, renderCode: renderFence },
        React.createElement(MdText, {
          text: bodyText, streaming: false, labels: MD_LABELS, variant: 'body',
          pathImages, fileMentions,
        }))
    : React.createElement('div', { className: 'edrv-mdview-fallback' },
        React.createElement('div', null, '当前 DSH 版本不含 Markdown 渲染原语，已降级为纯文本预览。'),
        React.createElement('pre', { className: 'edrv-mdview-pre' }, text))

  const lines = lineCountOf(text)
  return React.createElement('div', { className: 'edrv-mdview' },
    React.createElement('div', { className: 'edrv-mdview-bar' },
      React.createElement('span', { className: 'edrv-mdview-meta' }, lines + ' 行 · ' + text.length + ' 字符'),
      React.createElement('span', { style: { flex: 1 } }),
      React.createElement('button', {
        className: 'edrv-pill edrv-pill-ghost', title: '切回源码编辑',
        onClick: () => props?.onToggleSource?.(),
      }, '以源码打开'),
      React.createElement('button', {
        className: 'edrv-pill edrv-pill-ghost', title: '重新读取文件',
        onClick: () => props?.onReload?.(),
      }, '⟳ 刷新')),
    React.createElement('div', { className: 'edrv-mdview-stage' },
      React.createElement('div', { className: 'edrv-mdview-doc', onClick: onDocClick },
        split === undefined ? null : React.createElement(FrontmatterView, { source: split.source }),
        body)))
}
