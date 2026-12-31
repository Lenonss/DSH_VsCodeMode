/**
 * client HTML 计划页纯逻辑测试：标记解析、路径归位、打包检测、状态推导、审批答案。
 * @author ddj 2026年11月21号
 */
import { describe, expect, it } from 'vitest'
import { planPagePathOf } from '../src/shared/htmlPlanMode.js'
import {
  buildPlanSrcDoc,
  deriveHtmlPlanUiState,
  derivePlanUiState,
  findPendingReview,
  hasPlanRuntime,
  hasPlanStructure,
  isMissingPage,
  planAttachInfoOf,
  planPageAltPath,
  planPageDecisionOf,
  planRepairInstruction,
  planSlugOf,
  planWatchAction,
  PLAN_WATCH_MAX_RELOADS,
  PLAN_WATCH_TIMEOUT_MS,
  resolvePlanPagePath,
  reviewAnswerOf,
  unresolvedRuntimeRefs,
} from '../src/client/htmlPlan/planPage.js'

const BACKTICK = String.fromCharCode(96)

describe('planPagePathOf', () => {
  it('中英文冒号都识别，去掉反引号与引号', () => {
    expect(planPagePathOf('# 计划：x\nHTML 计划页：plans/a/plan.packed.html')).toBe('plans/a/plan.packed.html')
    expect(planPagePathOf('HTML 计划页: plans/a/plan.packed.html')).toBe('plans/a/plan.packed.html')
    expect(planPagePathOf('HTML 计划页：' + BACKTICK + 'plans/a/plan.packed.html' + BACKTICK)).toBe('plans/a/plan.packed.html')
    expect(planPagePathOf('HTML 计划页：  "plans/a/plan.html"  ')).toBe('plans/a/plan.html')
  })

  it('反斜杠归一为 /；无标记/非字符串返回 null', () => {
    expect(planPagePathOf('HTML 计划页：plans\\a\\plan.html')).toBe('plans/a/plan.html')
    expect(planPagePathOf('# 计划：没有页面')).toBeNull()
    expect(planPagePathOf(undefined)).toBeNull()
    expect(planPagePathOf(42)).toBeNull()
  })
})

describe('resolvePlanPagePath', () => {
  it('相对路径按 cwd 拼接；绝对路径原样归一', () => {
    expect(resolvePlanPagePath('C:\\repo\\ws', 'plans/a/plan.html')).toBe('C:/repo/ws/plans/a/plan.html')
    expect(resolvePlanPagePath('/home/u/ws/', './plans/a/plan.html')).toBe('/home/u/ws/plans/a/plan.html')
    expect(resolvePlanPagePath('C:\\repo', 'C:\\repo\\plans\\a\\plan.html')).toBe('C:/repo/plans/a/plan.html')
    expect(resolvePlanPagePath('/home/u', '/tmp/plan.html')).toBe('/tmp/plan.html')
  })

  it('空 cwd 保持相对路径；空输入返回空串', () => {
    expect(resolvePlanPagePath('', 'plans/a/plan.html')).toBe('plans/a/plan.html')
    expect(resolvePlanPagePath('C:\\repo', '')).toBe('')
  })
})

describe('unresolvedRuntimeRefs', () => {
  it('未打包页面列出运行时引用；打包后为空', () => {
    const raw = '<link rel="stylesheet" href="runtime/htmlplan.css"><script src="runtime/htmlplan.js" defer></script>'
    expect(unresolvedRuntimeRefs(raw)).toEqual(['runtime/htmlplan.css', 'runtime/htmlplan.js'])
    expect(unresolvedRuntimeRefs('<style>body{}</style><script>1</script>')).toEqual([])
    expect(unresolvedRuntimeRefs(undefined)).toEqual([])
  })

  it('引用运行时代码的 doc-code 不算「未打包」', () => {
    const packed = '<style data-htmlplan>a{}</style><script data-htmlplan>1</script>' +
      '<doc-code src="skills/x/runtime/htmlplan.js" lines="1-2"></doc-code>'
    expect(unresolvedRuntimeRefs(packed)).toEqual([])
  })
})

describe('planAttachInfoOf', () => {
  it('data URI 与 http 算已内联，本地路径算未内联', () => {
    const packed = '<doc-file src="data:text/plain;base64,QQ==">a.txt</doc-file><doc-file src="https://x/y.pdf">b.pdf</doc-file>'
    expect(planAttachInfoOf(packed)).toEqual({ total: 2, pending: 0 })
    const raw = '<doc-file src="assets/a.pdf">a.pdf</doc-file><doc-file src=\'assets/b.png\'>b.png</doc-file>'
    expect(planAttachInfoOf(raw)).toEqual({ total: 2, pending: 2 })
    expect(planAttachInfoOf(undefined)).toEqual({ total: 0, pending: 0 })
    expect(planAttachInfoOf('<p>x</p>')).toEqual({ total: 0, pending: 0 })
  })
})

