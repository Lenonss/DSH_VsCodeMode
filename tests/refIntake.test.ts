/**
 * 引用接入的同步判定测试：拖拽载荷识别、粘贴意图判定、复制选区后粘贴落 chip。
 * @author ddj 2026年11月15号
 */
import { describe, expect, it } from 'vitest'
import { handleCopyAsRef } from '../src/client/refCopy.js'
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

/**
 * 在编辑器里整行复制一段文本，返回落到剪贴板的纯文本。
 * @author ddj 2026年12月2号
 * @param path 工作区相对路径
 * @param text 该行内容
 * @returns 剪贴板 `text/plain`
 */
function copyLine(path: string, text: string) {
  const written: Record<string, string> = {}
  const event: any = {
    clipboardData: { setData: (type: string, value: string) => { written[type] = value } },
    preventDefault: () => {},
    stopPropagation: () => {},
  }
  const selection = {
    startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: text.length + 1, isEmpty: () => false,
  }
  const editor = {
    getSelections: () => [selection],
    getModel: () => ({ getLineLength: () => text.length, getValueInRange: () => text }),
  }
  expect(handleCopyAsRef(event, editor, path)).toBe(true)
  return written['text/plain']
}

/**
 * 造一套假 document/window，拿到 attachRefIntake 注册的监听器并记录插入动作。
 * @author ddj 2026年12月2号
 * @returns 句柄（监听器、插入记录、目标节点工厂、解绑与还原）
 */
function setupIntake() {
  const globals = globalThis as any
  const saved = { Element: globals.Element, document: globals.document, window: globals.window }
  const handlers = new Map<string, (event: any) => void>()
  const dispatched: any[] = []
  const refs: any[] = []
  const texts: any[] = []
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
    appendReference: async (session: string, path: string, range: unknown) => {
      refs.push({ session, path, range })
      return 'ok'
    },
    appendText: async (session: string, text: string) => {
      texts.push({ session, text })
      return 'ok'
    },
    resolve: async (ref: string) => ({ ok: true, path: ref }),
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
  return { handlers, dispatched, refs, texts, detach, target, restore }
}

/** 等异步插入跑完（insertItems 里有两层 await）。 */
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0))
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

describe('粘贴刚复制的选区', () => {
  it('输入框里粘贴同一段文字 → 落一条引用 chip', async () => {
    const harness = setupIntake()
    try {
      const text = copyLine('docs/gui-acceptance.md', '### v0.31.0 · 2026-11-21 · HTML 网页预览与计划模式')
      let stopped = false

      harness.handlers.get('paste')?.({
        target: harness.target(true),
        clipboardData: transfer(['text/plain'], { 'text/plain': text }),
        preventDefault: () => {},
        stopPropagation: () => { stopped = true },
      })
      await flush()

      expect(stopped).toBe(true)
      expect(harness.refs).toEqual([{
        session: 'session',
        path: 'docs/gui-acceptance.md',
        range: { startLine: 1, endLine: 1 },
      }])
      expect(harness.texts).toHaveLength(0)
    } finally {
      harness.detach()
      harness.restore()
    }
  })

  it('输入框外粘贴（编辑器内）→ 放行，粘的就是原文', async () => {
    const harness = setupIntake()
    try {
      const text = copyLine('docs/gui-acceptance.md', 'line 141')
      let stopped = false

      harness.handlers.get('paste')?.({
        target: harness.target(false),
        clipboardData: transfer(['text/plain'], { 'text/plain': text }),
        preventDefault: () => {},
        stopPropagation: () => { stopped = true },
      })
      await flush()

      expect(stopped).toBe(false)
      expect(harness.refs).toHaveLength(0)
    } finally {
      harness.detach()
      harness.restore()
    }
  })
})

/**
 * 接管 drop 之后必须补发 dragend：DSH 附件组件只在自身的 drop 或 window 的 dragend 里复位
 * 全屏拖拽遮罩，本模块截断 drop 后它收不到事件，遮罩就永远留在界面上（真机曾整页卡住）。
 * @author ddj 2026年12月2号
 */
describe('拖拽接管的宿主通知', () => {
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
