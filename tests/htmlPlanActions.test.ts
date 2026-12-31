/**
 * client HTML 计划动作桥测试：可选服务探测、官方答案构造、命令与兜底路径。
 * @author ddj 2026年11月21号
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  answerPlanReview,
  answersOfPage,
  approveBodyOf,
  exitPlanMode,
  fillComposer,
  installHtmlPlanActions,
  pageKeyOf,
  readPendingReview,
  rememberAnswers,
  readPlanProjection,
  revealPlanReview,
  sendPlanMessage,
  setHtmlPlanMode,
  submitPlanResponse,
  subscribePlanFaces,
  watchHtmlPlan,
} from '../src/client/htmlPlan/planActions.js'

/** 投影 face 假实现（可手动触发订阅回调）。 */
function fakeFace(snapshot: unknown) {
  const listeners: Array<() => void> = []
  return {
    getSnapshot: () => snapshot,
    subscribe: (fn: () => void) => {
      listeners.push(fn)
      return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1) }
    },
    emit: () => { for (const fn of [...listeners]) fn() },
    count: () => listeners.length,
  }
}

/** 构造带 sessions/remote/userQuestionPanels 的假 ctx。 */
function fakeCtx(overrides: Record<string, unknown> = {}) {
  const plan = fakeFace(overrides.plan ?? { active: true, pending: false })
  const questions = fakeFace(overrides.questions ?? [])
  const htmlPlan = fakeFace(overrides.htmlPlan ?? { active: false })
  const calls: { answer: unknown[][]; execute: unknown[][]; reveal: unknown[][] } = { answer: [], execute: [], reveal: [] }
  const ctx = {
    get: (name: string) => {
      if (name === 'sessions') {
        return {
          binding: () => ({
            session: {
              projections: {
                faceOf: (key: string) => (key === 'plan' ? plan : key === 'userQuestions' ? questions : key === 'html-plan' ? htmlPlan : undefined),
              },
            },
          }),
        }
      }
      if (name === 'remote:userQuestions' && overrides.questionsService !== null) {
        return { answer: async (...args: unknown[]) => { calls.answer.push(args); return overrides.answerResult ?? { ok: true, value: true } } }
      }
      if (name === 'remote:commands' && overrides.commandsService !== null) {
        return { execute: async (...args: unknown[]) => { calls.execute.push(args); return overrides.execResult ?? { ok: true } } }
      }
      if (name === 'userQuestionPanels' && overrides.panelsService !== null) {
        return { reveal: (...args: unknown[]) => { calls.reveal.push(args); return true } }
      }
      if (name === 'uiSession' && overrides.uiSession !== undefined) return overrides.uiSession
      if (name === 'uiSession:sessionStatus' && overrides.statusService !== undefined) return overrides.statusService
      return undefined
    },
  }
  return { ctx, calls, plan, questions, htmlPlan }
}

const REVIEW = [{ callId: 'c1', questions: [{ id: 'plan-review', intent: 'plan-review', options: ['Approve', 'Keep planning'] }] }]

/** 在线 PendingQuestion 假实现（带 intent 与 answer 通道）。 */
function livePending(answers: unknown[]) {
  return {
    kind: 'plan-review',
    sessionId: 's1',
    callId: 'c1',
    questions: [{
      id: 'plan-review',
      intent: { kind: 'plan-review', approve: 'Approve', callId: 'c1' },
      options: [{ label: 'Approve' }, { label: 'Keep planning' }],
    }],
    answer: async (answer: unknown) => { answers.push(answer) },
  }
}
afterEach(() => { installHtmlPlanActions({ get: () => undefined })( ) })

