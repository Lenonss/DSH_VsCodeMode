/**
 * host hostCapabilities 测试：writeBytes 能力判定。
 * 判错的后果是旧路径被误启用（写入失败）或新路径被误关（丢沙箱/SSH 语义）。
 * 作者 ddj 2026年11月30号
 */
import { describe, expect, it } from 'vitest'
import { hasWriteBytes } from '../src/hostCapabilities.js'

describe('hasWriteBytes', () => {
  it('只有真正提供函数的服务才算支持', () => {
    expect(hasWriteBytes({ writeBytes: () => {} })).toBe(true)
    expect(hasWriteBytes({ writeBytes: 'nope' })).toBe(false)
    expect(hasWriteBytes({})).toBe(false)
    expect(hasWriteBytes(undefined)).toBe(false)
    expect(hasWriteBytes(null)).toBe(false)
  })
})
