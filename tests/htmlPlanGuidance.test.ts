/**
 * HTML 计划模式规则文本测试：范围限定句、规则正文与状态三态。
 * @author ddj 2026年11月25号
 */
import { describe, expect, it } from 'vitest'
import {
  HTML_PLAN_POLICY_SCOPE,
  HTML_PLAN_STATUS_ACTIVE,
  HTML_PLAN_STATUS_INACTIVE,
  htmlPlanPolicyText,
  htmlPlanRulesText,
  htmlPlanStatusText,
} from '../src/htmlPlanGuidance.js'

describe('htmlPlanRulesText', () => {
  it('写明限制、页面来源、提交工具与不得使用的官方工具', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('只探索')
    expect(text).toContain('plans/<slug>/plan.html')
    expect(text).toContain('exit_html_plan_mode')
    expect(text).toContain('exit_plan_mode')
    expect(text).toContain('不要运行打包命令')
  })

  it('写明界面稿的受控原型扩展与设计基线', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('prototype')
    expect(text).toContain('ui-design-baseline')
    expect(text).toContain('requestFullscreen')
    expect(text).toContain('沙箱')
  })

  it('界面与交互任务默认必须给 live 可点原型，并说明高级字段与反例', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('【界面与交互原型：默认必须可点】')
    expect(text).toContain('必须至少放一个 prototype 且 live: true')
    expect(text).toContain('静态 doc-mock、流程图或文字不能代替')
    expect(text).toContain('只有用户明确说不要视觉预览时才豁免')
    expect(text).toContain('widths')
    expect(text).toContain('pageScript')
    expect(text).toContain('window.HtmlPlan.ui')
    expect(text).toContain('没有就补，不能只用静态图交差')
  })

  it('主流程用 slug + spec 提交或预览，写页不算提交', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('exit_html_plan_mode({ slug, spec })')
    expect(text).toContain('html_plan_page({ slug, spec })')
    expect(text).toContain('present')
    expect(text).toContain('都不算提交')
  })

  it('关掉审批卡片（含「要求修改」）后模式保持开启，只有批准或 /html-plan off 才结束', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('模式保持开启')
    expect(text).toContain('/html-plan off')
    expect(text).not.toContain('模式会自动退出')
  })

  it('主 Agent 只写 PlanSpec 数据，生成器负责 HTML', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('主 Agent 只写 PlanSpec 数据')
    expect(text).toContain('不再手写整页 HTML')
    expect(text).toContain('plan.spec.json')
    expect(text).toContain('生成的页面')
    expect(text).not.toContain('每个计划页都交给一个全新的页面子 Agent')
  })

  it('改计划沿用原 slug，不覆盖手写页', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('沿用原 slug')
    expect(text).toContain('只覆盖带生成标记的页面')
    expect(text).toContain('不覆盖用户手写页面')
  })

  it('要求收益写在数据里，并说明缺失或字段错误会拦下', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('version: 1')
    expect(text).toContain('gains')
    expect(text).toContain('不写步骤、文件或测试项')
    expect(text).toContain('字段错误')
    expect(text).toContain('不会写出半页')
  })

  it('要求已有代码和文案只写引用位置，并说明 source 块', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('source')
    expect(text).toContain('src')
    expect(text).toContain('只写引用位置，不抄正文')
    expect(text).toContain('密钥围栏')
  })
})

describe('htmlPlanPolicyText', () => {
  it('首句是范围限定，后接规则正文', () => {
    const text = htmlPlanPolicyText()
    expect(text.startsWith(HTML_PLAN_POLICY_SCOPE)).toBe(true)
    expect(text).toContain(htmlPlanRulesText())
  })
})

describe('htmlPlanStatusText', () => {
  it('未进入过模式时为空串；进入后按活跃状态二选一', () => {
    expect(htmlPlanStatusText(false, false)).toBe('')
    expect(htmlPlanStatusText(false, true)).toBe('')
    expect(htmlPlanStatusText(true, true)).toBe(HTML_PLAN_STATUS_ACTIVE)
    expect(htmlPlanStatusText(true, false)).toBe(HTML_PLAN_STATUS_INACTIVE)
  })

  it('活跃状态句每个请求都提醒唯一提交方式', () => {
    expect(HTML_PLAN_STATUS_ACTIVE).toContain('exit_html_plan_mode')
    expect(HTML_PLAN_STATUS_ACTIVE).toContain('not a submission')
  })

  it('活跃时把附件路径附在状态句后；退出后不再带', () => {
    const files = ['plans/attach-x/assets/shot.png']
    expect(htmlPlanStatusText(true, true, files)).toContain('plans/attach-x/assets/shot.png')
    expect(htmlPlanStatusText(true, false, files)).toBe(HTML_PLAN_STATUS_INACTIVE)
    expect(htmlPlanStatusText(true, true, [])).toBe(HTML_PLAN_STATUS_ACTIVE)
  })

  it('活跃时把原计划文件附在状态句后，提示原地修改', () => {
    const text = htmlPlanStatusText(true, true, [], 'plans/a/plan.html')
    expect(text).toContain('Original plan page')
    expect(text).toContain('plans/a/plan.html')
    expect(text).toContain('edit this file in place')
    expect(htmlPlanStatusText(true, false, [], 'plans/a/plan.html')).toBe(HTML_PLAN_STATUS_INACTIVE)
  })
})

describe('分工与目标模式文案', () => {
  it('规则要求必填分工，并写明量级与上下文占用的多 Agent 条件', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('assignments')
    expect(text).toContain('分工与多 Agent')
    expect(text).toContain('超过 10 个文件')
    expect(text).toContain('明显占用上下文')
    expect(text).toContain('subagent')
    expect(text).toContain('软约束')
  })

  it('目标模式在活跃状态句后附加目标提示；批准后给出按分工执行的提示', () => {
    const active = htmlPlanStatusText(true, true, [], undefined, { goal: true })
    expect(active).toContain('DSH goal automatically')
    const approved = htmlPlanStatusText(true, false, [], undefined, { approved: true, approvedPage: 'plans/demo/plan.html' })
    expect(approved).toContain('approved')
    expect(approved).toContain('delegate')
    expect(approved).toContain('plans/demo/plan.html')
    expect(htmlPlanStatusText(true, false, [], undefined, { approved: false })).toBe(HTML_PLAN_STATUS_INACTIVE)
  })
})
