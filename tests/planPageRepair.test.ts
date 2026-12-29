/**
 * 作者页打包失败自动修复测试：真实跑 pack.mjs 校验候选页、写回备份、次数与围栏。
 * @author ddj 2026年12月29号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clearPlanPagePackCache, packPlanPage } from '../src/planPagePack.js'
import { extractModelHtml, repairPlanPage, type RepairLlmLike, type RepairSlotLike } from '../src/planPageRepair.js'

const roots: string[] = []

/** 建一个临时工作区。 */
function workspaceOf(): string {
  const dir = mkdtempSync(join(tmpdir(), 'plan-repair-'))
  roots.push(dir)
  return dir
}

/** 一页可打包的 HTML（extra 用来注入让打包失败的内容）。 */
function pageHtml(extra = ''): string {
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<meta charset="utf-8">',
    '<title>修复测试</title>',
    '<link rel="stylesheet" href="runtime/htmlplan.css">',
    '<script src="runtime/htmlplan.js" defer></script>',
    '<body>',
    '<header><h1>修复测试</h1></header>',
    '<main><p>正文。</p></main>',
    extra,
    '</body>',
    '</html>',
  ].join('\n')
}

/** 写一页作者页并返回绝对路径。 */
function writePage(root: string, content: string, relative = 'plans/x/plan.html'): string {
  const absolute = join(root, relative)
  mkdirSync(join(absolute, '..'), { recursive: true })
  writeFileSync(absolute, content)
  return absolute
}

/** 假的辅助模型槽位（固定路由）。 */
function fakeSlot(): RepairSlotLike {
  return { async resolve() { return { route: { provider: 'test', model: 'fake' } } } }
}

/** 假的模型运行时：按顺序吐出预设输出，并记录每次发给模型的提示。 */
function fakeLlm(outputs: string[], prompts: string[] = []): RepairLlmLike {
  return {
    async prepareCall(config) {
      return {
        config,
        stream(options) {
          const messages = options.messages as Array<{ content: Array<{ text?: string }> }>
          prompts.push(String(messages?.[0]?.content?.[0]?.text ?? ''))
          const out = outputs.shift() ?? ''
          return (async function* () {
            yield { type: 'text-delta', index: 0, text: out }
            yield { type: 'finish', reason: { kind: 'stop' } }
          })() as AsyncIterable<never>
        },
      }
    },
  }
}

