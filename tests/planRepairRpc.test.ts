/**
 * 计划页修复 RPC 测试：开关读写、自动修复受开关控制、手动重试不受开关影响、打包失败带可修复标记。
 * @author ddj 2026年12月29号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRepairRpc } from '../src/planRepairRpc.js'
import { buildHandlers } from '../src/rpc.js'
import { clearPlanPagePackCache } from '../src/planPagePack.js'

const roots: string[] = []

/** 建一个临时工作区。 */
function workspaceOf(): string {
  const dir = mkdtempSync(join(tmpdir(), 'plan-repair-rpc-'))
  roots.push(dir)
  return dir
}

/** 构造带单个会话的假 Host 上下文。 */
function ctxOf(cwd: string): any {
  const session = { id: 's1', header: { cwd }, requestHeader: () => ({ config: { provider: 'p', model: 'm' } }) }
  return {
    get: (name: string) => name === 'sessions'
      ? { get: (id: string) => id === 's1' ? session : undefined, list: () => [session] }
      : undefined,
  }
}

/** 假的设置读写：内存开关。 */
function settingsOf(initial: boolean) {
  let enabled = initial
  return {
    planRepair: () => enabled,
    planRepairUpdate: async (value: boolean) => { enabled = value; return enabled },
  }
}

afterEach(() => {
  clearPlanPagePackCache()
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('计划页修复 RPC', () => {
  it('开关读写走设置句柄', async () => {
    const settings = settingsOf(true)
    const { handlers } = createRepairRpc({ ctx: ctxOf(workspaceOf()), settings, repair: async () => ({ ok: false, error: 'x' }) })
    await expect(handlers['edrv.planRepair.configGet']!({} as never)).resolves.toEqual({ ok: true, enabled: true })
    await expect(handlers['edrv.planRepair.configUpdate']!({ enabled: false } as never)).resolves.toEqual({ ok: true, enabled: false })
    expect(settings.planRepair()).toBe(false)
  })

  it('自动修复在开关关闭时拒绝；手动重试不受影响且只试一次', async () => {
    const calls: Array<{ manual?: boolean; pagePath: string }> = []
    const settings = settingsOf(false)
    const { handlers } = createRepairRpc({
      ctx: ctxOf(workspaceOf()),
      settings,
      repair: async (args) => {
        calls.push({ manual: args.manual, pagePath: args.pagePath })
        return { ok: true, html: '<!doctype html><html><head><title>t</title></head><body><header><h1>x</h1></header><main><p>y</p></main></body></html>', backup: 'plans/x/plan.html.bak' }
      },
    })

    const auto = await handlers['edrv.planPage.repair']!({ sessionId: 's1', path: 'plans/x/plan.html', error: 'e' } as never)
    expect(auto).toMatchObject({ ok: false, error: '自动修复已关闭' })
    expect(calls.length).toBe(0)

    const manual = await handlers['edrv.planPage.repair']!({ sessionId: 's1', path: 'plans/x/plan.html', error: 'e', manual: true } as never)
    expect(manual).toMatchObject({ ok: true, backup: 'plans/x/plan.html.bak' })
    expect(calls).toEqual([{ manual: true, pagePath: 'plans/x/plan.html' }])
  })

  it('修复失败把错误原文返回给页签', async () => {
    const { handlers } = createRepairRpc({
      ctx: ctxOf(workspaceOf()),
      settings: settingsOf(true),
      repair: async () => ({ ok: false, error: '模型不可用' }),
    })
    const result = await handlers['edrv.planPage.repair']!({ sessionId: 's1', path: 'plans/x/plan.html', error: 'e' } as never)
    expect(result).toEqual({ ok: false, error: '模型不可用' })
  })

  it('打包失败时：可修复错误带 repairable，开关开启才带 canRepair', async () => {
    const root = workspaceOf()
    const page = join(root, 'plans', 'x', 'plan.html')
    mkdirSync(join(page, '..'), { recursive: true })
    writeFileSync(page, '<!doctype html><html><body><main><doc-unknown>x</doc-unknown></main></body></html>')
    const ctx = ctxOf(root)

    const on = buildHandlers(ctx, new Map(), undefined, undefined, undefined, undefined, undefined, undefined, undefined, settingsOf(true) as never)
    const failOn = await on['edrv.planPage.pack']({ sessionId: 's1', path: 'plans/x/plan.html' })
    expect(failOn).toMatchObject({ ok: false, repairable: true, canRepair: true })

    const off = buildHandlers(ctx, new Map(), undefined, undefined, undefined, undefined, undefined, undefined, undefined, settingsOf(false) as never)
    const failOff = await off['edrv.planPage.pack']({ sessionId: 's1', path: 'plans/x/plan.html' })
    expect(failOff).toMatchObject({ ok: false, repairable: true })
    expect((failOff as { canRepair?: boolean }).canRepair).toBeUndefined()

    const missing = await off['edrv.planPage.pack']({ sessionId: 's1', path: 'plans/x/missing.html' })
    expect(missing).toMatchObject({ ok: false })
    expect((missing as { repairable?: boolean }).repairable).toBeUndefined()
  })
})
