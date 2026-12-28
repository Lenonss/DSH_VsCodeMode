/**
 * dsh-vscode-mode host — HTML 计划模式的计划页渲染。
 *
 * 模型不写作者页（或写失败）时，用提交给 `exit_html_plan_mode` 的计划 Markdown 生成一页
 * htmlplan 风格的标准计划页：标题 → 为什么 → 主张树（doc-claim）→ 待拍板决策（doc-ask）→ 不改什么。
 * 解析容错优先：小节标题按关键词识别（为什么 / 决策 / 不改什么），识别不到就退回文档式渲染。
 *
 * 这样「计划页长什么样」由插件决定，不依赖模型写自定义 HTML——弱模型（含 GPT 系列）只交
 * Markdown 也能得到同样的版式；样式与脚本仍内联技能自带的运行时，页面不读工作区文件。
 * @author ddj 2026年11月25号（初版：文档式兜底页）
 * @author ddj 2026年11月26号（改为结构化计划页：主张树 + 决策 + 不改什么）
 * @author ddj 2026年12月8号（决策就地挂载、flow/machine 围栏、live 原型）
 */
import { readFile } from 'node:fs/promises'
import {
  BUILTIN_PLAN_SHELL,
  escapeHtml,
  escapeScriptText,
  fillPlanShell,
  planSkillFile,
  PLAN_SHELL_FILE,
} from './planPageShell.js'
import { CONTENT_REF_PAGE_BYTES, resolveContentRef } from '../skills/dsh-vscodemode-html-plan/runtime/content-ref.mjs'
import { renderSpecBody } from '../skills/dsh-vscodemode-html-plan/runtime/generate-plan.mjs'

//region 结构面

/** 计划运行时资产。 */
export interface PlanRuntimeAssets {
  /** htmlplan.css 原文。 */
  css: string
  /** htmlplan.js 原文。 */
  js: string
  /** 页面外壳模板原文（`templates/plan-shell.html`；缺失时是内置兜底）。 */
  shell: string
}

/**
 * 计划正文块种类。
 *
 * `proto` 是 ```ui 围栏里的交互原型（HTML 进 doc-mock）；`figure` 是 ```flow / ```machine
 * 围栏里的图示，DSL 原样交给运行时解析。
 */
export type PlanBlockKind = 'paragraph' | 'list' | 'code' | 'quote' | 'table' | 'rule' | 'proto' | 'figure' | 'ref'

/** 自动页渲染上下文：引用块需要会话工作区才能读取原文。 */
export interface PlanRenderContext {
  cwd?: string
  /** 整页引用正文的累计字节数；同一次渲染内共享。 */
  refBytes?: { used: number }
}

/** 计划列表项（可嵌套）。 */
export interface PlanItem {
  /** 该项文本。 */
  text: string
  /** 子项。 */
  children: PlanItem[]
}

/** 计划正文块。 */
export interface PlanBlock {
  kind: PlanBlockKind
  /** 段落 / 引用 / 代码正文。 */
  text: string
  /** 代码语言。 */
  lang: string
  /** 列表是否有序。 */
  ordered: boolean
  /** 列表项。 */
  items: PlanItem[]
  /** 表格表头。 */
  head: string[]
  /** 表格数据行。 */
  rows: string[][]
  /** 围栏信息串里的键值（`ui w=1180 frame=none theme=dark,light`）。 */
  attrs: Record<string, string>
}

/** 小节类别。 */
export type PlanSectionKind = 'why' | 'decision' | 'scope' | 'gains' | 'claim'

/** 小节：h2 给主体，h3 及其后作子主张。 */
export interface PlanSection {
  kind: PlanSectionKind
  /** 规范化后的标题。 */
  title: string
  /** 本节正文块。 */
  blocks: PlanBlock[]
  /** 子小节（按主张处理）。 */
  subs: PlanSection[]
}

/** 待拍板的决策。 */
export interface PlanChoice {
  /** 决策问题。 */
  question: string
  /** 选项（≥2 才画单选框；否则留自由填写框）。 */
  options: string[]
}

/** 解析后的计划正文。 */
export interface PlanDoc {
  title: string
  intro: PlanBlock[]
  why: string[]
  /** 做完你能得到什么（独立模块，不进主张树）。 */
  gains: PlanSection | null
  claims: PlanSection[]
  choices: PlanChoice[]
  choicesTitle: string
  scope: PlanSection | null
}

/** 解析用的草稿小节（还没解析正文块）。 */
interface DraftSection {
  title: string
  lines: string[]
  subs: Array<{ title: string; lines: string[] }>
}

//endregion

//region 常量

/** 计划正文上限：超过直接报错，避免把超大文本塞进 iframe。 */
export const AUTO_PAGE_MARKDOWN_CAP = 256 * 1024

/** 计划页标记行（作者页声明），自动页里必须剥掉。 */
const PAGE_MARK_LINE = /^[ \t]*HTML[ \t]*计划页[ \t]*[:：].*$/gim

/**
 * 小节分类关键词：只认标题开头，避免「文字按效果图选择 TMP 样式」被当成决策小节。
 */
const SCOPE_HEAD = /^(?:不改|不做|范围外|非目标|不动|out of scope|not doing|non-goal|unchanged)/i
const WHY_HEAD = /^(?:为什么|为啥|背景|诉求|动机|目标|痛点|why|context|goals?|motivation|background|problem)/i
const DECIDE_HEAD = /^(?:待)?(?:决策|拍板|定夺|确认|选择项|开放问题|待定|需要你|需要我|请你|open question|decision|choice)/i

/**
 * 收益小节标题：收益 / 得到什么 / 好处 / 价值 / outcome / benefits 等。
 * @author ddj 2026年12月28号
 */