describe('状态读取与订阅', () => {
  it('读 plan 投影与待审批；订阅变化会回调', () => {
    const { ctx, plan, questions } = fakeCtx({ questions: REVIEW })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    expect(readPlanProjection('s1')).toEqual({ active: true, pending: false })
    expect(readPendingReview('s1')?.callId).toBe('c1')
    let fired = 0
    const off = subscribePlanFaces('s1', () => { fired += 1 })
    plan.emit()
    questions.emit()
    expect(fired).toBe(2)
    off()
    plan.emit()
    expect(fired).toBe(2)
    dispose()
  })

  it('会话状态表变化会回调：页签停留期间新到的待审批也能刷新', () => {
    let snapshot = new Map<string, unknown>()
    const listeners: Array<() => void> = []
    const statusService = {
      getSnapshot: () => snapshot,
      subscribe: (fn: () => void) => {
        listeners.push(fn)
        return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1) }
      },
    }
    const { ctx } = fakeCtx({ questions: [], statusService })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    expect(readPendingReview('s1')).toBeNull()
    let fired = 0
    const off = subscribePlanFaces('s1', () => { fired += 1 })
    snapshot = new Map([['s1', { pendingInteraction: livePending([]) }]])
    for (const fn of [...listeners]) fn()
    expect(fired).toBe(1)
    expect(readPendingReview('s1')?.callId).toBe('c1')
    off()
    for (const fn of [...listeners]) fn()
    expect(fired).toBe(1)
    dispose()
  })

  it('会话状态表订阅抛错时不影响其他 face 订阅', () => {
    const statusService = {
      getSnapshot: () => new Map(),
      subscribe: () => { throw new Error('subscribe boom') },
    }
    const { ctx, plan } = fakeCtx({ statusService })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    let fired = 0
    const off = subscribePlanFaces('s1', () => { fired += 1 })
    plan.emit()
    expect(fired).toBe(1)
    off()
    dispose()
  })

  it('未安装动作桥时一律不可用，不抛错', () => {
    expect(readPlanProjection('s1')).toBeUndefined()
    expect(readPendingReview('s1')).toBeNull()
    expect(revealPlanReview('s1')).toBe(false)
    expect(subscribePlanFaces('s1', () => {})()).toBeUndefined()
  })
})

describe('answerPlanReview', () => {
  it('批准：用批准标签作答官方 callId', async () => {
    const { ctx, calls } = fakeCtx({ questions: REVIEW })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    expect(await answerPlanReview('s1', true)).toEqual({ ok: true })
    expect(calls.answer).toEqual([['s1', 'c1', { answers: [{ id: 'plan-review', selected: ['Approve'], custom: '' }] }]])
    dispose()
  })

  it('继续规划：用 Keep planning 标签作答', async () => {
    const { ctx, calls } = fakeCtx({ questions: REVIEW })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    expect((await answerPlanReview('s1', false)).ok).toBe(true)
    expect((calls.answer[0][2] as { answers: Array<{ selected: string[] }> }).answers[0].selected).toEqual(['Keep planning'])
    dispose()
  })

  it('无待审批/服务缺失/官方拒绝都返回可读错误', async () => {
    const empty = fakeCtx({ questions: [] })
    const d1 = installHtmlPlanActions(empty.ctx, { appendText: async () => 'ok' })
    expect((await answerPlanReview('s1', true)).ok).toBe(false)
    d1()

    const noService = fakeCtx({ questions: REVIEW, questionsService: null })
    const d2 = installHtmlPlanActions(noService.ctx, { appendText: async () => 'ok' })
    const failed = await answerPlanReview('s1', true)
    expect(failed.ok).toBe(false)
    expect(String(failed.error)).toContain('不支持')
    d2()

    const rejected = fakeCtx({ questions: REVIEW, answerResult: { ok: false, error: { message: 'gone' } } })
    const d3 = installHtmlPlanActions(rejected.ctx, { appendText: async () => 'ok' })
    const rejectedResult = await answerPlanReview('s1', true)
    expect(rejectedResult).toEqual({ ok: false, error: 'gone' })
    d3()
  })

  it('没有待审批卡片时，批准即退出仍开着的 HTML 计划模式', async () => {
    const { ctx, calls } = fakeCtx({ questions: [], htmlPlan: { active: true } })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    const result = await answerPlanReview('s1', true)
    expect(result.ok).toBe(true)
    expect(String(result.notice)).toContain('HTML 计划模式已关闭')
    expect(calls.execute).toEqual([['s1', '/html-plan off', []]])
    dispose()
  })

  it('没有待审批卡片时，HTML 计划模式不活跃就照旧报错', async () => {
    const { ctx, calls } = fakeCtx({ questions: [], htmlPlan: { active: false } })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    const result = await answerPlanReview('s1', true)
    expect(result.ok).toBe(false)
    expect(String(result.error)).toContain('没有待审批的计划')
    expect(calls.execute).toEqual([])
    dispose()
  })

  it('没有待审批卡片时，退出失败给出可读原因', async () => {
    const { ctx } = fakeCtx({ questions: [], htmlPlan: { active: true }, execResult: { ok: false, error: { message: '命令服务不可用' } } })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    const result = await answerPlanReview('s1', true)
    expect(result.ok).toBe(false)
    expect(String(result.error)).toContain('命令服务不可用')
    dispose()
  })
})

