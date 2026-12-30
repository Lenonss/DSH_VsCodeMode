/**
 * Markdown 开头的 YAML frontmatter 拆分与顶层字段解析（纯函数，无第三方依赖）。
 * 作者 ddj 2026年12月30号
 */

/** 一条 frontmatter 顶层字段；block 标记值是否为多行内容块。 */
export interface FrontmatterField {
  /** 顶层字段名（保留原文）。 */
  key: string
  /** 字段值；多行块已去除公共缩进并 trimEnd。 */
  value: string
  /** 值是否来自更深缩进的多行块。 */
  block: boolean
}

/**
 * 匹配开头 frontmatter 块：首行可带 BOM，闭合行支持 `---` 或 `...`。
 * 没有闭合标记时整体不匹配，避免把未完成的块误当 frontmatter。
 */
const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)??(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/u

/** YAML 块标量（`|`/`>`）及其可选修饰符。 */
const BLOCK_INDICATOR = /^[|>](?:[+-]?\d?|\d?[+-]?)$/

/** 顶层键值行拆分后的临时结果。 */
interface RawField {
  key: string
  raw: string
}

/** 单个字段的值及其在行数组中消耗到的位置。 */
interface ValueBlock {
  value: string
  isBlock: boolean
  end: number
}

/** 收集到的多行块原文及其最后一行下标。 */
interface BlockLines {
  lines: string[]
  last: number
}

/**
 * 拆分 Markdown 开头的 frontmatter 与正文。
 * @author ddj 2026年12月30号
 * @param text Markdown 原文
 * @returns source 为两条分隔线之间的原始内容（不含分隔线行，不带末尾换行），body 为闭合行之后的剩余文本；首行不是 `---` 或缺少闭合行时返回 undefined
 */
export function splitFrontmatter(text: string): { source: string; body: string } | undefined {
  const match = FRONTMATTER.exec(text)
  if (match === null) return undefined

  return { source: match[1] ?? '', body: text.slice(match[0].length) }
}

/**
 * 解析 frontmatter 顶层映射字段。
 * @author ddj 2026年12月30号
 * @param source 两条分隔线之间的 YAML 原文，支持 CRLF
 * @returns 按文档顺序排列的字段列表；空源或仅空白/注释返回 `[]`；非映射、非法行、文档标记或制表符缩进返回 undefined
 */
export function frontmatterFields(source: string): readonly FrontmatterField[] | undefined {
  const lines = source.split(/\r?\n/)
  const fields: FrontmatterField[] = []

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    if (hasTabIndent(line)) return undefined

    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    if (line !== line.trimStart()) return undefined

    const field = parseFieldLine(line)
    if (field === undefined) return undefined

    const block = takeBlock(lines, index + 1, field.raw)
    if (block === undefined) return undefined

    index = block.end
    fields.push({ key: field.key, value: block.value, block: block.isBlock })
  }

  return fields
}

/**
 * 判断行首缩进是否包含制表符。
 * @author ddj 2026年12月30号
 * @param line 待检查的原始行
 * @returns 行首空白中含制表符时返回 true
 */
function hasTabIndent(line: string): boolean {
  return /^[ \t]*\t/.test(line)
}

/**
 * 统计行首空格缩进宽度（调用前已排除制表符）。
 * @author ddj 2026年12月30号
 * @param line 待检查的原始行
 * @returns 行首连续空格数量
 */
function indentWidth(line: string): number {
  let width = 0
  while (line[width] === ' ') width++

  return width
}

/**
 * 把顶层键值行解析为 key 与冒号后的原始内容。
 * 键仅允许字母、数字、下划线、短横线和点；`---`/`...` 等无冒号异常行会解析失败。
 * @author ddj 2026年12月30号
 * @param line 无缩进的顶层行
 * @returns 解析结果；不符合 `key: value` 形式时返回 undefined
 */
function parseFieldLine(line: string): RawField | undefined {
  const match = /^([\p{L}\p{N}_.-]+):(.*)$/u.exec(line)
  if (match === null) return undefined

  return { key: match[1], raw: match[2].trim() }
}

