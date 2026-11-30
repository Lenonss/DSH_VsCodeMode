/**
 * 计划页外壳测试：模板槽位填充、转义与作者页套壳（保留头部/正文，换掉外壳）。
 * @author ddj 2026年11月27号
 */
import { describe, expect, it } from 'vitest'
import {
  BUILTIN_PLAN_SHELL,
  escapeHtml,
  escapeScriptText,
  fillPlanShell,
  wrapAuthoredHtml,
} from '../src/planPageShell.js'

const ASSETS = { css: '.css{}', js: 'console.log(1)' }

/** 打包后的作者页：自带外壳、运行时与页级样式/脚本。 */
const PACKED = [
  '<!doctype html>',
  '<html lang="en" data-htmlplan-packed>',
  '<meta charset="utf-8">',
  '<title>作者页标题</title>',
  '<style data-htmlplan>RUNTIME-CSS</style>',
  '<style data-mock-shared>.ui{}</style>',
  '<script data-htmlplan>RUNTIME-JS</script>',
  '<body>',
  '<header><h1>作者页标题</h1><doc-changes new="1"></doc-changes></header>',
  '<main>',
  '<doc-plan><doc-claim><p>一条主张</p><doc-ask id="q">问题</doc-ask></doc-claim></doc-plan>',
  '</main>',
  '<script>initMocks()</script>',
  '</body>',
  '</html>',
].join('\n')

describe('fillPlanShell', () => {
  it('替换已知槽位，未知槽位留空串', () => {
    const shell = '<p>{{title}}</p><div>{{main}}</div><i>{{nope}}</i>'
    expect(fillPlanShell(shell, {
      lang: 'zh-CN', title: '标题', header: '', main: '正文',
      extra: '', feedback: 'on', style: '', script: '',
    })).toBe('<p>标题</p><div>正文</div><i></i>')
  })

  it('CSS/JS 里的 $& 与 $1 按原文保留，不被当成替换模式', () => {
    const shell = '<style>{{style}}</style><script>{{script}}</script>'
    const html = fillPlanShell(shell, {
      lang: 'zh-CN', title: '', header: '', main: '',
      extra: '', feedback: 'off', style: 'a::after{content:"$&"}', script: 'const r = "$1"',
    })
    expect(html).toContain('content:"$&"')
    expect(html).toContain('const r = "$1"')
  })
})

describe('转义', () => {
  it('escapeHtml 处理文本与属性都会用到的四个字符', () => {
    expect(escapeHtml('a < b & "c"')).toBe('a &lt; b &amp; &quot;c&quot;')
  })

  it('escapeScriptText 只转义 </script', () => {
    expect(escapeScriptText('const a = "</script>"')).toBe('const a = "<\\/script>"')
  })
})

describe('wrapAuthoredHtml', () => {
  it('换掉外壳：保留头部与正文，运行时用随包资产，页级样式与脚本作为附加块', () => {
    const html = wrapAuthoredHtml(PACKED, BUILTIN_PLAN_SHELL, ASSETS)
    expect(html).toContain('<html lang="en" data-htmlplan-packed>')
    expect(html).toContain('<title>作者页标题</title>')
    expect(html).toContain('<h1>作者页标题</h1><doc-changes new="1">')
    expect(html).toContain('<doc-plan><doc-claim><p>一条主张</p>')
    expect(html).toContain('.css{}')
    expect(html).toContain('console.log(1)')
    expect(html).toContain('.ui{}')
    expect(html).toContain('initMocks()')
    expect(html).not.toContain('RUNTIME-CSS')
    expect(html).not.toContain('RUNTIME-JS')
    expect(html).toContain('data-feedback="on"')
  })

  it('没有决策时答复条关闭', () => {
    const page = PACKED.replace(/<doc-ask[^>]*>[\s\S]*?<\/doc-ask>/, '')
    expect(wrapAuthoredHtml(page, BUILTIN_PLAN_SHELL, ASSETS)).toContain('data-feedback="off"')
  })

  it('页面没有 main 时原样返回', () => {
    const page = '<html><body><p>文档页</p></body></html>'
    expect(wrapAuthoredHtml(page, BUILTIN_PLAN_SHELL, ASSETS)).toBe(page)
  })

  it('没有 header 时用标题补一个 h1', () => {
    const page = PACKED.replace(/<header>[\s\S]*?<\/header>/, '')
    expect(wrapAuthoredHtml(page, BUILTIN_PLAN_SHELL, ASSETS)).toContain('<h1>作者页标题</h1>')
  })
})