afterEach(() => {
  clearPlanPagePackCache()
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('repairPlanPage', () => {
  it('第一次没通过、第二次修好：写回原页并备份原文件', async () => {
    const root = workspaceOf()
    const broken = pageHtml('<doc-unknown>bad</doc-unknown>')
    const page = writePage(root, broken)
    const bad2 = pageHtml('<doc-unknown>still bad</doc-unknown>')
    const fixed = pageHtml()
    const prompts: string[] = []

    const outcome = await repairPlanPage({
      cwd: root, pagePath: 'plans/x/plan.html', error: '打包计划页失败：unknown doc-unknown',
      slot: fakeSlot(), llm: fakeLlm([bad2, fixed], prompts),
    })

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.html).toContain('data-htmlplan-packed')
    expect(outcome.backup).toBe('plans/x/plan.html.bak')
    expect(readFileSync(page, 'utf8')).toBe(fixed.trim())
    expect(readFileSync(page + '.bak', 'utf8')).toBe(broken)
    expect(prompts.length).toBe(2)
    expect(prompts[1]).toContain('第 2 次尝试')
    // 写回后缓存已清，重新打包拿到的是修复后的页面
    await expect(packPlanPage(root, 'plans/x/plan.html')).resolves.toContain('data-htmlplan-packed')
  })

  it('两次都没通过：不改原页、不生成备份', async () => {
    const root = workspaceOf()
    const broken = pageHtml('<doc-unknown>bad</doc-unknown>')
    const page = writePage(root, broken)
    const prompts: string[] = []

    const outcome = await repairPlanPage({
      cwd: root, pagePath: 'plans/x/plan.html', error: '打包计划页失败：unknown doc-unknown',
      slot: fakeSlot(), llm: fakeLlm([pageHtml('<doc-unknown>a</doc-unknown>'), pageHtml('<doc-unknown>b</doc-unknown>')], prompts),
    })

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.error).toContain('打包计划页失败')
    expect(readFileSync(page, 'utf8')).toBe(broken)
    expect(existsSync(page + '.bak')).toBe(false)
    expect(prompts.length).toBe(2)
  })

  it('手动重试只尝试一次', async () => {
    const root = workspaceOf()
    const broken = pageHtml('<doc-unknown>bad</doc-unknown>')
    const page = writePage(root, broken)
    const prompts: string[] = []

    const outcome = await repairPlanPage({
      cwd: root, pagePath: 'plans/x/plan.html', error: '打包计划页失败：unknown doc-unknown',
      slot: fakeSlot(), llm: fakeLlm([pageHtml('<doc-unknown>a</doc-unknown>'), pageHtml()], prompts),
      maxAttempts: 1,
    })

    expect(outcome.ok).toBe(false)
    expect(prompts.length).toBe(1)
    expect(readFileSync(page, 'utf8')).toBe(broken)
  })

  it('模型返回空内容或与原文一致时不写回', async () => {
    const root = workspaceOf()
    const broken = pageHtml('<doc-unknown>bad</doc-unknown>')
    const page = writePage(root, broken)

    const empty = await repairPlanPage({
      cwd: root, pagePath: 'plans/x/plan.html', error: '打包计划页失败：unknown doc-unknown',
      slot: fakeSlot(), llm: fakeLlm(['', '   ']),
    })
    expect(empty.ok).toBe(false)
    expect(readFileSync(page, 'utf8')).toBe(broken)

    const same = await repairPlanPage({
      cwd: root, pagePath: 'plans/x/plan.html', error: '打包计划页失败：unknown doc-unknown',
      slot: fakeSlot(), llm: fakeLlm([broken, broken]),
    })
    expect(same.ok).toBe(false)
    if (same.ok) return
    expect(same.error).toContain('一致')
    expect(readFileSync(page, 'utf8')).toBe(broken)
  })

  it('模型调用失败时保留原页', async () => {
    const root = workspaceOf()
    const broken = pageHtml('<doc-unknown>bad</doc-unknown>')
    const page = writePage(root, broken)
    const failing: RepairLlmLike = {
      async prepareCall(config) {
        return {
          config,
          stream() {
            return (async function* () {
              yield { type: 'finish', reason: { kind: 'error', failure: { code: 'BOOM', message: '模型不可用' } } }
            })() as AsyncIterable<never>
          },
        }
      },
    }

    const outcome = await repairPlanPage({
      cwd: root, pagePath: 'plans/x/plan.html', error: '打包计划页失败：unknown doc-unknown',
      slot: fakeSlot(), llm: failing,
    })
    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.error).toContain('BOOM')
    expect(readFileSync(page, 'utf8')).toBe(broken)
    expect(existsSync(page + '.bak')).toBe(false)
  })

  it('越界路径、非 HTML 与缺失文件直接拒绝，不调用模型', async () => {
    const root = workspaceOf()
    const prompts: string[] = []
    const llm = fakeLlm([pageHtml()], prompts)
    const slot = fakeSlot()

    await expect(repairPlanPage({ cwd: root, pagePath: '../escape.html', error: 'x', slot, llm })).resolves.toMatchObject({ ok: false })
    await expect(repairPlanPage({ cwd: root, pagePath: 'plans/x/missing.html', error: 'x', slot, llm })).resolves.toMatchObject({ ok: false })
    await expect(repairPlanPage({ cwd: root, pagePath: 'plans/x/plan.txt', error: 'x', slot, llm })).resolves.toMatchObject({ ok: false })
    expect(prompts.length).toBe(0)
  })
})

describe('extractModelHtml', () => {
  it('剥掉代码围栏与前后解释，只留完整 HTML 文档', () => {
    const fenced = '```html\n<!DOCTYPE html>\n<html><body><main>x</main></body></html>\n```'
    expect(extractModelHtml(fenced)).toBe('<!DOCTYPE html>\n<html><body><main>x</main></body></html>')
    const prose = '已修复如下：\n<!doctype html><html><body><main>y</main></body></html>\n希望有用。'
    expect(extractModelHtml(prose)).toBe('<!doctype html><html><body><main>y</main></body></html>')
    expect(extractModelHtml('没有 HTML')).toBe('没有 HTML')
  })
})
