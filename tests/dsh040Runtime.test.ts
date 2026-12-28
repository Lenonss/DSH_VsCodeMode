/**
 * DSH 0.4.0-rc.1 客户端运行时契约：新 timer 服务键与冒号关联服务键。
 * 作者 ddj 2026年12月28号
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..')

/** @private @author ddj 2026年12月28号 @param dir 源码目录 @returns 该目录下所有 TypeScript 文件。 */
function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...sourceFiles(full))
    else if (/\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

describe('DSH 0.4.0-rc.1 客户端服务契约', () => {
  it('注入 std:timer，不再等待已移除的 timer 服务键', () => {
    const source = readFileSync(join(root, 'src/client/index.ts'), 'utf8')
    const declaration = /export const inject = \[([^\]]+)\]/.exec(source)
    expect(declaration).not.toBeNull()
    const tokens = [...declaration![1].matchAll(/'([^']+)'/g)].map((match) => match[1])
    expect(tokens).toContain('std:timer')
    expect(tokens).not.toContain('timer')
  })

  it('源码不再以带点号的旧键读取关联服务', () => {
    const files = sourceFiles(join(root, 'src'))
    const legacyKey = /(['"])(remote\.(?:session|settings|skills|commands|userQuestions)|uiSession\.sessionStatus)\1/
    const hits = files.filter((file) => legacyKey.test(readFileSync(file, 'utf8'))).map((file) => file.slice(root.length + 1))
    expect(hits).toEqual([])
  })

  it('客户端实际使用冒号形式的 remote 与 uiSession 服务键', () => {
    const source = sourceFiles(join(root, 'src/client')).map((file) => readFileSync(file, 'utf8')).join('\n')
    for (const key of ['remote:session', 'remote:settings', 'remote:skills', 'remote:commands', 'remote:userQuestions', 'uiSession:sessionStatus']) {
      expect(source, key).toContain("'" + key + "'")
    }
  })
})
