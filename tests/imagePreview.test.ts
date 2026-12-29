/**
 * imagePreview 纯函数单测：格式判定、data URL、缩放边界与按会话+路径的查看位置记忆。
 * 断言全部使用字符串字面量，不依赖 path.join（CI ubuntu 平台陷阱，见 dsh-vscode-mode-dev 技能）。
 * @author ddj 2026年09月08号 / 2026年12月29号
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  clampZoom,
  clearViewMem,
  dataUrlOf,
  fitViewOf,
  fitZoomOf,
  isImagePath,
  isSvgPath,
  recallView,
  rememberView,
  zoomKeyOf,
  ZOOM_MAX,
  ZOOM_MIN,
} from '../src/client/imagePreview.js'
import { imageMimeOf } from '../src/shared/rpc.js'

describe('isImagePath', () => {
  it('accepts common raster extensions', () => {
    expect(isImagePath('assets/ui/logo.png')).toBe(true)
    expect(isImagePath('assets/ui/photo.JPG')).toBe(true)
    expect(isImagePath('sprite.JPEG')).toBe(true)
    expect(isImagePath('anim.gif')).toBe(true)
    expect(isImagePath('bg.webp')).toBe(true)
    expect(isImagePath('tex.bmp')).toBe(true)
    expect(isImagePath('fav.ico')).toBe(true)
    expect(isImagePath('hero.avif')).toBe(true)
  })

  it('accepts svg and both separators', () => {
    expect(isImagePath('assets/icons/close.svg')).toBe(true)
    expect(isImagePath('C:\\proj\\assets\\logo.PNG')).toBe(true)
  })

  it('rejects non-image and extensionless paths', () => {
    expect(isImagePath('src/main.ts')).toBe(false)
    expect(isImagePath('README.md')).toBe(false)
    expect(isImagePath('png')).toBe(false)
    expect(isImagePath('.png')).toBe(false)
    expect(isImagePath('')).toBe(false)
    expect(isImagePath('archive.png.bak')).toBe(false)
  })
})

describe('isSvgPath', () => {
  it('accepts svg in any case', () => {
    expect(isSvgPath('icons/star.SVG')).toBe(true)
    expect(isSvgPath('icons/star.svg')).toBe(true)
  })

  it('rejects other images and non-images', () => {
    expect(isSvgPath('assets/logo.png')).toBe(false)
    expect(isSvgPath('src/main.ts')).toBe(false)
    expect(isSvgPath('svg')).toBe(false)
  })
})

describe('imageMimeOf', () => {
  it('maps extensions to mime types', () => {
    expect(imageMimeOf('a/b/shot.png')).toBe('image/png')
    expect(imageMimeOf('a\\b\\shot.jpg')).toBe('image/jpeg')
    expect(imageMimeOf('vector.SVG')).toBe('image/svg+xml')
  })

  it('falls back to octet-stream for unknown extensions', () => {
    expect(imageMimeOf('data.bin')).toBe('application/octet-stream')
    expect(imageMimeOf('')).toBe('application/octet-stream')
  })
})

describe('dataUrlOf', () => {
  it('prefixes mime and base64 payload', () => {
    expect(dataUrlOf('aGVsbG8=', 'image/png')).toBe('data:image/png;base64,aGVsbG8=')
  })

  it('falls back to octet-stream without mime', () => {
    expect(dataUrlOf('aGVsbG8=', '')).toBe('data:application/octet-stream;base64,aGVsbG8=')
  })
})

describe('zoom bounds', () => {
  it('pins the supported range at 5%–3200%', () => {
    expect(ZOOM_MIN).toBe(0.05)
    expect(ZOOM_MAX).toBe(32)
  })

  it('clamps and rounds float noise without losing small wheel steps', () => {
    expect(clampZoom(0.01)).toBe(0.05)
    expect(clampZoom(99)).toBe(32)
    expect(clampZoom(1.2000000000000002)).toBe(1.2)
    expect(clampZoom(0.26999999999999996)).toBe(0.27)
    expect(clampZoom(1.161834)).toBe(1.1618)
  })

  it('treats non-finite input as 100%', () => {
    expect(clampZoom(Number.NaN)).toBe(1)
    expect(clampZoom(Infinity)).toBe(1)
  })
})

describe('fit to window', () => {
  it('fits a wide image inside the padded viewport and centers it', () => {
    const view = fitViewOf({ w: 1600, h: 1000 }, { w: 800, h: 600 })
    expect(view.mode).toBe('fit')
    expect(view.zoom).toBeCloseTo(0.48, 6)
    expect(view.centerX).toBe(800)
    expect(view.centerY).toBe(500)
  })

  it('uses the tighter height limit for a tall image', () => {
    expect(fitZoomOf({ w: 400, h: 2000 }, { w: 800, h: 600 })).toBeCloseTo(568 / 2000, 6)
  })

  it('never upscales a small image', () => {
    expect(fitZoomOf({ w: 100, h: 80 }, { w: 800, h: 600 })).toBe(1)
  })

  it('falls back to 100% for invalid dimensions', () => {
    expect(fitZoomOf({ w: 0, h: 100 }, { w: 800, h: 600 })).toBe(1)
    expect(fitZoomOf({ w: 100, h: 100 }, { w: 0, h: 0 })).toBe(1)
  })
})

describe('view memory (session + path)', () => {
  afterEach(() => clearViewMem())

  it('builds a key that separates session and path without collisions', () => {
    expect(zoomKeyOf('s1', 'a.png')).toBe(zoomKeyOf('s1', 'a.png'))
    expect(zoomKeyOf('s1', 'a.png')).not.toBe(zoomKeyOf('s2', 'a.png'))
    expect(zoomKeyOf('s1', 'a.png')).not.toBe(zoomKeyOf('s1', 'b.png'))
    expect(zoomKeyOf('s1', 's1::b')).not.toBe(zoomKeyOf('s1::s1', 'b'))
  })

  it('roundtrips zoom, center and fit mode', () => {
    const key = zoomKeyOf('s1', 'a.png')
    expect(recallView(key)).toBe(null)
    rememberView(key, { mode: 'manual', zoom: 1.5, centerX: 320, centerY: 180 })
    expect(recallView(key)).toEqual({ mode: 'manual', zoom: 1.5, centerX: 320, centerY: 180 })
    rememberView(key, { mode: 'fit', zoom: 0.4, centerX: 500, centerY: 300 })
    expect(recallView(key)?.mode).toBe('fit')
  })

  it('returns copies so callers cannot mutate remembered state', () => {
    const key = zoomKeyOf('s1', 'a.png')
    const saved = { mode: 'manual' as const, zoom: 2, centerX: 10, centerY: 20 }
    rememberView(key, saved)
    saved.zoom = 3
    const recalled = recallView(key)
    expect(recalled?.zoom).toBe(2)
    if (recalled) recalled.centerX = 99
    expect(recallView(key)?.centerX).toBe(10)
  })

  it('clearViewMem empties every remembered tab', () => {
    rememberView(zoomKeyOf('s1', 'a.png'), { mode: 'manual', zoom: 2, centerX: 10, centerY: 20 })
    clearViewMem()
    expect(recallView(zoomKeyOf('s1', 'a.png'))).toBe(null)
  })
})
