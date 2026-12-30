/**
 * HTML 计划模式 host 装配与行为测试：投影折叠、两条 section、退出工具、命令装配。
 * @author ddj 2026年11月25号
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  HTML_PLAN_MODE_INITIAL,
  createGoalOf,
  exitHtmlPlanToolOptions,
  foldHtmlPlanMode,
  goalObjectiveOf,
  htmlPlanProjectionDefinition,
  installHtmlPlanMode,
  setupHtmlPlanMode,
  type HtmlPlanModeState,
} from '../src/htmlPlanMode.js'
import { flushHtmlPlan, htmlPlanStateOf, setHtmlPlanActive } from '../src/htmlPlanState.js'
import { generatePlanPage } from '../src/planGenerator.js'
import { HTML_PLAN_COMMAND, HTML_PLAN_EXIT_TOOL } from '../src/shared/htmlPlanMode.js'
import { defineTool } from '@deepseek-ai/dsh-tools'

// 状态旁车会落盘：测试期间把 DSH home 指到临时目录，别写进用户真实状态文件。
const originalHome = process.env.DSH_HOME
let tempHome = ''
beforeAll(() => {
  tempHome = mkdtempSync(join(tmpdir(), 'dsh-htmlplan-mode-'))
  process.env.DSH_HOME = tempHome
})
afterAll(async () => {
  // 先等排队中的写盘落地，再还原 DSH_HOME。
  await flushHtmlPlan()
  if (originalHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originalHome
  rmSync(tempHome, { recursive: true, force: true })
})

//region 夹具

/** 能通过提交校验的最小计划正文（带收益小节）。 */
const OK_PLAN = '# 计划：x\n\n## 做完你能得到什么\n\n- 得到结果。'

/** 造一条会话事件。 */
function event(type: string, data: Record<string, unknown>): { type: string; data: Record<string, unknown> } {
  return { type, data }
}

/** 造一条命令 run + done。 */
function commandPair(name: string, args: string, kind: 'success' | 'error' = 'success'): Array<{ type: string; data: Record<string, unknown> }> {
  return [
    event('command/run', { commandId: name + '-1', name, args }),
    event('command/done', { commandId: name + '-1', kind }),
  ]
}

/** 依次折叠。 */
function foldAll(events: Array<{ type: string; data: Record<string, unknown> }>, initial: HtmlPlanModeState = HTML_PLAN_MODE_INITIAL): HtmlPlanModeState {
  return events.reduce((state, item) => foldHtmlPlanMode(state, item), initial)
}

/** 造一个最小宿主上下文（可注入模块加载与投影状态）。 */
function fakeCtx(overrides: {
  state?: HtmlPlanModeState
  registerThrows?: boolean
  sections?: unknown[]
  tools?: Array<{ definition: unknown; options?: unknown }>
  commands?: Array<{ definition: unknown }>
  answer?: () => Promise<unknown>
  execute?: () => Promise<unknown>
  cwd?: string
} = {}) {
  const sections = overrides.sections ?? []
  const tools = overrides.tools ?? []
  const commands = overrides.commands ?? []
  const execute = overrides.execute ?? (async () => ({ result: { kind: 'success' } }))
  let registered: unknown
  const state = overrides.state ?? HTML_PLAN_MODE_INITIAL
  const ctx = {
    get(name: string) {
      if (name === 'sessionProjections') {
        return {
          register: async (definition: unknown) => {
            if (overrides.registerThrows) throw new Error('boom')
            registered = definition
            return { stateOf: () => state }
          },
        }
      }
      if (name === 'systemPrompt') {
        return {
          section: (spec: unknown) => { sections.push(spec); return () => {} },
          getSectionOrder: () => 500,
        }
      }
      if (name === 'tools') {
        return {
          register: (definition: unknown, options?: unknown) => { tools.push({ definition, options }); return () => {} },
        }
      }
      if (name === 'commands') {
        return {
          register: (definition: unknown) => { commands.push({ definition }); return () => {} },
          execute,
        }
      }
      if (name === 'userQuestions') return { ask: overrides.answer ?? (async () => ({ answers: [] })) }
      if (name === 'workingDirectory') return { get: () => overrides.cwd }
      return undefined
    },
    effect: (run: () => unknown) => { run(); return () => {} },
    inject: (_services: string[], callback: (sctx: unknown) => void) => {
      callback({
        commands: { register: (definition: unknown) => { commands.push({ definition }); return () => {} }, execute },
        effect: (run: () => unknown) => run(),
      })
    },
  }
  const loadModule = async (specifier: string): Promise<unknown> => {
    if (specifier === '@deepseek-ai/dsh-tools') {
      return { defineTool: (options: unknown) => ({ __defineTool: options }) }
    }
    if (specifier === '@deepseek-ai/dsh-llm') {
      return { createUserMessage: (input: unknown) => ({ kind: 'user-message', input }) }
    }
    throw new Error('unexpected module ' + specifier)
  }
  return { ctx, sections, tools, commands, registered: () => registered, loadModule }
}