const GAINS_HEAD = /^(?:(?:收益|好处|价值|成果|回报|收获)(?:有哪些|是什么|清单|模块)?|payoffs?|outcomes?|benefits?|gains?|what you(?:'ll| will)? get)[？?]?$|(?:得到|获得|收获)(?:什么|啥|哪些)[？?]?$/i

/** 认成交互原型的围栏语言：```ui / ```proto。别的语言一律还是代码块。 */
const PROTO_LANGS = new Set(['ui', 'proto'])

/** 认成图示的围栏语言 → 运行时元素：```flow → doc-flow，```machine → doc-machine。 */
const FIGURE_TAGS = new Map<string, string>([
  ['flow', 'doc-flow'],
  ['diagram', 'doc-flow'],
  ['machine', 'doc-machine'],
  ['states', 'doc-machine'],
])

/** 原型外框取值（与 doc-mock 的 frame 一致）。 */
const PROTO_FRAMES = new Set(['none', 'browser', 'phone', 'desktop', 'terminal'])

/** 原型默认宽度与上下限。 */
const PROTO_WIDTH = { fallback: 480, min: 240, max: 1920 }

/** 主题名：只留字母数字与短横线，最多四个。 */
const PROTO_THEME = /^[a-z0-9-]+$/i

//endregion

//region 运行时资产

let assetsCache: Promise<PlanRuntimeAssets> | null = null

/**
 * 读取技能自带的 htmlplan 运行时与页面外壳（进程内缓存；失败不缓存，便于重试）。
 *
 * 外壳模板缺失时用内置兜底，不让旧安装直接白屏；样式与脚本缺失仍然报错。
 * @author ddj 2026年11月25号
 * @author ddj 2026年11月27号（增加外壳模板）
 * @returns 样式、脚本与外壳原文
 */
export function planRuntimeAssets(): Promise<PlanRuntimeAssets> {
  if (!assetsCache) {
    assetsCache = Promise.all([
      readFile(planSkillFile('runtime/htmlplan.css'), 'utf8'),
      readFile(planSkillFile('runtime/htmlplan.js'), 'utf8'),
      readFile(planSkillFile(PLAN_SHELL_FILE), 'utf8').catch(() => BUILTIN_PLAN_SHELL),
    ]).then(([css, js, shell]) => ({ css, js, shell })).catch((error: unknown) => {
      assetsCache = null
      throw error
    })
  }
  return assetsCache
}

//endregion

//region 文本与行内

/**
 * 把行内 Markdown（代码、粗体、斜体、链接）转成 HTML；其余文本先转义。
 * @author ddj 2026年11月25号
 * @param text 行内文本
 * @returns HTML 片段
 */
export function renderInline(text: string): string {
  const parts = String(text ?? '').split(/(`[^`]*`)/)
  return parts.map((part) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return '<code>' + escapeHtml(part.slice(1, -1)) + '</code>'
    }
    let html = escapeHtml(part)
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    html = html.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noreferrer noopener">$1</a>')
    return html
  }).join('')
}

/**
 * 取一段行内文本的纯文本（去行内标记）。
 * @author ddj 2026年11月25号
 * @param text 行内文本
 * @returns 纯文本
 */
function plainTextOf(text: string): string {
  return String(text ?? '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1$2')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .trim()
}

/**
 * 规范化小节标题：去井号、整行加粗、`计划：` 前缀与常见编号。
 * @author ddj 2026年11月26号
 * @param text 原始标题
 * @returns 干净标题
 */
function cleanHead(text: string): string {
  // 顺序有意义：先 trim/去井号，再剥编号，最后剥「计划：」前缀（弱模型常写成「1. 计划：…」）。
  let out = String(text ?? '').trim().replace(/^#{1,6}\s*/, '').replace(/^\*\*(.+)\*\*$/, '$1').trim()
  out = out
    .replace(/^\d+(?:\.\d+)+\s*[.、)）]?\s*/, '')
    .replace(/^\d+\s*[.、)）]\s*/, '')
    .replace(/^[（(]\s*\d+\s*[)）]\s*/, '')
    .replace(/^[一二三四五六七八九十]+\s*[、.]\s*/, '')
    .trim()
    .replace(/^(?:HTML\s*)?计划\s*[:：]\s*/, '')
    .trim()
  return out.replace(/[：:]\s*$/, '').trim()
}

/**
 * 行是否块级起点（段落收集到这里就该停）。
 * @author ddj 2026年11月26号
 * @param line 行文本
 * @param next 下一行文本
 * @returns 是否块级起点
 */
function isBlockStart(line: string, next: string): boolean {
  const text = line.trim()
  if (!text) return true
  if (/^```/.test(text) || /^>/.test(text)) return true
  if (/^#{1,6}\s+\S/.test(text)) return true
  if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(text)) return true
  if (/^([-*+]|\d+[.)])\s+\S/.test(text)) return true
  return text.includes('|') && isTableDivider(next.trim())
}

//endregion

//region Markdown 解析

/**
 * 判断行是否表格分隔行（|---|---|）。
 * @author ddj 2026年11月25号
 * @param line 行文本
 * @returns 是否分隔行
 */
function isTableDivider(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)
}

/**
 * 把一行表格拆成单元格。
 * @author ddj 2026年11月25号
 * @param line 行文本
 * @returns 单元格文本
 */
function tableCells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
}

/**
 * 造一个空块（只填 kind，其余给默认值）。
 * @author ddj 2026年11月26号
 * @param kind 块种类
 * @returns 空块
 */
function blankBlock(kind: PlanBlockKind): PlanBlock {
  return { kind, text: '', lang: '', ordered: false, items: [], head: [], rows: [], attrs: {} }
}

/**
 * 解析列表（缩进决定层级），并吞掉后续缩进续行。
 * @author ddj 2026年11月26号
 * @param lines 全部行
 * @param start 起始下标
 * @returns 列表项与下一个下标
 */
function parseListItems(lines: string[], start: number): { items: PlanItem[]; next: number } {
  const items: PlanItem[] = []
  const stack: Array<{ indent: number; item: PlanItem }> = []
  let index = start

  while (index < lines.length) {
    const raw = lines[index] ?? ''
    const match = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(raw)
    if (!match) break

    const indent = (match[1] ?? '').replace(/\t/g, '  ').length
    const item: PlanItem = { text: (match[3] ?? '').trim(), children: [] }
    while (stack.length && (stack[stack.length - 1]?.indent ?? 0) >= indent) stack.pop()
    if (stack.length) stack[stack.length - 1]?.item.children.push(item)
    else items.push(item)
    stack.push({ indent, item })
    index += 1

    // 列表项的续行：缩进、非列表、非块级记号。
    while (index < lines.length) {
      const cont = lines[index] ?? ''
      const trimmed = cont.trim()
      if (!trimmed) break
      if (/^([-*+]|\d+[.)])\s+\S/.test(trimmed)) break
      if (isBlockStart(cont, lines[index + 1] ?? '')) break
      item.text += ' ' + trimmed
      index += 1
    }
  }

  return { items, next: index }
}

/**
 * 把行区间解析成块序列（段落 / 列表 / 代码 / 引用 / 表格 / 分隔线）。
 * @author ddj 2026年11月26号
 * @param lines 行数组
 * @param start 起始下标
 * @param end 结束下标（不含）
 * @returns 块序列
 */
