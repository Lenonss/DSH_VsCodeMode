/**
 * HTML 计划页交互原型：```ui 围栏 → doc-mock proto、原型 HTML 净化、运行时 API 与规则文案。
 * 运行时 DOM 行为（工具条、检视器）在浏览器里实测，这里锁可静态断言的部分。
 * @author ddj 2026年11月30号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseFenceAttrs, planRuntimeAssets, renderAutoPlanPage, sanitizeProtoHtml } from '../src/planAutoPage.js'
import { htmlPlanRulesText } from '../src/htmlPlanGuidance.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const RUNTIME = join(ROOT, 'skills/dsh-vscodemode-html-plan/runtime')
const tempRoots: string[] = []

/**
 * 建一个临时工作区。
 * @author ddj 2026年11月30号
 * @returns 绝对路径
 */
function workspaceOf(): string {
  const dir = mkdtempSync(join(tmpdir(), 'htmlplan-proto-'))
  tempRoots.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/**
 * 渲染一页标准计划页（正文 → HTML）。
 * @author ddj 2026年11月30号
 * @param markdown 计划正文
 * @returns 完整页面 HTML
 */
async function pageOf(markdown: string): Promise<string> {
  return renderAutoPlanPage(markdown, await planRuntimeAssets())
}

describe('```ui 围栏 → 交互原型', () => {
  it('围栏转成 doc-mock proto，并带上宽度、外框与主题', async () => {
    const html = await pageOf([
      '# 计划：导出面板',
      '',
      '导出时给一版新面板。',
      '',
      '## 读者能直接操作这版面板。',
      '',
      '```ui w=1180 frame=phone theme=dark,light caption="演示数据"',
      '<div class="panel" data-action="toggle">面板</div>',
      '```',
      '',
      '## 不改什么',
      '',
      '- 不动导出实现。',
    ].join('\n'))
    expect(html).toContain('<doc-mock proto frame="phone" w="1180" theme="dark light" caption="演示数据">')
    expect(html).toContain('<template>')
    expect(html).toContain('<div class="panel" data-action="toggle">面板</div>')
  })

  it('不写属性时用 none 外框与 480 宽度', async () => {
    const html = await pageOf(['# 计划：面板', '', '## 有一版面板。', '', '```ui', '<div>x</div>', '```', ''].join('\n'))
    expect(html).toContain('<doc-mock proto frame="none" w="480">')
  })

  it('```html 还是普通代码块，不会变成原型', async () => {
    const html = await pageOf(['# 计划：代码', '', '## 代码块保持原样。', '', '```html', '<div>hi</div>', '```', ''].join('\n'))
    const main = html.slice(html.indexOf('<main>'), html.indexOf('</main>'))
    expect(main).not.toContain('<doc-mock')
    expect(main).toContain('<doc-code lang="html"')
  })

  it('原型里的 HTML 不会漏进决策或「为什么」的文本', async () => {
    const html = await pageOf([
      '# 计划：面板',
      '',
      '## 为什么',
      '',
      '```ui',
      '<p>这段原型文案不该被当成诉求</p>',
      '```',
      '',
      '## 决策清单',
      '',
      '1. 面板放哪 | 右侧 | 底部',
    ].join('\n'))
    expect(html).toContain('doc-mock proto')
    expect(html).not.toContain('这段原型文案不该被当成诉求</p><doc-ask')
  })
})

describe('```ui live 围栏 → 能跑脚本的原型', () => {
  it('带 script 时输出 live，脚本不再被剥掉', async () => {
    const html = await pageOf([
      '# 计划：面板',
      '',
      '## 面板能切页签。',
      '',
      '```ui w=560',
      '<div data-panel="a">A</div>',
      '<script>document.body.dataset.ready = "1"</script>',
      '```',
    ].join('\n'))
    expect(html).toContain('<doc-mock proto live')
    expect(html).toContain('document.body.dataset.ready')
  })

  it('写 live 但没脚本时也按 live 输出', async () => {
    const html = await pageOf(['# 计划：面板', '', '## 有面板。', '', '```ui live w=560', '<div>x</div>', '```'].join('\n'))
    expect(html).toContain('<doc-mock proto live')
  })

  it('live=0 时即使有脚本也走净化', async () => {
    const html = await pageOf(['# 计划：面板', '', '## 有面板。', '', '```ui live=0', '<div onclick="x()">x</div>', '<script>y()</script>', '```'].join('\n'))
    expect(html).toContain('<doc-mock proto frame=')
    expect(html).not.toContain('proto live')
    const block = html.slice(html.indexOf('<doc-mock'), html.indexOf('</doc-mock>'))
    expect(block).not.toContain('onclick')
    expect(block).not.toContain('<script')
  })

  it('live 原型里的 </template 被转义，不提前关掉模板', async () => {
    const html = await pageOf(['# 计划：面板', '', '## 有面板。', '', '```ui live', '<p>a</p></template><p>b</p>', '```'].join('\n'))
    expect(html).toContain('<\\/template>')
  })
})

describe('sanitizeProtoHtml', () => {
  it('剥掉能执行代码的标签与事件属性', () => {
    const dirty = '<div onclick="steal()"><script>alert(1)</script><img src=x onerror=alert(1)></div><iframe src="https://e"></iframe>'
    const clean = sanitizeProtoHtml(dirty)
    expect(clean).not.toContain('<script')
    expect(clean).not.toContain('onerror')
    expect(clean).not.toContain('onclick')
    expect(clean).not.toContain('<iframe')
    expect(clean).toContain('<div')
    expect(clean).toContain('<img')
  })

  it('剥掉 javascript: 与 data:text/html 链接，保留样式与 data-action', () => {
    const clean = sanitizeProtoHtml('<a href="javascript:alert(1)">x</a><img src="data:text/html;base64,AA"><b data-action="go" style="color:red">y</b>')
    expect(clean).not.toContain('javascript:')
    expect(clean).not.toContain('data:text/html')
    expect(clean).toContain('data-action="go"')
    expect(clean).toContain('style="color:red"')
  })

  it('不让原型里的 </template> 提前关掉模板', () => {
    expect(sanitizeProtoHtml('<p>a</p></template><div>b</div>')).not.toContain('</template>')
  })
})

describe('parseFenceAttrs', () => {
  it('读得出带引号与不带引号的值', () => {
    expect(parseFenceAttrs(' w=1180 frame=phone theme=dark,light caption="演示数据 一份" ')).toEqual({
      w: '1180', frame: 'phone', theme: 'dark,light', caption: '演示数据 一份',
    })
  })

  it('非法主题名不进属性', async () => {
    const html = await pageOf(['# 计划：面板', '', '## 有面板。', '', '```ui theme=dark,<script>', '<div>x</div>', '```', ''].join('\n'))
    expect(html).toContain('theme="dark"')
    expect(html).not.toContain('theme="dark <script>"')
  })
})

describe('运行时暴露的 API', () => {
  const runtime = readFileSync(join(RUNTIME, 'htmlplan.js'), 'utf8')

  it('有 HtmlPlan.ui 的五个方法', () => {
    for (const name of ['mock(target)', 'on(root, selector, type, handler)', 'state(target, init)', 'drag(handle, opts', 'scrub(target, opts', 'inspect(title, target, opts)']) {
      expect(runtime).toContain(name)
    }
  })

  it('检视器搬活的节点，不克隆，也不调用 requestFullscreen', () => {
    expect(runtime).toContain('function openInspector')
    expect(runtime).toContain('hold.replaceWith(target)')
    expect(runtime).not.toContain('requestFullscreen(')
  })

  it('doc-mock 认 proto / theme / widths，并注入工具条', () => {
    expect(runtime).toContain("el.hasAttribute('proto')")
    expect(runtime).toContain("el.getAttribute('widths')")
    expect(runtime).toContain("class: 'mk-tools'")
  })
})

describe('规则文案', () => {
  it('写明 ```ui 围栏与 HtmlPlan.ui，并禁止手写 shadow/全屏', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('```ui')
    expect(text).toContain('HtmlPlan.ui')
    expect(text).toContain('requestFullscreen')
    expect(text).toContain('doc-mock proto')
  })
})

