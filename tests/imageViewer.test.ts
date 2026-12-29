/**
 * imageViewer 纯计算规则单测：围绕指针缩放、拖动边界、窗口变化、双击切换、滚轮与档位。
 * 不依赖 DOM 或浏览器测试环境，手势装配由真实页面冒烟验证。
 * @author ddj 2026年12月29号
 */
import { describe, expect, it } from 'vitest'
import {
  clampCenter,
  fitViewOf,
  moveViewBy,
  resizeView,
  toggleDetailView,
  wheelZoomOf,
  zoomLabelOf,
  zoomStopOf,
  zoomViewAt,
  type ImageSize,
  type ImageView,
  type ViewportSize,
} from '../src/client/imagePreview.js'

const image: ImageSize = { w: 1600, h: 1000 }
const viewport: ViewportSize = { w: 800, h: 600 }

function imagePointAt(view: ImageView, anchorX: number, anchorY: number): [number, number] {
  return [
    view.centerX + (anchorX - viewport.w / 2) / view.zoom,
    view.centerY + (anchorY - viewport.h / 2) / view.zoom,
  ]
}

describe('zoom around the pointer', () => {
  it('keeps the image pixel under the pointer fixed while zooming in from fit', () => {
    const fit = fitViewOf(image, viewport)
    const [beforeX, beforeY] = imagePointAt(fit, 200, 150)
    const next = zoomViewAt(fit, 1, image, viewport, 200, 150)
    const [afterX, afterY] = imagePointAt(next, 200, 150)
    expect(next.mode).toBe('manual')
    expect(next.zoom).toBe(1)
    expect(afterX).toBeCloseTo(beforeX, 6)
    expect(afterY).toBeCloseTo(beforeY, 6)
  })

  it('keeps the anchor fixed when zooming out at an off-center point', () => {
    const current: ImageView = { mode: 'manual', zoom: 2, centerX: 760, centerY: 480 }
    const [beforeX, beforeY] = imagePointAt(current, 620, 420)
    const next = zoomViewAt(current, 1.25, image, viewport, 620, 420)
    const [afterX, afterY] = imagePointAt(next, 620, 420)
    expect(next.zoom).toBe(1.25)
    expect(afterX).toBeCloseTo(beforeX, 6)
    expect(afterY).toBeCloseTo(beforeY, 6)
  })

  it('clamps the target to 3200% and 5%', () => {
    const fit = fitViewOf(image, viewport)
    expect(zoomViewAt(fit, 999, image, viewport, 400, 300).zoom).toBe(32)
    expect(zoomViewAt(fit, 0.001, image, viewport, 400, 300).zoom).toBe(0.05)
  })

  it('pulls the view back inside the edges when the anchor is near a corner', () => {
    const fit = fitViewOf(image, viewport)
    const next = zoomViewAt(fit, 2, image, viewport, 20, 62)
    expect(next.centerX).toBeCloseTo(200, 6)
    expect(next.centerY).toBeCloseTo(150, 6)
  })
})

describe('pan and boundaries', () => {
  it('moves content one-for-one with the pointer at the current zoom', () => {
    const current: ImageView = { mode: 'manual', zoom: 2, centerX: 800, centerY: 500 }
    const next = moveViewBy(current, image, viewport, 100, -50)
    expect(next.centerX).toBe(750)
    expect(next.centerY).toBe(525)
  })

  it('stops at every edge without leaving a blank gap', () => {
    const current: ImageView = { mode: 'manual', zoom: 2, centerX: 800, centerY: 500 }
    const next = moveViewBy(current, image, viewport, 100000, 100000)
    expect(next.centerX).toBe(200)
    expect(next.centerY).toBe(150)
  })

  it('re-centers an axis when the image is smaller than the viewport', () => {
    const current: ImageView = { mode: 'manual', zoom: 0.25, centerX: 900, centerY: 900 }
    const next = clampCenter(current, image, viewport)
    expect(next.centerX).toBe(800)
    expect(next.centerY).toBe(500)
  })

  it('does not move a fit view', () => {
    const fit = fitViewOf(image, viewport)
    expect(moveViewBy(fit, image, viewport, 120, 80)).toEqual(fit)
  })
})

