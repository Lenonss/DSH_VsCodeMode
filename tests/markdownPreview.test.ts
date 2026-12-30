/**
 * Markdown 文件判定单测：扩展名识别与边界（.mdx 明确排除）。
 * 另钉住预览面板接线：本地图片解析、外链与围栏委托、文档路径传递。
 * 断言使用字符串字面量，不依赖 path.join。
 * 作者 ddj 2026年09月18号 / 2026年12月30号
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isMarkdownPath } from '../src/client/markdownPreview.js'

describe('isMarkdownPath', () => {
  it('识别 .md 与 .markdown（大小写不敏感）', () => {
    expect(isMarkdownPath('README.md')).toBe(true)
    expect(isMarkdownPath('docs/guide.MARKDOWN')).toBe(true)
    expect(isMarkdownPath('a/b/c.Md')).toBe(true)
  })

  it('兼容反斜杠分隔的 Windows 路径', () => {
    expect(isMarkdownPath('C:\\proj\\docs\\README.MD')).toBe(true)
  })

  it('排除 .mdx（渲染器只走 GFM，JSX 会被当字面文本，预览反而误导）', () => {
    expect(isMarkdownPath('page.mdx')).toBe(false)
  })

  it('排除其它扩展名与无扩展名路径', () => {
    expect(isMarkdownPath('main.ts')).toBe(false)
    expect(isMarkdownPath('notes.mdown')).toBe(false)
    expect(isMarkdownPath('README.md.bak')).toBe(false)
    expect(isMarkdownPath('md')).toBe(false)
    expect(isMarkdownPath('.md')).toBe(false)
    expect(isMarkdownPath('')).toBe(false)
  })
})

describe('Markdown 预览面板接线', () => {
  const panel = readFileSync(new URL('../src/client/md/mdPanel.ts', import.meta.url), 'utf8')
  const editor = readFileSync(new URL('../src/client/ui/EditorView.ts', import.meta.url), 'utf8')

  it('面板把本地图片解析器与文档路径接进官方原语', () => {
    expect(panel).toContain('docImageUrl(docPath, value, document.baseURI)')
    expect(panel).toContain('pathImages')
    expect(panel).toContain('fileMentions')
    expect(panel).toContain('localImagePathOf')
    expect(panel).toContain('resolveDocTarget')
  })

  it('围栏委托覆盖 mermaid 与其余官方代码块/公式块', () => {
    expect(panel).toContain("fence.lang === 'mermaid'")
    expect(panel).toContain('MermaidBlock')
    expect(panel).toContain('FenceMathBlock')
    expect(panel).toContain('FenceCodeBlock')
    expect(panel).toContain('renderCode')
  })

  it('frontmatter 单独展示且外链走新窗口打开', () => {
    expect(panel).toContain('splitFrontmatter')
    expect(panel).toContain('frontmatterFields')
    expect(panel).toContain('openExternalLink')
    expect(panel).toContain("'_blank'")
  })

  it('编辑器传入当前 Markdown 绝对路径并按 options.line 定位', () => {
    expect(editor).toContain('docPath: absoluteOf(active, cwd)')
    expect(editor).toContain('openFileAt(path, options?.line ?? 1)')
  })
})
