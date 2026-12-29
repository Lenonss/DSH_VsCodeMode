/**
 * dsh-vscode-mode client — 图片文件判定、data URL 组装与查看位置计算（编辑区图片预览用）。
 * 纯函数、无 DOM 依赖，便于单测；MIME 表收敛在 shared/rpc.ts（host base64 响应同源）；
 * 查看位置按「会话 + 路径」记忆，EditorView 卸载清空、不持久化。
 * @author ddj 2026年09月08号 / 2026年12月29号
 */
import { IMAGE_MIME } from '../shared/rpc.js'

/** 可预览的图片扩展名集合（小写、无点）。 */
const IMAGE_EXT_SET: Set<string> = new Set(Object.keys(IMAGE_MIME))

/** 图片原始尺寸（像素）。 */
export interface ImageSize {
  w: number
  h: number
}

/** 预览区可用尺寸（像素）。 */
export interface ViewportSize {
  w: number
  h: number
}

/** 图片查看位置；centerX/centerY 是预览区中心对应的图片像素坐标。 */
export interface ImageView {
  mode: 'fit' | 'manual'
  zoom: number
  centerX: number
  centerY: number
}

/**
 * 判断路径是否为可预览的图片文件（取 basename 扩展名，大小写不敏感）。
 * @author ddj 2026年09月08号
 * @param path 文件路径（`/` 或 `\` 分隔均可）
 * @returns 是否图片文件
 */
export function isImagePath(path: string): boolean {
  const base = String(path || '').split(/[\\/]/).pop() || ''
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return false
  return IMAGE_EXT_SET.has(base.slice(dot + 1).toLowerCase())
}

/**
 * 判断路径是否为 SVG 文件（唯一提供「以文本打开」切换的图片格式）。
 * @author ddj 2026年09月08号
 * @param path 文件路径（`/` 或 `\` 分隔均可）
 * @returns 是否 SVG
 */
export function isSvgPath(path: string): boolean {
  const base = String(path || '').split(/[\\/]/).pop() || ''
  const dot = base.lastIndexOf('.')
  return dot > 0 && base.slice(dot + 1).toLowerCase() === 'svg'
}

/**
 * base64 文本 → 可直接赋给 `<img src>` 的 data URL。
 * @author ddj 2026年09月08号
 * @param base64 base64 文本（不含 data: 前缀）
 * @param mime MIME 类型（host edrv.read base64 响应携带）
 * @returns data URL 字符串
 */
export function dataUrlOf(base64: string, mime: string): string {
  return 'data:' + (mime || 'application/octet-stream') + ';base64,' + base64
}

/** 图片缩放下限（5%）。 */
export const ZOOM_MIN = 0.05

/** 图片缩放上限（3200%）。 */
export const ZOOM_MAX = 32

/** 按钮和快捷键使用的缩放档位。 */
export const ZOOM_STOPS: readonly number[] = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32]

/** 适应窗口时图片四周保留的间距（像素）。 */
export const VIEW_PADDING = 16

/** 滚轮每单位 deltaY 的缩放系数。 */
const WHEEL_ZOOM_RATE = 0.0015

/** 100% 判定的容差。 */
const ACTUAL_EPSILON = 0.005

/** 查看位置记忆表：键 = zoomKeyOf(会话, 路径)。 */
const viewMem: Map<string, ImageView> = new Map()

/**
 * 图片缩放收敛：clamp 到 5%–3200%，保留四位小数消除浮点噪声。
 * @author ddj 2026年12月29号
 * @param zoom 目标缩放（非有限数值按 100% 处理）
 * @returns 收敛后的缩放比例
 */
export function clampZoom(zoom: number): number {
  return clampZoomAt(zoom, ZOOM_MIN)
}

/**
 * 按指定下限收敛缩放；超大图适应窗口可能低于 5%，手动缩放仍以该适应比例为下限。
 * @author ddj 2026年12月29号
 * @param zoom 目标缩放
 * @param minZoom 本次允许的最小比例
 * @returns 收敛后的缩放比例
 */
function clampZoomAt(zoom: number, minZoom: number): number {
  const value = Number.isFinite(zoom) ? zoom : 1
  const lower = Math.max(0.0001, Math.min(ZOOM_MIN, Number.isFinite(minZoom) ? minZoom : ZOOM_MIN))
  if (value <= lower) return lower
  if (value >= ZOOM_MAX) return ZOOM_MAX
  return Math.round(value * 10000) / 10000
}

/**
 * 计算适应窗口的缩放比例：等比缩小到预览区内，小图不放大。
 * @author ddj 2026年12月29号
 * @param image 图片原始尺寸
 * @param viewport 预览区尺寸
 * @param padding 四周间距（像素）
 * @returns 适应比例；尺寸无效时按 100% 处理
 */
