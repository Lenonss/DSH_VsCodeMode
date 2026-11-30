/**
 * dsh-vscode-mode client — UI 原语图标跨版本出口（消费方导出名保持 ≤0.1.6 旧名）。
 * 背景：DSH 0.1.7 图标命名重构——`Icon<Name>16`（0.1.6 及更旧）→
 * `Icon<Name>Regular/Medium`（0.1.7+，size 参数化 + 双笔画档），旧名在 0.1.7
 * 全树已不存在（整树 grep 实证）。解析策略：namespace import 属性探测，旧名优先
 * （现网 0.1.6）→ 新名次之（0.1.7+）→ 皆缺走通用占位（第三态不炸渲染）；
 * 打包期 external 不校验成员存在性，两代运行时均稳（能力探测，不做版本判定）。
 * 调用点零语义变化：导出名与旧垫片一致，仅改 import 来源。
 * @author ddj 2026年09月22号
 */
import React from 'react'
import * as primitives from '@deepseek-ai/dsh-client-ui-primitives'
import { classifyFileType, FileTypeIcon } from '@deepseek-ai/dsh-client-ui-primitives'
import type { EdrvIconProps } from '@deepseek-ai/dsh-client-ui-primitives'

/** 图标组件形状（与垫片 EdrvIconProps 兼容）。 */
type IconComponent = (props: EdrvIconProps) => unknown

/**
 * 通用占位图标（两代皆缺的第三态兜底：空态方框，不抛错不白屏）。
 * @author ddj 2026年09月22号
 * @param props 图标 props（size/className 透传）
 * @returns React 元素
 */
function fallbackIcon(props: EdrvIconProps): unknown {
  return React.createElement('svg', {
    width: props.size ?? 16,
    height: props.size ?? 16,
    viewBox: '0 0 16 16',
    className: props.className,
    'aria-hidden': true,
    focusable: false,
  }, React.createElement('rect', {
    x: 3.5, y: 3.5, width: 9, height: 9, rx: 2,
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.2, opacity: 0.45,
  }))
}

/**
 * 按候选名序列解析图标组件（首个存在的函数命中；皆缺返回占位）。
 * @author ddj 2026年09月22号
 * @param names 候选导出名（旧名在前、新名在后）
 * @returns 图标组件
 */
function iconOf(...names: string[]): IconComponent {
  const table = primitives as unknown as Record<string, unknown>
  for (const name of names) {
    const hit = table[name]
    if (typeof hit === 'function') return hit as IconComponent
  }
  return fallbackIcon
}

// 两代语义等价的图标对（旧名 → 0.1.7 Regular 档；Medium 档不用于本插件 16px 场景）
/** 目录闭合图标（官方文件树同款）。 */
export const IconFolderClose16 = iconOf('IconFolderClose16', 'IconFolderCloseRegular')
/** 目录展开图标（官方文件树同款）。 */
export const IconFolderOpen16 = iconOf('IconFolderOpen16', 'IconFolderOpenRegular')
/** 目录轮廓图标（活动栏「文件管理」）。 */
export const IconFolderOpenOutline16 = iconOf('IconFolderOpenOutline16', 'IconFolderOpenOutlineRegular')
/** 刷新图标（面板工具条）。 */
export const IconRefreshOutline16 = iconOf('IconRefreshOutline16', 'IconRefreshOutlineRegular')
/** 搜索图标（活动栏「搜索」）。 */
export const IconSearchOutline16 = iconOf('IconSearchOutline16', 'IconSearchOutlineRegular')
/** 列表+笔图标（活动栏「规则」）。 */
export const IconListPenOutline16 = iconOf('IconListPenOutline16', 'IconListPenOutlineRegular')
/** 代码图标（活动栏「大纲」）。 */
export const IconCodeOutline16 = iconOf('IconCodeOutline16', 'IconCodeOutlineRegular')
/** 分支图标（SVN 面板）。 */
export const IconBranchOutline16 = iconOf('IconBranchOutline16', 'IconBranchOutlineRegular')

//region 设置页签图标

/**
 * 页签图标工厂：本地线性 SVG，不依赖宿主图标命名，跨 DSH 版本渲染一致。
 * @author ddj 2026年11月30号
 * @param shapes 16×16 视口内的路径元素构造器
 * @returns 图标组件
 */
function tabIcon(shapes: () => React.ReactNode): IconComponent {
  return (props: EdrvIconProps) => React.createElement('svg', {
    width: props.size ?? 13,
    height: props.size ?? 13,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.3,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    className: props.className,
    'aria-hidden': true,
    focusable: false,
  }, shapes())
}

/** 设置页签「通用」：三条带滑块的档位线。 */
export const IconTabGeneral = tabIcon(() => React.createElement(React.Fragment, null,
  React.createElement('path', { key: 'rail', d: 'M2.5 4.5h11M2.5 8h11M2.5 11.5h11' }),
  React.createElement('circle', { key: 'a', cx: 5.4, cy: 4.5, r: 1.5 }),
  React.createElement('circle', { key: 'b', cx: 10.6, cy: 8, r: 1.5 }),
  React.createElement('circle', { key: 'c', cx: 6.6, cy: 11.5, r: 1.5 })))

/** 设置页签「编辑器」：笔尖。 */
export const IconTabEditor = tabIcon(() => React.createElement(React.Fragment, null,
  React.createElement('path', { key: 'body', d: 'M10.6 2.9l2.5 2.5-7 7-3.2.7.7-3.2z' }),
  React.createElement('path', { key: 'tip', d: 'M9.3 4.2l2.5 2.5' })))

