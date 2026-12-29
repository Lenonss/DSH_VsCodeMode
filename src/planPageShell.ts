/**
 * dsh-vscode-mode host — 计划页外壳：模板槽位与作者页套壳。
 *
 * 计划页的框架（标题、头部、正文容器、内联运行时、答复条开关）由技能目录的
 * `templates/plan-shell.html` 决定；这里只负责把内容填进槽位，并把打包后的作者页
 * 换成同一份框架。作者页的头部与正文原样保留，页级样式与脚本作为附加块带过去。
 * @author ddj 2026年11月27号
 */
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFile } from './hostWrite.js'
import { skillsDirOf } from './paths.js'

//region 常量

/** 技能目录名（随包发布）。 */
const SKILL_DIR = 'dsh-vscodemode-html-plan'

/** 外壳模板的相对路径。 */
export const PLAN_SHELL_FILE = 'templates/plan-shell.html'

/** 作者页骨架的相对路径。 */
export const PLAN_SKELETON_FILE = 'templates/plan.html'

/** 模板缺失时的兜底外壳：槽位与模板保持一致，旧安装也能出页面。 */
export const BUILTIN_PLAN_SHELL = [
  '<!doctype html>',
  '<html lang="{{lang}}" data-htmlplan-packed>',
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<title>{{title}}</title>',
  '<style data-htmlplan>',
  '{{style}}',
  '</style>',
  '<body data-feedback="{{feedback}}">',
  '<header>',
  '{{header}}',
  '</header>',
  '<main>',
  '{{main}}',
  '</main>',
  '{{extra}}',
  '<script data-htmlplan>',
  '{{script}}',
  '</script>',
  '</body>',
  '</html>',
  '',
].join('\n')

/** 页面里的头部、正文与标题标签。 */
const HTML_LANG = /<html\b[^>]*\blang\s*=\s*["']([^"']+)["']/i

/** 页级样式与脚本块（保留作者自带的 mock 样式与脚本）。 */
const PAGE_ASSET_BLOCK = /<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi

/** 注释、脚本与样式整块遮掉：它们内部的 `<main>` 之类的字面量不能参与结构定位。 */
const MASK_BLOCKS = [
  /<!--[\s\S]*?-->/g,
  /<script\b[\s\S]*?<\/script\s*>/gi,
  /<style\b[\s\S]*?<\/style\s*>/gi,
]

/** HTML 文本转义表。 */
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

//endregion

//region 路径与转义

/**
 * 技能目录下某个文件的绝对路径。
 * @author ddj 2026年11月27号
 * @param relative 相对技能目录的路径（用 / 分隔）
 * @returns 绝对路径
 */
export function planSkillFile(relative: string): string {
  return join(skillsDirOf(import.meta.url), SKILL_DIR, relative)
}

/**
 * HTML 转义：文本与属性都会用到的四个字符。
 * @author ddj 2026年11月27号
 * @param text 原文本
 * @returns 可安全放进 HTML 的文本
 */