/**
 * 解析字段值：普通标量、引号标量或多行内容块。
 * @author ddj 2026年12月30号
 * @param lines frontmatter 按行拆分后的数组
 * @param start 当前字段下一行的下标
 * @param rawValue 冒号后已 trim 的原始值
 * @returns 字段值与块标记及消耗位置；遇到制表符缩进返回 undefined
 */
function takeBlock(lines: string[], start: number, rawValue: string): ValueBlock | undefined {
  const indicator = BLOCK_INDICATOR.test(rawValue)
  if (rawValue !== '' && !indicator) {
    return { value: scalarValue(rawValue), isBlock: false, end: start - 1 }
  }

  const blockStart = findBlockStart(lines, start, !indicator)
  if (blockStart === undefined) return undefined

  const firstLine = lines[blockStart] ?? ''
  if (indentWidth(firstLine) === 0) {
    return { value: indicator ? rawValue : '', isBlock: false, end: start - 1 }
  }

  const collected = collectLines(lines, blockStart)
  if (collected === undefined) return undefined

  return { value: dedentBlock(collected.lines), isBlock: true, end: collected.last }
}

/**
 * 跳过块前的空行（普通空值键还跳过整行注释），定位多行块首行。
 * @author ddj 2026年12月30号
 * @param lines frontmatter 按行拆分后的数组
 * @param start 起始扫描下标
 * @param skipComments 是否同时跳过整行注释
 * @returns 首个非跳过行的下标；行首含制表符时返回 undefined
 */
function findBlockStart(lines: string[], start: number, skipComments: boolean): number | undefined {
  let cursor = start
  while (cursor < lines.length) {
    const line = lines[cursor]
    if (hasTabIndent(line)) return undefined

    const trimmed = line.trim()
    if (trimmed === '' || (skipComments && trimmed.startsWith('#'))) {
      cursor++
      continue
    }
    break
  }

  return cursor
}

/**
 * 收集从 start 开始连续属于多行块的行（缩进大于 0 或为空行）。
 * @author ddj 2026年12月30号
 * @param lines frontmatter 按行拆分后的数组
 * @param start 块首行下标
 * @returns 原始行列表与最后一行下标；行首含制表符时返回 undefined
 */
function collectLines(lines: string[], start: number): BlockLines | undefined {
  const collected: string[] = []
  let cursor = start
  while (cursor < lines.length) {
    const line = lines[cursor]
    if (hasTabIndent(line)) return undefined

    if (line.trim() === '') {
      collected.push('')
      cursor++
      continue
    }
    if (indentWidth(line) === 0) break

    collected.push(line)
    cursor++
  }

  return { lines: collected, last: cursor - 1 }
}

/**
 * 按最小缩进去除多行块公共前缀，保留相对换行并去掉末尾空白。
 * @author ddj 2026年12月30号
 * @param lines 多行块原始行
 * @returns 处理后的多行文本
 */
function dedentBlock(lines: string[]): string {
  let minIndent = Number.POSITIVE_INFINITY
  for (const line of lines) {
    if (line.trim() === '') continue
    minIndent = Math.min(minIndent, indentWidth(line))
  }
  if (!Number.isFinite(minIndent)) return ''

  return lines
    .map((line) => (line.trim() === '' ? '' : line.slice(minIndent)))
    .join('\n')
    .trimEnd()
}

/**
 * 解析标量值：trim 后按成对引号解包，未配对时保留原文。
 * @author ddj 2026年12月30号
 * @param rawValue 冒号后已 trim 的原始值
 * @returns 解包后的标量文本
 */
function scalarValue(rawValue: string): string {
  const value = rawValue.trim()
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'")
  }
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return decodeDouble(value.slice(1, -1))
  }

  return value
}

/**
 * 解包双引号内容，仅处理 `\"` 与 `\\` 两种转义。
 * @author ddj 2026年12月30号
 * @param inner 双引号之间的原始内容
 * @returns 解包后的文本
 */
function decodeDouble(inner: string): string {
  let result = ''
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i]
    if (char === '\\' && i + 1 < inner.length) {
      const next = inner[i + 1]
      if (next === '"' || next === '\\') {
        result += next
        i++
        continue
      }
    }
    result += char
  }

  return result
}