describe('viewport and image changes', () => {
  it('recomputes fit zoom when the preview area grows', () => {
    const fit = fitViewOf({ w: 1000, h: 500 }, { w: 800, h: 600 })
    expect(fit.zoom).toBeCloseTo(0.768, 6)
    const resized = resizeView(fit, { w: 1000, h: 500 }, { w: 1200, h: 800 })
    expect(resized.mode).toBe('fit')
    expect(resized.zoom).toBe(1)
  })

  it('keeps manual zoom and center while the image still overflows', () => {
    const current: ImageView = { mode: 'manual', zoom: 2, centerX: 800, centerY: 500 }
    const resized = resizeView(current, image, { w: 1200, h: 600 })
    expect(resized).toEqual(current)
  })

  it('re-centers a manual view when the preview becomes larger than the image', () => {
    const current: ImageView = { mode: 'manual', zoom: 1, centerX: 600, centerY: 250 }
    const resized = resizeView(current, { w: 1000, h: 500 }, { w: 1600, h: 900 })
    expect(resized.centerX).toBe(500)
    expect(resized.centerY).toBe(250)
  })
})

describe('double-click toggle', () => {
  it('goes from fit to 100% around the double-click point', () => {
    const fit = fitViewOf(image, viewport)
    const next = toggleDetailView(fit, image, viewport, 200, 150)
    expect(next.mode).toBe('manual')
    expect(next.zoom).toBe(1)
    const [beforeX, beforeY] = imagePointAt(fit, 200, 150)
    const [afterX, afterY] = imagePointAt(next, 200, 150)
    expect(afterX).toBeCloseTo(beforeX, 6)
    expect(afterY).toBeCloseTo(beforeY, 6)
  })

  it('returns from 100% to fit', () => {
    const fit = fitViewOf(image, viewport)
    const actual = toggleDetailView(fit, image, viewport, 200, 150)
    const back = toggleDetailView(actual, image, viewport, 200, 150)
    expect(back.mode).toBe('fit')
    expect(back.zoom).toBeCloseTo(fit.zoom, 6)
  })

  it('zooms to 200% when fit already equals 100%', () => {
    const small = { w: 100, h: 80 }
    const fit = fitViewOf(small, viewport)
    expect(fit.zoom).toBe(1)
    const next = toggleDetailView(fit, small, viewport, 400, 300)
    expect(next.mode).toBe('manual')
    expect(next.zoom).toBe(2)
  })

  it('takes other manual zooms back to 100%', () => {
    const current: ImageView = { mode: 'manual', zoom: 1.5, centerX: 800, centerY: 500 }
    const next = toggleDetailView(current, image, viewport, 400, 300)
    expect(next.mode).toBe('manual')
    expect(next.zoom).toBe(1)
    expect(next.centerX).toBe(800)
    expect(next.centerY).toBe(500)
  })
})

describe('wheel and toolbar steps', () => {
  it('zooms in on negative wheel delta and out on positive delta', () => {
    expect(wheelZoomOf(1, -100)).toBeGreaterThan(1)
    expect(wheelZoomOf(1, -100)).toBeCloseTo(Math.exp(0.15), 3)
    expect(wheelZoomOf(1, 100)).toBeLessThan(1)
    expect(wheelZoomOf(1, 0)).toBe(1)
  })

  it('clamps wheel zoom at both limits and ignores non-finite deltas', () => {
    expect(wheelZoomOf(1, -100000)).toBe(32)
    expect(wheelZoomOf(1, 100000)).toBe(0.05)
    expect(wheelZoomOf(Number.NaN, Number.NaN)).toBe(1)
  })

  it('never turns a wheel-out into zoom-in when fit is already below 5%', () => {
    const huge: ImageSize = { w: 50000, h: 1000 }
    const fit = fitViewOf(huge, viewport)
    expect(fit.zoom).toBeLessThan(0.05)
    const target = wheelZoomOf(fit.zoom, 100, fit.zoom)
    expect(target).toBeCloseTo(fit.zoom, 6)
    const next = zoomViewAt(fit, target, huge, viewport, 400, 300)
    expect(next.zoom).toBeCloseTo(fit.zoom, 6)
    expect(next.zoom).toBeLessThanOrEqual(fit.zoom)
  })

  it('walks adjacent stops and stops at both ends', () => {
    expect(zoomStopOf(0.48, 1)).toBe(0.5)
    expect(zoomStopOf(0.48, -1)).toBe(0.25)
    expect(zoomStopOf(1, 1)).toBe(1.25)
    expect(zoomStopOf(1, -1)).toBe(0.75)
    expect(zoomStopOf(32, 1)).toBeUndefined()
    expect(zoomStopOf(0.05, -1)).toBeUndefined()
    expect(zoomStopOf(Number.NaN, 1)).toBeUndefined()
  })

  it('labels fit with its actual percentage and manual zoom by percentage', () => {
    expect(zoomLabelOf(fitViewOf(image, viewport))).toBe('适应 · 48%')
    expect(zoomLabelOf({ mode: 'manual', zoom: 1, centerX: 800, centerY: 500 })).toBe('100%')
    expect(zoomLabelOf({ mode: 'manual', zoom: 0.125, centerX: 800, centerY: 500 })).toBe('13%')
  })
})
