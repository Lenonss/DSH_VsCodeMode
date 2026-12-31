/**
 * 结果页工具测试：生成落盘、字段校验、手写页保护、非法输入拒绝。
 * @author ddj 2026年12月31号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HTML_RESULT_MARK, HTML_RESULT_TOOL } from '../src/shared/htmlResult.js'
import { planSkillFile } from '../src/planPageShell.js'
import { resultToolOptions } from '../src/htmlResultPageTool.js'

const roots: string[] = []

/**
 * 建一个临时工作区。
 * @author ddj 2026年12月31号
 * @returns 工作区绝对路径
 */
async function workspaceOf(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'html-result-page-'))
  roots.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/**
 * 一份最小合法 ResultSpec。
 * @author ddj 2026年12月31号
 * @returns ResultSpec
 */
function minimalSpec(): Record<string, unknown> {
  return {
    version: 1,
    title: '迁移结果',
    blocks: [{ type: 'paragraph', text: '全部完成。' }],
  }
}

/**
 * 构造工具 execute 函数。
 * @author ddj 2026年12月31号
 * @param cwd 工作区
 * @returns execute 函数
 */
function executorOf(cwd: string) {
  const options = resultToolOptions(() => cwd)
  return options.execute as (args: Record<string, unknown>, exec: Record<string, unknown>) => Promise<Record<string, unknown>>
}

describe('html_result_page', () => {
  it('合法 spec 生成页面、旁车与运行时，页面带生成标记与标题', async () => {
    const cwd = await workspaceOf()
    const execute = executorOf(cwd)
    const result = await execute({ slug: 'report-demo', spec: minimalSpec() }, { agent: { session: {} } })
    expect(result.ok).toBe(true)
    expect(result.pagePath).toBe('results/report-demo/result.html')
    expect(result.title).toBe('迁移结果')
    expect(String(result.hint)).toContain('results/report-demo/result.html')

    const dir = join(cwd, 'results', 'report-demo')
    const page = readFileSync(join(dir, 'result.html'), 'utf8')
    expect(page).toContain(HTML_RESULT_MARK)
    expect(page).toMatch(/data-result-nonce="[0-9a-f-]{8,}"/)
    expect(page).toContain('data-result-page="results/report-demo/result.html"')
    expect(page).toContain('<script data-edrv-html-result-bridge>')
    expect(page).toContain('<h1>迁移结果</h1>')
    expect(readFileSync(join(dir, 'result.spec.json'), 'utf8')).toContain('"title": "迁移结果"')
    expect(readFileSync(join(dir, 'runtime', 'htmlplan.css'), 'utf8')).toBe(readFileSync(planSkillFile('runtime/htmlplan.css'), 'utf8'))
    expect(readFileSync(join(dir, 'runtime', 'htmlplan.js'), 'utf8')).toBe(readFileSync(planSkillFile('runtime/htmlplan.js'), 'utf8'))
  })

  it('spec 校验失败返回数据路径且不写文件', async () => {
    const cwd = await workspaceOf()
    const execute = executorOf(cwd)
    const spec = minimalSpec()
    delete spec.title
    const result = await execute({ slug: 'bad-demo', spec }, { agent: { session: {} } })
    expect(result.ok).toBe(false)
    expect(JSON.stringify(result.errors)).toContain('spec.title')
    expect(existsSync(join(cwd, 'results', 'bad-demo', 'result.html'))).toBe(false)
    expect(existsSync(join(cwd, 'results'))).toBe(false)
  })

  it('手写页不被覆盖，带生成标记的页面可重新生成', async () => {
    const cwd = await workspaceOf()
    const execute = executorOf(cwd)
    const dir = join(cwd, 'results', 'manual-demo')
    await mkdir(dir, { recursive: true })
    writeFileSync(join(dir, 'result.html'), '<!doctype html><h1>手写页</h1>')
    const blocked = await execute({ slug: 'manual-demo', spec: minimalSpec() }, { agent: { session: {} } })
    expect(blocked.ok).toBe(false)
    expect(String(blocked.error)).toContain('手写结果页')
    expect(readFileSync(join(dir, 'result.html'), 'utf8')).toContain('手写页')

    const first = await execute({ slug: 'again-demo', spec: minimalSpec() }, { agent: { session: {} } })
    expect(first.ok).toBe(true)
    const next = minimalSpec()
    next.title = '第二版'
    const second = await execute({ slug: 'again-demo', spec: next }, { agent: { session: {} } })
    expect(second.ok).toBe(true)
    expect(readFileSync(join(cwd, 'results', 'again-demo', 'result.html'), 'utf8')).toContain('第二版')
  })

  it('非法 slug、非对象 spec 与缺工作区被拒绝', async () => {
    const cwd = await workspaceOf()
    const execute = executorOf(cwd)
    const badSlug = await execute({ slug: '../escape', spec: minimalSpec() }, { agent: { session: {} } })
    expect(badSlug.ok).toBe(false)
    expect(String(badSlug.error)).toContain('slug')
    const badSpec = await execute({ slug: 'demo', spec: [] }, { agent: { session: {} } })
    expect(badSpec).toEqual({ ok: false, error: 'spec 必须是 ResultSpec 对象' })
    const noCwd = await resultToolOptions(() => null).execute({ slug: 'demo', spec: minimalSpec() }, { agent: { session: {} } }) as Record<string, unknown>
    expect(noCwd.ok).toBe(false)
    expect(existsSync(join(cwd, 'results'))).toBe(false)
    expect(HTML_RESULT_TOOL).toBe('html_result_page')
  })
})