describe('exitPlanMode / reveal / fillComposer', () => {
  it('退出走官方 /plan off 命令', async () => {
    const { ctx, calls } = fakeCtx()
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    expect(await exitPlanMode('s1')).toEqual({ ok: true })
    expect(calls.execute).toEqual([['s1', '/plan off', []]])
    dispose()
  })

  it('命令服务缺失时给出提示而非抛错', async () => {
    const { ctx } = fakeCtx({ commandsService: null })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    const result = await exitPlanMode('s1')
    expect(result.ok).toBe(false)
    expect(String(result.error)).toContain('不支持')
    dispose()
  })

  it('开启与关闭走同一条 /html-plan 命令通道', async () => {
    const { ctx, calls } = fakeCtx()
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    expect(await setHtmlPlanMode('s1', true)).toEqual({ ok: true })
    expect(await setHtmlPlanMode('s1', false)).toEqual({ ok: true })
    expect(calls.execute).toEqual([['s1', '/html-plan', []], ['s1', '/html-plan off', []]])
    dispose()
  })

  it('watchHtmlPlan 只订阅 html-plan 投影，退订后不再回调', () => {
    const { ctx, plan, questions, htmlPlan } = fakeCtx()
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    let fired = 0
    const off = watchHtmlPlan('s1', () => { fired += 1 })
    plan.emit()
    questions.emit()
    expect(fired).toBe(0)
    htmlPlan.emit()
    expect(fired).toBe(1)
    off()
    htmlPlan.emit()
    expect(fired).toBe(1)
    const noop = watchHtmlPlan('', () => { fired += 1 })
    expect(typeof noop).toBe('function')
    noop()
    dispose()
  })

  it('兜底打开官方审批卡片', () => {
    const { ctx, calls } = fakeCtx({ questions: REVIEW })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    expect(revealPlanReview('s1')).toBe(true)
    expect(calls.reveal).toEqual([['s1', 'c1']])
    dispose()
  })

  it('填稿只调注入的 appendText，不自动发送', async () => {
    const filled: Array<[string | undefined, string]> = []
    const { ctx } = fakeCtx()
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async (id, text) => { filled.push([id, text]); return 'ok' },
    })
    expect(await fillComposer('s1', '答复正文')).toEqual({ ok: true })
    expect(filled).toEqual([['s1', '答复正文']])
    const failed = await fillComposer('s1', '   ')
    expect(failed.ok).toBe(false)
    dispose()
  })
})
describe('页面选择随同意执行送出', () => {
  it('批准时把页面答复包装成执行指令，再选批准标签', async () => {
    const { ctx, calls } = fakeCtx({ questions: REVIEW })
    const steeredAt: string[] = []
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      steerTask: async (_id, text) => { steeredAt.push(text); return { status: 'accepted' } },
      sendTask: async () => ({ status: 'accepted' }),
    })
    expect((await submitPlanResponse('s1', '## Decisions\n1. 选 A', true)).ok).toBe(true)
    expect(steeredAt[0]).toContain('同意执行')
    expect(steeredAt[0]).toContain('1. 选 A')
    expect((calls.answer[0][2] as { answers: Array<{ selected: string[] }> }).answers[0].selected).toEqual(['Approve'])
    dispose()
  })

  it('选择缓存按会话与页面区分，回填的是副本', () => {
    const key = pageKeyOf('s1', 'plans/a/plan.html')
    expect(key).not.toBe(pageKeyOf('s2', 'plans/a/plan.html'))
    expect(answersOfPage(key)).toBeUndefined()
    rememberAnswers(key, { d1: 'a' })
    const got = answersOfPage(key)
    expect(got).toEqual({ d1: 'a' })
    got!.d1 = 'changed'
    expect(answersOfPage(key)).toEqual({ d1: 'a' })
    rememberAnswers(key, 'bad')
    expect(answersOfPage(key)).toEqual({ d1: 'a' })
    expect(approveBodyOf('  x  ')).toContain('x')
    expect(approveBodyOf('   ')).toBe('')
  })
})

