/** Logical comparison leaves raw storage and patch payloads untouched. @author ddj 2026年10月28号 */
import { describe, expect, it } from 'vitest'
import { logicalLine, logicalLines, normalizeEol, sameTextIgnoreEol, stripBom } from '../src/shared/lineEndings.js'

describe('logicalLine', () => {
  it.each([
    ['a', 'a'], ['a\n', 'a'], ['a\r', 'a'], ['a\r\n', 'a'], ['', ''],
    ['a  \r', 'a  '], ['  a\n', '  a'], ['a\r\r', 'a\r'], ['\uFEFFa\r', '\uFEFFa'],
  ])('strips one terminal EOL from %j', (physical, expected) => {
    expect(logicalLine(physical)).toBe(expected)
  })
})

describe('logicalLines', () => {
  it.each([
    { text: 'a\nb', expected: ['a', 'b'] },
    { text: 'a\r\nb', expected: ['a', 'b'] },
    { text: 'a\rb', expected: ['a', 'b'] },
    { text: 'a\r\nb\nc\rd', expected: ['a', 'b', 'c', 'd'] },
    { text: '\uFEFFa\r\nb', expected: ['a', 'b'] },
    { text: 'a\r\n', expected: ['a', ''] },
    { text: '', expected: [''] },
    { text: '\uFEFF', expected: [''] },
    { text: 'a\uFEFFb', expected: ['a\uFEFFb'] },
  ])('splits $text preserving EOF semantics', ({ text, expected }) => {
    expect(logicalLines(text)).toEqual(expected)
  })
  it('strips only the first leading BOM', () => {
    expect(stripBom('\uFEFF\uFEFFa')).toBe('\uFEFFa')
    expect(stripBom('a\uFEFF')).toBe('a\uFEFF')
  })
})

describe('sameTextIgnoreEol', () => {
  it('normalizes CRLF and lone CR to LF for comparison only', () => {
    expect(normalizeEol('a\r\nb\rc\nd')).toBe('a\nb\nc\nd')
    expect(normalizeEol('plain')).toBe('plain')
  })

  it('treats mixed CRLF / lone LF files equal to Monaco-normalized text', () => {
    // EventId.lua: 1441 CRLF + 1 lone LF vs Monaco 统一 CRLF 后的模型文本
    const disk = 'a\r\nb\nc\r\nd\r\n'
    const model = 'a\r\nb\r\nc\r\nd\r\n'
    expect(sameTextIgnoreEol(disk, model)).toBe(true)
    expect(sameTextIgnoreEol('\uFEFFa\r\nb', '\uFEFFa\nb')).toBe(true)
  })

  it('rejects real content changes and whitespace changes', () => {
    expect(sameTextIgnoreEol('a\nb', 'a\nc')).toBe(false)
    expect(sameTextIgnoreEol('a\nb', 'a\nb ')).toBe(false)
    expect(sameTextIgnoreEol('a\nb', 'a\n\nb')).toBe(false)
  })
})