export function fitZoomOf(image: ImageSize, viewport: ViewportSize, padding = VIEW_PADDING): number {
  if (!(image.w > 0 && image.h > 0 && viewport.w > 0 && viewport.h > 0)) return 1
  const availableW = Math.max(1, viewport.w - padding * 2)
  const availableH = Math.max(1, viewport.h - padding * 2)
  const fit = Math.min(1, availableW / image.w, availableH / image.h)
  return Math.max(0.0001, fit)
}

/**
 * 生成适应窗口的查看位置（图片居中）。
 * @author ddj 2026年12月29号
 * @param image 图片原始尺寸
 * @param viewport 预览区尺寸
 * @param padding 四周间距（像素）
 * @returns 适应状态
 */
export function fitViewOf(image: ImageSize, viewport: ViewportSize, padding = VIEW_PADDING): ImageView {
  return {
    mode: 'fit',
    zoom: fitZoomOf(image, viewport, padding),
    centerX: Math.max(0, image.w) / 2,
    centerY: Math.max(0, image.h) / 2,
  }
}

/**
 * 把画面中心收回到可见范围：比预览区大时不留空白，较小时在该方向居中。
 * @author ddj 2026年12月29号
 * @param view 待收敛的查看位置
 * @param image 图片原始尺寸
 * @param viewport 预览区尺寸
 * @returns 收敛后的查看位置
 */
export function clampCenter(view: ImageView, image: ImageSize, viewport: ViewportSize): ImageView {
  if (view.mode === 'fit' || !(image.w > 0 && image.h > 0 && viewport.w > 0 && viewport.h > 0)) return view

  const width = image.w * view.zoom
  const height = image.h * view.zoom
  let centerX = view.centerX
  let centerY = view.centerY
  if (width <= viewport.w) {
    centerX = image.w / 2
  } else {
    const half = viewport.w / (2 * view.zoom)
    centerX = Math.min(image.w - half, Math.max(half, centerX))
  }
  if (height <= viewport.h) {
    centerY = image.h / 2
  } else {
    const half = viewport.h / (2 * view.zoom)
    centerY = Math.min(image.h - half, Math.max(half, centerY))
  }
  return { ...view, centerX, centerY }
}

/**
 * 围绕预览区内的指定位置缩放，保持该位置下的图片像素不移动。
 * @author ddj 2026年12月29号
 * @param view 当前查看位置
 * @param targetZoom 目标缩放比例
 * @param image 图片原始尺寸
 * @param viewport 预览区尺寸
 * @param anchorX 缩放锚点的横坐标（相对预览区左边）
 * @param anchorY 缩放锚点的纵坐标（相对预览区上边）
 * @returns 手动缩放状态；锚点靠近边缘时位置会收回到可见范围
 */
export function zoomViewAt(
  view: ImageView,
  targetZoom: number,
  image: ImageSize,
  viewport: ViewportSize,
  anchorX: number,
  anchorY: number,
): ImageView {
  if (!(image.w > 0 && image.h > 0 && viewport.w > 0 && viewport.h > 0)) return view

  const oldZoom = view.mode === 'fit' ? fitZoomOf(image, viewport) : view.zoom
  const nextZoom = clampZoomAt(targetZoom, Math.min(ZOOM_MIN, fitZoomOf(image, viewport)))
  const dx = anchorX - viewport.w / 2
  const dy = anchorY - viewport.h / 2
  const imageX = view.centerX + dx / oldZoom
  const imageY = view.centerY + dy / oldZoom
  return clampCenter({
    mode: 'manual',
    zoom: nextZoom,
    centerX: imageX - dx / nextZoom,
    centerY: imageY - dy / nextZoom,
  }, image, viewport)
}

/**
 * 按屏幕像素移动画面内容（拖动或方向键平移），并收回到边界内。
 * @author ddj 2026年12月29号
 * @param view 当前查看位置
 * @param image 图片原始尺寸
 * @param viewport 预览区尺寸
 * @param shiftX 内容横向位移（正值向右）
 * @param shiftY 内容纵向位移（正值向下）
 * @returns 平移后的查看位置；适应状态不移动
 */
export function moveViewBy(
  view: ImageView,
  image: ImageSize,
  viewport: ViewportSize,
  shiftX: number,
  shiftY: number,
): ImageView {
  if (view.mode === 'fit') return view
  return clampCenter({
    ...view,
    centerX: view.centerX - shiftX / view.zoom,
    centerY: view.centerY - shiftY / view.zoom,
  }, image, viewport)
}

