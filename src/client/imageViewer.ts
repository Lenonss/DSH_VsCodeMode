/**
 * dsh-vscode-mode client — 编辑区图片查看器：工具栏、画布、缩放、拖动与键盘操作。
 * 查看位置统一由 imagePreview 的纯函数计算；控制器只负责把状态写到 DOM 和监听输入。
 * @author ddj 2026年12月29号
 */
import {
  clampCenter,
  fitViewOf,
  fitZoomOf,
  moveViewBy,
  recallView,
  rememberView,
  resizeView,
  toggleDetailView,
  wheelZoomOf,
  zoomKeyOf,
  zoomLabelOf,
  zoomStopOf,
  zoomViewAt,
  ZOOM_MAX,
  ZOOM_MIN,
  type ImageSize,
  type ImageView,
  type ViewportSize,
} from './imagePreview.js'

/** 图片查看器挂载选项。 */
export interface ImageViewerOptions {
  src: string
  path: string
  sessionId: string
  showTextToggle?: boolean
  onSize?: (size: ImageSize) => void
  onError?: () => void
  onReload?: () => void
  onToggleText?: () => void
}

/** 图片查看器销毁与就绪检查句柄。 */
export interface ImageViewerHandle {
  destroy(): void
  isReady(): boolean
}

interface DragState {
  id: number
  startX: number
  startY: number
  centerX: number
  centerY: number
}

/**
 * 创建工具条按钮。
 * @author ddj 2026年12月29号
 * @param text 按钮文字
 * @param title 提示与无障碍名称
 * @param className 样式类
 * @param onClick 点击回调
 * @returns 按钮元素
 */
function makeButton(text: string, title: string, className: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  button.textContent = text
  button.title = title
  button.setAttribute('aria-label', title)
  button.addEventListener('click', onClick)
  return button
}

/**
 * 把图片查看器挂载到编辑区节点。
 * @author ddj 2026年12月29号
 * @param host 编辑区节点
 * @param options 图片地址、路径与状态回调
 * @returns 销毁与就绪检查句柄
 */
