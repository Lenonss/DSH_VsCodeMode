/**
 * 引用接入的同步判定测试：拖拽载荷识别、粘贴意图判定（不需要真实 DOM）。
 * @author ddj 2026年11月15号
 */
import { describe, expect, it } from 'vitest'
import { DRAG_MIME, attachRefIntake, dragRefItems, dropIntent, pasteIntent } from '../src/client/refIntake.js'

/** 造一个最小 DataTransfer 替身。 */
function transfer(types: string[], data: Record<string, string> = {}, files: unknown[] = []) {
  return {
    types,
    files,
    getData: (type: string) => data[type] ?? '',
    setData: () => {},
    dropEffect: 'none',
  }
}

describe('拖拽载荷', () => {
  it('只接管资源管理器拖出的内部路径', () => {
    expect(dropIntent(transfer([DRAG_MIME]))).toBe('ref')
    expect(dropIntent(transfer([DRAG_MIME, 'Files']))).toBe('ref')
    expect(dropIntent(transfer(['Files'], {}, [{ name: 'a.ts', type: 'text/plain' }]))).toBeNull()
    expect(dropIntent(transfer(['text/plain']))).toBeNull()
    expect(dropIntent(undefined)).toBeNull()
  })

  it('系统文件管理器拖入的文件（含图片）一律放行给原生附件', () => {
    expect(dropIntent(transfer(['Files'], {}, [{ name: 'a.png', type: 'image/png' }]))).toBeNull()
    expect(dropIntent(transfer(['Files'], {}, [{ name: 'a.docx', type: 'application/msword' }]))).toBeNull()
  })

  it('解析内部路径载荷（含行范围）', () => {
    const items = dragRefItems(transfer([DRAG_MIME], { [DRAG_MIME]: JSON.stringify({ path: 'src/a.ts', range: { startLine: 3, endLine: 5 } }) }))
    expect(items).toEqual([{ path: 'src/a.ts', range: { startLine: 3, endLine: 5 } }])
  })

  it('非法 JSON 不抛错；没有内部载荷就不产生引用项', () => {
    expect(dragRefItems(transfer([DRAG_MIME], { [DRAG_MIME]: '{oops' }))).toEqual([])
    expect(dragRefItems(transfer(['Files'], {}, [{ name: 'a.ts' }]))).toEqual([])
    expect(dragRefItems(undefined)).toEqual([])
  })
})

describe('粘贴意图', () => {
  it('@ 开头的文本按引用处理', () => {
    expect(pasteIntent(transfer(['text/plain'], { 'text/plain': '  @src/a.ts L3-L5 ' }))).toBe('ref')
  })

  it('普通文本放行原生粘贴', () => {
    expect(pasteIntent(transfer(['text/plain'], { 'text/plain': 'const a = 1' }))).toBeNull()
    expect(pasteIntent(transfer(['text/plain'], { 'text/plain': 'src/a.ts' }))).toBeNull()
    expect(pasteIntent(undefined)).toBeNull()
  })

  it('非图片文件按文件处理；纯图片放行（走 DSH 附件）', () => {
    expect(pasteIntent(transfer(['Files'], {}, [{ name: 'a.ts', type: 'text/plain' }]))).toBe('file')
    expect(pasteIntent(transfer(['Files'], {}, [{ name: 'a.png', type: 'image/png' }]))).toBeNull()
  })
})

/**
 * 接管 drop 之后必须补发 dragend：DSH 附件组件只在自身的 drop 或 window 的 dragend 里复位
 * 全屏拖拽遮罩，本模块截断 drop 后它收不到事件，遮罩就永远留在界面上（真机曾整页卡住）。
 * @author ddj 2026年12月2号
 */
describe('拖拽接管的宿主通知', () => {
  /** 造一套假 document/window，拿到 attachRefIntake 注册的监听器。 */
  function setupIntake() {
    const globals = globalThis as any
    const saved = { Element: globals.Element, document: globals.document, window: globals.window }
    const handlers = new Map<string, (event: any) => void>()
    const dispatched: any[] = []
    class FakeElement { closest() { return null } }
    globals.Element = FakeElement
    globals.document = {
      addEventListener(type: string, handler: (event: any) => void) { handlers.set(type, handler) },
      removeEventListener(type: string) { handlers.delete(type) },
    }
    globals.window = { dispatchEvent(event: any) { dispatched.push(event); return true } }
    const detach = attachRefIntake({
      sessionId: () => 'session',
      activePath: () => null,
      appendReference: async () => 'ok',
      appendText: async () => 'ok',
      resolve: async () => ({ ok: false }),
      notify: () => {},
    })
    /** 造一个目标节点；inSeat 决定它是否落在 composer 座位内。 */
    const target = (inSeat: boolean) => {
      const element: any = Object.create(FakeElement.prototype)
      element.closest = () => (inSeat ? {} : null)
      return element
    }
    const restore = () => {
      globals.Element = saved.Element
      globals.document = saved.document
      globals.window = saved.window
    }
    return { handlers, dispatched, detach, target, restore }
  }

  it('输入区内接管 drop 后补发 dragend', () => {
    const harness = setupIntake()
    try {
      let stopped = false
      harness.handlers.get('drop')?.({
        target: harness.target(true),
        dataTransfer: transfer([DRAG_MIME]),
        preventDefault: () => {},
        stopPropagation: () => { stopped = true },
      })
      expect(stopped).toBe(true)
      expect(harness.dispatched.map((event: any) => event.type)).toContain('dragend')
    } finally {
      harness.detach()
      harness.restore()
    }
  })

  it('输入区外放行，不打扰宿主', () => {
    const harness = setupIntake()
    try {
      let stopped = false
      harness.handlers.get('drop')?.({
        target: harness.target(false),
        dataTransfer: transfer([DRAG_MIME]),
        preventDefault: () => {},
        stopPropagation: () => { stopped = true },
      })
      expect(stopped).toBe(false)
      expect(harness.dispatched).toHaveLength(0)
    } finally {
      harness.detach()
      harness.restore()
    }
  })

  it('系统文件拖入不接管，交给宿主当附件', () => {
    const harness = setupIntake()
    try {
      let stopped = false
      harness.handlers.get('drop')?.({
        target: harness.target(true),
        dataTransfer: transfer(['Files'], {}, [{ name: 'a.docx', type: 'application/msword' }]),
        preventDefault: () => {},
        stopPropagation: () => { stopped = true },
      })
      expect(stopped).toBe(false)
      expect(harness.dispatched).toHaveLength(0)
    } finally {
      harness.detach()
      harness.restore()
    }
  })
})