/**
 * 预览区尺寸变化后重算查看位置：适应状态重新适配，手动状态保持比例和中心并收回边界。
 * @author ddj 2026年12月29号
 * @param view 原查看位置
 * @param image 图片原始尺寸
 * @param viewport 新预览区尺寸
 * @returns 调整后的查看位置
 */
export function resizeView(view: ImageView, image: ImageSize, viewport: ViewportSize): ImageView {
  if (view.mode === 'fit') return fitViewOf(image, viewport)
  return clampCenter(view, image, viewport)
}

/**
 * 双击切换：适应 ↔ 100%；适应本身已是 100% 时放大到 200%，其他手动比例先回到 100%。
 * @author ddj 2026年12月29号
 * @param view 当前查看位置
 * @param image 图片原始尺寸
 * @param viewport 预览区尺寸
 * @param anchorX 双击位置横坐标（相对预览区左边）
 * @param anchorY 双击位置纵坐标（相对预览区上边）
 * @returns 切换后的查看位置
 */
export function toggleDetailView(
  view: ImageView,
  image: ImageSize,
  viewport: ViewportSize,
  anchorX: number,
  anchorY: number,
): ImageView {
  if (view.mode === 'fit') {
    const target = Math.abs(view.zoom - 1) < ACTUAL_EPSILON ? 2 : 1
    return zoomViewAt(view, target, image, viewport, anchorX, anchorY)
  }
  if (Math.abs(view.zoom - 1) < ACTUAL_EPSILON) return fitViewOf(image, viewport)
  return zoomViewAt(view, 1, image, viewport, anchorX, anchorY)
}

/**
 * 滚轮或触控板捏合后的目标缩放；连续变化，不受档位限制。
 * @author ddj 2026年12月29号
 * @param zoom 当前缩放比例
 * @param deltaY 归一化后的滚动量（正数缩小，负数放大）
 * @param minZoom 本次允许的最小比例（缺省 5%；超大图可传实际适应比例）
 * @returns 收敛后的目标缩放
 */
export function wheelZoomOf(zoom: number, deltaY: number, minZoom = ZOOM_MIN): number {
  const base = Number.isFinite(zoom) ? zoom : 1
  const delta = Number.isFinite(deltaY) ? deltaY : 0
  return clampZoomAt(base * Math.exp(-delta * WHEEL_ZOOM_RATE), minZoom)
}

/**
 * 查找当前比例相邻的缩放档位。
 * @author ddj 2026年12月29号
 * @param zoom 当前缩放比例
 * @param dir 方向：小于 0 取更小档位，否则取更大档位
 * @returns 相邻档位；已到尽头时为 undefined
 */
export function zoomStopOf(zoom: number, dir: number): number | undefined {
  if (!Number.isFinite(zoom)) return undefined
  if (dir < 0) {
    for (let index = ZOOM_STOPS.length - 1; index >= 0; index -= 1) {
      if (ZOOM_STOPS[index] < zoom - 0.001) return ZOOM_STOPS[index]
    }
    return undefined
  }
  return ZOOM_STOPS.find((stop) => stop > zoom + 0.001)
}

/**
 * 工具条上的缩放文案：适应状态带标记并显示实际比例，手动状态显示百分比。
 * @author ddj 2026年12月29号
 * @param view 当前查看位置
 * @returns 显示文本
 */
export function zoomLabelOf(view: ImageView): string {
  const percent = Math.round(view.zoom * 100) + '%'
  return view.mode === 'fit' ? '适应 · ' + percent : percent
}

/**
 * 页签查看位置记忆键（会话 + 路径；NUL 分隔，防止两段拼接撞键）。
 * @author ddj 2026年09月22号 / 2026年12月29号
 * @param sessionId 会话 id
 * @param path 图片路径
 * @returns 记忆键
 */
export function zoomKeyOf(sessionId: string | null | undefined, path: string | null | undefined): string {
  return String(sessionId ?? '') + '\u0000' + String(path ?? '')
}

/**
 * 写入页签查看位置记忆（会话级生命周期，不进 localStorage）。
 * @author ddj 2026年12月29号
 * @param key zoomKeyOf 产出的记忆键
 * @param view 查看位置
 */
export function rememberView(key: string, view: ImageView): void {
  viewMem.set(key, { ...view })
}

/**
 * 读取页签查看位置记忆。
 * @author ddj 2026年12月29号
 * @param key zoomKeyOf 产出的记忆键
 * @returns 查看位置副本；无记忆返回 null
 */
export function recallView(key: string): ImageView | null {
  const saved = viewMem.get(key)
  return saved ? { ...saved } : null
}

/**
 * 清空全部页签查看位置记忆（EditorView 卸载时调用）。
 * @author ddj 2026年12月29号
 */
export function clearViewMem(): void {
  viewMem.clear()
}