function parseBlocks(lines: string[], start: number, end: number): PlanBlock[] {
  const blocks: PlanBlock[] = []
  let index = start

  while (index < end) {
    const line = lines[index] ?? ''
    const trimmed = line.trim()
    if (!trimmed) {
      index += 1
      continue
    }

    const fence = /^```([\w-]*)((?:\s+\S+)*)\s*$/.exec(trimmed)
    if (fence) {
      const code: string[] = []
      index += 1
      while (index < end && !/^```\s*$/.test((lines[index] ?? '').trim())) {
        code.push(lines[index] ?? '')
        index += 1
      }
      index += 1
      const lang = fence[1] ?? ''
      const info = parseFenceAttrs(fence[2] ?? '')
      const lowerLang = lang.toLowerCase()
      if (PROTO_LANGS.has(lowerLang)) {
        blocks.push({ ...blankBlock('proto'), text: code.join('\n'), lang, attrs: info })
        continue
      }
      if (FIGURE_TAGS.has(lowerLang)) {
        blocks.push({ ...blankBlock('figure'), text: code.join('\n'), lang: lowerLang, attrs: info })
        continue
      }
      if (lowerLang === 'ref') {
        blocks.push({ ...blankBlock('ref'), text: code.join('\n'), lang: lowerLang, attrs: info })
        continue
      }
      blocks.push({ ...blankBlock('code'), text: code.join('\n'), lang })
      continue
    }

    if (trimmed.startsWith('>')) {
      const quote: string[] = []
      while (index < end && (lines[index] ?? '').trim().startsWith('>')) {
        quote.push((lines[index] ?? '').trim().replace(/^>\s?/, ''))
        index += 1
      }
      blocks.push({ ...blankBlock('quote'), text: quote.join(' ') })
      continue
    }

    if (trimmed.includes('|') && isTableDivider((lines[index + 1] ?? '').trim())) {
      const head = tableCells(trimmed)
      index += 2
      const rows: string[][] = []
      while (index < end && (lines[index] ?? '').trim().includes('|')) {
        rows.push(tableCells(lines[index] ?? ''))
        index += 1
      }
      blocks.push({ ...blankBlock('table'), head, rows })
      continue
    }

    const listMatch = /^([-*+]|\d+[.)])\s+\S/.exec(trimmed)
    if (listMatch) {
      const parsed = parseListItems(lines.slice(0, end), index)
      blocks.push({ ...blankBlock('list'), ordered: /^\d/.test(listMatch[1] ?? ''), items: parsed.items })
      index = parsed.next
      continue
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(blankBlock('rule'))
      index += 1
      continue
    }

    const paragraph: string[] = [trimmed]
    index += 1
    while (index < end) {
      const raw = lines[index] ?? ''
      if (isBlockStart(raw, lines[index + 1] ?? '')) break
      paragraph.push(raw.trim())
      index += 1
    }
    blocks.push({ ...blankBlock('paragraph'), text: paragraph.join(' ') })
  }

  return blocks
}

/**
 * 按 h2 切小节、按 h3+ 切子小节；h1 之前的正文归 intro。
 * @author ddj 2026年11月26号
 * @param lines 全部行
 * @param titleAt 标题行下标（跳过）
 * @returns intro 行与小节草稿
 */
