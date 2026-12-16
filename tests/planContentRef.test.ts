/**
 * 计划页内容引用解析测试：代码行段、文案小节、路径围栏、敏感内容与大小上限。
 * @author ddj 2026年12月16号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveContentRef } from '../skills/dsh-vscodemode-html-plan/runtime/content-ref.mjs'

const roots: string[] = []

/**
 * 建一个临时工作区。
 * @author ddj 2026年12月16号
 * @returns 工作区绝对路径
 */
function workspaceOf(): string {
  const dir = mkdtempSync(join(tmpdir(), 'htmlplan-ref-'))
  roots.push(dir)
  return dir
}

/**
 * 写一个测试文件。
 * @author ddj 2026年12月16号
 * @param root 工作区
 * @param relative 相对路径
 * @param content 文件内容
 * @returns 绝对路径
 */
function writeFile(root: string, relative: string, content: string): string {
  const path = join(root, relative)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
  return path
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('resolveContentRef', () => {
  it('按行段返回代码原文与准确的行号、语言和字节数', () => {
    const root = workspaceOf()
    writeFile(root, 'src/order.ts', 'line1\nline2\nline3\nline4\n')
    const result = resolveContentRef({ roots: [root], src: 'src/order.ts', lines: '2-3' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.kind).toBe('code')
    expect(result.content).toBe('line2\nline3')
    expect(result.start).toBe(2)
    expect(result.end).toBe(3)
    expect(result.lang).toBe('ts')
    expect(result.bytes).toBe(11)
  })

  it('文案按标题包含子小节，并在下一个同级标题前停止', () => {
    const root = workspaceOf()
    writeFile(root, 'docs/refund.md', [
      '# 退款',
      '## 退款规则',
      '主规则。',
      '### 例外',
      '例外说明。',
      '```md',
      '## 代码块里的假标题',
      '```',
      '## 其他',
      '不要展示。',
    ].join('\n'))
    const result = resolveContentRef({ roots: [root], src: 'docs/refund.md', section: '退款规则' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.kind).toBe('text')
    expect(result.markdown).toBe(true)
    expect(result.section).toBe('退款规则')
    expect(result.content).toContain('### 例外')
    expect(result.content).toContain('代码块里的假标题')
    expect(result.content).not.toContain('## 其他')
    expect(result.start).toBe(2)
  })

  it('重名小节和缺失小节都返回可读错误', () => {
    const root = workspaceOf()
    writeFile(root, 'docs/a.md', '# A\n## 规则\n一\n## 规则\n二\n')
    const dup = resolveContentRef({ roots: [root], src: 'docs/a.md', section: '规则' })
    expect(dup.ok).toBe(false)
    if (!dup.ok) expect(dup.error).toContain('出现 2 次')
    const missing = resolveContentRef({ roots: [root], src: 'docs/a.md', section: '没有' })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error).toContain('找不到小节标题')
  })

  it('行段越界、lines/section 混用和 section 用于代码都会被拒绝', () => {
    const root = workspaceOf()
    writeFile(root, 'src/a.ts', 'a\nb\n')
    const out = resolveContentRef({ roots: [root], src: 'src/a.ts', lines: '2-5' })
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.error).toContain('超出文件范围')
    const both = resolveContentRef({ roots: [root], src: 'src/a.ts', lines: '1', section: 'x' })
    expect(both.ok).toBe(false)
    const wrong = resolveContentRef({ roots: [root], src: 'src/a.ts', section: 'x' })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.error).toContain('section 只能用于文案引用')
  })

  it('拒绝越界路径、绝对路径、密钥文件和含密钥正文的文件', () => {
    const base = workspaceOf()
    const root = join(base, 'ws')
    mkdirSync(root, { recursive: true })
    writeFile(base, 'outside.txt', 'outside')
    writeFile(root, '.env', 'SAFE=1')
    writeFile(root, 'src/leak.ts', 'const password = "supersecretvalue123"\n')
    for (const src of ['../outside.txt', join(root, '.env'), '.env']) {
      const result = resolveContentRef({ roots: [root], src })
      expect(result.ok).toBe(false)
    }
    const secret = resolveContentRef({ roots: [root], src: 'src/leak.ts' })
    expect(secret.ok).toBe(false)
    if (!secret.ok) expect(secret.error).toContain('疑似包含密钥')
  })

  it('缺少文件与超限都返回错误，不返回截断内容', () => {
    const root = workspaceOf()
    writeFile(root, 'src/a.ts', 'one\ntwo\nthree\n')
    const missing = resolveContentRef({ roots: [root], src: 'src/none.ts' })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error).toContain('找不到引用文件')
    const tooMany = resolveContentRef({ roots: [root], src: 'src/a.ts', maxLines: 2 })
    expect(tooMany.ok).toBe(false)
    if (!tooMany.ok) expect(tooMany.error).toContain('引用范围过大')
    const tooBig = resolveContentRef({ roots: [root], src: 'src/a.ts', maxBytes: 4 })
    expect(tooBig.ok).toBe(false)
    if (!tooBig.ok) expect(tooBig.error).toContain('引用范围过大')
  })

  it('规范化 BOM 与 CRLF，as 可强制指定展示类型', () => {
    const root = workspaceOf()
    writeFile(root, 'docs/a.md', '\uFEFF第一行\r\n第二行\r\n')
    const result = resolveContentRef({ roots: [root], src: 'docs/a.md', lines: '2', as: 'code' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.kind).toBe('code')
    expect(result.content).toBe('第二行')
    expect(result.totalLines).toBe(3)
  })
})