//endregion

describe('foldHtmlPlanMode', () => {
  it('/html-plan 成功后进入模式，entered 粘性', () => {
    const active = foldAll(commandPair('html-plan', '任务'))
    expect(active).toMatchObject({ active: true, entered: true, goal: false, running: null })

    const off = foldAll(commandPair('html-plan', 'off'), active)
    expect(off).toMatchObject({ active: false, entered: true, goal: false, running: null })
  })

  it('官方 /plan 的任何成功命令都关闭本模式（互斥）', () => {
    const active = foldAll(commandPair('html-plan', ''))
    expect(active.active).toBe(true)
    expect(foldAll(commandPair('plan', ''), active).active).toBe(false)
    expect(foldAll(commandPair('plan', 'off'), active).active).toBe(false)
  })

  it('命令失败不提交状态；未配对 done 不影响状态', () => {
    const failed = foldAll(commandPair('html-plan', '', 'error'))
    expect(failed).toMatchObject({ active: false, entered: false, running: null })
    expect(foldHtmlPlanMode(HTML_PLAN_MODE_INITIAL, event('command/done', { commandId: 'x', kind: 'success' }))).toBe(HTML_PLAN_MODE_INITIAL)
  })

  it('无关事件返回同一引用，不产生多余发布', () => {
    const state = foldAll(commandPair('html-plan', ''))
    expect(foldHtmlPlanMode(state, event('tool/call', { callId: 'x' }))).toBe(state)
    expect(foldHtmlPlanMode(state, event('command/run', { commandId: 'o', name: 'other' }))).toBe(state)
  })
})

describe('htmlPlanProjectionDefinition', () => {
  it('key/版本/wire 视图与官方结构一致', () => {
    expect(htmlPlanProjectionDefinition.key).toBe('html-plan')
    expect(htmlPlanProjectionDefinition.stateVersion).toBe(2)
    expect(htmlPlanProjectionDefinition.wire.view({ active: true, entered: true, goal: true, running: null })).toEqual({ active: true, goal: true })
    expect(htmlPlanProjectionDefinition.init()).toEqual(HTML_PLAN_MODE_INITIAL)
  })
})

