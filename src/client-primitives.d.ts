/**
 * 官方 UI 原语虚拟模块的最小类型垫片（@deepseek-ai/dsh-client-ui-primitives）。
 *
 * 该模块由 DSH web 前端的 loader 在运行时提供（磁盘上没有对应包目录，官方 40+ 个
 * 客户端包同样以 require 方式消费），本垫片只声明本插件用到的成员，供 tsc 类型检查；
 * 运行时取值为 loader 注入实例。完整成员清单见官方前端产物导出表。
 * 作者 ddj 2026-09-10
 */
declare module '@deepseek-ai/dsh-client-ui-primitives' {
  /** Theme-backed input wrapper; native attributes reach input. @author ddj 2026年11月12号 */
  export const Input: import('react').ComponentType<import('react').InputHTMLAttributes<HTMLInputElement> & {
    icon?: import('react').ReactNode
  }>

  /** Compact theme-backed button; mirrors official Button.d.ts. @author ddj 2026年10月27号 */
  export const Button: import('react').ComponentType<import('react').ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'ghost' | 'outline' | 'toolbar'
    size?: 'md' | 'sm'
    icon?: import('react').ReactNode
  }>

  /** Centered body-portaled dialog; mirrors official Modal.d.ts. @author ddj 2026年10月27号 */
  export const Modal: import('react').ComponentType<{
    open: boolean
    onClose: () => void
    title: string
    description?: string
    children?: import('react').ReactNode
    footer?: import('react').ReactNode
    className?: string
    contentClassName?: string
  } & ({ headless: true; closeLabel?: never } | { headless?: false; closeLabel: string })>

  /** Anchored selectable menu; mirrors the subset used from official Menu.d.ts. @author ddj 2026年10月27号 */
  export const Menu: import('react').ComponentType<{
    open: boolean
    anchor: import('react').ReactNode
    items: readonly { id: string; label: import('react').ReactNode; disabled?: boolean }[]
    selectedId?: string
    onSelect: (id: string) => void
    onClose: () => void
    side?: 'top' | 'bottom' | 'right'
    align?: 'start' | 'end'
    portal?: boolean
    compact?: boolean
    autoFocus?: boolean
  }>

  /** 图标组件通用 props（官方 Icon* 组件与 FileTypeIcon 共用形状）。 */
  export interface EdrvIconProps {
    /** 图标边长（px）；省略时用图标自带尺寸。 */
    size?: number
    className?: string
  }

  /** 按文件名（或扩展名）分类的官方文件类型判别符（未知类型返回 'other'）。 */
  export function classifyFileType(name: string): string

  /** 官方文件类型图标：按 classifyFileType 的 kind 渲染（跟随官方主题配色）。 */
  export const FileTypeIcon: (props: EdrvIconProps & { kind: string }) => unknown

  /** 目录闭合图标（官方文件树同款）。 */
  export const IconFolderClose16: (props: EdrvIconProps) => unknown
  /** 目录展开图标（官方文件树同款）。 */
  export const IconFolderOpen16: (props: EdrvIconProps) => unknown
  /** 目录轮廓图标（活动栏「文件管理」）。 */
  export const IconFolderOpenOutline16: (props: EdrvIconProps) => unknown
  /** 刷新图标（面板工具条）。 */
  export const IconRefreshOutline16: (props: EdrvIconProps) => unknown
  /** 搜索图标（活动栏「搜索」）。 */
  export const IconSearchOutline16: (props: EdrvIconProps) => unknown
  /** 列表+笔图标（活动栏「规则」）。 */
  export const IconListPenOutline16: (props: EdrvIconProps) => unknown
  /** 代码图标（活动栏「大纲」）。 */
  export const IconCodeOutline16: (props: EdrvIconProps) => unknown

  /** 代码块复制按钮文案（MarkdownText 的 labels.code）。 */
  export interface MarkdownCodeLabels {
    /** 复制按钮空闲态文案。 */
    copyLabel: string
    /** 复制后确认窗口期文案。 */
    copiedLabel: string
  }

  /** Markdown 渲染的本地化 chrome（labels 引用须稳定，否则流式渲染缓存失效）。 */
  export interface MarkdownLabels {
    code: MarkdownCodeLabels
    /** 脚注段落标题。 */
    footnotes: string
  }

  /** 本地图片路径解析器：把作者写的图片目标换成可显示的绝对 URL。 */
  export interface MarkdownPathImages {
    /**
     * 解析一个图片目标。
     * @author ddj 2026年12月30号
     * @param value Markdown 原文里的图片目标
     * @returns 可显示的绝对 URL；无法解析时返回 undefined（原语退回替代文字）
     */
    resolve(value: string): string | undefined
  }

  /** 行内代码文件链接解析器：把作者写的文件路径 token 换成可点击的打开动作。 */
  export interface MarkdownFileMentions {
    /**
     * 解析一个行内代码 token。
     * @author ddj 2026年12月30号
     * @param value 行内代码原文
     * @returns 链接打开动作与展示信息；不是文件路径时返回 undefined
     */
    resolve(value: string): {
      open: () => void
      label: string
      title: string
      contextMenuProps?: Record<string, unknown>
    } | undefined
  }

  /** 代码围栏描述：传给 renderCode 回调的最终语言与内容。 */
  export interface MarkdownDelegateFenceInfo {
    /** 语言名（小写，已截断到第一个非字母数字字符）。 */
    lang: string
    /** 围栏正文（不含末尾换行）。 */
    code: string
    /** 仍在流式增长。 */
    streaming: boolean
    /** 围栏信息串里语言之后的元数据。 */
    meta?: string
  }

  /** 代码围栏渲染组件：交给 renderCode 委托时用于 math 之外的所有围栏兜底。 */
  export const FenceCodeBlock: import('react').ComponentType<{
    lang?: string
    code: string
    streaming: boolean
    labels: MarkdownCodeLabels
    diff?: boolean
  }>

  /** math 围栏渲染组件：渲染块级 TeX 公式。 */
  export const FenceMathBlock: import('react').ComponentType<{ code: string }>

  /**
   * Markdown 渲染原语（GFM + KaTeX；raw HTML 与不安全协议被禁用）。
   * `streaming: false` 走一次性完整解析；`variant: 'body'` 为文档级排版。
   * `pathImages` 把本地图片目标换成可显示地址；`fileMentions` 让行内代码里的文件路径可点。
   * 旧版 DSH 可能无此导出，调用方须做 typeof 守卫并降级。
   */
  export const MarkdownText: (props: {
    text: string
    streaming?: boolean
    labels: MarkdownLabels
    variant?: 'body' | 'compact'
    pathImages?: MarkdownPathImages
    fileMentions?: MarkdownFileMentions
  }) => unknown

  /** Markdown 导航作用域：普通外链、本地文件链接与代码围栏的打开/渲染能力（不提供则保持原生/纯文本）。 */
  export function MarkdownDelegateProvider(props: {
    children?: unknown
    openExternalLink?: (href: string) => void
    openFile?: (path: string, options?: { line?: number }) => void
    renderCode?: (fence: MarkdownDelegateFenceInfo) => unknown
  }): unknown
}