describe('isMissingPage', () => {
  it('按 code 与文案识别「页面还没生成」，其它读取失败不误判', () => {
    expect(isMissingPage({ ok: false, code: 'file-missing', error: '文件不存在' })).toBe(true)
    expect(isMissingPage({ ok: false, error: '打开失败：ENOENT' })).toBe(true)
    expect(isMissingPage({ ok: false, error: '读取失败：EACCES' })).toBe(false)
    expect(isMissingPage({ ok: false, error: '文件过大（>8MB）' })).toBe(false)
    expect(isMissingPage({ ok: true, content: 'x' })).toBe(false)
    expect(isMissingPage(undefined)).toBe(false)
  })
})

describe('planSlugOf / planRepairInstruction', () => {
  it('从声明的路径取 slug，取不到回落 html-plan', () => {
    expect(planSlugOf('plans/html-plan-own-answer/plan.packed.html')).toBe('html-plan-own-answer')
    expect(planSlugOf('C:/ws/plans\\x/plan.html')).toBe('x')
    expect(planSlugOf('')).toBe('html-plan')
    expect(planSlugOf('docs/a.md')).toBe('html-plan')
  })

  it('修复指令要求只写页、插件打包，并禁止让用户退出计划模式', () => {
    const text = planRepairInstruction('plans/a-b/plan.packed.html')
    expect(text).toContain('plans/a-b/plan.html')
    expect(text).not.toContain('runtime/plan.mjs')
    expect(text).toContain('HTML 计划页：plans/a-b/plan.html')
    expect(text).toContain('exit_plan_mode')
    expect(text).toContain('不要让我退出计划模式')
    expect(text).toContain('不要只写路径不生成文件')
  })
})

describe('buildPlanSrcDoc', () => {
  it('注入一次桥接脚本，重复调用幂等', () => {
    const once = buildPlanSrcDoc('<html><body><p>x</p></body></html>')
    expect(once).toContain('data-edrv-htmlplan-bridge')
    expect(once.indexOf('</body>')).toBeGreaterThan(once.indexOf('data-edrv-htmlplan-bridge'))
    // 答复面板「回复」：注入按钮并回传 respond；父级结果按 source 校验消费。
    expect(once).toContain('type: "respond"')
    expect(once).toContain('edrv-plan-host')
    expect(once).toContain('hookSheet')
    expect(once).toContain('回复并执行')
    expect(once).toContain('只改计划，不会执行')
    expect(once).toContain('reviewPending')
    // 页面选择回传与恢复：同意执行前宿主查询当前答复，页面重建后回填选择。
    expect(once).toContain('data.type === "query-response"')
    expect(once).toContain('data.type === "restore"')
    expect(once).toContain('window.__htmlplan')
    expect(once).toContain('type: "response"')
    expect(once).toContain('带上这些选择直接批准执行')
    // 「回复」只交回修改意见；「回复并执行」带 approve 标记，由宿主按选择直接批准执行。
    expect(once).toContain('data-edrv-action')
    expect(once).toContain('approve: action === "execute"')
    // 心跳应答：父级 ping 过来时回 pong，看门狗据此判断页面是否还活着。
    expect(once).toContain('type: "pong"')
    // 宿主明暗跟随：父级发 theme，桥接只改根节点 data-theme，不重载页面。
    expect(once).toContain('type === "theme"')
    expect(once).toContain('document.documentElement.setAttribute("data-theme", scheme)')
    expect(buildPlanSrcDoc(once)).toBe(once)
    // 桥接是拼进页面的字符串：用 new Function 做一次语法编译，防止运行期白屏。
    const match = /<script data-edrv-htmlplan-bridge>([\s\S]*?)<\/script>/.exec(once)
    expect(match).not.toBeNull()
    expect(() => new Function(match![1])).not.toThrow()
  })

  it('无 body 标签时追加；空输入返回空串', () => {
    const doc = buildPlanSrcDoc('<p>x</p>')
    expect(doc.startsWith('<p>x</p>')).toBe(true)
    expect(doc).toContain('data-edrv-htmlplan-bridge')
    expect(buildPlanSrcDoc('')).toBe('')
  })
})

