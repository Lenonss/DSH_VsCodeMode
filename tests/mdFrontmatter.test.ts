/**
 * Markdown frontmatter 拆分与顶层字段解析单测。
 * 作者 ddj 2026年12月30号
 */
import { describe, expect, it } from 'vitest'
import { frontmatterFields, splitFrontmatter } from '../src/client/md/mdFrontmatter.js'

describe('splitFrontmatter', () => {
  it('拆分正常的 frontmatter 并保留正文', () => {
    const text = '---\ntitle: Hello\nslug: /a\n---\n# 正文\n\n内容\n'
    expect(splitFrontmatter(text)).toEqual({
      source: 'title: Hello\nslug: /a',
      body: '# 正文\n\n内容\n',
    })
  })

  it('允许首行带 UTF-8 BOM', () => {
    const text = '\uFEFF---\ntitle: Hi\n---\nbody'
    expect(splitFrontmatter(text)).toEqual({ source: 'title: Hi', body: 'body' })
  })

  it('支持 CRLF 并保留正文原样', () => {
    const text = '---\r\ntitle: Hi\r\n---\r\nbody\r\nline2'
    expect(splitFrontmatter(text)).toEqual({ source: 'title: Hi', body: 'body\r\nline2' })
  })

  it('支持空块与 ... 闭合行', () => {
    expect(splitFrontmatter('---\n---\nbody')).toEqual({ source: '', body: 'body' })
    expect(splitFrontmatter('---\r\n...\r\nbody')).toEqual({ source: '', body: 'body' })
  })

  it('缺少闭合行时返回 undefined', () => {
    expect(splitFrontmatter('---\ntitle: Hi\nbody')).toBeUndefined()
    expect(splitFrontmatter('---\n')).toBeUndefined()
    expect(splitFrontmatter('---')).toBeUndefined()
  })

  it('正文第一行不是 --- 或首行不是 --- 时不算 frontmatter', () => {
    expect(splitFrontmatter('# Title\n---\na: 1\n---')).toBeUndefined()
    expect(splitFrontmatter('\n---\na: 1\n---')).toBeUndefined()
    expect(splitFrontmatter(' ---\na: 1\n---')).toBeUndefined()
    expect(splitFrontmatter('--- x\na: 1\n---')).toBeUndefined()
  })

  it('第一个闭合行结束 frontmatter，其余内容留在正文', () => {
    const text = '---\na: 1\n---\nb: 2\n---\nbody'
    expect(splitFrontmatter(text)).toEqual({ source: 'a: 1', body: 'b: 2\n---\nbody' })
  })

  it('允许两条分隔线行尾带空白，闭合行后无换行也可识别', () => {
    expect(splitFrontmatter('---  \t\na: 1\n--- \t\n\nbody  \n')).toEqual({
      source: 'a: 1',
      body: '\nbody  \n',
    })
    expect(splitFrontmatter('---\na: 1\n---')).toEqual({ source: 'a: 1', body: '' })
  })
})

