/**
 * HTML 计划模式状态旁车测试：写入即读、按会话隔离、落盘后能恢复、坏文件不炸。
 *
 * 这层存在的理由：宿主重启后会话投影可能先折出错的活跃态，规则段落与退出工具准入
 * 不能跟着飘，所以状态按会话 id 单独记一份并落盘。
 * @author ddj 2026年11月27号
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { htmlPlanModeFile } from '../src/paths.js'
import {
  flushHtmlPlan,
  htmlPlanStateOf,
  loadHtmlPlanState,
  resetHtmlPlanState,
  sessionIdOf,
  setHtmlPlanActive,
  setHtmlPlanApproved,
  setHtmlPlanGoal,
  setHtmlPlanPage,
} from '../src/htmlPlanState.js'

const originalHome = process.env.DSH_HOME
let home = ''

/** 等到状态文件出现（落盘是异步排队的）。 */
async function waitFile(timeoutMs = 2000): Promise<boolean> {
  const file = htmlPlanModeFile()
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (existsSync(file)) return true
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return false
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'dsh-htmlplan-state-'))
  process.env.DSH_HOME = home
  resetHtmlPlanState()
})

afterEach(async () => {
  // 先等排队中的写盘落地，再还原 DSH_HOME，否则迟到的那次写会落进真实 home。
  await flushHtmlPlan()
  resetHtmlPlanState()
  if (originalHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalHome
  rmSync(home, { recursive: true, force: true })
})

describe('htmlPlanState 写入与读取', () => {
  it('写入立即可读，entered 一次为真后保持', () => {
    expect(htmlPlanStateOf('s1')).toBeUndefined()
    setHtmlPlanActive('s1', true)
    expect(htmlPlanStateOf('s1')).toEqual({ active: true, entered: true, files: [] })
    setHtmlPlanActive('s1', false)
    expect(htmlPlanStateOf('s1')).toEqual({ active: false, entered: true, files: [] })
  })

  it('按会话隔离，互不影响', () => {
    setHtmlPlanActive('a', true)
    setHtmlPlanActive('b', false)
    expect(htmlPlanStateOf('a')).toEqual({ active: true, entered: true, files: [] })
    expect(htmlPlanStateOf('b')).toEqual({ active: false, entered: false, files: [] })
    expect(htmlPlanStateOf('')).toBeUndefined()
  })

  it('原计划文件在同一轮内保留，退出或新开一轮时清空', () => {
    setHtmlPlanActive('s1', true)
    setHtmlPlanPage('s1', 'plans\\demo\\plan.html')
    expect(htmlPlanStateOf('s1')).toEqual({ active: true, entered: true, files: [], page: 'plans/demo/plan.html' })
    setHtmlPlanActive('s1', true)
    expect(htmlPlanStateOf('s1')?.page).toBe('plans/demo/plan.html')
    setHtmlPlanActive('s1', false)
    expect(htmlPlanStateOf('s1')).toEqual({ active: false, entered: true, files: [] })
    setHtmlPlanActive('s1', true)
    expect(htmlPlanStateOf('s1')).toEqual({ active: true, entered: true, files: [] })
    setHtmlPlanPage('never-seen', 'plans/x/plan.html')
    expect(htmlPlanStateOf('never-seen')).toBeUndefined()
  })

  it('sessionIdOf 只认字符串 id', () => {
    expect(sessionIdOf({ id: 'x' })).toBe('x')
    expect(sessionIdOf({})).toBe('')
    expect(sessionIdOf(undefined)).toBe('')
    expect(sessionIdOf({ id: 42 })).toBe('')
  })
})

describe('htmlPlanState 落盘与恢复', () => {
  it('写入后落盘，重新加载能恢复（重启场景）', async () => {
    setHtmlPlanActive('s1', true)
    setHtmlPlanActive('s1', false)
    expect(await waitFile()).toBe(true)

    // 模拟宿主重启：清内存，再从盘上加载。
    resetHtmlPlanState()
    await loadHtmlPlanState()
    expect(htmlPlanStateOf('s1')).toEqual({ active: false, entered: true, files: [] })
  })

  it('原计划文件落盘后能恢复', async () => {
    setHtmlPlanActive('s1', true)
    setHtmlPlanPage('s1', 'plans/demo/plan.html')
    await flushHtmlPlan()

    resetHtmlPlanState()
    await loadHtmlPlanState()
    expect(htmlPlanStateOf('s1')).toEqual({ active: true, entered: true, files: [], page: 'plans/demo/plan.html' })
  })

  it('合并另一进程记录时保留它们的原计划文件登记', async () => {
    const file = htmlPlanModeFile()
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify({
      version: 1,
      sessions: { other: { active: true, entered: true, files: [], page: 'plans/other/plan.html' } },
    }), 'utf8')

    setHtmlPlanActive('mine', true)
    await flushHtmlPlan()

    const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
      sessions: Record<string, { page?: string }>
    }
    expect(parsed.sessions.other.page).toBe('plans/other/plan.html')
    expect(parsed.sessions.mine.page).toBeUndefined()
  })

  it('状态文件缺失或损坏都按无记录处理，不抛错', async () => {
    await loadHtmlPlanState()
    expect(htmlPlanStateOf('s1')).toBeUndefined()

    resetHtmlPlanState()
    const file = htmlPlanModeFile()
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, '{ 这不是 json', 'utf8')
    await expect(loadHtmlPlanState()).resolves.toBeUndefined()
    expect(htmlPlanStateOf('s1')).toBeUndefined()
  })

  it('版本不符的旧文件同样按无记录处理', async () => {
    const file = htmlPlanModeFile()
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify({ version: 99, sessions: { s1: { active: true, entered: true } } }), 'utf8')
    resetHtmlPlanState()
    await loadHtmlPlanState()
    expect(htmlPlanStateOf('s1')).toBeUndefined()
  })

  it('落盘内容是可读 JSON，字段齐全', async () => {
    setHtmlPlanActive('s1', true)
    expect(await waitFile()).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const parsed = JSON.parse(readFileSync(htmlPlanModeFile(), 'utf8')) as {
      version: number
      sessions: Record<string, { active: boolean; entered: boolean }>
    }
    expect(parsed.version).toBe(1)
    expect(parsed.sessions.s1).toEqual({ active: true, entered: true, files: [] })
  })

  it('落盘合并另一进程写的会话记录，不整块覆盖', async () => {
    // 桌面端与 Web 端是两个宿主进程、共用同一份文件：对方写的会话必须留着。
    const file = htmlPlanModeFile()
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify({ version: 1, sessions: { other: { active: true, entered: true } } }), 'utf8')

    setHtmlPlanActive('mine', true)
    await flushHtmlPlan()

    const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
      sessions: Record<string, { active: boolean; entered: boolean }>
    }
    expect(parsed.sessions.other).toEqual({ active: true, entered: true, files: [] })
    expect(parsed.sessions.mine).toEqual({ active: true, entered: true, files: [] })
  })
})

describe('htmlPlanState 目标与批准标记', () => {
  it('goal 与 approved 落盘后能恢复，退出会清掉它们', async () => {
    setHtmlPlanActive('sg', true)
    setHtmlPlanGoal('sg', true)
    setHtmlPlanApproved('sg', true, 'plans/demo/plan.html')
    expect(htmlPlanStateOf('sg')).toMatchObject({ active: true, goal: true, approved: true, approvedPage: 'plans/demo/plan.html' })
    await flushHtmlPlan()

    resetHtmlPlanState()
    await loadHtmlPlanState()
    expect(htmlPlanStateOf('sg')).toMatchObject({ active: true, goal: true, approved: true, approvedPage: 'plans/demo/plan.html' })

    setHtmlPlanActive('sg', false)
    expect(htmlPlanStateOf('sg')).toMatchObject({ active: false, entered: true })
    expect(htmlPlanStateOf('sg')?.goal).toBeUndefined()
    expect(htmlPlanStateOf('sg')?.approved).toBeUndefined()
  })
})
