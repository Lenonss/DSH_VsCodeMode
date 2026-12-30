/**
 * dsh-vscode-mode shared — HTML 计划模式的跨平面常量。
 *
 * 宿主注册投影、命令与退出工具，客户端 chip 与计划签都要认同一套名字；
 * 放 shared 里避免 host/client 两侧各写一份字面量后悄悄漂移。
 * @author ddj 2026年11月25号
 */

//region 常量

/** 会话投影 key（`sessionProjections.register` 的 key，也是客户端 `useProjection` 的入参）。 */
export const HTML_PLAN_MODE_KEY = 'html-plan'

/** 进入/离开模式的命令名（官方命令语法：小写字母开头）。 */
export const HTML_PLAN_COMMAND = 'html-plan'

/** 目标模式命令名：与 html-plan 共用流程，批准后自动创建 DSH 目标。 */
export const HTML_PLAN_GOAL_COMMAND = 'html-plan-goal'

/** 离开模式的完整命令行（chip 与退出工具共用）。 */
export const HTML_PLAN_OFF_LINE = '/html-plan off'

/** 客户端捕获计划提交时要识别的工具名。 */
export const HTML_PLAN_EXIT_TOOL = 'exit_html_plan_mode'

/** 计划模式的两条命令名（投影折叠共用）。 */
export const HTML_PLAN_COMMANDS: readonly string[] = [HTML_PLAN_COMMAND, HTML_PLAN_GOAL_COMMAND]

/** 官方计划模式的退出工具名（保持识别，普通计划不受影响）。 */
export const OFFICIAL_PLAN_EXIT_TOOL = 'exit_plan_mode'

/** 计划正文里的页面标记行：HTML 计划页：<path>（中英文冒号都接受）。 */
const PLAN_PAGE_LINE = /^[ \t]*HTML[ \t]*计划页[ \t]*[:：][ \t]*(.+?)[ \t]*$/im

//endregion

//region 页面路径

/**
 * 从计划正文里取 HTML 计划页路径（去掉包裹的反引号/引号）。
 * @author ddj 2026年11月21号
 * @author ddj 2026年12月17号（迁到 shared，宿主校验与客户端解析共用）
 * @param markdown 计划正文
 * @returns 相对或绝对路径，未声明时 null
 */
export function planPagePathOf(markdown: unknown): string | null {
  const text = typeof markdown === 'string' ? markdown : ''
  const match = PLAN_PAGE_LINE.exec(text)
  if (!match) return null
  const raw = match[1].trim().replace(/^["'`]+|["'`]+$/g, '').trim()
  return raw ? raw.replace(/\\/g, '/') : null
}

//endregion