describe('planWatchAction', () => {
  it('心跳未超时继续观察，超时后自动刷新，连续失败达到上限停止', () => {
    expect(planWatchAction({ now: 1000, lastSeen: 1000, autoReloads: 0 })).toBe('ok')
    expect(planWatchAction({ now: 1000 + PLAN_WATCH_TIMEOUT_MS - 1, lastSeen: 1000, autoReloads: 0 })).toBe('ok')
    expect(planWatchAction({ now: 1000 + PLAN_WATCH_TIMEOUT_MS, lastSeen: 1000, autoReloads: 0 })).toBe('reload')
    expect(planWatchAction({ now: 1000 + PLAN_WATCH_TIMEOUT_MS, lastSeen: 1000, autoReloads: PLAN_WATCH_MAX_RELOADS })).toBe('give-up')
    expect(planWatchAction({ now: 100, lastSeen: 0, autoReloads: 1, timeoutMs: 50, maxReloads: 1 })).toBe('give-up')
  })
})

describe('derivePlanUiState', () => {
  it('不可用 / 切换中 / 待审批 / 计划中 / 未开启', () => {
    expect(derivePlanUiState(undefined, false).mode).toBe('unknown')
    expect(derivePlanUiState({ active: true, pending: true }, false).label).toBe('计划状态切换中')
    expect(derivePlanUiState({ active: true, pending: false }, true).mode).toBe('reviewing')
    expect(derivePlanUiState({ active: true, pending: false }, false).mode).toBe('planning')
    expect(derivePlanUiState({ active: false, pending: false }, false).mode).toBe('off')
  })

  it('本地动作优先：批准中/已批准/继续规划/已退出', () => {
    expect(derivePlanUiState({ active: true }, false, 'approved').label).toBe('已批准 · 等待退出计划模式')
    expect(derivePlanUiState({ active: false }, false, 'approved').label).toBe('已批准 · 已退出计划模式')
    expect(derivePlanUiState({ active: false }, false, 'exited').mode).toBe('exited')
    expect(derivePlanUiState({ active: true }, false, 'revising').mode).toBe('revising')
  })
})

describe('findPendingReview', () => {
  const review = [{ callId: 'c1', questions: [{ id: 'plan-review', intent: 'plan-review', options: [{ label: 'Approve' }, { label: 'Keep planning' }] }] }]
  const keep = [{ callId: 'c2', questions: [{ id: 'plan-review', intent: 'plan-review', options: ['Approve', 'Keep planning'] }] }]
  const nested = [{ pending: { callId: 'c3', questions: [{ id: 'plan-review', options: ['Approve'] }] } }]

  it('识别平铺/字符串选项/嵌套 pending', () => {
    expect(findPendingReview(review)).toEqual({ callId: 'c1', questionId: 'plan-review', approveLabel: 'Approve', keepLabel: 'Keep planning' })
    expect(findPendingReview(keep)?.approveLabel).toBe('Approve')
    expect(findPendingReview(nested)?.callId).toBe('c3')
  })

  it('非 plan-review、缺 callId、畸形快照返回 null', () => {
    expect(findPendingReview([{ callId: 'c4', questions: [{ id: 'q', options: ['A', 'B'] }] }])).toBeNull()
    expect(findPendingReview([{ questions: review[0].questions }])).toBeNull()
    expect(findPendingReview(null)).toBeNull()
    expect(findPendingReview({ items: review })?.callId).toBe('c1')
  })
})

describe('reviewAnswerOf', () => {
  const item = { callId: 'c1', questionId: 'plan-review', approveLabel: 'Approve', keepLabel: 'Keep planning' }

  it('批准/继续规划各选对应标签', () => {
    expect(reviewAnswerOf(item, true)).toEqual({ answers: [{ id: 'plan-review', selected: ['Approve'], custom: '' }] })
    expect(reviewAnswerOf(item, false)).toEqual({ answers: [{ id: 'plan-review', selected: ['Keep planning'], custom: '' }] })
  })

  it('无问题/无继续规划选项返回 null', () => {
    expect(reviewAnswerOf(null, true)).toBeNull()
    expect(reviewAnswerOf({ ...item, keepLabel: null }, false)).toBeNull()
  })
})

describe('planPageAltPath', () => {
  it('packed 与未打包两种后缀互推；其它路径不猜', () => {
    expect(planPageAltPath('plans/x/plan.packed.html')).toBe('plans/x/plan.html')
    expect(planPageAltPath('plans/x/plan.html')).toBe('plans/x/plan.packed.html')
    expect(planPageAltPath('plans\\x\\plan.html')).toBe('plans/x/plan.packed.html')
    expect(planPageAltPath('plans/x/plan.txt')).toBeNull()
    expect(planPageAltPath('')).toBeNull()
  })
})