describe('submitPlanResponse（一键回复）', () => {
  it('发送成功：把答复交给注入的 sendTask', async () => {
    const sent: Array<[string | undefined, string]> = []
    const { ctx } = fakeCtx()
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      sendTask: async (id, text) => { sent.push([id, text]); return { status: 'accepted' } },
    })
    expect(await submitPlanResponse('s1', '  答复正文  ')).toEqual({ ok: true })
    expect(sent).toEqual([['s1', '答复正文']])
    dispose()
  })

  it('没有待审批卡片时只发消息，不退出 HTML 计划模式', async () => {
    const { ctx, calls } = fakeCtx({ questions: [], htmlPlan: { active: true } })
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      sendTask: async () => ({ status: 'accepted' }),
    })
    const result = await submitPlanResponse('s1', '按计划执行')
    expect(result.ok).toBe(true)
    // 「回复」不等于「同意执行」：模式只由审批批准或 /html-plan off 关闭，
    // 否则用户在计划页填的修改意见会被当成批准，模型随即开始执行。
    expect(calls.execute).toEqual([])
    dispose()
  })

  it('空答复拒绝，且不调用发送', async () => {
    const sent: string[] = []
    const { ctx } = fakeCtx()
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      sendTask: async (_id, text) => { sent.push(text); return { status: 'accepted' } },
    })
    expect((await submitPlanResponse('s1', '   ')).ok).toBe(false)
    expect(sent).toEqual([])
    dispose()
  })

  it('待审批：先把答复 steer 进当前回合，再「继续规划」（不批准执行）', async () => {
    const { ctx, calls } = fakeCtx({ questions: REVIEW })
    const answersAtSteer: number[] = []
    const steeredAt: string[] = []
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      steerTask: async (_id, text) => { answersAtSteer.push(calls.answer.length); steeredAt.push(text); return { status: 'accepted' } },
      sendTask: async () => ({ status: 'accepted' }),
    })
    expect(await submitPlanResponse('s1', '  反馈正文甲  ')).toEqual({ ok: true })
    expect(steeredAt).toEqual(['反馈正文甲'])
    // steer 必须发生在结算审批之前：反过来时 agent 已开始下一步，答复只能落到下一回合。
    expect(answersAtSteer).toEqual([0])
    expect(calls.answer).toHaveLength(1)
    expect((calls.answer[0][2] as { answers: Array<{ selected: string[] }> }).answers[0].selected).toEqual(['Keep planning'])
    dispose()
  })

  it('答复没送进当前回合时不结算审批（保持可重试）', async () => {
    const { ctx, calls } = fakeCtx({ questions: REVIEW })
    let sent = 0
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      steerTask: async () => ({ status: 'rejected', message: 'composer busy' }),
      sendTask: async () => { sent += 1; return { status: 'accepted' } },
    })
    const result = await submitPlanResponse('s1', '反馈正文乙')
    expect(result.ok).toBe(false)
    expect(String(result.error)).toContain('composer busy')
    expect(calls.answer).toEqual([])
    expect(sent).toBe(0)
    dispose()
  })

  it('「继续规划」结算失败时报明「答复已送达」，重试不重复送答复', async () => {
    let steers = 0
    const { ctx } = fakeCtx({ questions: REVIEW, answerResult: { ok: false, error: { message: 'gone' } } })
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      steerTask: async () => { steers += 1; return { status: 'accepted' } },
      sendTask: async () => ({ status: 'accepted' }),
    })
    const first = await submitPlanResponse('s1', '反馈正文丙')
    expect(first.ok).toBe(false)
    expect(String(first.error)).toContain('gone')
    expect(String(first.error)).toContain('送进当前回合')
    expect(steers).toBe(1)
    expect((await submitPlanResponse('s1', '反馈正文丙')).ok).toBe(false)
    expect(steers).toBe(1)
    dispose()
  })

  it('发送被拒/不可用返回可读原因', async () => {
    const { ctx } = fakeCtx()
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      sendTask: async () => ({ status: 'rejected', message: 'composer busy' }),
    })
    const rejected = await submitPlanResponse('s1', '答复')
    expect(rejected.ok).toBe(false)
    expect(String(rejected.error)).toContain('composer busy')
    dispose()

    const unavailable = fakeCtx()
    const d2 = installHtmlPlanActions(unavailable.ctx, {
      appendText: async () => 'ok',
      sendTask: async () => ({ status: 'unavailable' }),
    })
    const result = await submitPlanResponse('s1', '答复')
    expect(result.ok).toBe(false)
    expect(String(result.error)).toContain('不可用')
    d2()
  })


  it('在线卡片：标签取自 intent，且不依赖投影', async () => {
    const answers: unknown[] = []
    const pending = livePending(answers)
    const { ctx, calls } = fakeCtx({
      uiSession: { sessionStatus: { getSnapshot: () => new Map([['s1', { pendingInteraction: pending }]]) } },
    })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    const review = readPendingReview('s1')
    expect(review?.approveLabel).toBe('Approve')
    expect(review?.keepLabel).toBe('Keep planning')
    expect(review?.callId).toBe('c1')
    expect(await answerPlanReview('s1', true)).toEqual({ ok: true })
    expect(answers).toEqual([{ answers: [{ id: 'plan-review', selected: ['Approve'] }] }])
    expect(calls.answer).toEqual([])
    dispose()
  })

  it('在线卡片 + 回复：先 steer 答复再继续规划；steer 失败则不结算', async () => {
    const answers: unknown[] = []
    const sequence: string[] = []
    const pending = livePending(answers)
    const first = fakeCtx({
      uiSession: {
        sessionStatus: {
          getSnapshot: () => new Map([['s1', { pendingInteraction: { ...pending, answer: async (value: unknown) => { sequence.push('answer'); answers.push(value) } } }]]),
        },
      },
    })
    const dispose = installHtmlPlanActions(first.ctx, {
      appendText: async () => 'ok',
      steerTask: async () => { sequence.push('steer'); return { status: 'accepted' } },
      sendTask: async () => { sequence.push('send'); return { status: 'accepted' } },
    })
    expect(await submitPlanResponse('s1', '答复丁')).toEqual({ ok: true })
    expect(sequence).toEqual(['steer', 'answer'])
    expect(answers).toEqual([{ answers: [{ id: 'plan-review', selected: ['Keep planning'] }] }])
    dispose()

    const failing = fakeCtx({
      uiSession: {
        sessionStatus: {
          getSnapshot: () => new Map([['s1', { pendingInteraction: { ...pending, answer: async () => { sequence.push('answer') } } }]]),
        },
      },
    })
    const d2 = installHtmlPlanActions(failing.ctx, {
      appendText: async () => 'ok',
      steerTask: async () => ({ status: 'unavailable' }),
      sendTask: async () => { sequence.push('send'); return { status: 'accepted' } },
    })
    const result = await submitPlanResponse('s1', '答复戊')
    expect(result.ok).toBe(false)
    expect(sequence).toEqual(['steer', 'answer'])
    d2()
  })
})

