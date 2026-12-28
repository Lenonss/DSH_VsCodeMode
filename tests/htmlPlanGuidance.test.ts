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

  it('写明界面稿的两条写法：```ui 围栏与 doc-mock proto', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('```ui')
    expect(text).toContain('doc-mock proto')
    expect(text).toContain('HtmlPlan.ui')
    expect(text).toContain('requestFullscreen')
  })

  it('钉死唯一提交方式：写页或 present 交文件都不算提交', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('唯一方式是调用 exit_html_plan_mode')
    expect(text).toContain('present')
    expect(text).toContain('都不算提交')
  })

  it('关掉审批卡片（含「要求修改」）后模式保持开启，只有批准或 /html-plan off 才结束', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('模式保持开启')
    expect(text).toContain('/html-plan off')
    expect(text).not.toContain('模式会自动退出')
  })

  it('所有计划页都交给全新子 Agent，主 Agent 只交简报并收短回执', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('主 Agent 不手写 HTML')
    expect(text).toContain('每个计划页都交给一个全新的页面子 Agent')
    expect(text).toContain('不用 subagent_fork')
    expect(text).toContain('不回传 HTML、完整日志或正文')
    expect(text).toContain('不自己补写 HTML')
    expect(text).not.toContain('默认自己写')
    expect(text).not.toContain('只有决定写页时')
  })

  it('原计划文件存在时必须原地修改，丢失才允许新建', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('原计划文件')
    expect(text).toContain('不得换 slug')
    expect(text).toContain('只有原计划文件确实丢失，才允许生成新的计划文件')
    expect(text).toContain('exit_html_plan_mode 会强制检查')
  })

  it('要求每份计划写收益小节，页面用 doc-gains，缺失会被拦下', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('## 做完你能得到什么')
    expect(text).toContain('<doc-gains>')
    expect(text).toContain('gains')
    expect(text).toContain('拒绝提交')
    expect(text).toContain('缺少 doc-gains')
  })

  it('要求已有代码和文案只写引用位置，并给出 doc-code / doc-text 写法', () => {
    const text = htmlPlanRulesText()
    expect(text).toContain('ref')
    expect(text).toContain('doc-code')
    expect(text).toContain('doc-text')
    expect(text).toContain('不抄正文')
    expect(text).toContain('按需读目标片段')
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
