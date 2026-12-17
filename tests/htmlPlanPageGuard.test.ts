/**
 * 原计划文件守卫测试：存在必须原地改，丢失才允许新建；登记随规划轮次保留与清空。
 * @author ddj 2026年12月17号
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { claimPlanPage, judgeSubmission, resolvePagePath, samePlanPath, workspacePlanPath } from '../src/htmlPlanPageGuard.js'
import { flushHtmlPlan, htmlPlanStateOf, resetHtmlPlanState, setHtmlPlanActive, setHtmlPlanPage } from '../src/htmlPlanState.js'
import { planPageToolOptions, writePlanSkeleton } from '../src/htmlPlanPageTool.js'

const originalHome = process.env.DSH_HOME
let home = ''
const roots: string[] = []

/** 建一个临时工作区。 */
function workspaceOf(): string {
  const dir = mkdtempSync(join(tmpdir(), 'htmlplan-origin-'))
  roots.push(dir)
  return dir
}

/** 在工作区里放一个文件。 */
function pageOf(cwd: string, rel: string, body: string): void {
  const file = join(cwd, ...rel.split('/'))
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, body, 'utf8')
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'htmlplan-guard-home-'))
  process.env.DSH_HOME = home
  resetHtmlPlanState()
})

afterEach(async () => {
  await flushHtmlPlan()
  resetHtmlPlanState()
  if (originalHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalHome
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
})

describe('路径归一', () => {
  it('相对与绝对路径都归到同一文件，工作区外的路径不认', () => {
    const cwd = workspaceOf()
    const abs = resolvePagePath(cwd, 'plans\\demo\\plan.html')
    expect(abs).toBeTruthy()
    expect(samePlanPath(abs, resolvePagePath(cwd, 'plans/demo/plan.html'))).toBe(true)
    expect(workspacePlanPath(cwd, abs ?? '')).toBe('plans/demo/plan.html')
    expect(workspacePlanPath(cwd, resolvePagePath(cwd, '../outside.html') ?? '')).toBeNull()
  })
})

describe('judgeSubmission', () => {
  it('原页存在且声明同一路径：允许并继续登记原页', async () => {
    const cwd = workspaceOf()
    pageOf(cwd, 'plans/demo/plan.html', 'v1')
    expect(await judgeSubmission(cwd, 'plans/demo/plan.html', 'plans/demo/plan.html'))
      .toEqual({ ok: true, page: 'plans/demo/plan.html' })
    const abs = resolvePagePath(cwd, 'plans/demo/plan.html') ?? ''
    expect(await judgeSubmission(cwd, 'plans/demo/plan.html', abs))
      .toEqual({ ok: true, page: 'plans/demo/plan.html' })
  })

  it('原页存在时换路径或没有页面声明都拒绝', async () => {
    const cwd = workspaceOf()
    pageOf(cwd, 'plans/demo/plan.html', 'v1')
    pageOf(cwd, 'plans/demo-v2/plan.html', 'v2')
    const other = await judgeSubmission(cwd, 'plans/demo/plan.html', 'plans/demo-v2/plan.html')
    expect(other.ok).toBe(false)
    expect(other.error).toContain('原计划文件仍存在')
    expect(other.error).toContain('plans/demo/plan.html')
    const none = await judgeSubmission(cwd, 'plans/demo/plan.html', null)
    expect(none.ok).toBe(false)
  })

  it('原页丢失后允许新路径并登记新页；新页还没落盘则留给标准页', async () => {
    const cwd = workspaceOf()
    pageOf(cwd, 'plans/demo-v2/plan.html', 'v2')
    expect(await judgeSubmission(cwd, 'plans/demo/plan.html', 'plans/demo-v2/plan.html'))
      .toEqual({ ok: true, page: 'plans/demo-v2/plan.html' })
    expect(await judgeSubmission(cwd, 'plans/demo/plan.html', 'plans/demo-v3/plan.html'))
      .toEqual({ ok: true })
  })

  it('首次提交：已有作者页就登记，没有页面则留给标准页', async () => {
    const cwd = workspaceOf()
    pageOf(cwd, 'plans/demo/plan.html', 'v1')
    expect(await judgeSubmission(cwd, undefined, 'plans/demo/plan.html'))
      .toEqual({ ok: true, page: 'plans/demo/plan.html' })
    expect(await judgeSubmission(cwd, undefined, null)).toEqual({ ok: true })
  })

  it('工作区外的作者页拒绝登记', async () => {
    const cwd = workspaceOf()
    const outside = workspaceOf()
    pageOf(outside, 'plan.html', 'x')
    const verdict = await judgeSubmission(cwd, undefined, resolvePagePath(outside, 'plan.html'))
    expect(verdict.ok).toBe(false)
    expect(verdict.error).toContain('工作区内')
  })
})

describe('claimPlanPage 与原计划文件登记', () => {
  it('首次提交登记原页；换页被拒；原页删除后才可换新页', async () => {
    const cwd = workspaceOf()
    pageOf(cwd, 'plans/demo/plan.html', 'v1')
    pageOf(cwd, 'plans/demo-v2/plan.html', 'v2')
    setHtmlPlanActive('s1', true)

    await claimPlanPage(cwd, 's1', '# 计划：第一版\nHTML 计划页：plans/demo/plan.html')
    expect(htmlPlanStateOf('s1')?.page).toBe('plans/demo/plan.html')

    await expect(claimPlanPage(cwd, 's1', '# 计划：第二版\nHTML 计划页：plans/demo-v2/plan.html'))
      .rejects.toThrow(/原计划文件仍存在/)
    expect(htmlPlanStateOf('s1')?.page).toBe('plans/demo/plan.html')

    rmSync(join(cwd, 'plans', 'demo', 'plan.html'))
    await claimPlanPage(cwd, 's1', '# 计划：第二版\nHTML 计划页：plans/demo-v2/plan.html')
    expect(htmlPlanStateOf('s1')?.page).toBe('plans/demo-v2/plan.html')
  })

  it('同一轮内保留登记，退出或新开一轮时清空', () => {
    setHtmlPlanActive('s2', true)
    setHtmlPlanPage('s2', 'plans/demo/plan.html')
    setHtmlPlanPage('s2', 'plans/demo/plan.html')
    setHtmlPlanActive('s2', true)
    expect(htmlPlanStateOf('s2')?.page).toBe('plans/demo/plan.html')
    setHtmlPlanActive('s2', false)
    expect(htmlPlanStateOf('s2')?.page).toBeUndefined()
    setHtmlPlanActive('s2', true)
    expect(htmlPlanStateOf('s2')?.page).toBeUndefined()
    setHtmlPlanPage('never-seen', 'plans/x/plan.html')
    expect(htmlPlanStateOf('never-seen')).toBeUndefined()
  })

  it('html_plan_page 执行时把新 slug 指回原路径，不新建文件；原页丢失后才允许新建', async () => {
    const cwd = workspaceOf()
    await writePlanSkeleton({ cwd, slug: 'demo', title: '第一版' })
    setHtmlPlanActive('s3', true)
    setHtmlPlanPage('s3', 'plans/demo/plan.html')
    const tool = planPageToolOptions(() => cwd)

    const redirected = await tool.execute({ slug: 'demo-v2', title: '第二版' }, { agent: { session: { id: 's3' } } })
    expect(redirected.ok).toBe(true)
    expect(redirected.existing).toBe(true)
    expect(redirected.pagePath).toBe('plans/demo/plan.html')
    expect(redirected.hint).toContain('不得新建')
    expect(existsSync(join(cwd, 'plans', 'demo-v2', 'plan.html'))).toBe(false)
    expect(readFileSync(join(cwd, 'plans', 'demo', 'plan.html'), 'utf8')).toContain('第一版')

    rmSync(join(cwd, 'plans', 'demo', 'plan.html'))
    const renewed = await tool.execute({ slug: 'demo-v2', title: '重建' }, { agent: { session: { id: 's3' } } })
    expect(renewed.ok).toBe(true)
    expect(renewed.existing).toBeUndefined()
    expect(renewed.pagePath).toBe('plans/demo-v2/plan.html')
    expect(existsSync(join(cwd, 'plans', 'demo-v2', 'plan.html'))).toBe(true)
  })
})