describe('可选服务读取绝不抛给渲染层（0.2.3 root hook 需要 inject）', () => {
  it('uiSession:sessionStatus 属性读抛错时降级到投影', () => {
    const hostile = Object.defineProperty({}, 'sessionStatus', {
      get() { throw new Error('cannot get property "uiSession:sessionStatus" without inject') },
      enumerable: true,
    })
    const { ctx } = fakeCtx({ questions: REVIEW, uiSession: hostile })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    expect(() => readPendingReview('s1')).not.toThrow()
    expect(readPendingReview('s1')?.callId).toBe('c1')
    dispose()
  })

  it('按服务名取到会话状态时走在线卡片（免 inject 路径）', () => {
    const answers: unknown[] = []
    const pending = livePending(answers)
    const { ctx } = fakeCtx({
      questions: [],
      statusService: { getSnapshot: () => new Map([['s1', { pendingInteraction: pending }]]) },
    })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    const review = readPendingReview('s1')
    expect(review?.approveLabel).toBe('Approve')
    expect(review?.keepLabel).toBe('Keep planning')
    dispose()
  })

  it('投影取快照抛错时读状态返回空值而不抛', () => {
    const boom = () => { throw new Error('projection boom') }
    const ctx = {
      get: (name: string) => (name === 'sessions'
        ? { binding: () => ({ session: { projections: { faceOf: () => ({ getSnapshot: boom }) } } }) }
        : undefined),
    }
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    expect(readPlanProjection('s1')).toBeUndefined()
    expect(readPendingReview('s1')).toBeNull()
    dispose()
  })

  it('会话状态服务读快照抛错时读状态仍不抛', () => {
    const { ctx } = fakeCtx({
      questions: [],
      statusService: { getSnapshot: () => { throw new Error('status boom') } },
    })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok' })
    expect(() => readPendingReview('s1')).not.toThrow()
    expect(readPendingReview('s1')).toBeNull()
    dispose()
  })
})