describe('frontmatterFields', () => {
  it('解析普通键值并保持文档顺序', () => {
    const source = 'title: Hello\nversion: 1.2.0\ndraft: false'
    expect(frontmatterFields(source)).toEqual([
      { key: 'title', value: 'Hello', block: false },
      { key: 'version', value: '1.2.0', block: false },
      { key: 'draft', value: 'false', block: false },
    ])
  })

  it('保留键的原始写法，允许点/短横线/下划线', () => {
    const source = 'my-key_1.2: value\n中文键: 文本'
    expect(frontmatterFields(source)).toEqual([
      { key: 'my-key_1.2', value: 'value', block: false },
      { key: '中文键', value: '文本', block: false },
    ])
  })

  it('值中可以包含冒号和井号', () => {
    const source = 'url: https://example.com/a:b\nnote: time 10:30:00\ntag: a # b #c'
    expect(frontmatterFields(source)).toEqual([
      { key: 'url', value: 'https://example.com/a:b', block: false },
      { key: 'note', value: 'time 10:30:00', block: false },
      { key: 'tag', value: 'a # b #c', block: false },
    ])
  })

  it('解析成对引号并只处理约定的转义', () => {
    const source = [
      "single: 'it''s ok'",
      'double: "say \\"hi\\" and \\\\ path"',
      'raw: "keep \\n text"',
      "plain: don't strip",
      "empty: ''",
      'quoted-hash: "#fff"',
    ].join('\n')
    expect(frontmatterFields(source)).toEqual([
      { key: 'single', value: "it's ok", block: false },
      { key: 'double', value: 'say "hi" and \\ path', block: false },
      { key: 'raw', value: 'keep \\n text', block: false },
      { key: 'plain', value: "don't strip", block: false },
      { key: 'empty', value: '', block: false },
      { key: 'quoted-hash', value: '#fff', block: false },
    ])
  })

  it('空值得到空字符串且不误判块', () => {
    const source = 'empty:\nspaced:   \nnext: ok'
    expect(frontmatterFields(source)).toEqual([
      { key: 'empty', value: '', block: false },
      { key: 'spaced', value: '', block: false },
      { key: 'next', value: 'ok', block: false },
    ])
  })

  it('忽略空行与整行注释，空值后仅缩进注释不算块', () => {
    const source = '# 头部注释\n\ntitle: Hello\n  # 缩进注释\n  \nempty:\n  # 值后注释\nnext: ok\n'
    expect(frontmatterFields(source)).toEqual([
      { key: 'title', value: 'Hello', block: false },
      { key: 'empty', value: '', block: false },
      { key: 'next', value: 'ok', block: false },
    ])
  })

  it('空源、空白或仅注释返回空数组', () => {
    expect(frontmatterFields('')).toEqual([])
    expect(frontmatterFields('  \n\n   \n')).toEqual([])
    expect(frontmatterFields('# a\n   # b\n')).toEqual([])
  })

  it('解析列表块并继续解析后续顶层键', () => {
    const source = 'tags:\n  - alpha\n  - beta\nnext: 1'
    expect(frontmatterFields(source)).toEqual([
      { key: 'tags', value: '- alpha\n- beta', block: true },
      { key: 'next', value: '1', block: false },
    ])
  })

  it('解析嵌套映射块并保留相对缩进', () => {
    const source = 'config:\n  server:\n    host: localhost\n    port: 8080\ntitle: demo'
    expect(frontmatterFields(source)).toEqual([
      { key: 'config', value: 'server:\n  host: localhost\n  port: 8080', block: true },
      { key: 'title', value: 'demo', block: false },
    ])
  })

  it('按最小缩进去除块公共前缀并 trimEnd', () => {
    const source = 'items:\n    - one\n      - nested\n\n    - two\n\n\nnext: x'
    expect(frontmatterFields(source)).toEqual([
      { key: 'items', value: '- one\n  - nested\n\n- two', block: true },
      { key: 'next', value: 'x', block: false },
    ])
  })

  it('解析 | 与 > 块标量，保留块内注释行与相对换行', () => {
    const source = [
      'desc: |',
      '  line1',
      '  line2',
      '',
      '  # 块内部内容',
      'folded: >',
      '  hello',
      '  world',
      'tail: ok',
    ].join('\n')
    expect(frontmatterFields(source)).toEqual([
      { key: 'desc', value: 'line1\nline2\n\n# 块内部内容', block: true },
      { key: 'folded', value: 'hello\nworld', block: true },
      { key: 'tail', value: 'ok', block: false },
    ])
  })

  it('支持 CRLF 输入', () => {
    const source = 'title: Hi\r\ntags:\r\n  - a\r\n  - b\r\nempty:'
    expect(frontmatterFields(source)).toEqual([
      { key: 'title', value: 'Hi', block: false },
      { key: 'tags', value: '- a\n- b', block: true },
      { key: 'empty', value: '', block: false },
    ])
  })

  it('非映射或非法行返回 undefined', () => {
    expect(frontmatterFields('- a\n- b')).toBeUndefined()
    expect(frontmatterFields('just text')).toBeUndefined()
    expect(frontmatterFields('a: 1\nb')).toBeUndefined()
    expect(frontmatterFields('a: 1\n---')).toBeUndefined()
    expect(frontmatterFields('a: 1\n...')).toBeUndefined()
    expect(frontmatterFields('key : value')).toBeUndefined()
    expect(frontmatterFields('  a: 1')).toBeUndefined()
    expect(frontmatterFields('a: 1\n  - stray')).toBeUndefined()
  })

  it('制表符缩进按解析失败处理', () => {
    expect(frontmatterFields('\ta: 1')).toBeUndefined()
    expect(frontmatterFields('tags:\n\t- a')).toBeUndefined()
    expect(frontmatterFields('tags:\n  - a\n\tb: 1')).toBeUndefined()
  })
})
