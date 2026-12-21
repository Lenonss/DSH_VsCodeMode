/**
 * dsh-vscode-mode host — Lua 引用兜底的候选文件搜索。
 *
 * 背景：内置 EmmyLua 0.25.1 在嵌套表字面量字段声明处（EventId.Common = { Key = 1 }）
 * 查询 references 只返回声明自身，从使用点查询才返回完整结果。兜底先用 ripgrep
 * 找包含同名标识符的 Lua 文件，再由调用方逐个做语义确认，避免直接采信文本匹配。
 * 作者 ddj 2026年12月17号
 */
import { spawn } from 'node:child_process'
import { displayPathOf, contentArgv } from '../search/content.js'
import { ripgrepPath } from '../search/ripgrep.js'

const RG_TIMEOUT_MS = 4000
const RG_DEFAULT_FILES = 12

/**
 * 在工作区 .lua 文件里查找包含指定标识符的文件（最多 limit 个）。
 * 超时或 rg 不可用时返回已找到的文件，不抛错（兜底失败退回原始引用结果）。
 * @author ddj 2026年12月17号
 * @param root 工作区根目录（绝对路径）
 * @param word 字段标识符文本
 * @param limit 文件数上限
 * @returns 工作区相对路径列表（/ 分隔）
 */
export function findLuaFiles(root: string, word: string, limit = RG_DEFAULT_FILES): Promise<string[]> {
  const binary = ripgrepPath()
  if (!binary || !word || limit <= 0) return Promise.resolve([])

  const argv = contentArgv(binary, root, {
    query: word,
    matchCase: true,
    wholeWord: true,
    regex: false,
    include: ['*.lua'],
  })

  return new Promise((resolve) => {
    const files = new Set<string>()
    const child = spawn(argv[0], argv.slice(1), { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    let buffer = ''
    let finished = false

    const finish = () => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      try { child.kill() } catch { /* 进程已退出 */ }
      resolve([...files].slice(0, limit))
    }
    const timer = setTimeout(finish, RG_TIMEOUT_MS)

    if (!child.stdout) {
      finish()
      return
    }
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      let newline = -1
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        if (!line.trim()) continue
        try {
          const item = JSON.parse(line) as { type?: string; data?: { path?: { text?: string } } }
          if (item?.type !== 'match') continue
          const rel = displayPathOf(item.data?.path?.text, root)
          if (rel && !rel.startsWith('..')) files.add(rel)
        } catch { /* 非 JSON 行忽略 */ }
        if (files.size >= limit) {
          finish()
          return
        }
      }
    })
    child.on('error', finish)
    child.on('close', finish)
  })
}