describe('exitHtmlPlanToolOptions', () => {
  /** 取工具的 execute。 */
  function executeOf(deps: Parameters<typeof exitHtmlPlanToolOptions>[0]) {
    return exitHtmlPlanToolOptions(deps).execute as (args: { plan?: unknown; slug?: unknown; spec?: unknown }, exec: Record<string, unknown>) => Promise<{ approved: boolean }>
  }

  it('工具名、参数与 output 形状', () => {
    const options = exitHtmlPlanToolOptions({ activeOf: () => true, questions: () => undefined, exitMode: async () => ({ ok: true }) })
    expect(options.name).toBe(HTML_PLAN_EXIT_TOOL)
    expect(options.parameters.plan).toBeTruthy()
    expect(options.parameters.spec).toBeTruthy()
    expect(options.parameters.slug).toBeTruthy()
    expect(options.output.schema.properties.approved.required).toBe(true)
    expect(() => (defineTool as (value: unknown) => unknown)(options)).not.toThrow()
  })

  it('spec 入口先生成页面与派生 Markdown，再把派生正文交给审批和守卫', async () => {
    const seen: string[] = []
    let detail = ''
    const execute = executeOf({
      activeOf: () => true,
      generateSpec: async (_session, _spec, slug) => {
        seen.push('generate:' + String(slug))
        return { ok: true, plan: '# 计划：生成页\n\n## 做完你能得到什么\n\n- 更快。\n\nHTML 计划页：plans/demo/plan.html' }
      },
      guardPage: async (_session, plan) => { seen.push('guard'); expect(plan).toContain('HTML 计划页：plans/demo/plan.html') },
      questions: () => ({
        ask: async (request: unknown) => {
          seen.push('ask')
          detail = String((request as { questions: Array<{ detail: string }> }).questions[0].detail)
          return { answers: [{ id: 'plan-review', selected: ['Approve'] }] }
        },
      }),
      exitMode: async () => ({ ok: true }),
    })
    await expect(execute({ slug: 'demo', spec: { version: 1 } }, { agent: { session: {} } })).resolves.toEqual({ approved: true, exited: true })
    expect(seen).toEqual(['generate:demo', 'guard', 'ask'])
    expect(detail).toContain('# 计划：生成页')
  })

  it('spec 校验或生成失败时不弹审批', async () => {
    let asked = 0
    const execute = executeOf({
      activeOf: () => true,
      generateSpec: async () => ({ ok: false, error: 'PlanSpec 校验失败：spec.title: 缺少计划标题' }),
      questions: () => ({ ask: async () => { asked += 1; return { answers: [] } } }),
      exitMode: async () => ({ ok: true }),
    })
    await expect(execute({ slug: 'demo', spec: {} }, { agent: { session: {} } })).rejects.toThrow(/spec.title/)
    expect(asked).toBe(0)
  })

  it('模式不活跃或以非标题开头时拒绝', async () => {
    const inactive = executeOf({ activeOf: () => false, questions: () => undefined, exitMode: async () => ({ ok: true }) })
    await expect(inactive({ plan: '# x' }, { agent: { session: {} } })).rejects.toThrow(/未激活/)
    const noHeading = executeOf({ activeOf: () => true, questions: () => undefined, exitMode: async () => ({ ok: true }) })
    await expect(noHeading({ plan: '不是标题' }, { agent: { session: {} } })).rejects.toThrow(/# 标题/)
  })

  it('缺少收益小节时拒绝提交：不弹审批、不执行退出', async () => {
    let asked = 0
    let exited = 0
    const execute = executeOf({
      activeOf: () => true,
      questions: () => ({ ask: async () => { asked += 1; return { answers: [{ id: 'plan-review', selected: ['Approve'] }] } } }),
      exitMode: async () => { exited += 1; return { ok: true } },
    })
    await expect(execute({ plan: '# 计划：x\n\n## 一个主张\n\n依据。' }, { agent: { session: {} } }))
      .rejects.toThrow(/收益小节/)
    expect(asked).toBe(0)
    expect(exited).toBe(0)
  })

  it('收益小节标题兼容「收益」与「做完计划玩家可以得到什么」', async () => {
    let asked = 0
    const execute = executeOf({
      activeOf: () => true,
      questions: () => ({ ask: async () => { asked += 1; return { answers: [{ id: 'plan-review', selected: ['Keep planning'] }] } } }),
      exitMode: async () => ({ ok: true }),
    })
    const agent = { session: {} }
    await expect(execute({ plan: '# 计划：x\n\n## 收益\n\n- 得到结果。' }, { agent })).rejects.toThrow(/继续规划/)
    await expect(execute({ plan: '# 计划：x\n\n## 做完计划玩家可以得到什么？\n\n- 得到结果。' }, { agent })).rejects.toThrow(/继续规划/)
    expect(asked).toBe(2)
  })

  it('批准后执行退出并返回 approved', async () => {
    const exits: Array<{ agent: unknown; signal?: AbortSignal }> = []
    const execute = executeOf({
      activeOf: () => true,
      questions: () => ({ ask: async () => ({ answers: [{ id: 'plan-review', selected: ['Approve'] }] }) }),
      exitMode: async (agent, signal) => { exits.push({ agent, signal }); return { ok: true } },
    })
    const agent = { session: {} }
    await expect(execute({ plan: OK_PLAN }, { agent })).resolves.toEqual({ approved: true, exited: true })
    expect(exits).toHaveLength(1)
  })

  it('继续规划把反馈带回；退出失败给出可读错误', async () => {
    const revise = executeOf({
      activeOf: () => true,
      questions: () => ({ ask: async () => ({ answers: [{ id: 'plan-review', selected: ['Keep planning'], custom: '补一节风险' }] }) }),
      exitMode: async () => ({ ok: true }),
    })
    await expect(revise({ plan: OK_PLAN }, { agent: { session: {} } })).rejects.toThrow(/补一节风险/)

    const failedExit = executeOf({
      activeOf: () => true,
      questions: () => ({ ask: async () => ({ answers: [{ id: 'plan-review', selected: ['Approve'] }] }) }),
      exitMode: async () => ({ ok: false, error: '命令服务不可用' }),
    })
    await expect(failedExit({ plan: OK_PLAN }, { agent: { session: {} } })).rejects.toThrow(/命令服务不可用/)
  })

  it('用户关掉审批卡片改为发言时，结束本轮但模式保持开启', async () => {
    let concluded = 0
    const exits: unknown[] = []
    const execute = executeOf({
      activeOf: () => true,
      questions: () => ({ ask: async () => { throw Object.assign(new Error('cancelled'), { code: 'ASK_CANCELLED' }) } }),
      exitMode: async (agent) => { exits.push(agent); return { ok: true } },
    })
    const result = await execute({ plan: OK_PLAN }, { agent: { session: {} }, concludeTurn: () => { concluded += 1 } })
    // 官方卡片的「要求修改」走的也是 ASK_CANCELLED：退掉模式会让用户下一条修改意见变成普通消息，
    // 模型看到状态句是 inactive 就直接开始执行。
    expect(result).toEqual({ approved: false, exited: false })
    expect(exits).toEqual([])
    expect(concluded).toBe(1)
  })

  it('提交前先过原计划文件守卫：被拒绝时不弹审批、不执行退出', async () => {
    const calls: string[] = []
    let asked = 0
    const execute = executeOf({
      activeOf: () => true,
      questions: () => ({ ask: async () => { asked += 1; return { answers: [{ id: 'plan-review', selected: ['Approve'] }] } } }),
      exitMode: async () => ({ ok: true }),
      guardPage: async (_session, plan) => { calls.push(plan); throw new Error('原计划文件仍存在：plans/demo/plan.html') },
    })
    await expect(execute({ plan: OK_PLAN }, { agent: { session: {} } })).rejects.toThrow(/原计划文件仍存在/)
    expect(calls).toEqual([OK_PLAN])
    expect(asked).toBe(0)
  })

  it('取消审批的回执说明模式仍在，并要求重新提交', () => {
    const options = exitHtmlPlanToolOptions({
      activeOf: () => true,
      questions: () => undefined,
      exitMode: async () => ({ ok: true }),
    })
    const text = options.output.render({}, { approved: false, exited: false })[0].text
    expect(text).toContain('remains active')
    expect(text).toContain('exit_html_plan_mode')
  })
})

describe('installHtmlPlanMode / setupHtmlPlanMode', () => {
  it('install 用 ctx.inject 等齐服务后调度装配', () => {
    let called = false
    const ctx = {
      inject: (services: string[], callback: (sctx: unknown) => void) => {
        called = true
        expect(services).toContain('sessionProjections')
        expect(services).toContain('systemPrompt')
        callback({})
      },
      get: () => undefined,
      effect: (run: () => unknown) => { run(); return () => {} },
    }
    expect(installHtmlPlanMode(ctx as never, { loadModule: async () => ({}) })).toBe(true)
    expect(called).toBe(true)
    expect(installHtmlPlanMode({} as never)).toBe(false)
  })

  it('缺 sessionProjections 或注册失败时返回 false', async () => {
    const noProjection = { get: () => undefined, effect: () => () => {}, inject: () => undefined }
    await expect(setupHtmlPlanMode(noProjection as never, { loadModule: async () => ({}) })).resolves.toBe(false)

    const fake = fakeCtx({ registerThrows: true })
    await expect(setupHtmlPlanMode(fake.ctx as never, { loadModule: fake.loadModule })).resolves.toBe(false)
  })

  it('装配投影、两条 section、退出工具与命令', async () => {
    const fake = fakeCtx()
    const ok = await setupHtmlPlanMode(fake.ctx as never, { loadModule: fake.loadModule })
    expect(ok).toBe(true)
    expect(fake.registered()).toMatchObject({ key: 'html-plan' })
    expect(fake.sections).toHaveLength(2)
    expect(fake.tools).toHaveLength(1)
    expect(fake.commands).toHaveLength(2)
    expect((fake.commands[0].definition as { name?: string }).name).toBe(HTML_PLAN_COMMAND)
    expect((fake.commands[1].definition as { name?: string }).name).toBe('html-plan-goal')

    const policy = fake.sections[0] as { name: string; order: number; text: (asm: unknown) => string }
    const status = fake.sections[1] as { name: string; order: number; text: (asm: unknown) => string }
    expect(policy.name).toContain('html-plan-policy')
    expect(policy.order).toBe(500.5)
    expect(status.order).toBe(501.5)
    // 未进入过模式：两条都为空。
    expect(policy.text({ agent: { session: {} } })).toBe('')
    expect(status.text({ agent: { session: {} } })).toBe('')

    // 工具准入只看 entered。
    const when = (fake.tools[0].options as { when?: (context: { agent: { session: unknown } }) => boolean }).when
    expect(typeof when).toBe('function')
    expect(when?.({ agent: { session: {} } })).toBe(false)
  })

  it('进入过模式后规则与状态都有输出（粘性 + 活跃切换）', async () => {
    const fake = fakeCtx({ state: { active: true, entered: true, goal: false, running: null } })
    await setupHtmlPlanMode(fake.ctx as never, { loadModule: fake.loadModule })
    const policy = fake.sections[0] as { text: (asm: unknown) => string }
    const status = fake.sections[1] as { text: (asm: unknown) => string }
    const asm = { agent: { session: {} } }
    expect(policy.text(asm)).toContain('exit_html_plan_mode')
    expect(status.text(asm)).toContain('is active')

    const inactive = fakeCtx({ state: { active: false, entered: true, goal: false, running: null } })
    await setupHtmlPlanMode(inactive.ctx as never, { loadModule: inactive.loadModule })
    const inactivePolicy = inactive.sections[0] as { text: (asm: unknown) => string }
    const inactiveStatus = inactive.sections[1] as { text: (asm: unknown) => string }
    // 规则段落首次进入后常驻（与官方 plan:policy 一致），状态段落切换为不活跃。
    expect(inactivePolicy.text(asm)).toContain('exit_html_plan_mode')
    expect(inactiveStatus.text(asm)).toContain('is inactive')
  })

  it('退出命令偶发失败时重试一次，仍失败才放弃', async () => {
    let calls = 0
    const retry = fakeCtx({
      state: { active: true, entered: true, goal: false, running: null },
      answer: async () => ({ answers: [{ id: 'plan-review', selected: ['Approve'] }] }),
      execute: async () => {
        calls += 1
        return calls === 1 ? { result: { kind: 'error', text: '临时失败' } } : { result: { kind: 'success' } }
      },
    })
    await setupHtmlPlanMode(retry.ctx as never, { loadModule: retry.loadModule })
    const tool = (retry.tools[0].definition as { __defineTool: { execute: (args: unknown, exec: unknown) => Promise<unknown> } }).__defineTool
    const agent = { session: {} }
    await expect(tool.execute({ plan: OK_PLAN }, { agent, signal: new AbortController().signal }))
      .resolves.toEqual({ approved: true, exited: true })
    expect(calls).toBe(2)

    let alwaysCalls = 0
    const failing = fakeCtx({
      state: { active: true, entered: true, goal: false, running: null },
      answer: async () => ({ answers: [{ id: 'plan-review', selected: ['Approve'] }] }),
      execute: async () => { alwaysCalls += 1; return { result: { kind: 'error', text: '一直失败' } } },
    })
    await setupHtmlPlanMode(failing.ctx as never, { loadModule: failing.loadModule })
    const failingTool = (failing.tools[0].definition as { __defineTool: { execute: (args: unknown, exec: unknown) => Promise<unknown> } }).__defineTool
    await expect(failingTool.execute({ plan: OK_PLAN }, { agent, signal: new AbortController().signal }))
      .rejects.toThrow(/一直失败/)
    expect(alwaysCalls).toBe(2)
  })

  it('装配后的退出工具接入守卫：首次登记原页，原页还在时拒绝换新页', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'dsh-htmlplan-guard-work-'))
    try {
      const specOf = (title: string): Record<string, unknown> => ({
        version: 1,
        title,
        gains: ['得到结果。'],
        assignments: [{ role: '主 Agent', task: '做这件事。', deliverable: '一份计划页。' }],
        claims: [{ claim: '做一件事。', blocks: [{ type: 'paragraph', text: '内容。' }] }],
      })
      await generatePlanPage({ cwd: workspace, slug: 'demo', spec: specOf('第一版') })
      await generatePlanPage({ cwd: workspace, slug: 'demo-v2', spec: specOf('第二版') })

      let asked = 0
      const fake = fakeCtx({
        state: { active: true, entered: true, goal: false, running: null },
        cwd: workspace,
        answer: async () => { asked += 1; return { answers: [{ id: 'plan-review', selected: ['Approve'] }] } },
      })
      setHtmlPlanActive('sess-origin', true)
      await setupHtmlPlanMode(fake.ctx as never, { loadModule: fake.loadModule })
      const tool = (fake.tools[0].definition as { __defineTool: { execute: (args: unknown, exec: unknown) => Promise<unknown> } }).__defineTool
      const agent = { session: { id: 'sess-origin' } }

      const first = '# 计划：第一版\n\n## 做完你能得到什么\n\n- 得到结果。\n\nHTML 计划页：plans/demo/plan.html'
      const second = '# 计划：第二版\n\n## 做完你能得到什么\n\n- 得到结果。\n\nHTML 计划页：plans/demo-v2/plan.html'
      await expect(tool.execute({ plan: first }, { agent }))
        .resolves.toEqual({ approved: true, exited: true })
      expect(htmlPlanStateOf('sess-origin')?.page).toBe('plans/demo/plan.html')
      expect(asked).toBe(1)

      await expect(tool.execute({ plan: second }, { agent }))
        .rejects.toThrow(/原计划文件仍存在/)
      expect(asked).toBe(1)
      expect(htmlPlanStateOf('sess-origin')?.page).toBe('plans/demo/plan.html')
    } finally {
      rmSync(workspace, { recursive: true, force: true })
    }
  })

  it('旁车有记录时以旁车为准，投影折错也不影响规则与准入', async () => {
    // 投影说「还在活跃」（重启后只折到了部分日志），旁车说这个会话已经关了。
    const fake = fakeCtx({ state: { active: true, entered: true, goal: false, running: null } })
    setHtmlPlanActive('sess-1', true)
    setHtmlPlanActive('sess-1', false)
    await setupHtmlPlanMode(fake.ctx as never, { loadModule: fake.loadModule })

    const asm = { agent: { session: { id: 'sess-1' } } }
    const policy = fake.sections[0] as { text: (asm: unknown) => string }
    const status = fake.sections[1] as { text: (asm: unknown) => string }
    // 已退出：状态段落说不活跃，规则段落仍常驻（entered 粘性）。
    expect(status.text(asm)).toContain('is inactive')
    expect(policy.text(asm)).toContain('exit_html_plan_mode')

    // 准入仍开放（进过模式），但执行时被拦下：模式确实不活跃。
    const when = (fake.tools[0].options as { when?: (context: { agent: { session: unknown } }) => boolean }).when
    expect(when?.(asm)).toBe(true)
    const tool = (fake.tools[0].definition as { __defineTool: { execute: (args: unknown, exec: unknown) => Promise<unknown> } }).__defineTool
    await expect(tool.execute({ plan: OK_PLAN }, { agent: asm.agent })).rejects.toThrow(/未激活/)
  })
})

