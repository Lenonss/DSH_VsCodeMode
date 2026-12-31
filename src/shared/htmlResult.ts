/**
 * dsh-vscode-mode shared — HTML 结果展示的跨平面常量。
 *
 * 宿主工具、生成器与客户端结果页签共用同一套工具名、目录名和生成标记，
 * 避免 host/client 各写一份字面量后悄悄漂移。
 * @author ddj 2026年12月31号
 */

//region 常量

/** 结果页工具名。 */
export const HTML_RESULT_TOOL = 'html_result_page'

/** 结果页所在的工作区目录。 */
export const HTML_RESULT_DIR = 'results'

/** 结果页文件名。 */
export const HTML_RESULT_PAGE = 'result.html'

/** 结构化数据文件名。 */
export const HTML_RESULT_SPEC = 'result.spec.json'

/** 生成页标记：生成器写出的页面都带它，工具只覆盖带标记的页面。 */
export const HTML_RESULT_MARK = 'data-result-generated="1"'

/** 技能目录名。 */
export const HTML_RESULT_SKILL = 'dsh-vscodemode-html-result'

//endregion