export function escapeHtml(text: string): string {
  return String(text ?? '').replace(/[&<>"]/g, (char) => ESCAPES[char] ?? char)
}

/**
 * 内联脚本里的 `</script` 转义，避免提前截断页面。
 * @author ddj 2026年11月27号
 * @param script 脚本原文
 * @returns 可放进 `<script>` 的文本
 */
export function escapeScriptText(script: string): string {
  return String(script ?? '').replace(/<\/script/gi, '<\\/script')
}

//endregion

//region 运行时文件

/** 计划页运行时文本。 */
export interface PlanRuntimeText {
  /** htmlplan.css 原文。 */
  css: string
  /** htmlplan.js 原文。 */
  js: string
}

/**
 * 读取技能自带的运行时样式与脚本原文。
 * @author ddj 2026年12月28号
 * @returns 样式与脚本原文
 */
export async function readPlanRuntime(): Promise<PlanRuntimeText> {
  const [css, js] = await Promise.all([
    readFile(planSkillFile('runtime/htmlplan.css'), 'utf8'),
    readFile(planSkillFile('runtime/htmlplan.js'), 'utf8'),
  ])
  return { css, js }
}

/**
 * 把运行时样式与脚本复制到计划目录的 `runtime/`，让页面直接打开也能渲染。
 * @author ddj 2026年12月28号
 * @param pageDir 计划页所在目录
 * @returns 写完即 resolve
 */
export async function writePlanRuntime(pageDir: string): Promise<void> {
  const runtime = await readPlanRuntime()
  const runtimeDir = join(pageDir, 'runtime')
  await mkdir(runtimeDir, { recursive: true })
  await Promise.all([
    writeFile(join(runtimeDir, 'htmlplan.css'), runtime.css, 'utf8'),
    writeFile(join(runtimeDir, 'htmlplan.js'), runtime.js, 'utf8'),
  ])
}

//endregion

//region 槽位填充

/** 外壳槽位取值（标题与语言已转义，其余为渲染好的 HTML）。 */
export interface PlanShellParts {
  /** `<html lang>` 的值。 */
  lang: string
  /** `<title>` 文本。 */
  title: string
  /** 头部内容。 */
  header: string
  /** 正文内容。 */
  main: string
  /** 页级样式与脚本（作者页带过来的块）。 */
  extra: string
  /** 答复条开关：on / off。 */
  feedback: string
  /** 运行时样式。 */
  style: string
  /** 运行时脚本（`</script` 已转义）。 */
  script: string
}

/**
 * 把内容填进外壳槽位；`{{name}}` 之外的原样保留，未知槽位填空串。
 *
 * 用替换函数而不是替换字符串：CSS / JS 里的 `$&`、`$1` 不会被当成替换模式。
 * @author ddj 2026年11月27号
 * @param shell 外壳模板
 * @param parts 槽位取值
 * @returns 页面 HTML
 */
export function fillPlanShell(shell: string, parts: PlanShellParts): string {
  const values: Record<string, string> = {
    lang: parts.lang,
    title: parts.title,
    header: parts.header,
    main: parts.main,
    extra: parts.extra,
    feedback: parts.feedback,
    style: parts.style,
    script: parts.script,
  }
  return String(shell ?? '').replace(/\{\{(\w+)\}\}/g, (_slot, name: string) => values[name] ?? '')
}

//endregion

//region 作者页套壳

/** 一对标签在原文里的位置（内外边界都记下来，便于按原样切片）。 */
interface TagSpan {
  /** 开标签结束位置（内容起点）。 */
  innerStart: number
  /** 闭标签起点（内容终点）。 */
  innerEnd: number
  /** 开标签起点。 */
  outerStart: number
  /** 闭标签结束位置。 */
  outerEnd: number
}

/**
 * 把注释、脚本与样式整块换成等长空格：偏移不变，但内部像 `<main>` 这样的字面量不再被当成结构。
 * @author ddj 2026年11月27号
 * @param html 页面原文
 * @returns 等长遮罩文本
 */
function maskStructure(html: string): string {
  const blank = (block: string) => ' '.repeat(block.length)
  let masked = html
  for (const pattern of MASK_BLOCKS) masked = masked.replace(pattern, blank)
  return masked
}

/**
 * 在遮罩文本里定位某个标签的第一对开闭标签，返回原文中的切片边界。
 * @author ddj 2026年11月27号
 * @param masked 遮罩文本
 * @param tag 标签名（小写）
 * @returns 边界；找不到返回 null
 */
function tagSpanOf(masked: string, tag: string): TagSpan | null {
  const open = new RegExp('<' + tag + '\\b[^>]*>', 'i').exec(masked)
  if (!open) return null

  const innerStart = (open.index ?? 0) + open[0].length
  const lower = masked.toLowerCase()
  const closeAt = lower.indexOf('</' + tag, innerStart)
  if (closeAt < 0) return null

  const closeEnd = lower.indexOf('>', closeAt)
  return {
    innerStart,
    innerEnd: closeAt,
    outerStart: open.index ?? 0,
    outerEnd: closeEnd < 0 ? closeAt : closeEnd + 1,
  }
}

/**
 * 取页面里除运行时与头部/正文之外的样式与脚本块（mock 样式、页级脚本），随统一外壳带过去。
 * @author ddj 2026年11月27号
 * @param html 页面原文
 * @param skip 不重复收集的区间（头部与正文）
 * @returns 片段文本；没有时为空串
 */
function pageExtrasOf(html: string, skip: TagSpan[]): string {
  const blocks: string[] = []
  for (const match of html.matchAll(PAGE_ASSET_BLOCK)) {
    const at = match.index ?? 0
    if (skip.some((span) => at >= span.outerStart && at < span.outerEnd)) continue

    const opening = match[0].slice(0, match[0].indexOf('>') + 1)
    if (/data-htmlplan/i.test(opening)) continue
    if (/^<script/i.test(match[0]) && /type\s*=\s*["']text\/plain/i.test(opening)) continue
    blocks.push(match[0])
  }
  return blocks.join('\n')
}

/**
 * 把打包后的作者页换成统一外壳：头部与正文原样保留，运行时用随包资产。
 *
 * 页面没有 `<main>` 时原样返回——不认识这个页面，就不动它。
 * @author ddj 2026年11月27号
 * @param packedHtml 打包后的作者页
 * @param shell 外壳模板
 * @param assets 运行时样式与脚本
 * @returns 页面 HTML
 */
export function wrapAuthoredHtml(packedHtml: string, shell: string, assets: { css: string; js: string }): string {
  const html = String(packedHtml ?? '')
  const masked = maskStructure(html)
  const mainSpan = tagSpanOf(masked, 'main')
  if (!mainSpan) return html

  const headerSpan = tagSpanOf(masked, 'header')
  const titleSpan = tagSpanOf(masked, 'title')
  const title = (titleSpan ? html.slice(titleSpan.innerStart, titleSpan.innerEnd) : '').trim() || '计划'
  const lang = (HTML_LANG.exec(masked)?.[1] ?? '').trim() || 'zh-CN'
  const header = headerSpan ? html.slice(headerSpan.innerStart, headerSpan.innerEnd) : '<h1>' + escapeHtml(title) + '</h1>'
  const mainHtml = html.slice(mainSpan.innerStart, mainSpan.innerEnd)
  const skip = [mainSpan, headerSpan].filter((span): span is TagSpan => span !== null)

  return fillPlanShell(shell, {
    lang: escapeHtml(lang),
    title,
    header,
    main: mainHtml,
    extra: pageExtrasOf(html, skip),
    feedback: /<doc-ask\b/i.test(mainHtml) ? 'on' : 'off',
    style: String(assets?.css ?? ''),
    script: escapeScriptText(String(assets?.js ?? '')),
  })
}

//endregion
