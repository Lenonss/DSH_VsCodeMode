/**
 * 计划页骨架工具测试：模板替换、写入位置、已存在时保留、非法 slug 拒绝。
 * @author ddj 2026年11月27号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { skeletonText, writePlanSkeleton } from '../src/htmlPlanPageTool.js'
import { planRuntimeAssets } from '../src/planAutoPage.js'
import { packPlanPage } from '../src/planPagePack.js'
import { wrapAuthoredHtml } from '../src/planPageShell.js'

const roots: string[] = []

/** 建一个临时工作区。 */
function workspaceOf(): string {
  const dir = mkdtempSync(join(tmpdir(), 'htmlplan-page-'))
  roots.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('skeletonText', () => {
  it('标题槽位全部替换并转义', () => {
    expect(skeletonText('<title>{{title}}</title><h1>{{title}}</h1>', 'A & B'))
      .toBe('<title>A &amp; B</title><h1>A &amp; B</h1>')
  })

  it('标题为空时用「计划」', () => {
    expect(skeletonText('<h1>{{title}}</h1>', '')).toBe('<h1>计划</h1>')
  })
})

describe('writePlanSkeleton', () => {
  it('按技能模板写 plans/<slug>/plan.html，外壳引用运行时，只填 main', async () => {
    const cwd = workspaceOf()
    const result = await writePlanSkeleton({ cwd, slug: 'demo', title: '加个模式' })
    expect(result.ok).toBe(true)
    expect(result.pagePath).toBe('plans/demo/plan.html')

    const text = readFileSync(join(cwd, 'plans', 'demo', 'plan.html'), 'utf8')
    expect(text).toContain('runtime/htmlplan.css')
    expect(text).toContain('runtime/htmlplan.js')
    expect(text).toContain('<h1>加个模式</h1>')
    expect(text).toContain('<doc-gains>')
    expect(text).toContain('<doc-plan>')
    expect(result.hint).toContain('HTML 计划页：plans/demo/plan.html')
  })

  it('已存在时不覆盖，overwrite 才按模板重建', async () => {
    const cwd = workspaceOf()
    await writePlanSkeleton({ cwd, slug: 'demo', title: '第一版' })

    const again = await writePlanSkeleton({ cwd, slug: 'demo', title: '第二版' })
    expect(again.existing).toBe(true)
    expect(readFileSync(join(cwd, 'plans', 'demo', 'plan.html'), 'utf8')).toContain('第一版')

    const forced = await writePlanSkeleton({ cwd, slug: 'demo', title: '第二版', overwrite: true })
    expect(forced.existing).toBeUndefined()
    expect(readFileSync(join(cwd, 'plans', 'demo', 'plan.html'), 'utf8')).toContain('第二版')
  })

  it('原计划文件存在时，换 slug 只返回原页，不新建文件', async () => {
    const cwd = workspaceOf()
    await writePlanSkeleton({ cwd, slug: 'demo', title: '第一版' })
    const moved = await writePlanSkeleton({ cwd, slug: 'demo-v2', title: '第二版', original: 'plans/demo/plan.html' })
    expect(moved.ok).toBe(true)
    expect(moved.existing).toBe(true)
    expect(moved.pagePath).toBe('plans/demo/plan.html')
    expect(moved.hint).toContain('不得新建')
    expect(existsSync(join(cwd, 'plans', 'demo-v2', 'plan.html'))).toBe(false)
    expect(readFileSync(join(cwd, 'plans', 'demo', 'plan.html'), 'utf8')).toContain('第一版')
  })

  it('原计划文件存在时，overwrite=true 也不重建原页', async () => {
    const cwd = workspaceOf()
    await writePlanSkeleton({ cwd, slug: 'demo', title: '第一版' })
    const forced = await writePlanSkeleton({ cwd, slug: 'demo', title: '第二版', overwrite: true, original: 'plans/demo/plan.html' })
    expect(forced.existing).toBe(true)
    expect(readFileSync(join(cwd, 'plans', 'demo', 'plan.html'), 'utf8')).toContain('第一版')
  })

  it('原计划文件丢失后才允许生成新的计划页', async () => {
    const cwd = workspaceOf()
    await writePlanSkeleton({ cwd, slug: 'demo', title: '第一版' })
    rmSync(join(cwd, 'plans', 'demo', 'plan.html'))
    const renewed = await writePlanSkeleton({ cwd, slug: 'demo-v2', title: '第二版', original: 'plans/demo/plan.html' })
    expect(renewed.ok).toBe(true)
    expect(renewed.existing).toBeUndefined()
    expect(renewed.pagePath).toBe('plans/demo-v2/plan.html')
    expect(existsSync(join(cwd, 'plans', 'demo-v2', 'plan.html'))).toBe(true)
  })

  it('非法 slug 被拒绝，不写任何文件', async () => {
    const cwd = workspaceOf()
    const result = await writePlanSkeleton({ cwd, slug: '../escape', title: 'x' })
    expect(result.ok).toBe(false)
    expect(result.error).toContain('slug')
    expect(existsSync(join(cwd, 'plans'))).toBe(false)
  })

  it('骨架打包后被套进统一外壳，main 里的内容保留', async () => {
    const cwd = workspaceOf()
    await writePlanSkeleton({ cwd, slug: 'demo', title: '加个模式' })

    const packed = await packPlanPage(cwd, 'plans/demo/plan.html')
    const assets = await planRuntimeAssets()
    const html = wrapAuthoredHtml(packed, assets.shell, assets)

    expect(html).toContain('<title>加个模式</title>')
    expect(html).toContain('<doc-gains>')
    expect(html).toContain('<doc-plan>')
    expect(html).toContain('把这里换成一句可真可假的主张。')
    expect(html).toContain('data-htmlplan-packed')
    expect(html.match(/<main>/g)?.length).toBe(1)
    expect(html).not.toMatch(/href="[^"]*htmlplan\.css"/)
  })
})