describe('html-plan-goal 目标模式', () => {
  it('html-plan-goal 进入时带目标标记，off 或普通 html-plan 清除', () => {
    const goal = foldAll(commandPair('html-plan-goal', '任务'))
    expect(goal).toMatchObject({ active: true, entered: true, goal: true, running: null })

    expect(foldAll(commandPair('html-plan-goal', 'off'), goal)).toMatchObject({ active: false, goal: false })
    expect(foldAll(commandPair('html-plan', '任务'), goal)).toMatchObject({ active: true, goal: false })
  })

  it('createGoalOf 会先清掉未完成的旧目标再建新目标', () => {
    const calls: string[] = []
    const goals = {
      get: () => ({ id: 'g1', revision: 3, phase: 'active' }),
      clear: (_agent: unknown, ref: { id: unknown; revision: unknown }) => { calls.push('clear:' + String(ref.id) + ':' + String(ref.revision)) },
      create: (_agent: unknown, request: { objective: string }) => { calls.push('create:' + request.objective) },
    }
    expect(createGoalOf(goals, {}, '目标')).toEqual({ ok: true })
    expect(calls[0]).toBe('clear:g1:3')
    expect(calls[1]).toBe('create:目标')

    const complete = {
      get: () => ({ id: 'g1', revision: 3, phase: 'complete' }),
      clear: () => { calls.push('clear-complete') },
      create: () => { calls.push('create-complete') },
    }
    createGoalOf(complete, {}, '目标2')
    expect(calls).not.toContain('clear-complete')
    expect(createGoalOf(undefined, {}, '目标')).toMatchObject({ ok: false })
  })

  it('goalObjectiveOf 写明标题、计划页、收益与分工要求', () => {
    const plan = '# 计划：演示计划\n\n## 做完你能得到什么\n\n- 更快。\n- 更稳。\n\n## 分工\n\n- 主 Agent：写计划。\n\nHTML 计划页：plans/demo/plan.html'
    const objective = goalObjectiveOf(plan, { slug: 'demo', spec: true })
    expect(objective).toContain('《演示计划》')
    expect(objective).toContain('更快；更稳')
    expect(objective).toContain('plans/demo/plan.html')
    expect(objective).toContain('plans/demo/plan.spec.json')
    expect(objective).toContain('委派子 Agent')
    expect(objective).toContain('complete')
  })

  it('目标模式下批准后创建目标并返回 goalCreated', async () => {
    const objectives: string[] = []
    let approvedPage: string | undefined
    const execute = exitHtmlPlanToolOptions({
      activeOf: () => true,
      questions: () => ({ ask: async () => ({ answers: [{ id: 'plan-review', selected: ['Approve'] }] }) }),
      exitMode: async () => ({ ok: true }),
      goalOf: () => true,
      markApproved: (_session, page) => { approvedPage = page },
      createGoal: (_agent, objective) => { objectives.push(objective); return { ok: true } },
    }).execute as (args: { plan?: unknown }, exec: Record<string, unknown>) => Promise<Record<string, unknown>>
    const agent = { session: {} }
    await expect(execute({ plan: OK_PLAN + '\n\nHTML 计划页：plans/demo/plan.html' }, { agent }))
      .resolves.toEqual({ approved: true, exited: true, goalCreated: true })
    expect(objectives[0]).toContain('plans/demo/plan.html')
    expect(approvedPage).toBe('plans/demo/plan.html')
  })

  it('目标模式下用户选择继续规划时不退出、不创建目标', async () => {
    let exited = 0
    let created = 0
    const execute = exitHtmlPlanToolOptions({
      activeOf: () => true,
      questions: () => ({ ask: async () => ({ answers: [{ id: 'plan-review', selected: ['Keep planning'], custom: '还要加 Mermaid' }] }) }),
      exitMode: async () => { exited += 1; return { ok: true } },
      goalOf: () => true,
      createGoal: () => { created += 1; return { ok: true } },
    }).execute as (args: { plan?: unknown }, exec: Record<string, unknown>) => Promise<Record<string, unknown>>
    await expect(execute({ plan: OK_PLAN }, { agent: { session: {} } })).rejects.toThrow('继续规划')
    expect(exited).toBe(0)
    expect(created).toBe(0)
  })

  it('计划页没打包成功时不弹审批卡片', async () => {
    let asked = 0
    const execute = exitHtmlPlanToolOptions({
      activeOf: () => true,
      questions: () => ({ ask: async () => { asked += 1; return { answers: [] } } }),
      exitMode: async () => ({ ok: true }),
      readyPage: async () => { throw new Error('计划页还没有打包完成：缺少运行时') },
    }).execute as (args: { plan?: unknown }, exec: Record<string, unknown>) => Promise<Record<string, unknown>>
    await expect(execute({ plan: OK_PLAN + '\n\nHTML 计划页：plans/demo/plan.html' }, { agent: { session: {} } }))
      .rejects.toThrow('打包')
    expect(asked).toBe(0)
  })

  it('审批前先校验计划页能打包', async () => {
    const order: string[] = []
    const execute = exitHtmlPlanToolOptions({
      activeOf: () => true,
      questions: () => ({ ask: async () => { order.push('ask'); return { answers: [{ id: 'plan-review', selected: ['Approve'] }] } } }),
      exitMode: async () => ({ ok: true }),
      guardPage: () => { order.push('guard') },
      readyPage: async () => { order.push('pack') },
    }).execute as (args: { plan?: unknown }, exec: Record<string, unknown>) => Promise<Record<string, unknown>>
    await expect(execute({ plan: OK_PLAN + '\n\nHTML 计划页：plans/demo/plan.html' }, { agent: { session: {} } }))
      .resolves.toEqual({ approved: true, exited: true })
    expect(order).toEqual(['guard', 'pack', 'ask'])
  })

  it('普通模式不创建目标；目标创建失败给出 goalError', async () => {
    let created = 0
    const normal = exitHtmlPlanToolOptions({
      activeOf: () => true,
      questions: () => ({ ask: async () => ({ answers: [{ id: 'plan-review', selected: ['Approve'] }] }) }),
      exitMode: async () => ({ ok: true }),
      goalOf: () => false,
      createGoal: () => { created += 1; return { ok: true } },
    }).execute as (args: { plan?: unknown }, exec: Record<string, unknown>) => Promise<Record<string, unknown>>
    await expect(normal({ plan: OK_PLAN }, { agent: { session: {} } })).resolves.toEqual({ approved: true, exited: true })
    expect(created).toBe(0)

    const failing = exitHtmlPlanToolOptions({
      activeOf: () => true,
      questions: () => ({ ask: async () => ({ answers: [{ id: 'plan-review', selected: ['Approve'] }] }) }),
      exitMode: async () => ({ ok: true }),
      goalOf: () => true,
      createGoal: () => ({ ok: false, error: '目标服务不可用' }),
    }).execute as (args: { plan?: unknown }, exec: Record<string, unknown>) => Promise<Record<string, unknown>>
    await expect(failing({ plan: OK_PLAN }, { agent: { session: {} } }))
      .resolves.toEqual({ approved: true, exited: true, goalCreated: false, goalError: '目标服务不可用' })
  })
})
