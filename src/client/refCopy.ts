// @ts-nocheck
/**
 * dsh-vscode-mode client — 编辑器选区复制：剪贴板写原文，引用只走内存渠道。
 *
 * 旧实现把整个剪贴板改写成 `@相对路径 Lx-Ly`，于是「复制第 141 行、粘到第 142 行」落下来的
 * 是一句引用文本而不是那一行内容，普通编辑动线被打断。现在 `text/plain` 永远是选区原文；
 * 同一次复制把路径与行范围记在内存里，只有粘进对话输入框（composer）时才换成引用 chip，
 * 粘回编辑器 / 记事本 / 终端一律是原文。
 *
 * 规则（与 VS Code「复制行引用」对齐）：跨行选区一律算引用（首尾半行也算）；
 * 单行只有整行选中才算；多光标多选区不参与，交还原生复制，避免自己拼错文本。
 *
 * 只在编辑器根节点内拦截：终端、输入框、其他插件里的复制完全不受影响。
 *
 * @author ddj 2026年11月15号
 */
import { normalizeRefPath, selectionRange } from '../shared/refSyntax.js'

/** 记住的复制项有效期（毫秒）：过期后粘贴回落到普通文本。 */
export const COPIED_REF_TTL_MS = 60 * 1000

/** 最近一次编辑器复制的引用（只在内存里，绝不写剪贴板）。 */
let copiedRef = null

/**
 * 换行归一：剪贴板读回可能把 CRLF 折成 LF，比较前先统一。
 * @author ddj 2026年12月2号
 * @param text 原始文本
 * @returns `\r\n` 与 `\r` 都折成 `\n` 的文本
 */
function flattenEol(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n')
}

/**
 * 取当前单选区的原文与引用（多选区一律不参与）。
 * @author ddj 2026年11月15号
 * @param editor Monaco 编辑器实例
 * @param path 当前文件工作区相对路径
 * @returns `{ text, path, range }`；不满足引用条件时返回 null
 */
export function copiedRefOf(editor, path) {
  const relative = normalizeRefPath(path)
  if (!editor || !relative) return null

  let selections = null
  let model = null
  try {
    selections = editor.getSelections?.() ?? null
    model = editor.getModel?.() ?? null
  } catch (error) {
    return null
  }
  if (!Array.isArray(selections) || selections.length !== 1 || !model) return null

  const selection = selections[0]
  if (!selection || selection.isEmpty?.() === true) return null

  let lineLength = 0
  let text = ''
  try {
    lineLength = model.getLineLength(selection.endLineNumber) ?? 0
    text = model.getValueInRange(selection) ?? ''
  } catch (error) {
    return null
  }
  if (!text) return null

  const range = selectionRange({
    startLine: selection.startLineNumber,
    endLine: selection.endLineNumber,
    startColumn: selection.startColumn,
    endColumn: selection.endColumn,
    lineLength,
  })
  if (!range) return null

  return { text, path: relative, range }
}

/**
 * 记下这次复制的引用，供 composer 粘贴时换成 chip。
 * @author ddj 2026年12月2号
 * @param copied `copiedRefOf` 的结果
 * @returns void
 * @sideEffects 覆盖模块内的上一次记录
 */
function rememberCopiedRef(copied) {
  copiedRef = {
    text: flattenEol(copied.text),
    path: copied.path,
    range: copied.range,
    at: Date.now(),
  }
}

/**
 * 剪贴板文本是否就是刚刚在编辑器里复制的那次选区。
 * @author ddj 2026年12月2号
 * @param text 粘贴得到的纯文本
 * @param now 当前时间戳（测试注入用）
 * @returns `{ path, range }`；不匹配或已过期返回 null
 */
export function matchCopiedRef(text, now = Date.now()) {
  if (!copiedRef || !text) return null
  if (Number(now) - copiedRef.at > COPIED_REF_TTL_MS) {
    copiedRef = null
    return null
  }
  if (flattenEol(text) !== copiedRef.text) return null

  return { path: copiedRef.path, range: copiedRef.range }
}

/**
 * 拦截 copy 事件：把选区原文写进剪贴板，并记下这次复制的引用。
 * @author ddj 2026年11月15号
 * @param event 剪贴板事件
 * @param editor Monaco 编辑器实例
 * @param path 当前文件工作区相对路径
 * @returns 是否已接管（false = 交给原生复制）
 * @sideEffects 写系统剪贴板、覆盖模块内的复制记录
 */
export function handleCopyAsRef(event, editor, path) {
  if (!event?.clipboardData) return false
  const copied = copiedRefOf(editor, path)
  if (!copied) return false

  try {
    event.clipboardData.setData('text/plain', copied.text)
  } catch (error) {
    return false
  }
  rememberCopiedRef(copied)

  event.preventDefault()
  event.stopPropagation()
  return true
}