describe('pack 校验', () => {
  it('中文主张的句号不再被当成「没写完整句子」，原型属性也不报错', () => {
    const root = workspaceOf()
    const dir = join(root, 'plans', 'proto-page')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'plan.html'), [
      '<!doctype html>',
      '<html lang="zh-CN">',
      '<meta charset="utf-8">',
      '<title>原型校验</title>',
      '<link rel="stylesheet" href="runtime/htmlplan.css">',
      '<script src="runtime/htmlplan.js" defer></script>',
      '<body><main><doc-gains><ul><li>能直接操作这版面板。</li></ul></doc-gains><doc-plan>',
      '<doc-claim><p>读者能直接操作这版面板。</p>',
      '<doc-mock proto theme="dark light" widths="760 1180" w="760"><template><div>x</div></template></doc-mock>',
      '</doc-claim>',
      '<doc-claim aux="scope"><p>不改其它。</p></doc-claim>',
      '</doc-plan></main></body></html>',
    ].join('\n'))

    const result = spawnSync(process.execPath, [join(RUNTIME, 'pack.mjs'), 'plans/proto-page/plan.html', '--root', root, '--lint-only'], { cwd: root, encoding: 'utf8' })
    const out = String(result.stdout ?? '') + String(result.stderr ?? '')
    expect(out).toContain('lint clean')
    expect(out).not.toContain('write a full sentence')
  })

  it('缺少收益模块报错，内容为空也报错，排在主张树之后则警告', () => {
    const root = workspaceOf()
    const dir = join(root, 'plans', 'gains-probe')
    mkdirSync(dir, { recursive: true })
    const head = [
      '<!doctype html>',
      '<html lang="zh-CN">',
      '<meta charset="utf-8">',
      '<title>收益校验</title>',
      '<link rel="stylesheet" href="runtime/htmlplan.css">',
      '<script src="runtime/htmlplan.js" defer></script>',
      '<body><main>',
    ]
    const claim = '<doc-claim><p>读者能直接操作这版面板。</p></doc-claim>'
    const scope = '<doc-claim aux="scope"><p>不改其它。</p></doc-claim>'
    const lint = (lines: string[]): string => {
      writeFileSync(join(dir, 'plan.html'), lines.join('\n'))
      const result = spawnSync(process.execPath, [join(RUNTIME, 'pack.mjs'), 'plans/gains-probe/plan.html', '--root', root, '--lint-only'], { cwd: root, encoding: 'utf8' })
      return String(result.stdout ?? '') + String(result.stderr ?? '')
    }

    const missing = lint([...head, '<doc-plan>', claim, scope, '</doc-plan></main></body></html>'])
    expect(missing).toContain('missing <doc-gains>')

    const empty = lint([...head, '<doc-gains> </doc-gains>', '<doc-plan>', claim, scope, '</doc-plan></main></body></html>'])
    expect(empty).toContain('<doc-gains> is empty')

    const misplaced = lint([...head, '<doc-plan>', claim, scope, '</doc-plan>', '<doc-gains><ul><li>更省事。</li></ul></doc-gains>', '</main></body></html>'])
    expect(misplaced).toContain('after doc-plan')
  })
})
