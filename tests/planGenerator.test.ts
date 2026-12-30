/**
 * PlanSpec generator tests: validation, rendering, file ownership and Markdown derivation.
 * @author ddj 2026年12月28号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validatePlanSpec } from '../skills/dsh-vscodemode-html-plan/runtime/generate-plan.mjs'
import { planSkillFile } from '../src/planPageShell.js'
import { packPlanPage } from '../src/planPagePack.js'
import { buildPlan, generatePlanPage, generateSubmission } from '../src/planGenerator.js'

const tempRoots: string[] = []

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plan-generator-'))
  tempRoots.push(root)
  return root
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function sampleSpec(): Record<string, unknown> {
  return {
    version: 1,
    title: '计划生成器',
    summary: '一份数据生成可读的计划页。',
    why: ['少写 HTML。'],
    gains: ['只交数据就能生成页面。', '改计划重新生成即可。'],
    assignments: [
      { role: '主 Agent', task: '写 PlanSpec 并提交计划。', deliverable: '一份可审批的计划页。' },
    ],
    claims: [
      {
        id: 'flow',
        claim: '一条链路把数据变成计划页。',
        blocks: [
          { type: 'paragraph', text: '生成器校验后写出 **统一结构**。' },
          { type: 'flow', caption: '生成链路', nodes: [{ id: 'spec', label: '数据' }, { id: 'page', label: '页面' }], edges: [{ from: 'spec', to: 'page', label: '生成' }] },
        ],
        decisions: [
          {
            id: 'submit-mode',
            question: '生成器和提交动作怎么配合？',
            options: [
              { label: '一份 spec 直接提交', detail: '自动生成页面和文字', recommended: true },
              { label: '先生成预览再提交', detail: '多一次调用' },
            ],
          },
        ],
        children: [
          { claim: '文字字段先转义再输出。', blocks: [{ type: 'note', tone: 'info', title: '安全', text: '原始 HTML 不会直接进入正文。' }] },
        ],
      },
    ],
    scope: { claim: '不改审批通道。', blocks: [] },
  }
}

describe('validatePlanSpec', () => {
  it('接受合法的结构化计划', () => {
    expect(validatePlanSpec(sampleSpec())).toEqual({ ok: true, errors: [] })
  })

  it('把错误定位到具体字段和数据路径', () => {
    const bad = sampleSpec() as Record<string, unknown>
    const claims = bad.claims as Array<Record<string, unknown>>
    const blocks = claims[0].blocks as Array<Record<string, unknown>>
    blocks.push({ type: 'source' })
    claims[0].decisions = [{ question: '只有一个选项', options: ['唯一'] }]
    const result = validatePlanSpec(bad)
    expect(result.ok).toBe(false)
    expect(result.errors.map((item) => item.path)).toEqual(expect.arrayContaining([
      'spec.claims[0].blocks[2].src',
      'spec.claims[0].decisions[0].options',
    ]))
  })

  it('拒绝缺少收益或主张的数据', () => {
    const bad = { version: 1, title: 'x', gains: [], claims: [] }
    const result = validatePlanSpec(bad)
    expect(result.ok).toBe(false)
    expect(result.errors.map((item) => item.path)).toEqual(expect.arrayContaining(['spec.gains', 'spec.claims']))
  })
})

describe('generatePlanPage', () => {
  it('写出生成页和 spec 旁车，并派生审批 Markdown', async () => {
    const root = tempRoot()
    const spec = sampleSpec()
    const result = await generatePlanPage({ cwd: root, slug: 'generator-demo', spec })
    expect(result.ok).toBe(true)
    expect(result.pagePath).toBe('plans/generator-demo/plan.html')
    expect(result.specPath).toBe(join(root, 'plans', 'generator-demo', 'plan.spec.json'))
    const page = readFileSync(result.absolutePath ?? '', 'utf8')
    expect(page).toContain('data-plan-generated="1"')
    expect(page).toContain('<doc-gains>')
    expect(page).toContain('<doc-ask id="submit-mode"')
    expect(page).toContain('一份 spec 直接提交')
    expect(page).toContain('value="一份 spec 直接提交" checked')
    expect(page).toContain('<doc-flow caption="生成链路">')
    expect(readFileSync(result.specPath ?? '', 'utf8')).toContain('"version": 1')
    const runtimeDir = join(root, 'plans', 'generator-demo', 'runtime')
    expect(readFileSync(join(runtimeDir, 'htmlplan.css'), 'utf8')).toBe(readFileSync(planSkillFile('runtime/htmlplan.css'), 'utf8'))
    expect(readFileSync(join(runtimeDir, 'htmlplan.js'), 'utf8')).toBe(readFileSync(planSkillFile('runtime/htmlplan.js'), 'utf8'))
    expect(result.markdown).toContain('# 计划：计划生成器')
    expect(result.markdown).toContain('## 做完你能得到什么')
    expect(result.markdown).toContain('## 不改什么')
    expect(result.markdown).toContain('一份 spec 直接提交 | 先生成预览再提交')
  })

  it('转义标题和正文，不让数据注入标签', async () => {
    const root = tempRoot()
    const spec = sampleSpec()
    spec.title = '<img src=x onerror=alert(1)>'
    spec.claims = [{ claim: '<script>alert(1)</script>', blocks: [{ type: 'paragraph', text: '<b>正文</b>' }] }]
    const result = await generatePlanPage({ cwd: root, slug: 'escape-demo', spec })
    expect(result.ok).toBe(true)
    const page = readFileSync(result.absolutePath ?? '', 'utf8')
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(page).toContain('&lt;b&gt;正文&lt;/b&gt;')
    expect(page).not.toContain('<script>alert(1)</script>')
  })

  it('引用只输出读取到的原文，坏路径显示错误卡', async () => {
    const root = tempRoot()
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(join(root, 'src', 'demo.ts'), 'export const answer = 42\n')
    const spec = sampleSpec()
    spec.claims = [{ claim: '展示真实代码。', blocks: [{ type: 'source', src: 'src/demo.ts', lines: '1-1', caption: '真实文件' }] }]
    const ok = await generatePlanPage({ cwd: root, slug: 'source-demo', spec })
    const page = readFileSync(ok.absolutePath ?? '', 'utf8')
    expect(page).toContain('<doc-code file="src/demo.ts"')
    expect(page).toContain('export const answer = 42')

    const missing = await generatePlanPage({ cwd: root, slug: 'missing-demo', spec: { ...sampleSpec(), claims: [{ claim: '坏引用', blocks: [{ type: 'source', src: '../escape.ts' }] }] } })
    const missingPage = readFileSync(missing.absolutePath ?? '', 'utf8')
    expect(missingPage).toContain('doc-ref-error')
  })

  it('重新生成覆盖生成页；手写页不被覆盖', async () => {
    const root = tempRoot()
    const slug = 'ownership-demo'
    const dir = join(root, 'plans', slug)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'plan.html'), '<!doctype html><main>手写页</main>')
    const blocked = await generatePlanPage({ cwd: root, slug, spec: sampleSpec() })
    expect(blocked.ok).toBe(false)
    expect(blocked.error).toContain('手写计划页')
    expect(readFileSync(join(dir, 'plan.html'), 'utf8')).toContain('手写页')

    const first = await generatePlanPage({ cwd: root, slug: 'generated-demo', spec: sampleSpec() })
    expect(first.ok).toBe(true)
    const spec = sampleSpec()
    spec.title = '第二版'
    const second = await generatePlanPage({ cwd: root, slug: 'generated-demo', spec })
    expect(second.ok).toBe(true)
    expect(readFileSync(second.absolutePath ?? '', 'utf8')).toContain('第二版')
  })

  it('校验失败不写文件', async () => {
    const root = tempRoot()
    const result = await generatePlanPage({ cwd: root, slug: 'bad-demo', spec: { version: 1, title: '', gains: [], claims: [] } })
    expect(result.ok).toBe(false)
    expect(result.errors?.length).toBeGreaterThan(0)
    expect(existsSync(join(root, 'plans', 'bad-demo', 'plan.html'))).toBe(false)
  })

  it('提交辅助把页面声明追加在派生 Markdown 后', async () => {
    const root = tempRoot()
    const result = await generateSubmission({ cwd: root, slug: 'submit-demo', spec: sampleSpec() })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan).toContain('HTML 计划页：plans/submit-demo/plan.html')
    expect(result.plan.trim().startsWith('# 计划：')).toBe(true)
  })

  it('含代码块的生成页能自动打包并内联运行时', async () => {
    const root = tempRoot()
    const spec = sampleSpec()
    spec.claims = [{
      claim: '代码块能随计划页一起打包。',
      blocks: [{ type: 'code', lang: 'ts', code: 'const view = "<div>ok</div>"' }],
      decisions: [],
      children: [],
    }]
    const generated = await generatePlanPage({ cwd: root, slug: 'code-pack-demo', spec })
    expect(generated.ok).toBe(true)

    const packed = await packPlanPage(root, generated.pagePath ?? '')

    expect(packed).toContain('<style data-htmlplan>')
    expect(packed).toContain('<script data-htmlplan>')
    expect(packed).not.toContain('href="runtime/htmlplan.css"')
    expect(packed).not.toContain('src="runtime/htmlplan.js"')
    expect(packed).toContain('&lt;div&gt;ok&lt;/div&gt;')
  })
})

describe('高级原型字段与页面脚本', () => {
  function uiSpec(): Record<string, unknown> {
    return {
      version: 1,
      title: '可点界面',
      gains: ['能直接点原型。'],
      assignments: [
        { role: '主 Agent', task: '写界面原型并提交计划。', deliverable: '可点的计划页。' },
      ],
      claims: [{
        claim: '界面原型支持多宽度与交互。',
        blocks: [{
          type: 'prototype',
          frame: 'none',
          width: 960,
          widths: [760, 960, 1180],
          fit: 'width',
          theme: 'dark light',
          thumbnail: true,
          live: true,
          caption: '点按钮切换状态。',
          html: '<div><button>切换</button></div><script>window.__ready = true</script>',
        }],
      }],
      pageScript: "const proto = HtmlPlan.ui.mock(document.querySelector('doc-mock[proto]')); HtmlPlan.ui.on(proto.root, 'button', 'click', () => {});",
    }
  }

  it('透传 widths / fit / thumbnail，并在 main 之后输出页面脚本', () => {
    const built = buildPlan(uiSpec(), tempRoot())
    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.html).toContain('<doc-mock proto live frame="none" w="960" widths="760 960 1180" fit="width" thumbnail theme="dark light" caption="点按钮切换状态。">')
    expect(built.html).toContain('<script>\ndocument.addEventListener(\'DOMContentLoaded\', function () {')
    expect(built.html).toContain('HtmlPlan.ui.mock')
    expect(built.html.indexOf('HtmlPlan.ui.mock')).toBeGreaterThan(built.html.indexOf('</main>'))
  })

  it('页面脚本里的 </script 被转义，不截断页面', () => {
    const spec = uiSpec()
    spec.pageScript = 'const text = "</script>"'
    const built = buildPlan(spec, tempRoot())
    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.html).toContain('<\\/script>')
    expect(built.html).not.toContain('const text = "</script>"')
  })

  it('校验 widths / fit / thumbnail / pageScript 的非法值', () => {
    const spec = uiSpec()
    const claims = spec.claims as Array<Record<string, unknown>>
    const blocks = claims[0].blocks as Array<Record<string, unknown>>
    blocks[0].widths = [100, 'wide']
    blocks[0].fit = 'stretch'
    blocks[0].thumbnail = 'yes'
    spec.pageScript = 42
    const result = validatePlanSpec(spec)
    expect(result.ok).toBe(false)
    expect(result.errors.map((item) => item.path)).toEqual(expect.arrayContaining([
      'spec.claims[0].blocks[0].widths[0]',
      'spec.claims[0].blocks[0].widths[1]',
      'spec.claims[0].blocks[0].fit',
      'spec.claims[0].blocks[0].thumbnail',
      'spec.pageScript',
    ]))
  })

  it('自带示例 spec 通过校验并生成可点原型', () => {
    const spec = JSON.parse(readFileSync(planSkillFile('examples/ui-prototype-plan.spec.json'), 'utf8'))
    expect(validatePlanSpec(spec)).toEqual({ ok: true, errors: [] })
    const built = buildPlan(spec, tempRoot())
    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.html).toContain('<doc-mock proto live')
    expect(built.html).toContain('widths="760 960 1180"')
    expect(built.html).toContain('HtmlPlan.ui.mock')
    expect(built.html).toContain('DOMContentLoaded')
  })
})

describe('计划页运行时视觉基线', () => {
  it('样式使用墨白与深色两套 token，并包含进度条、焦点与响应式规则', () => {
    const css = readFileSync(planSkillFile('runtime/htmlplan.css'), 'utf8')
    expect(css).toContain('--paper: #f7f7f8')
    expect(css).toContain(':root[data-theme="dark"]')
    expect(css).toContain('.nw-progress')
    expect(css).toContain(':focus-visible')
    expect(css).toContain('prefers-reduced-motion')
    expect(css).not.toContain('--accent: #c6613f')
  })

  it('运行时带阅读进度、宿主主题处理与分段原型工具条', () => {
    const js = readFileSync(planSkillFile('runtime/htmlplan.js'), 'utf8')
    expect(js).toContain('function initProgress')
    expect(js).toContain("role: 'progressbar'")
    expect(js).toContain('mk-seg-btn')
    expect(js).toContain('iconEl')
    expect(js).toContain("T('目录', 'Contents')")
  })
})

describe('PlanSpec 分工校验与渲染', () => {
  it('缺少或写错 assignments 时按数据路径报错', () => {
    const spec = sampleSpec()
    delete spec.assignments
    const missing = validatePlanSpec(spec)
    expect(missing.ok).toBe(false)
    expect(missing.errors.map((item) => item.path)).toContain('spec.assignments')

    const bad = sampleSpec()
    bad.assignments = [{ role: '', task: '写', deliverable: '' }]
    const wrong = validatePlanSpec(bad)
    expect(wrong.errors.map((item) => item.path)).toEqual(expect.arrayContaining([
      'spec.assignments[0].role',
      'spec.assignments[0].deliverable',
    ]))
  })

  it('分工渲染进计划页与审批 Markdown', () => {
    const built = buildPlan(sampleSpec(), tempRoot())
    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.html).toContain('aux="assignments"')
    expect(built.html).toContain('写 PlanSpec 并提交计划。')
    expect(built.markdown).toContain('## 分工')
    expect(built.markdown).toContain('一份可审批的计划页。')
  })
})