/** 设置页签「集成」：两个咬合的插头环。 */
export const IconTabIntegration = tabIcon(() => React.createElement(React.Fragment, null,
  React.createElement('path', { key: 'left', d: 'M6.4 3.2L4.1 5.5a2.6 2.6 0 003.7 3.7l1-1' }),
  React.createElement('path', { key: 'right', d: 'M9.6 12.8l2.3-2.3a2.6 2.6 0 00-3.7-3.7l-1 1' })))

/** 设置页签「MCP」：立方体。 */
export const IconTabMcp = tabIcon(() => React.createElement(React.Fragment, null,
  React.createElement('path', { key: 'box', d: 'M8 2.2l4.8 2.7v5.4L8 13l-4.8-2.7V4.9z' }),
  React.createElement('path', { key: 'seam', d: 'M3.4 5l4.6 2.6 4.6-2.6M8 7.6V13' })))

/** 设置页签「语言与 AI」：一对代码尖括号。 */
export const IconTabLanguage = tabIcon(() => React.createElement(React.Fragment, null,
  React.createElement('path', { key: 'left', d: 'M6.2 4.6L3 8l3.2 3.4' }),
  React.createElement('path', { key: 'right', d: 'M9.8 4.6L13 8l-3.2 3.4' })))

/** 设置页签「诊断」：心跳折线。 */
export const IconTabDiag = tabIcon(() => React.createElement(React.Fragment, null,
  React.createElement('path', { key: 'pulse', d: 'M2.4 8.4h2.5l1.4-3.3 2.2 6.4 1.5-3.1h3.6' })))

//endregion

// 两代同名存活的原语：直通再导出（0.1.6/0.1.7 实证均在）
export { FileTypeIcon, classifyFileType } from '@deepseek-ai/dsh-client-ui-primitives'

/** 文件图标元素缓存上限（文件类型数远小于此；超限整体重置，防异常分类值把表撑爆）。 */
const FILE_ICON_CACHE_MAX = 64
/** 类型 → 图标元素（同一类型复用同一元素实例，全量渲染的清单不会每帧重建 4000 个节点）。 */
const fileIconCache = new Map<string, React.ReactElement | null>()
/** 目录图标元素（闭合/展开各一份，理由同上）。 */
const dirIconCache = new Map<string, React.ReactElement>()

/**
 * 目录图标元素（官方 IconFolderClose16/Open16，与文件树同一套原语）。
 * @author ddj 2026年09月10号 / 2026年11月23号
 * @param isOpen 目录是否展开（窗口行恒为闭合）
 * @returns 图标元素；原语缺失返回 null
 */
export function dirIconEl(isOpen = false): React.ReactElement | null {
  const Icon = isOpen ? IconFolderOpen16 : IconFolderClose16
  if (typeof Icon !== 'function') return null
  const cached = dirIconCache.get(isOpen ? 'open' : 'close')
  if (cached) return cached
  // 与 fileIconEl 同法：图标是纯函数组件，直接调用并收窄返回类型（createElement 重载不认 unknown）。
  const el = Icon({ size: 16, className: 'edrv-tree-icon' }) as React.ReactElement
  dirIconCache.set(isOpen ? 'open' : 'close', el)
  return el
}

/**
 * 文件图标元素（官方 FileTypeIcon + classifyFileType 分类，未知类型为 other）。
 * 文件树、SVN 变更行与提交/更新窗口共用；元素按分类缓存，重复渲染不重建。
 * @author ddj 2026年09月23号 / 2026年11月23号
 * @param name 文件名（含扩展名；目录由调用方走目录图标）
 * @returns 图标元素；原语缺失或分类异常返回 null
 */
export function fileIconEl(name: string): React.ReactElement | null {
  if (typeof FileTypeIcon !== 'function' || typeof classifyFileType !== 'function') return null
  let kind: ReturnType<typeof classifyFileType>
  try {
    kind = classifyFileType(String(name ?? ''))
  } catch (error) {
    return null
  }
  const cacheKey = String(kind)
  if (fileIconCache.has(cacheKey)) return fileIconCache.get(cacheKey) ?? null
  let el: React.ReactElement | null = null
  try {
    // FileTypeIcon 签名为 (props) => ReactNode（非 ReactElement），createElement 重载不认——
    // 纯函数组件直接调用并收窄返回类型（与 FileExplorer 原 createElement 等效）。
    el = FileTypeIcon({ kind, size: 16, className: 'edrv-tree-icon' }) as React.ReactElement
  } catch (error) {
    el = null
  }
  if (fileIconCache.size >= FILE_ICON_CACHE_MAX) fileIconCache.clear()
  fileIconCache.set(cacheKey, el)
  return el
}

/**
 * 条目图标分派：目录 → 文件夹图标，文件 → 官方类型图标。
 * @author ddj 2026年11月23号
 * @param path 条目路径（取末段做扩展名分类；目录不参与分类）
 * @param isDir 是否目录（调用方用 SVN 判型结果决定）
 * @returns 图标元素；原语缺失返回 null
 */
export function entryIconEl(path: string, isDir: boolean): React.ReactElement | null {
  if (isDir) return dirIconEl(false)
  return fileIconEl(String(path ?? '').split(/[\\/]/).pop() || '')
}
