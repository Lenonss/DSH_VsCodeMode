/**
 * Mermaid 分包的明暗主题映射单测。
 * 作者 ddj 2026年12月30号
 */
import { describe, expect, it } from 'vitest'
import { mermaidThemeOf } from '../src/client/md/MermaidBlock.js'

describe('mermaidThemeOf', () => {
  it('深色方案映射 dark 主题', () => {
    expect(mermaidThemeOf('dark')).toBe('dark')
  })

  it('浅色方案映射 default 主题', () => {
    expect(mermaidThemeOf('light')).toBe('default')
  })
})