describe('动作桥未安装时失败', () => {
  it('submitPlanResponse 返回失败', async () => {
    const result = await submitPlanResponse('s1', '答复')
    expect(result.ok).toBe(false)
  })
})

describe('sendPlanMessage（生成计划页指令，不结算审批）', () => {
  it('有待审批时也只发消息：不替用户点同意执行', async () => {
    const ran: string[] = []
    const pending = livePending([])
    const { ctx } = fakeCtx({
      questions: [],
      statusService: { getSnapshot: () => new Map([['s1', { pendingInteraction: pending }]]) },
    })
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      sendTask: async (_sid, text) => { ran.push(text); return { status: 'accepted' } },
    })
    expect(await sendPlanMessage('s1', '请生成计划页')).toEqual({ ok: true })
    expect(ran).toEqual(['请生成计划页'])
    expect(readPendingReview('s1')?.callId).toBe('c1')
    dispose()
  })

  it('空指令与发送拒绝都给可读失败', async () => {
    const { ctx } = fakeCtx({ questions: [] })
    const dispose = installHtmlPlanActions(ctx, { appendText: async () => 'ok', sendTask: async () => ({ status: 'rejected', message: '忙' }) })
    expect((await sendPlanMessage('s1', '  ')).ok).toBe(false)
    const rejected = await sendPlanMessage('s1', '请生成计划页')
    expect(rejected.ok).toBe(false)
    expect(String(rejected.error)).toContain('忙')
    dispose()
  })

  it('桥未安装时失败', async () => {
    expect((await sendPlanMessage('s1', '请生成计划页')).ok).toBe(false)
  })
})

describe('submitPlanResponse 的「继续规划 + 指令」分支', () => {
  it('有待审批：先把指令 steer 进当前回合，再提交继续规划', async () => {
    const { ctx, calls } = fakeCtx({ questions: REVIEW })
    const order: string[] = []
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      steerTask: async () => { order.push('steer'); return { status: 'accepted' } },
      sendTask: async () => { order.push('send'); return { status: 'accepted' } },
    })
    expect(await submitPlanResponse('s1', '请生成计划页', false)).toEqual({ ok: true })
    expect(order).toEqual(['steer'])
    expect((calls.answer[0][2] as { answers: Array<{ selected: string[] }> }).answers[0].selected).toEqual(['Keep planning'])
    dispose()
  })

  it('没有待审批：退化为普通发消息', async () => {
    const { ctx, calls } = fakeCtx()
    const ran: string[] = []
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      steerTask: async () => { ran.push('steer'); return { status: 'accepted' } },
      sendTask: async (_id, text) => { ran.push(text); return { status: 'accepted' } },
    })
    expect(await submitPlanResponse('s1', '请生成计划页', false)).toEqual({ ok: true })
    expect(ran).toEqual(['请生成计划页'])
    expect(calls.answer).toEqual([])
    dispose()
  })

  it('空指令与指令没送达都给可读失败，且不结算审批', async () => {
    const { ctx, calls } = fakeCtx({ questions: REVIEW })
    const dispose = installHtmlPlanActions(ctx, {
      appendText: async () => 'ok',
      steerTask: async () => ({ status: 'unavailable' }),
      sendTask: async () => ({ status: 'accepted' }),
    })
    expect((await submitPlanResponse('s1', '  ', false)).ok).toBe(false)
    const failed = await submitPlanResponse('s1', '请生成计划页己', false)
    expect(failed.ok).toBe(false)
    expect(String(failed.error)).toContain('没送进当前回合')
    expect(calls.answer).toEqual([])
    dispose()
  })
})
