/**
 * 计划页内容引用集成测试：标准页 ref 围栏、作者页 doc-code/doc-text 打包与缓存刷新。
 * @author ddj 2026年12月16号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BUILTIN_PLAN_SHELL } from '../src/planPageShell.js'
import { writePlanSkeleton } from '../src/htmlPlanPageTool.js'
import { renderAutoPlanPage, renderPlanMarkdown } from '../src/planAutoPage.js'
import { clearPlanPagePackCache, packPlanPage } from '../src/planPagePack.js'

const ASSETS = { css: '', js: '', shell: BUILTIN_PLAN_SHELL }
const roots: string[] = []

/**
 * 建一个临时工作区。
 * @author ddj 2026年12月16号
 * @returns 工作区绝对路径
 */
function workspaceOf(): string {
  const dir = mkdtempSync(join(tmpdir(), 'htmlplan-content-'))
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
function putFile(root: string, relative: string, content: string): string {
  const path = join(root, relative)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
  return path
}

/**
 * 写一页引用代码和文案的作者页。
 * @author ddj 2026年12月16号
 * @param root 工作区
 * @param body 主张内 HTML
 * @returns 页面绝对路径
 */
function writePage(root: string, body: string): string {
  const dir = join(root, 'plans', 'ref-probe')
  mkdirSync(dir, { recursive: true })
  const page = join(dir, 'plan.html')
  writeFileSync(page, [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<meta charset="utf-8">',
    '<title>引用测试</title>',
    '<link rel="stylesheet" href="runtime/htmlplan.css">',
    '<script src="runtime/htmlplan.js" defer></script>',
    '<body>',
    '<main>',
    '<doc-gains><ul><li>能直接看到引用原文。</li></ul></doc-gains>',
    '<doc-plan>',
    '<doc-claim>',
    '<p>引用能显示原文。</p>',
    body,
    '</doc-claim>',
    '<doc-claim aux="scope"><p>不改其它。</p></doc-claim>',
    '</doc-plan>',
    '</main>',
    '</body>',
    '</html>',
  ].join('\n'))
  return page
}

afterEach(() => {
  clearPlanPagePackCache()
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('标准页 ref 围栏', () => {
  it('代码引用填入指定行段，保留高亮、说明与来源', () => {
    const root = workspaceOf()
    putFile(root, 'src/order.ts', 'line1\nline2\nline3\nline4\n')
    const plan = [
      '# 计划：引用代码',
      '',
      '## 只展示目标行。',
      '',
      '```ref src="src/order.ts" lines="2-3" hl="3" caption="状态判断"',
      '```',
    ].join('\n')
    const html = renderAutoPlanPage(plan, ASSETS, { cwd: root })
    expect(html).toContain('<doc-code file="src/order.ts" lang="ts" lines="2-3" hl="3" caption="状态判断">')
    expect(html).toContain('<script type="text/plain">line2\nline3</script>')
    expect(html).not.toContain('line1')
    expect(html).not.toContain(' collapsed>')
  })

  it('文案按小节引用，包含子小节并排除下一个同级小节', () => {
    const root = workspaceOf()
    putFile(root, 'docs/refund.md', [
      '# 退款',
      '## 退款规则',
      '主规则。',
      '### 例外',
      '例外说明。',
      '## 其他',
      '不展示。',
    ].join('\n'))
    const plan = [
      '# 计划：引用文案',
      '',
      '## 展示现有规则。',
      '',
      '```ref src="docs/refund.md" section="退款规则" caption="现有规则原文"',
      '```',
    ].join('\n')
    const html = renderAutoPlanPage(plan, ASSETS, { cwd: root })
    expect(html).toContain('<doc-text file="docs/refund.md" lang="md" section="退款规则"')
    expect(html).toContain('### 例外')
    expect(html).not.toContain('不展示。')
  })

  it('长引用默认折叠，写 open 时不折叠', () => {
    const root = workspaceOf()
    putFile(root, 'src/long.ts', Array.from({ length: 45 }, (_, i) => 'line' + String(i + 1)).join('\n'))
    const long = '# 计划：长引用\n\n## 长代码。\n\n```ref src="src/long.ts" lines="1-45"\n```'
    expect(renderAutoPlanPage(long, ASSETS, { cwd: root })).toContain(' collapsed>')
    const open = long.replace('lines="1-45"', 'lines="1-45" open')
    expect(renderAutoPlanPage(open, ASSETS, { cwd: root })).not.toContain(' collapsed>')
  })

  it('缺失文件、越界路径、无工作区与带正文的 ref 围栏都显示错误卡而不丢主张', () => {
    const root = workspaceOf()
    putFile(root, 'src/a.ts', 'a\n')
    const cases = [
      ['# 计划：x\n\n## 主张还在。\n\n```ref src="src/none.ts" lines="1"\n```', { cwd: root }, '找不到引用文件'],
      ['# 计划：x\n\n## 主张还在。\n\n```ref src="../outside.ts" lines="1"\n```', { cwd: root }, '找不到引用文件'],
      ['# 计划：x\n\n## 主张还在。\n\n```ref src="src/a.ts" lines="1"\n```', undefined, '没有会话工作区'],
      ['# 计划：x\n\n## 主张还在。\n\n```ref src="src/a.ts" lines="1"\n不该写正文\n```', { cwd: root }, '正文留空'],
    ] as const
    for (const [plan, context, message] of cases) {
      const html = renderAutoPlanPage(plan, ASSETS, context)
      expect(html).toContain('<p>主张还在。</p>')
      expect(html).toContain('doc-ref-error')
      expect(html).toContain(message)
    }
  })

  it('整页引用合计超过 256 KB 时只给超出块错误卡，不静默截断', () => {
    const root = workspaceOf()
    const block = Array.from({ length: 60 }, () => 'x'.repeat(1000)).join('\n')
    for (let i = 1; i <= 5; i++) putFile(root, 'src/long' + String(i) + '.ts', block)
    const refs = Array.from({ length: 5 }, (_, i) => '```ref src="src/long' + String(i + 1) + '.ts" lines="1-60"\n```').join('\n\n')
    const plan = '# 计划：超上限\n\n## 多个引用。\n\n' + refs
    const html = renderAutoPlanPage(plan, ASSETS, { cwd: root })
    expect((html.match(/<doc-code /g) ?? []).length).toBe(4)
    expect(html).toContain('整页引用内容超过 256 KB 上限')
  })

  it('结构识别不到时的文档页也支持 ref 围栏', () => {
    const root = workspaceOf()
    putFile(root, 'src/a.ts', 'only line\n')
    const html = renderPlanMarkdown('# 计划：纯文档\n\n```ref src="src/a.ts" lines="1"\n```', { cwd: root })
    expect(html.body).toContain('<doc-code file="src/a.ts"')
    expect(html.body).toContain('only line')
  })
})

describe('作者页引用打包', () => {
  it('doc-code 与 doc-text 从工作区填入原文，脚本闭合标签被转义', async () => {
    const root = workspaceOf()
    putFile(root, 'src/order.ts', 'one\ntwo\nthree\n')
    putFile(root, 'docs/refund.md', '# 退款\n## 规则\n正文 </script><script>alert(1)</script>\n## 其他\n不展示\n')
    writePage(root, [
      '<doc-code src="src/order.ts" lines="2-3" caption="目标行"></doc-code>',
      '<doc-text src="docs/refund.md" section="规则" caption="现有规则"></doc-text>',
    ].join('\n'))
    const html = await packPlanPage(root, 'plans/ref-probe/plan.html')
    expect(html).toMatch(/<doc-code\b[^>]*file="src\/order\.ts"/)
    expect(html).toContain('two\nthree')
    expect(html).toMatch(/<doc-text\b[^>]*file="docs\/refund\.md"/)
    expect(html).toContain('section="规则"')
    expect(html).toContain('正文 <\\/script><script>alert(1)<\\/script>')
    expect(html).not.toContain('不展示')
  })

  it('引用缺失显示错误卡且页面仍能打包，敏感文件内容不进页面', async () => {
    const root = workspaceOf()
    putFile(root, 'src/leak.ts', 'const password = "supersecretvalue123"\n')
    writePage(root, [
      '<doc-code src="src/none.ts" lines="1"></doc-code>',
      '<doc-code src="src/leak.ts" lines="1"></doc-code>',
    ].join('\n'))
    const html = await packPlanPage(root, 'plans/ref-probe/plan.html')
    expect(html).toContain('doc-ref-error')
    expect(html).toContain('找不到引用文件')
    expect(html).toContain('疑似包含密钥')
    expect(html).not.toContain('supersecretvalue123')
  })

  it('骨架模板注释里的示例标签不会被当成引用，真实引用与附件正常打包', async () => {
    const root = workspaceOf()
    putFile(root, 'src/order.ts', 'one\ntwo\n')
    putFile(root, 'plans/ref-skeleton/assets/shot.txt', 'screenshot text')
    const scaffold = await writePlanSkeleton({ cwd: root, slug: 'ref-skeleton', title: '骨架引用' })
    expect(scaffold.ok).toBe(true)

    const pagePath = join(root, 'plans', 'ref-skeleton', 'plan.html')
    const page = readFileSync(pagePath, 'utf8')
      .replace('把这里换成一句可真可假的主张。', '真实引用能显示。')
      .replace('依据写在主张下面：清单、表格、代码块、doc-mock 都可以。', [
        '<doc-code src="src/order.ts" lines="1-2" caption="真实代码"></doc-code>',
        '<doc-attach label="截图" caption="附件"><doc-file src="assets/shot.txt">截图文本</doc-file></doc-attach>',
      ].join('\n'))
    writeFileSync(pagePath, page)

    const html = await packPlanPage(root, 'plans/ref-skeleton/plan.html')
    expect(html).toContain('one\ntwo')
    expect(html).toContain('真实代码')
    expect(html).toContain('<doc-attach')
    expect(html).toContain('data:text/plain;charset=utf-8;base64,')
    expect(html).not.toContain('class="doc-ref-error"')
    expect(html).not.toContain('找不到引用文件')
  })

  it('注释里的示例标签不会吞掉真实引用块或留下错误卡', async () => {
    const root = workspaceOf()
    putFile(root, 'src/a.ts', 'real line\n')
    writePage(root, [
      '<!-- <doc-code src="src/none.ts" lines="1"></doc-code> -->',
      '<doc-code src="src/a.ts" lines="1"></doc-code>',
    ].join('\n'))

    const html = await packPlanPage(root, 'plans/ref-probe/plan.html')
    expect(html).toContain('real line')
    expect(html).not.toContain('class="doc-ref-error"')
  })

  it('被引用文件改动后重新打包会拿到新内容', async () => {
    const root = workspaceOf()
    const source = putFile(root, 'src/order.ts', 'old line\n')
    writePage(root, '<doc-code src="src/order.ts" lines="1"></doc-code>')
    const first = await packPlanPage(root, 'plans/ref-probe/plan.html')
    expect(first).toContain('old line')
    writeFileSync(source, 'new line\n')
    const second = await packPlanPage(root, 'plans/ref-probe/plan.html')
    expect(second).toContain('new line')
    expect(second).not.toContain('old line')
  })
})
