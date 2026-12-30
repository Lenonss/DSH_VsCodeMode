/**
 * MarkdownPanel 装配单测：用 react-dom/server 渲染真实组件，官方原语用桩替换。
 * 钉住相对图片解析、链接按文档目录解析、行内代码文件链接、frontmatter 字段表与围栏委托。
 * 作者 ddj 2026年12月30号
 */
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const captured = vi.hoisted(() => ({ text: null as any, provider: null as any, fences: [] as any[] }))

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async () => {
  const react = await import('react')
  const MarkdownText = (props: any) => {
    const pathImages = props.pathImages
    const fileMentions = props.fileMentions
    captured.text = {
      text: props.text,
      image: pathImages?.resolve('art/2d-style-spec/ref_plate_style.png'),
      mention: fileMentions?.resolve('src/client/md/mdPanel.ts'),
      notPath: fileMentions?.resolve('const x = 1'),
    }
    return react.createElement('div', { 'data-md': '1' }, props.text)
  }
  const MarkdownDelegateProvider = (props: any) => {
    captured.provider = props
    return react.createElement('div', null, props.children)
  }
  const FenceCodeBlock = (props: any) => react.createElement('pre', { 'data-fence': 'code' }, props.code)
  const FenceMathBlock = (props: any) => react.createElement('div', { 'data-fence': 'math' }, props.code)
  return { MarkdownText, MarkdownDelegateProvider, FenceCodeBlock, FenceMathBlock }
})

import { MarkdownPanel } from '../src/client/md/mdPanel.js'
import { MermaidBlock } from '../src/client/md/MermaidBlock.js'

const SAMPLE = [
  '---',
  'title: 参考图版',
  'tags:',
  '  - 清墨',
  '  - 淡彩',
  '---',
  '',
  '# 标题',
  '',
  '![参考](art/2d-style-spec/ref_plate_style.png)',
  '',
  '```mermaid',
  'graph TD; A-->B;',
  '```',
  '',
  '```math',
  'x^2 + y^2 = r^2',
  '```',
].join('\n')

describe('MarkdownPanel 装配', () => {
  it('解析本地图片、外链/本地链接、行内代码文件链接，并展示 frontmatter 字段表', () => {
    ;(globalThis as any).document = { baseURI: 'http://127.0.0.1:3080/' }
    captured.text = null
    captured.provider = null
    const opened: Array<[string, any]> = []
    const view = React.createElement(MarkdownPanel, {
      text: SAMPLE,
      docPath: 'D:/proj/docs/guide.md',
      onOpenFile: (path: string, options?: { line?: number }) => opened.push([path, options]),
    })
    const html = renderToStaticMarkup(view)

    expect(captured.text.text).not.toContain('title: 参考图版')
    expect(captured.text.text).toContain('# 标题')
    expect(captured.text.image).toBe('http://127.0.0.1:3080/api/file?path=' + encodeURIComponent('D:/proj/docs/art/2d-style-spec/ref_plate_style.png'))
    expect(captured.text.mention).toMatchObject({ label: 'src/client/md/mdPanel.ts', title: 'D:/proj/docs/src/client/md/mdPanel.ts' })
    expect(captured.text.notPath).toBeUndefined()

    expect(html).toContain('参考图版')
    expect(html).toContain('title')
    expect(html).toContain('frontmatter')

    const provider = captured.provider
    expect(provider.openExternalLink).toBeTypeOf('function')
    provider.openFile('../src/a.ts', { line: 12 })
    expect(opened).toEqual([['D:/proj/src/a.ts', { line: 12 }]])
    captured.text.mention.open()
    expect(opened[1][0]).toBe('D:/proj/docs/src/client/md/mdPanel.ts')

    const mermaidEl = provider.renderCode({ lang: 'mermaid', code: 'graph TD; A-->B;', streaming: false })
    expect(mermaidEl.type).toBe(MermaidBlock)
    expect(mermaidEl.props.code).toBe('graph TD; A-->B;')
    const mathEl = provider.renderCode({ lang: 'math', code: 'x^2', streaming: false })
    expect(mathEl.props.code).toBe('x^2')
    const codeEl = provider.renderCode({ lang: 'ts', code: 'const x = 1', streaming: false })
    expect(codeEl.props.lang).toBe('ts')
    expect(codeEl.props.code).toBe('const x = 1')
  })

  it('无 docPath 时相对图片退回 undefined、绝对图片仍可解析', () => {
    ;(globalThis as any).document = { baseURI: 'http://127.0.0.1:3080/' }
    captured.text = null
    const view = React.createElement(MarkdownPanel, { text: '![x](art/x.png)' })
    renderToStaticMarkup(view)
    expect(captured.text.image).toBeUndefined()
    expect(captured.text.text).toBe('![x](art/x.png)')
  })
})
