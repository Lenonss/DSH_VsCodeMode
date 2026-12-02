/**
 * 编辑器复制：剪贴板必须是选区原文，「引用」只作为 composer 粘贴的旁路记录。
 *
 * 回归背景：旧实现把剪贴板整段改写成 `@路径 Lx-Ly`，于是「复制第 141 行、粘到第 142 行」
 * 落下来的是一句引用文本，而不是那一行内容。
 *
 * @author ddj 2026年12月2号
 */
import { describe, expect, it } from 'vitest'
import { COPIED_REF_TTL_MS, handleCopyAsRef, matchCopiedRef } from '../src/client/refCopy.js'

/** 造一个最小 Monaco 编辑器替身（正文与选区都由调用方给定）。 */
function fakeEditor(options: { value?: string; selections?: any[]; isEmpty?: boolean } = {}) {
  const value = options.value ?? ''
  const selections = options.selections ?? [{
    startLineNumber: 1,
    endLineNumber: 1,
    startColumn: 1,
    endColumn: value.length + 1,
    isEmpty: () => options.isEmpty === true,
  }]
  return {
    getSelections: () => selections,
    getSelection: () => selections[0],
    getModel: () => ({ getLineLength: () => value.length, getValueInRange: () => value }),
  }
}

/** 造一个 copy 事件替身，记录写进剪贴板的数据与是否被接管。 */
function copyEvent() {
  const written: Record<string, string> = {}
  const event: any = {
    clipboardData: { setData: (type: string, value: string) => { written[type] = value } },
    prevented: false,
    stopped: false,
    preventDefault() { event.prevented = true },
    stopPropagation() { event.stopped = true },
  }
  return { event, written }
}

describe('编辑器复制写原文', () => {
  it('整行选中复制：剪贴板是那一行，不是 @路径 Lx', () => {
    const { event, written } = copyEvent()
    const text = '### v0.31.0 · 2026-11-21 · HTML 网页预览与计划模式'

    expect(handleCopyAsRef(event, fakeEditor({ value: text }), 'docs/gui-acceptance.md')).toBe(true)
    expect(written['text/plain']).toBe(text)
    expect(written['text/plain']).not.toContain('@docs/gui-acceptance.md')
    expect(event.prevented).toBe(true)
  })

  it('跨行选中复制：多行原文照抄', () => {
    const value = 'first line\nsecond line'
    const selection = { startLineNumber: 2, endLineNumber: 3, startColumn: 5, endColumn: 3, isEmpty: () => false }
    const { event, written } = copyEvent()

    expect(handleCopyAsRef(event, fakeEditor({ value, selections: [selection] }), 'src/a.ts')).toBe(true)
    expect(written['text/plain']).toBe(value)
  })

  it('单行半行选中：不接管，交还原生复制', () => {
    const selection = { startLineNumber: 1, endLineNumber: 1, startColumn: 3, endColumn: 7, isEmpty: () => false }
    const { event, written } = copyEvent()

    expect(handleCopyAsRef(event, fakeEditor({ value: 'const a = 1', selections: [selection] }), 'src/a.ts')).toBe(false)
    expect(Object.keys(written)).toHaveLength(0)
    expect(event.prevented).toBe(false)
  })

  it('多光标不接管（避免自己拼出错误文本）', () => {
    const selection = { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 5, isEmpty: () => false }
    const { event } = copyEvent()

    expect(handleCopyAsRef(event, fakeEditor({ value: 'abcd', selections: [selection, selection] }), 'src/a.ts')).toBe(false)
  })

  it('空选区、无路径、无剪贴板时不动作', () => {
    const noop = { clipboardData: { setData: () => {} }, preventDefault: () => {}, stopPropagation: () => {} }

    expect(handleCopyAsRef(noop, fakeEditor({ value: 'abcd', isEmpty: true }), 'src/a.ts')).toBe(false)
    expect(handleCopyAsRef(noop, fakeEditor({ value: 'abcd' }), '')).toBe(false)
    expect(handleCopyAsRef(null, fakeEditor({ value: 'abcd' }), 'src/a.ts')).toBe(false)
  })
})

describe('composer 粘贴认出刚复制的选区', () => {
  it('同一段文本命中，别的文本不命中', () => {
    const { event } = copyEvent()

    handleCopyAsRef(event, fakeEditor({ value: 'line 141' }), 'docs/gui-acceptance.md')
    expect(matchCopiedRef('line 141')).toEqual({ path: 'docs/gui-acceptance.md', range: { startLine: 1, endLine: 1 } })
    expect(matchCopiedRef('别的内容')).toBeNull()
    expect(matchCopiedRef('')).toBeNull()
  })

  it('CRLF 与 LF 视为同一段文本', () => {
    const selection = { startLineNumber: 1, endLineNumber: 2, startColumn: 1, endColumn: 3, isEmpty: () => false }
    const { event } = copyEvent()

    handleCopyAsRef(event, fakeEditor({ value: 'a\r\nb', selections: [selection] }), 'src/a.ts')
    expect(matchCopiedRef('a\nb')).toEqual({ path: 'src/a.ts', range: { startLine: 1, endLine: 2 } })
  })

  it('超过有效期后不再算引用', () => {
    const { event } = copyEvent()

    handleCopyAsRef(event, fakeEditor({ value: 'line 141' }), 'docs/gui-acceptance.md')
    expect(matchCopiedRef('line 141', Date.now() + COPIED_REF_TTL_MS + 1)).toBeNull()
  })
})
