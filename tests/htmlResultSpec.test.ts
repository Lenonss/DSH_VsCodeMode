/**
 * ResultSpec 生成器测试：校验路径、页面标记与块渲染、工作区 source 引用。
 * @author ddj 2026年12月31号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resultErrorText, renderResultPage, checkResultSpec } from '../skills/dsh-vscodemode-html-result/runtime/generate-result.mjs'

const tempRoots: string[] = []

/**
 * 建一个临时工作区。
 * @author ddj 2026年12月31号
 * @returns 工作区绝对路径
 */
function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-result-spec-'))
  tempRoots.push(root)
  return root
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/**
 * 一份只带正文块的最小 spec。
 * @author ddj 2026年12月31号
 * @returns 最小 ResultSpec
 */
function minimalSpec(): Record<string, unknown> {
  return {
    version: 1,
    title: '迁移结果',
    blocks: [{ type: 'paragraph', text: '全部完成。' }],
  }
}

describe('checkResultSpec', () => {
  it('接受只带 blocks 或只带 decisions 的最小 spec', () => {
    expect(checkResultSpec(minimalSpec())).toEqual({ ok: true, errors: [] })
    const decisionsOnly = {
      version: 1,
      title: '验收',
      decisions: [{ question: '是否通过？', options: ['通过', '退回'] }],
    }
    expect(checkResultSpec(decisionsOnly)).toEqual({ ok: true, errors: [] })
  })

  it('缺 title、version 错、blocks 与 decisions 都空时报出对应路径', () => {
    const result = checkResultSpec({ version: 2, title: '  ', blocks: [], decisions: [] })
    expect(result.ok).toBe(false)
    expect(result.errors.map((item) => item.path)).toEqual(expect.arrayContaining([
      'spec.version',
      'spec.title',
      'spec.blocks',
    ]))
  })

  it('decisions 只有一个选项时报错路径落在 options', () => {
    const result = checkResultSpec({
      version: 1,
      title: '验收',
      decisions: [{ question: '是否通过？', options: ['唯一'] }],
    })
    expect(result.ok).toBe(false)
    expect(result.errors).toContainEqual({
      path: 'spec.decisions[0].options',
      message: '至少两个选项，或留空让读者自由填写',
    })
    expect(resultErrorText(result.errors)).toBe(
      'ResultSpec 校验失败：spec.decisions[0].options: 至少两个选项，或留空让读者自由填写',
    )
  })

  it('校验 summary、lang 与 pageScript 的类型和长度', () => {
    const result = checkResultSpec({
      version: 1,
      title: '校验',
      lang: 1,
      summary: [1],
      pageScript: 'x'.repeat(64 * 1024 + 1),
      blocks: [{ type: 'paragraph', text: '正文' }],
    })
    expect(result.errors.map((item) => item.path)).toEqual(expect.arrayContaining([
      'spec.lang',
      'spec.summary',
      'spec.pageScript',
    ]))
  })
})

describe('renderResultPage', () => {
  it('输出结果页标记、标题、确认卡与常见块', () => {
    const html = renderResultPage({
      version: 1,
      title: '迁移验收',
      summary: ['接口迁移完成。', '请确认是否合并。'],
      blocks: [
        { type: 'paragraph', text: '共跑 **12** 个用例。' },
        { type: 'table', head: ['范围', '结果'], rows: [['A', '通过']] },
        { type: 'note', tone: 'warn', title: '注意', text: '旧接口保留到月底。' },
      ],
      decisions: [
        {
          id: 'accept',
          question: '这次验收是否通过？',
          options: [
            { label: '通过', detail: '可以合并', recommended: true },
            { label: '退回', detail: '写明原因' },
          ],
        },
      ],
    })
    expect(html).toContain('data-result-generated="1"')
    expect(html).toContain('<h1>迁移验收</h1>')
    expect(html).toContain('<p class="dek">接口迁移完成。</p>')
    expect(html).toContain('<p>共跑 <strong>12</strong> 个用例。</p>')
    expect(html).toContain('<table><thead><tr><th>范围</th><th>结果</th></tr></thead><tbody><tr><td>A</td><td>通过</td></tr></tbody></table>')
    expect(html).toContain('<doc-note tone="warn"><strong>注意</strong> 旧接口保留到月底。</doc-note>')
    expect(html).toContain('<doc-ask id="accept" kind="confirm">')
    expect(html).toContain('name="accept"')
    expect(html).toContain('href="runtime/htmlplan.css"')
    expect(html).toContain('src="runtime/htmlplan.js"')
  })

  it('保留显式 kind，并把 pageScript 包进 DOMContentLoaded', () => {
    const html = renderResultPage({
      version: 1,
      title: '脚本',
      decisions: [{ id: 'ok', kind: 'review', question: '看过吗？', options: ['看过', '没看'] }],
      pageScript: ['window.__ready = 1;', 'document.body.dataset.done = "1";'],
    })
    expect(html).toContain('<doc-ask id="ok" kind="review">')
    expect(html).toContain("document.addEventListener('DOMContentLoaded', function () {")
    expect(html).toContain('window.__ready = 1;')
    expect(html).toContain('document.body.dataset.done = "1";')
  })

  it('source 块从 cwd 读取工作区文件', () => {
    const root = tempRoot()
    writeFileSync(join(root, 'sample.ts'), 'export const answer = 42;\nexport const label = "ok";\n')
    const html = renderResultPage({
      version: 1,
      title: '引用',
      blocks: [{ type: 'source', src: 'sample.ts', lines: '1-2' }],
    }, { cwd: root })
    expect(html).toContain('<doc-code')
    expect(html).toContain('export const answer = 42;')
    expect(html).not.toContain('doc-ref-error')
  })

  it('带 nonce 与页面路径时写出校验属性并内嵌回复桥', () => {
    const html = renderResultPage({
      version: 1,
      title: '验收',
      blocks: [{ type: 'paragraph', text: '正文' }],
      decisions: [{ question: '确认吗？', options: ['确认', '退回'] }],
    }, { nonce: 'abc-123', pagePath: 'results/demo/result.html' })
    expect(html).toContain('data-result-nonce="abc-123"')
    expect(html).toContain('data-result-page="results/demo/result.html"')
    expect(html).toContain('<script data-edrv-html-result-bridge>')
    expect(html).toContain('edrv-html-result-host')
    expect(html).toContain('script[data-edrv-htmlplan-bridge]')
  })
})