export function createImageViewer(host: HTMLElement, options: ImageViewerOptions): ImageViewerHandle {
  const key = zoomKeyOf(options.sessionId, options.path)
  const root = document.createElement('div')
  root.className = 'edrv-imgview'
  const bar = document.createElement('div')
  bar.className = 'edrv-imgview-bar'
  const meta = document.createElement('span')
  meta.className = 'edrv-imgview-meta'
  meta.textContent = '…'
  const spacer = document.createElement('span')
  spacer.className = 'edrv-imgview-spacer'
  const zoomLabel = document.createElement('span')
  zoomLabel.className = 'edrv-imgview-zoom'
  zoomLabel.textContent = '适应'
  const stage = document.createElement('div')
  stage.className = 'edrv-imgview-stage'
  stage.tabIndex = 0
  stage.setAttribute('role', 'group')
  stage.setAttribute('aria-label', '图片预览：滚轮缩放，放大后拖动，双击切换大小')
  const image = document.createElement('img')
  image.className = 'edrv-imgview-img'
  image.alt = options.path || ''
  image.draggable = false

  let stageW = 0
  let stageH = 0
  let size: ImageSize | null = null
  let view: ImageView | null = null
  let drag: DragState | null = null
  let ready = false
  let disposed = false
  let rafId = 0
  let animTimer: number | undefined
  const saved = recallView(key)

  /** @author ddj 2026年12月29号 @returns 当前预览区尺寸。 */
  function viewport(): ViewportSize {
    return { w: stageW, h: stageH }
  }

  /** @author ddj 2026年12月29号 @returns 当前允许的最小缩放（超大图的适应比例可能低于 5%）。 */
  function minZoom(): number {
    return size ? Math.min(ZOOM_MIN, fitZoomOf(size, viewport())) : ZOOM_MIN
  }

  /** @author ddj 2026年12月29号 @returns 当前画面是否超出预览区。 */
  function overflows(): boolean {
    return Boolean(size && view && (size.w * view.zoom > stageW + 0.5 || size.h * view.zoom > stageH + 0.5))
  }

  /** @author ddj 2026年12月29号 清除平滑过渡与待执行定时器。 */
  function cancelAnim(): void {
    if (animTimer !== undefined) {
      window.clearTimeout(animTimer)
      animTimer = undefined
    }
    image.classList.remove('edrv-imgview-anim')
  }

  /** @author ddj 2026年12月29号 为按钮、键盘和双击启用一次短过渡。 */
  function animateOnce(): void {
    cancelAnim()
    image.classList.add('edrv-imgview-anim')
    animTimer = window.setTimeout(() => {
      animTimer = undefined
      image.classList.remove('edrv-imgview-anim')
    }, 180)
  }

  /** @author ddj 2026年12月29号 把当前查看位置写到图片样式与工具条。 */
  function render(): void {
    if (!size || !view || !(stageW > 0 && stageH > 0)) return
    const width = size.w * view.zoom
    const height = size.h * view.zoom
    const x = stageW / 2 - view.centerX * view.zoom
    const y = stageH / 2 - view.centerY * view.zoom
    image.style.width = width + 'px'
    image.style.height = height + 'px'
    image.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
    stage.classList.toggle('edrv-imgview-pannable', overflows() && drag === null)
    zoomLabel.textContent = zoomLabelOf(view)
    fitButton.setAttribute('aria-pressed', String(view.mode === 'fit'))
    outButton.disabled = view.zoom <= minZoom() + 0.000001
    inButton.disabled = view.zoom >= ZOOM_MAX - 0.000001
  }

  /** @author ddj 2026年12月29号 按帧合并拖动期间的样式更新。 */
  function scheduleRender(): void {
    if (rafId) return
    rafId = window.requestAnimationFrame(() => {
      rafId = 0
      render()
    })
  }

  /**
   * 提交查看位置并写入页签记忆。
   * @author ddj 2026年12月29号
   * @param next 新查看位置
   * @param animate 是否启用短过渡
   */
  function setView(next: ImageView, animate: boolean): void {
    if (disposed) return
    view = next
    rememberView(key, next)
    if (animate) animateOnce()
    else cancelAnim()
    render()
  }

  /** @author ddj 2026年12月29号 重新读取预览区尺寸并收敛查看位置。 */
  function measure(): void {
    if (disposed) return
    const width = stage.clientWidth
    const height = stage.clientHeight
    if (!(width > 0 && height > 0)) return
    stageW = width
    stageH = height
    if (!size) return
    const current = view ?? saved
    view = current ? resizeView(current, size, viewport()) : fitViewOf(size, viewport())
    rememberView(key, view)
    cancelAnim()
    render()
  }

  /** @author ddj 2026年12月29号 图片解码完成后读取原始尺寸并恢复查看位置。 */
  function onImageLoad(): void {
    if (disposed) return
    const width = image.naturalWidth
    const height = image.naturalHeight
    if (!(width > 0 && height > 0)) {
      onImageError()
      return
    }
    size = { w: width, h: height }
    ready = true
    meta.textContent = width + '×' + height
    options.onSize?.({ w: width, h: height })
    measure()
  }

  /** @author ddj 2026年12月29号 图片解码失败时停止手势并交给编辑器显示重试。 */
  function onImageError(): void {
    if (disposed) return
    ready = false
    drag = null
    stage.classList.remove('edrv-imgview-dragging')
    cancelAnim()
    options.onError?.()
  }

  /** @author ddj 2026年12月29号 以预览区中心为锚点按档位放大。 */
  function zoomIn(): void {
    if (!view || !size) return
    const stop = zoomStopOf(view.zoom, 1)
    if (stop === undefined) return
    setView(zoomViewAt(view, stop, size, viewport(), stageW / 2, stageH / 2), true)
  }

  /** @author ddj 2026年12月29号 以预览区中心为锚点按档位缩小。 */
  function zoomOut(): void {
    if (!view || !size) return
    const stop = zoomStopOf(view.zoom, -1)
    const lower = minZoom()
    const target = stop ?? (view.zoom <= ZOOM_MIN + 0.000001 && view.zoom > lower + 0.000001 ? lower : undefined)
    if (target === undefined) return
    setView(zoomViewAt(view, target, size, viewport(), stageW / 2, stageH / 2), true)
  }

  /** @author ddj 2026年12月29号 回到适应窗口。 */
  function fitCurrent(): void {
    if (!size) return
    setView(fitViewOf(size, viewport()), true)
  }

  /** @author ddj 2026年12月29号 回到 100% 实际大小。 */
  function actualSize(): void {
    if (!view || !size) return
    setView(zoomViewAt(view, 1, size, viewport(), stageW / 2, stageH / 2), true)
  }

  /**
   * 滚轮或触控板捏合：围绕指针缩放。
   * @author ddj 2026年12月29号
   * @param event 滚轮事件
   */
  function onWheel(event: WheelEvent): void {
    if (!view || !size) return
    event.preventDefault()
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stageH : event.deltaY
    const rect = stage.getBoundingClientRect()
    const nextZoom = wheelZoomOf(view.zoom, unit, minZoom())
    setView(zoomViewAt(view, nextZoom, size, viewport(), event.clientX - rect.left, event.clientY - rect.top), false)
  }

  /**
   * 开始拖动：只有画面超出预览区且按下主键时生效。
   * @author ddj 2026年12月29号
   * @param event 指针事件
   */
  function onPointerDown(event: PointerEvent): void {
    if (!view || !size) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    stage.focus({ preventScroll: true })
    if (!overflows()) return
    cancelAnim()
    drag = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      centerX: view.centerX,
      centerY: view.centerY,
    }
    try {
      stage.setPointerCapture(event.pointerId)
    } catch {
      /* 合成事件或已释放的指针没有捕获，仍由预览区自身接收移动。 */
    }
    stage.classList.add('edrv-imgview-dragging')
  }

  /**
   * 拖动期间按指针位移更新画面中心。
   * @author ddj 2026年12月29号
   * @param event 指针事件
   */
  function onPointerMove(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.id || !view || !size) return
    const shiftX = event.clientX - drag.startX
    const shiftY = event.clientY - drag.startY
    view = clampCenter({
      ...view,
      centerX: drag.centerX - shiftX / view.zoom,
      centerY: drag.centerY - shiftY / view.zoom,
    }, size, viewport())
    rememberView(key, view)
    scheduleRender()
  }

  /**
   * 结束拖动并提交最终位置。
   * @author ddj 2026年12月29号
   * @param event 指针事件
   */
  function onPointerEnd(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.id) return
    drag = null
    stage.classList.remove('edrv-imgview-dragging')
    try {
      if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId)
    } catch {
      /* 指针已由浏览器释放。 */
    }
    if (rafId) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
    if (view) rememberView(key, view)
    render()
  }

  /**
   * 双击在适应窗口与实际大小之间切换。
   * @author ddj 2026年12月29号
   * @param event 鼠标事件
   */
  function onDoubleClick(event: MouseEvent): void {
    if (!view || !size) return
    const rect = stage.getBoundingClientRect()
    setView(toggleDetailView(view, size, viewport(), event.clientX - rect.left, event.clientY - rect.top), true)
  }

  /**
   * 键盘操作只作用于图片查看器内部，不拦截带修饰键的编辑器或浏览器快捷键。
   * @author ddj 2026年12月29号
   * @param event 键盘事件
   */
  function onKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable="true"]')) return
    if (!view || !size) return

    const key = event.key
    if (key === '+' || key === '=') {
      event.preventDefault()
      zoomIn()
      return
    }
    if (key === '-' || key === '_') {
      event.preventDefault()
      zoomOut()
      return
    }
    if (key === '0') {
      event.preventDefault()
      fitCurrent()
      return
    }
    if (key === '1') {
      event.preventDefault()
      actualSize()
      return
    }
    if (!key.startsWith('Arrow') || !overflows()) return

    const step = event.shiftKey ? 160 : 48
    let shiftX = 0
    let shiftY = 0
    if (key === 'ArrowLeft') shiftX = step
    else if (key === 'ArrowRight') shiftX = -step
    else if (key === 'ArrowUp') shiftY = step
    else if (key === 'ArrowDown') shiftY = -step
    else return
    event.preventDefault()
    setView(moveViewBy(view, size, viewport(), shiftX, shiftY), false)
  }

  const outButton = makeButton('−', '缩小（−）', 'edrv-pill edrv-pill-ghost edrv-pdf-zoom', zoomOut)
  const inButton = makeButton('＋', '放大（+）', 'edrv-pill edrv-pill-ghost edrv-pdf-zoom', zoomIn)
  const fitButton = makeButton('适应窗口', '适应窗口（0）', 'edrv-pill edrv-pill-ghost', fitCurrent)
  const actualButton = makeButton('1:1', '实际大小 100%（1）', 'edrv-pill edrv-pill-ghost', actualSize)
  fitButton.setAttribute('aria-pressed', 'true')
  bar.append(meta, spacer, zoomLabel, outButton, inButton, fitButton, actualButton)
  if (options.showTextToggle) {
    bar.append(makeButton('以文本打开', '以文本方式查看或编辑', 'edrv-pill edrv-pill-ghost', () => options.onToggleText?.()))
  }
  bar.append(makeButton('⟳ 刷新', '重新加载图片', 'edrv-pill edrv-pill-ghost', () => options.onReload?.()))
  stage.append(image)
  root.append(bar, stage)

  stage.addEventListener('wheel', onWheel, { passive: false })
  stage.addEventListener('pointerdown', onPointerDown)
  stage.addEventListener('pointermove', onPointerMove)
  stage.addEventListener('pointerup', onPointerEnd)
  stage.addEventListener('pointercancel', onPointerEnd)
  stage.addEventListener('lostpointercapture', onPointerEnd)
  stage.addEventListener('dblclick', onDoubleClick)
  root.addEventListener('keydown', onKeyDown)
  image.addEventListener('load', onImageLoad)
  image.addEventListener('error', onImageError)

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => measure()) : null
  if (observer) observer.observe(stage)
  else window.addEventListener('resize', measure)

  host.textContent = ''
  host.append(root)
  image.src = options.src
  measure()

  return {
    destroy(): void {
      if (disposed) return
      disposed = true
      drag = null
      if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
      cancelAnim()
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      stage.removeEventListener('wheel', onWheel)
      stage.removeEventListener('pointerdown', onPointerDown)
      stage.removeEventListener('pointermove', onPointerMove)
      stage.removeEventListener('pointerup', onPointerEnd)
      stage.removeEventListener('pointercancel', onPointerEnd)
      stage.removeEventListener('lostpointercapture', onPointerEnd)
      stage.removeEventListener('dblclick', onDoubleClick)
      root.removeEventListener('keydown', onKeyDown)
      image.removeEventListener('load', onImageLoad)
      image.removeEventListener('error', onImageError)
      image.removeAttribute('src')
      root.remove()
    },
    isReady(): boolean {
      return !disposed && ready && image.complete && image.naturalWidth > 0
    },
  }
}