describe('hasPlanStructure', () => {
  it('认 doc-plan / doc-claim 标记（打包页也能认出来）', () => {
    expect(hasPlanStructure('<main><doc-plan>\n<doc-claim><p>a</p></doc-claim>\n</doc-plan></main>')).toBe(true)
    expect(hasPlanStructure('<main><doc-claim aux="scope"><p>不改</p></doc-claim></main>')).toBe(true)
    expect(hasPlanStructure('<style>doc-plan{}</style><doc-plan><doc-claim><p>a</p></doc-claim></doc-plan>')).toBe(true)
  })

  it('只有运行时脚本/样式提到标签名时不算计划结构', () => {
    expect(hasPlanStructure('<script>var x = "doc-plan";</script><p>文档页</p>')).toBe(false)
    expect(hasPlanStructure('<style>.doc-claim{}</style><div class="doc-claim">x</div>')).toBe(false)
    expect(hasPlanStructure('<!-- doc-claim --><p>文档页</p>')).toBe(false)
  })

  it('空值与非字符串按没有结构处理', () => {
    expect(hasPlanStructure('')).toBe(false)
    expect(hasPlanStructure('   ')).toBe(false)
    expect(hasPlanStructure(null)).toBe(false)
    expect(hasPlanStructure(42)).toBe(false)
  })
})

describe('hasPlanRuntime', () => {
  it('认 link/script 引用与内联的 data-htmlplan 样式', () => {
    expect(hasPlanRuntime('<link rel="stylesheet" href="runtime/htmlplan.css">')).toBe(true)
    expect(hasPlanRuntime('<script src="runtime/htmlplan.js" defer></script>')).toBe(true)
    expect(hasPlanRuntime('<style data-htmlplan>body{}</style>')).toBe(true)
  })

  it('自造样式、没有运行时的页面不算', () => {
    expect(hasPlanRuntime('<style>body{}</style><div class="card">x</div>')).toBe(false)
    expect(hasPlanRuntime('')).toBe(false)
    expect(hasPlanRuntime(undefined)).toBe(false)
  })
})

describe('planPageDecisionOf', () => {
  it('作者页可直接显示 / 需要打包 / 备用路径打包', () => {
    expect(planPageDecisionOf({ declared: 'plans/x/plan.html', htmlPlanMode: false, read: 'ok', needsPack: false, alternateExists: false }))
      .toEqual({ action: 'show' })
    expect(planPageDecisionOf({ declared: 'plans/x/plan.html', htmlPlanMode: false, read: 'ok', needsPack: true, alternateExists: false }))
      .toEqual({ action: 'pack', target: 'plans/x/plan.html' })
    expect(planPageDecisionOf({ declared: 'plans/x/plan.packed.html', htmlPlanMode: false, read: 'missing', needsPack: false, alternateExists: true }))
      .toEqual({ action: 'pack', target: 'plans/x/plan.html' })
  })

  it('HTML 计划模式下缺页兜底渲染；非模式下仍是错误', () => {
    expect(planPageDecisionOf({ declared: '', htmlPlanMode: true, read: 'missing', needsPack: false, alternateExists: false }))
      .toEqual({ action: 'auto' })
    expect(planPageDecisionOf({ declared: 'plans/x/plan.packed.html', htmlPlanMode: true, read: 'missing', needsPack: false, alternateExists: false }))
      .toEqual({ action: 'auto' })
    expect(planPageDecisionOf({ declared: '', htmlPlanMode: false, read: 'missing', needsPack: false, alternateExists: false }))
      .toEqual({ action: 'error' })
    expect(planPageDecisionOf({ declared: 'plans/x/plan.html', htmlPlanMode: false, read: 'error', needsPack: false, alternateExists: false }))
      .toEqual({ action: 'error' })
  })
})

describe('deriveHtmlPlanUiState', () => {
  it('活跃 / 待审批 / 批准 / 退出四态，以及投影缺失时的乐观处理', () => {
    expect(deriveHtmlPlanUiState({ active: true }, false)).toMatchObject({ mode: 'planning', active: true })
    expect(deriveHtmlPlanUiState({ active: true }, true)).toMatchObject({ mode: 'reviewing', label: '待审批' })
    expect(deriveHtmlPlanUiState({ active: false }, false, 'approved').label).toContain('已退出 HTML 计划模式')
    expect(deriveHtmlPlanUiState({ active: false }, false, 'exited').mode).toBe('exited')
    // 投影还没读到时：提交即视为活跃，动过批准/退出后收口。
    expect(deriveHtmlPlanUiState(undefined, true).mode).toBe('reviewing')
    expect(deriveHtmlPlanUiState(undefined, false, 'approved').active).toBe(false)
    expect(deriveHtmlPlanUiState(undefined, false).active).toBe(true)
  })
})