function splitSections(lines: string[], titleAt: number): { intro: string[]; sections: DraftSection[] } {
  const intro: string[] = []
  const sections: DraftSection[] = []
  let current: DraftSection | null = null
  let sub: { title: string; lines: string[] } | null = null

  lines.forEach((line, index) => {
    if (index === titleAt) return
    const head = /^(#{2,6})\s+(.+)$/.exec(line.trim())
    if (head && (head[1] ?? '').length === 2) {
      current = { title: cleanHead(head[2] ?? ''), lines: [], subs: [] }
      sections.push(current)
      sub = null
      return
    }
    if (head && !current) {
      // 第一个标题就比 h2 深（弱模型常用 `### 1.1 为什么` 打头）：当一个小节处理，别丢进引言。
      current = { title: cleanHead(head[2] ?? ''), lines: [], subs: [] }
      sections.push(current)
      sub = null
      return
    }
    if (head && current) {
      sub = { title: cleanHead(head[2] ?? ''), lines: [] }
      current.subs.push(sub)
      return
    }
    if (!current) intro.push(line)
    else if (sub) sub.lines.push(line)
    else current.lines.push(line)
  })

  return { intro, sections }
}

/**
 * 判断小节归哪一类。
 * @author ddj 2026年11月26号
 * @author ddj 2026年12月28号（收益小节单独归类）
 * @param title 小节标题
 * @returns 类别
 */
function classifySection(title: string): PlanSectionKind {
  if (SCOPE_HEAD.test(title)) return 'scope'
  if (GAINS_HEAD.test(title)) return 'gains'
  if (DECIDE_HEAD.test(title)) return 'decision'
  if (WHY_HEAD.test(title)) return 'why'
  return 'claim'
}

/**
 * 取小节里的所有短句（段落、列表项、引用），用于「为什么」与决策清单。
 * @author ddj 2026年11月26号
 * @param section 小节
 * @returns 文本列表
 */
function textsOf(section: PlanSection): string[] {
  const out: string[] = []
  for (const block of section.blocks) {
    if (block.kind === 'proto' || block.kind === 'figure') continue
    if (block.kind === 'list') out.push(...block.items.map((item) => item.text))
    else if (block.text) out.push(block.text)
  }
  for (const sub of section.subs) out.push(...textsOf(sub))
  return out.map((text) => text.trim()).filter(Boolean)
}

/**
 * 把一行决策文本拆成「问题 + 选项」：`问题 | 选项A | 选项B`。
 * @author ddj 2026年11月26号
 * @param text 决策项文本
 * @returns 决策；空文本返回 null
 */
function choiceOf(text: string): PlanChoice | null {
  const parts = String(text ?? '').split(/[|｜]/).map((part) => part.trim()).filter(Boolean)
  const question = parts[0] ?? ''
  if (!question) return null
  return { question, options: parts.length > 2 ? parts.slice(1, 6) : [] }
}

/**
 * 把一行表格当决策读：首列是问题，其余列是选项（去空格子，最多 5 个）。
 * @author ddj 2026年11月27号
 * @param row 表格数据行
 * @returns 决策；首列为空返回 null
 */
function choiceRowOf(row: string[]): PlanChoice | null {
  const question = String(row[0] ?? '').trim()
  if (!question) return null

  const options = row.slice(1).map((cell) => String(cell ?? '').trim()).filter(Boolean).slice(0, 5)
  return { question, options }
}

/**
 * 取小节（含子小节）里用表格写的决策：决策清单被写成多列表格时走这条路径。
 * @author ddj 2026年11月27号
 * @param section 小节
 * @returns 决策列表
 */
function tableChoicesOf(section: PlanSection): PlanChoice[] {
  const out: PlanChoice[] = []
  for (const block of section.blocks) {
    if (block.kind !== 'table') continue
    for (const row of block.rows) {
      const choice = choiceRowOf(row)
      if (choice) out.push(choice)
    }
  }
  for (const sub of section.subs) out.push(...tableChoicesOf(sub))
  return out
}

/**
 * 取小节里的全部决策：表格能读出决策就用表格，读不到再退回「问题 | A | B」的列表与段落写法。
 * @author ddj 2026年11月27号
 * @param section 小节
 * @returns 决策列表
 */
function choicesOf(section: PlanSection): PlanChoice[] {
  const fromTable = tableChoicesOf(section)
  if (fromTable.length) return fromTable

  return textsOf(section).map(choiceOf).filter((choice): choice is PlanChoice => choice !== null)
}

/**
 * 草稿小节 → 正式小节（解析正文块、递归子小节）。
 * @author ddj 2026年11月26号
 * @param draft 草稿小节
 * @returns 小节
 */
function toSection(draft: DraftSection): PlanSection {
  return {
    kind: classifySection(draft.title),
    title: draft.title,
    blocks: parseBlocks(draft.lines, 0, draft.lines.length),
    subs: draft.subs.map((sub) => ({
      kind: classifySection(sub.title) === 'decision' ? 'decision' : 'claim',
      title: sub.title,
      blocks: parseBlocks(sub.lines, 0, sub.lines.length),
      subs: [],
    })),
  }
}

/**
 * 找标题行：优先 h1；没有 h1 时，若第一个标题就是全文第一行，也当标题（弱模型常写 `## 计划：…`）。
 * @author ddj 2026年11月26号
 * @param lines 全部行
 * @returns 标题行下标；找不到返回 -1
 */
function findTitleLine(lines: string[]): number {
  const h1 = lines.findIndex((line) => /^#\s+\S/.test(line.trim()))
  if (h1 >= 0) return h1
  const firstHead = lines.findIndex((line) => /^#{1,6}\s+\S/.test(line.trim()))
  if (firstHead < 0) return -1
  const firstText = lines.findIndex((line) => line.trim() !== '')
  return firstHead === firstText ? firstHead : -1
}

/**
 * 把计划 Markdown 解析成结构（标题、引言、为什么、收益、主张、决策、不改什么）。
 *
 * 决策小节优先读表格行（`问题 | 选项A | 选项B` 写成三列表格），读不到再退回列表与段落。
 * @author ddj 2026年11月26号
 * @author ddj 2026年11月27号（决策支持表格写法）
 * @author ddj 2026年12月28号（抽出收益小节，不进主张树）
 * @param markdown 计划正文
 * @returns 计划结构
 */
export function parsePlanDoc(markdown: string): PlanDoc {
  const lines = String(markdown ?? '').replace(PAGE_MARK_LINE, '').split('\n')
  const titleAt = findTitleLine(lines)
  const rawTitle = titleAt >= 0 ? cleanHead((lines[titleAt] ?? '').replace(/^#+/, '')) : ''
  const drafts = splitSections(lines, titleAt)
  const sections = drafts.sections.map(toSection)
  const decisionSections = sections.filter((section) => section.kind === 'decision')
  const scope = sections.find((section) => section.kind === 'scope') ?? null
  const gains = sections.find((section) => section.kind === 'gains') ?? null
  const why = sections.filter((section) => section.kind === 'why').flatMap(textsOf)

  return {
    title: rawTitle || '计划',
    intro: parseBlocks(drafts.intro, 0, drafts.intro.length),
    why,
    gains,
    claims: sections.filter((section) => section.kind === 'claim'),
    choices: decisionSections.flatMap(choicesOf),
    choicesTitle: decisionSections[0]?.title || '待拍板的决策',
    scope,
  }
}

/**
 * 计划正文是否带有效的收益小节（提交前的硬校验；跳过围栏代码块）。
 * @author ddj 2026年12月28号
 * @param markdown 计划正文
 * @returns 是否有收益小节标题
 */
export function hasGainsSection(markdown: string): boolean {
  let fenced = false
  for (const line of String(markdown ?? '').split('\n')) {
    const trimmed = line.trim()
    if (/^```/.test(trimmed)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    const head = /^#{2,6}\s+(.+)$/.exec(trimmed)
    if (head && GAINS_HEAD.test(cleanHead(head[1] ?? ''))) return true
  }
  return false
}

//endregion

//region 块级渲染

/**
 * 渲染一张表。
 * @author ddj 2026年11月26号
 * @param head 表头
 * @param rows 数据行
 * @returns HTML
 */
function renderTableHtml(head: string[], rows: string[][]): string {
  const headHtml = head.length
    ? '<thead><tr>' + head.map((cell) => '<th>' + renderInline(cell) + '</th>').join('') + '</tr></thead>'
    : ''
  const bodyHtml = rows.length
    ? '<tbody>' + rows.map((row) => '<tr>' + row.map((cell) => '<td>' + renderInline(cell) + '</td>').join('') + '</tr>').join('') + '</tbody>'
    : ''
  return '<table>' + headHtml + bodyHtml + '</table>'
}

/**
 * 渲染引用无法解析时的可见错误卡。
 * @author ddj 2026年12月16号
 * @param src 引用路径
 * @param message 原因
 * @returns HTML
 */
function refErrorBlock(src: string, message: string): string {
  return '<div class="doc-ref-error"><div class="c-head"><span class="c-file">引用无法读取 · '
    + escapeHtml(src || '未指定文件') + '</span></div><div class="c-error">' + escapeHtml(message) + '</div></div>'
}

/**
 * 读一个布尔开关属性；写了但值为 false/0/no/off 时算关闭。
 * @author ddj 2026年12月16号
 * @param attrs 围栏属性
 * @param key 属性名
 * @returns 是否开启
 */
function refFlagOn(attrs: Record<string, string>, key: string): boolean {
  if (!(key in attrs)) return false
  return !/^(?:0|false|no|off)$/i.test(String(attrs[key] ?? '').trim())
}

/**
 * 造一个 HTML 属性；空值不输出。
 * @author ddj 2026年12月16号
 * @param name 属性名
 * @param value 属性值
 * @returns 属性文本
 */
function refAttr(name: string, value: string | undefined): string {
  return value ? ' ' + name + '="' + escapeHtml(value) + '"' : ''
}

/**
 * 长引用默认折叠；短引用直接展开，写了 open 则不自动折叠。
 * @author ddj 2026年12月16号
 * @param lines 行数
 * @param chars 字符数
 * @param attrs 围栏属性
 * @returns 是否折叠
 */
function refCollapsed(lines: number, chars: number, attrs: Record<string, string>): boolean {
  if (refFlagOn(attrs, 'collapsed')) return true
  if (refFlagOn(attrs, 'open')) return false
  return lines > 40 || chars > 1200
}

/**
 * 把 ref 围栏渲染成带原文的 doc-code / doc-text，或一张可见错误卡。
 * @author ddj 2026年12月16号
 * @param block ref 块
 * @param context 工作区上下文
 * @returns HTML
 */
function renderRefBlock(block: PlanBlock, context?: PlanRenderContext): string {
  const attrs = block.attrs ?? {}
  const src = String(attrs.src ?? '').trim()
  if (!src) return refErrorBlock('', 'ref 围栏缺少 src="工作区文件路径"')
  if (block.text.trim()) return refErrorBlock(src, 'ref 围栏只写属性，正文留空；内容由插件读取')
  if (!context?.cwd) return refErrorBlock(src, '没有会话工作区，无法读取引用')

  const result = resolveContentRef({
    roots: [context.cwd],
    src,
    ...(attrs.lines ? { lines: attrs.lines } : {}),
    ...(attrs.section ? { section: attrs.section } : {}),
    ...(attrs.as ? { as: attrs.as } : {}),
  })
  if (!result.ok) return refErrorBlock(src, result.error)
  if (context.refBytes) {
    if (context.refBytes.used + result.bytes > CONTENT_REF_PAGE_BYTES) {
      return refErrorBlock(src, '整页引用内容超过 256 KB 上限，请删减或拆页')
    }
    context.refBytes.used += result.bytes
  }

  const collapsed = refCollapsed(result.lineCount, result.content.length, attrs) ? ' collapsed' : ''
  const content = '<script type="text/plain">' + escapeScriptText(result.content) + '</script>'
  if (result.kind === 'code') {
    return '<doc-code' + refAttr('file', src) + refAttr('lang', attrs.lang || result.lang)
      + refAttr('lines', result.start + '-' + result.end) + refAttr('hl', attrs.hl)
      + refAttr('caption', attrs.caption) + collapsed + '>' + content + '</doc-code>'
  }
  return '<doc-text' + refAttr('file', src) + refAttr('lang', (attrs.section || result.markdown) ? 'md' : result.lang)
    + refAttr('section', result.section) + refAttr('lines', result.start + '-' + result.end)
    + refAttr('start', String(result.start)) + refAttr('end', String(result.end))
    + refAttr('caption', attrs.caption) + collapsed + '>' + content + '</doc-text>'
}

/**
 * 渲染一个块。
 * @author ddj 2026年12月16号（支持 ref 引用块）
 * @param block 块
 * @param context 工作区上下文
 * @returns HTML
 */
function renderBlockHtml(block: PlanBlock, context?: PlanRenderContext): string {
  if (block.kind === 'paragraph') return '<p>' + renderInline(block.text) + '</p>'
  if (block.kind === 'quote') return '<blockquote>' + renderInline(block.text) + '</blockquote>'
  if (block.kind === 'table') return renderTableHtml(block.head, block.rows)
  if (block.kind === 'rule') return '<hr>'
  if (block.kind === 'list') return renderListHtml(block.items, block.ordered)
  if (block.kind === 'proto') return renderProtoHtml(block)
  if (block.kind === 'figure') return renderFigureHtml(block)
  if (block.kind === 'ref') return renderRefBlock(block, context)
  // textarea 兜底：代码里可能出现 `</script`，塞进 script 会截断页面。
  const lang = block.lang ? ' lang="' + escapeHtml(block.lang) + '"' : ''
  return '<doc-code' + lang + '><textarea class="src" hidden>' + escapeHtml(block.text) + '</textarea></doc-code>'
}

/**
 * 渲染块序列。
 * @author ddj 2026年11月26号
 * @param blocks 块序列
 * @param context 工作区上下文
 * @returns HTML
 */
function renderBlocksHtml(blocks: PlanBlock[], context?: PlanRenderContext): string {
  return blocks.map((block) => renderBlockHtml(block, context)).join('\n')
}

/**
 * 渲染列表（按层级缩进成嵌套 ul/ol）。
 * @author ddj 2026年11月26号
 * @param items 列表项
 * @param ordered 是否有序
 * @returns HTML
 */
function renderListHtml(items: PlanItem[], ordered: boolean): string {
  if (!items.length) return ''
  const tag = ordered ? 'ol' : 'ul'
  const rows = items.map((item) => {
    const kids = item.children.length ? renderListHtml(item.children, ordered) : ''
    return '<li>' + renderInline(item.text) + kids + '</li>'
  })
  return '<' + tag + '>' + rows.join('') + '</' + tag + '>'
}

//endregion

//region 交互原型围栏

/**
 * 解析围栏信息串里的 `key=value`（值可以带引号）；没有 `=` 的裸词当开关，值为空串。
 * @author ddj 2026年11月30号
 * @author ddj 2026年12月8号（支持裸开关，如 ```ui live）
 * @param info 信息串（`ui` 之后的部分，例如 `w=1180 frame=none theme=dark,light`）
 * @returns 键值表；没有时为空对象
 */
export function parseFenceAttrs(info: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const match of String(info ?? '').matchAll(/([a-zA-Z][\w-]*)(?:=("([^"]*)"|'([^']*)'|[^\s]+))?/g)) {
    const key = (match[1] ?? '').toLowerCase()
    const value = (match[3] ?? match[4] ?? match[2] ?? '').trim()
    if (key) attrs[key] = value
  }
  return attrs
}

/**
 * 净化原型 HTML：去掉能执行代码或跳出页面的标签与属性。
 *
 * 计划页本身已经跑在 sandbox iframe 里，这里只是第二道闸：模型贴的 HTML 会被原样
 * 放进 `<template>`，一旦落到 shadow root 里 `<img onerror>` 就会执行。
 * @author ddj 2026年11月30号
 * @param html 模型贴的 HTML
 * @returns 可安全放进模板的 HTML
 */
export function sanitizeProtoHtml(html: string): string {
  let text = String(html ?? '')
  text = text.replace(/<!--[\s\S]*?-->/g, '')
  text = text.replace(/<\/?(?:script|iframe|object|embed|link|meta|base)\b[^>]*>/gi, '')
  text = text.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  text = text.replace(/\s(?:href|src|xlink:href)\s*=\s*(["'])\s*(?:javascript|data:text\/html)[^"']*\1/gi, '')
  text = text.replace(/<\/?template\b[^>]*>/gi, '')
  return text.trim()
}

/**
 * 原型是否要跑脚本（live 模式）。
 *
 * 围栏写了 `live` 就听属性；没写时看正文里有没有 `<script>`：带脚本的原型在静态路径里
 * 只是一张死图，读者点不动，所以默认升级成 live。
 * @author ddj 2026年12月8号
 * @param block 原型块
 * @returns 是否按 live 渲染
 */
function protoIsLive(block: PlanBlock): boolean {
  const flag = (block.attrs.live ?? '').trim().toLowerCase()
  if (/^(?:0|false|no|off)$/.test(flag)) return false
  if (flag || 'live' in block.attrs) return true
  return /<script\b/i.test(block.text)
}

/**
 * live 原型的正文：只挡 `</template`，脚本与事件属性原样留给沙箱 iframe。
 * @author ddj 2026年12月8号
 * @param html 围栏正文
 * @returns 可放进 template 的正文
 */
function liveProtoHtml(html: string): string {
  return String(html ?? '').replace(/<\/template/gi, '<\\/template').trim()
}

/**
 * 把 ```ui 围栏渲染成一张交互原型（`doc-mock proto`）；带脚本时输出 live 原型。
 * @author ddj 2026年11月30号
 * @author ddj 2026年12月8号（live 原型：脚本不再被剥掉）
 * @param block 原型块
 * @returns doc-mock HTML
 */
function renderProtoHtml(block: PlanBlock): string {
  const width = Math.min(PROTO_WIDTH.max, Math.max(PROTO_WIDTH.min, Number.parseInt(block.attrs.w ?? '', 10) || PROTO_WIDTH.fallback))
  const rawFrame = (block.attrs.frame ?? '').toLowerCase()
  const frame = PROTO_FRAMES.has(rawFrame) ? rawFrame : 'none'
  const themes = (block.attrs.theme ?? '').split(/[,\s]+/).filter((name) => PROTO_THEME.test(name)).slice(0, 4)
  const theme = themes.length ? ' theme="' + escapeHtml(themes.join(' ')) + '"' : ''
  const caption = block.attrs.caption ? ' caption="' + escapeHtml(block.attrs.caption) + '"' : ''
  const live = protoIsLive(block)
  const body = live ? liveProtoHtml(block.text) : sanitizeProtoHtml(block.text)

  return '<doc-mock proto' + (live ? ' live' : '') + ' frame="' + frame + '" w="' + String(width) + '"' + theme + caption + '>\n'
    + '<template>\n' + body + '\n</template>\n</doc-mock>'
}

/**
 * 把 ```flow / ```machine 围栏渲染成运行时图示块。
 *
 * DSL 必须走 `<script type="text/plain">`：运行时的 srcOf 只认这个载体。DSL 里的
 * `</script` 会提前截断脚本标签，所以先转义成 `<\/script`（只会出现在标签文本里）。
 * @author ddj 2026年12月8号
 * @param block 图示块
 * @returns doc-flow / doc-machine HTML
 */
function renderFigureHtml(block: PlanBlock): string {
  const tag = FIGURE_TAGS.get(block.lang) ?? 'doc-flow'
  const caption = block.attrs.caption ? ' caption="' + escapeHtml(block.attrs.caption) + '"' : ''
  const label = block.attrs.label ? ' label="' + escapeHtml(block.attrs.label) + '"' : ''
  const source = String(block.text ?? '').replace(/<\/script/gi, '<\\/script')

  return '<' + tag + caption + label + '>\n<script type="text/plain">\n' + source + '\n</script>\n</' + tag + '>'
}

//endregion

//region 计划页组装

/**
 * 全页决策编号：就地决策与页尾清单共用，保证 `d1…dn` 不撞号。
 * @author ddj 2026年12月8号
 */
interface ChoiceNo {
  n: number
}

/**
 * 渲染一张决策卡（≥2 个选项给单选，否则给自由填写框）。
 * @author ddj 2026年11月26号
 * @param choice 决策
 * @param ordinal 全页序号（从 1 起）
 * @returns HTML
 */
function renderChoiceHtml(choice: PlanChoice, ordinal: number): string {
  const id = 'd' + String(ordinal)
  const question = '<p>' + renderInline(choice.question) + '</p>'
  if (choice.options.length < 2) {
    return '<doc-ask id="' + id + '" kind="decision">' + question
      + '<textarea name="' + id + '" placeholder="写下你的选择或补充…"></textarea></doc-ask>'
  }
  const options = choice.options.map((option, at) => '<label><input type="radio" name="' + id + '" value="'
    + escapeHtml(plainTextOf(option)) + '"' + (at === 0 ? ' checked' : '') + '> ' + renderInline(option) + '</label>').join('')
  return '<doc-ask id="' + id + '" kind="decision">' + question + '<div class="opts-row">' + options + '</div></doc-ask>'
}

/**
 * 渲染一组决策卡，编号接着上一张往下排。
 * @author ddj 2026年12月8号
 * @param choices 决策列表
 * @param no 全页编号
 * @returns HTML
 */
function renderChoiceCards(choices: PlanChoice[], no: ChoiceNo): string {
  return choices.map((choice) => {
    no.n += 1
    return renderChoiceHtml(choice, no.n)
  }).join('\n')
}

/**
 * 渲染页尾决策清单（只放跨主张的决策）。
 * @author ddj 2026年11月26号
 * @author ddj 2026年12月8号（编号改为全页共用）
 * @param doc 计划结构
 * @param no 全页编号
 * @returns HTML；没有决策时为空串
 */
function renderChoicesHtml(doc: PlanDoc, no: ChoiceNo): string {
  if (!doc.choices.length) return ''
  return '<doc-claim>\n<p>' + renderInline(doc.choicesTitle) + '</p>\n' + renderChoiceCards(doc.choices, no) + '\n</doc-claim>'
}

/**
 * 渲染一条主张（标题作主张句，正文作证据，子小节作子主张）。
 *
 * 列表留在正文里画成 ul/ol：列表项本身没有证据，提成子主张后点开只会是空白块。
 * 决策子小节（`### 决策：…`）就地渲染成 `doc-ask`，挂在它改变的那条主张下；
 * 读不出选项时退回普通子主张，别把这条决策弄丢。
 * @author ddj 2026年11月26号
 * @author ddj 2026年12月8号（决策就地挂载）
 * @param section 小节
 * @param aux 是否「不改什么」（aux="scope"，编号画成破折号）
 * @param no 全页决策编号
 * @param context 工作区上下文
 * @returns HTML
 */
function renderClaimHtml(section: PlanSection, aux: boolean, no: ChoiceNo, context?: PlanRenderContext): string {
  const open = aux ? '<doc-claim aux="scope">' : '<doc-claim>'
  const body: string[] = []
  for (const block of section.blocks) body.push(renderBlockHtml(block, context))

  for (const sub of section.subs) {
    if (sub.kind !== 'decision') {
      body.push(renderClaimHtml(sub, false, no, context))
      continue
    }
    const choices = choicesOf(sub)
    body.push(choices.length ? renderChoiceCards(choices, no) : renderClaimHtml({ ...sub, kind: 'claim' }, false, no, context))
  }

  return [open, '<p>' + renderInline(section.title) + '</p>', ...body, '</doc-claim>'].filter(Boolean).join('\n')
}

/**
 * 渲染「为什么」折叠条（用户诉求的原始说法）。
 * @author ddj 2026年11月26号
 * @param why 诉求文本
 * @returns HTML；没有诉求时为空串
 */
function renderThreadHtml(why: string[]): string {
  if (!why.length) return ''
  const items = why.slice(0, 8).map((text) => '<p>' + renderInline(text) + '</p>').join('')
  return '<details class="thread"><summary>为什么 · ' + String(why.length) + ' 个诉求</summary>' + items + '</details>'
}

/**
 * 渲染收益模块：正文标题下方、主张树之前；空小节不占位。
 * @author ddj 2026年12月28号
 * @param blocks 收益小节正文块
 * @param context 工作区上下文
 * @returns doc-gains HTML；没有内容时为空串
 */
function renderGainsHtml(blocks: PlanBlock[], context?: PlanRenderContext): string {
  const inner = renderBlocksHtml(blocks, context)
  return inner ? '<doc-gains>\n' + inner + '\n</doc-gains>' : ''
}

/**
 * 取小节（含子小节）的全部正文块：收益模块只排内容，不画子标题。
 * @author ddj 2026年12月28号
 * @param section 收益小节
 * @returns 正文块列表
 */
function sectionBlocksOf(section: PlanSection): PlanBlock[] {
  const out: PlanBlock[] = [...section.blocks]
  for (const sub of section.subs) out.push(...sectionBlocksOf(sub))
  return out
}

/**
 * 组装结构化计划页主体（引言 + 收益模块 + 主张树 + 决策 + 不改什么）。
 *
 * 自动页默认展开一层：主张句来自 Markdown 的 `##` 标题，收起后读者只看得到标题，
 * 看不到正文与代码块；作者页仍按运行时缺省值收起。
 * @author ddj 2026年11月26号
 * @author ddj 2026年11月27号（doc-plan 默认展开一层）
 * @author ddj 2026年12月28号（收益模块排在主张树之前）
 * @param doc 计划结构
 * @param context 工作区上下文
 * @returns main 内 HTML
 */
function specItemsOf(items: PlanItem[]): unknown[] {
  return items.map((item) => ({ text: item.text, children: specItemsOf(item.children) }))
}

/**
 * Convert a legacy Markdown block into the shared PlanSpec block shape.
 * @author ddj 2026年12月28号
 * @param block Parsed Markdown block.
 * @returns PlanSpec block object.
 */
function specBlockOf(block: PlanBlock): Record<string, unknown> {
  if (block.kind === 'paragraph') return { type: 'paragraph', text: block.text }
  if (block.kind === 'quote') return { type: 'quote', text: block.text }
  if (block.kind === 'rule') return { type: 'rule' }
  if (block.kind === 'table') return { type: 'table', head: block.head, rows: block.rows }
  if (block.kind === 'list') return { type: 'list', ordered: block.ordered, items: specItemsOf(block.items) }
  if (block.kind === 'ref') {
    const attrs = block.attrs ?? {}
    const item: Record<string, unknown> = { type: 'source', src: attrs.src ?? '' }
    for (const key of ['lines', 'section', 'as', 'hl', 'caption', 'lang']) {
      if (attrs[key]) item[key] = attrs[key]
    }
    if (refFlagOn(attrs, 'collapsed')) item.collapsed = true
    if (refFlagOn(attrs, 'open')) item.open = true
    if (block.text.trim()) item.text = block.text
    return item
  }
  if (block.kind === 'proto') {
    return {
      type: 'prototype',
      html: block.text,
      frame: block.attrs.frame,
      width: block.attrs.w,
      theme: block.attrs.theme,
      live: protoIsLive(block),
      caption: block.attrs.caption,
      label: block.attrs.label,
    }
  }
  if (block.kind === 'figure') {
    return {
      type: block.lang === 'machine' ? 'machine' : 'flow',
      dsl: block.text,
      caption: block.attrs.caption,
      label: block.attrs.label,
    }
  }
  return { type: 'code', lang: block.lang, code: block.text, caption: block.attrs.caption }
}

/**
 * Convert a legacy Markdown claim section into the shared PlanSpec shape.
 * @author ddj 2026年12月28号
 * @param section Parsed section.
 * @returns PlanSpec claim object.
 */
function specClaimOf(section: PlanSection): Record<string, unknown> {
  const decisions: Array<Record<string, unknown>> = []
  const children: Array<Record<string, unknown>> = []
  for (const sub of section.subs) {
    if (sub.kind !== 'decision') {
      children.push(specClaimOf(sub))
      continue
    }
    const choices = choicesOf(sub)
    if (choices.length) decisions.push(...choices.map((choice) => ({ question: choice.question, options: choice.options })))
    else children.push(specClaimOf({ ...sub, kind: 'claim' }))
  }
  return {
    claim: section.title,
    blocks: section.blocks.map(specBlockOf),
    decisions,
    children,
  }
}

/**
 * Convert a parsed Markdown document into PlanSpec so both inputs share one renderer.
 * @author ddj 2026年12月28号
 * @param doc Parsed Markdown plan.
 * @returns PlanSpec object.
 */
function specOfDoc(doc: PlanDoc): Record<string, unknown> {
  const claims = doc.claims.map(specClaimOf)
  if (doc.choices.length) {
    claims.push({
      claim: doc.choicesTitle,
      blocks: [],
      decisions: doc.choices.map((choice) => ({ question: choice.question, options: choice.options })),
      children: [],
    })
  }
  return {
    version: 1,
    title: doc.title,
    why: doc.why,
    intro: doc.intro.map(specBlockOf),
    gains: doc.gains ? sectionBlocksOf(doc.gains).map(specBlockOf) : [],
    claims,
    scope: doc.scope ? { ...specClaimOf(doc.scope), aux: 'scope' } : undefined,
    open: 1,
  }
}

/**
 * Render the structured plan body through the shared PlanSpec generator.
 * @author ddj 2026年12月28号
 * @param doc Parsed Markdown plan.
 * @param context Workspace render context.
 * @returns Main HTML.
 */
function renderPlanBody(doc: PlanDoc, context?: PlanRenderContext): string {
  const rendered = renderSpecBody(specOfDoc(doc), { cwd: context?.cwd, refBytes: context?.refBytes })
  return rendered.main
}

/**
 * 把计划 Markdown 渲染成文档式页面主体（结构识别不到时的兜底）。
 * @author ddj 2026年11月25号
 * @author ddj 2026年12月16号（支持 ref 内容引用）
 * @author ddj 2026年12月28号（收益小节也渲染成独立模块）
 * @param markdown 计划正文
 * @param context 工作区上下文
 * @returns `{ title, body }`
 */
export function renderPlanMarkdown(markdown: string, context?: PlanRenderContext): { title: string; body: string } {
  const pageContext = context && !context.refBytes ? { ...context, refBytes: { used: 0 } } : context
  const lines = String(markdown ?? '').replace(PAGE_MARK_LINE, '').split('\n')
  const out: string[] = []
  let title = ''
  let index = 0

  while (index < lines.length) {
    const line = lines[index] ?? ''
    const trimmed = line.trim()

    if (!trimmed) {
      index += 1
      continue
    }

    const fence = /^```([\w-]*)((?:\s+\S+)*)\s*$/.exec(trimmed)
    if (fence) {
      const code: string[] = []
      index += 1
      while (index < lines.length && !/^```\s*$/.test((lines[index] ?? '').trim())) {
        code.push(lines[index] ?? '')
        index += 1
      }
      index += 1
      const fenceLang = (fence[1] ?? '').toLowerCase()
      if (fenceLang === 'ref') {
        out.push(renderRefBlock({ ...blankBlock('ref'), text: code.join('\n'), lang: fenceLang, attrs: parseFenceAttrs(fence[2] ?? '') }, pageContext))
        continue
      }
      const lang = fence[1] ? ' class="language-' + escapeHtml(fence[1]) + '"' : ''
      out.push('<pre><code' + lang + '>' + escapeHtml(code.join('\n')) + '</code></pre>')
      continue
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed)
    if (heading) {
      const level = (heading[1] ?? '').length
      const text = (heading[2] ?? '').trim()
      if (!title) {
        title = plainTextOf(text)
        index += 1
        continue
      }
      if (GAINS_HEAD.test(cleanHead(text))) {
        const start = index + 1
        let end = start
        while (end < lines.length) {
          const next = /^(#{1,6})\s+\S/.exec((lines[end] ?? '').trim())
          if (next && (next[1] ?? '').length <= level) break
          end += 1
        }
        out.push(renderGainsHtml(parseBlocks(lines, start, end), pageContext))
        index = end
        continue
      }
      const tag = level >= 4 ? 'h4' : level === 3 ? 'h3' : 'h2'
      out.push('<' + tag + '>' + renderInline(text) + '</' + tag + '>')
      index += 1
      continue
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push('<hr>')
      index += 1
      continue
    }

    if (trimmed.startsWith('>')) {
      const quote: string[] = []
      while (index < lines.length && (lines[index] ?? '').trim().startsWith('>')) {
        quote.push((lines[index] ?? '').trim().replace(/^>\s?/, ''))
        index += 1
      }
      out.push('<blockquote>' + renderInline(quote.join(' ')) + '</blockquote>')
      continue
    }

    if (trimmed.includes('|') && isTableDivider((lines[index + 1] ?? '').trim())) {
      const head = tableCells(trimmed)
      index += 2
      const rows: string[][] = []
      while (index < lines.length && (lines[index] ?? '').trim().includes('|')) {
        rows.push(tableCells(lines[index] ?? ''))
        index += 1
      }
      out.push(renderTableHtml(head, rows))
      continue
    }

    const listMatch = /^([-*+]|\d+[.)])\s+(.*)$/.exec(trimmed)
    if (listMatch) {
      const parsed = parseListItems(lines, index)
      out.push(renderListHtml(parsed.items, /^\d/.test(listMatch[1] ?? '')))
      index = parsed.next
      continue
    }

    const paragraph: string[] = [trimmed]
    index += 1
    while (index < lines.length) {
      if (isBlockStart(lines[index] ?? '', lines[index + 1] ?? '')) break
      paragraph.push((lines[index] ?? '').trim())
      index += 1
    }
    out.push('<p>' + renderInline(paragraph.join(' ')) + '</p>')
  }

  return { title: title || '计划', body: out.join('\n') }
}

/**
 * 生成一页独立的 HTML 计划页（运行时内联，可直接塞进 sandbox iframe）。
 *
 * 有计划结构（至少一条主张）时输出标准计划页；否则退回文档式渲染，保证「有页可读」。
 * 有决策时才打开页面自带的答复条（`data-feedback`），没有决策就不干扰阅读。
 * 页面框架来自 `templates/plan-shell.html`，与作者页共用同一份外壳。
 * @author ddj 2026年11月25号
 * @author ddj 2026年11月26号（改为结构化计划页）
 * @author ddj 2026年11月27号（外壳改由模板提供）
 * @param markdown 计划正文
 * @param assets 运行时样式、脚本与外壳
 * @param context 工作区上下文；没有它时引用块显示错误卡
 * @returns 完整 HTML 文本
 */
export function renderAutoPlanPage(markdown: string, assets: PlanRuntimeAssets, context?: PlanRenderContext): string {
  const text = String(markdown ?? '')
  if (text.length > AUTO_PAGE_MARKDOWN_CAP) {
    throw new Error('计划正文过大（上限 ' + String(AUTO_PAGE_MARKDOWN_CAP) + ' 字符）')
  }

  const pageContext = context ? { ...context, refBytes: { used: 0 } } : undefined
  const doc = parsePlanDoc(text)
  const structured = doc.claims.length > 0 || doc.choices.length > 0 || doc.scope !== null
  const fallback = structured ? null : renderPlanMarkdown(text, pageContext)
  const body = structured ? renderPlanBody(doc, pageContext) : (fallback?.body ?? '')
  const title = structured ? doc.title : (fallback?.title ?? '计划')
  const thread = structured ? renderThreadHtml(doc.why) : ''
  const header = ['<h1>' + renderInline(title) + '</h1>', thread].filter(Boolean).join('\n')

  return fillPlanShell(assets?.shell || BUILTIN_PLAN_SHELL, {
    lang: 'zh-CN',
    title: escapeHtml(title),
    header,
    main: body,
    extra: '',
    feedback: body.includes('<doc-ask') ? 'on' : 'off',
    style: String(assets?.css ?? ''),
    script: escapeScriptText(String(assets?.js ?? '')),
  })
}

//endregion
