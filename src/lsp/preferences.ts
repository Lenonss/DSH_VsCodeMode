/**
 * dsh-vscode-mode host — LSP 用户配置持久化。
 * 文件：~/.dsh/dsh-vscode-mode/config/lsp.json（用户数据，不进 cache 清扫）。
 * 读取时校验并清洗；写入按调用顺序串行、临时文件改名落盘，损坏文件回落为空配置。
 * 作者 ddj 2026-12-15
 */
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { dshHome, lspConfigFile } from '../paths.js'
import { LSP_LANGUAGES, sanitizeLang, type LspConfig } from './config.js'

/** 用户配置文件 schema 版本。 */
export const LSP_PREFERENCES_VERSION = 1

export interface LspPreferencesStore {
  load(): LspConfig
  save(config: LspConfig): Promise<void>
}

/**
 * 清洗完整配置（只保留支持的语言与合法字段）。
 * @author ddj 2026年12月15号
 * @param raw 原始配置对象
 * @returns 清洗后的配置
 */
function normalizeConfig(raw: unknown): LspConfig {
  const out: LspConfig = {}
  if (!raw || typeof raw !== 'object') return out
  for (const lang of LSP_LANGUAGES) {
    const value = sanitizeLang((raw as Record<string, unknown>)[lang])
    if (value) out[lang] = value
  }
  return out
}

/**
 * 构造要写入磁盘的 JSON 文本（先序列化快照，避免排队期间被调用方后续修改影响）。
 * @author ddj 2026年12月15号
 * @param config 待保存配置
 * @returns JSON 文本
 */
function serializeConfig(config: LspConfig): string {
  const normalized = normalizeConfig(config)
  return JSON.stringify({ version: LSP_PREFERENCES_VERSION, languageServers: normalized }, null, 2) + '\n'
}

/**
 * 解析配置文件文本；版本不符或形状非法按空配置处理。
 * @author ddj 2026年12月15号
 * @param text 文件全文
 * @returns 清洗后的配置
 */
export function parseLspPrefs(text: string): LspConfig {
  const parsed = JSON.parse(text) as { version?: unknown; languageServers?: unknown } | null
  if (!parsed || typeof parsed !== 'object' || parsed.version !== LSP_PREFERENCES_VERSION) return {}
  return normalizeConfig(parsed.languageServers)
}

/**
 * 原子写入：同目录临时文件写完后改名覆盖，失败清理临时文件。
 * @author ddj 2026年12月15号
 * @param file 目标文件
 * @param payload 完整文本
 */
async function writeAtomic(file: string, payload: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const temp = file + '.' + process.pid + '.' + randomBytes(4).toString('hex') + '.tmp'
  try {
    await writeFile(temp, payload, { encoding: 'utf8', flag: 'wx' })
    await rename(temp, file)
  } finally {
    await rm(temp, { force: true }).catch(() => {})
  }
}

/**
 * 创建 LSP 用户配置存储（读取同步，写入串行）。
 * @author ddj 2026年12月15号
 * @param home DSH home（测试可注入临时目录）
 * @param warn 告警出口（文件损坏等）
 * @returns 配置存储
 */
export function lspPrefsStore(home = dshHome(), warn?: (line: string) => void): LspPreferencesStore {
  const file = lspConfigFile(home)
  let writes: Promise<void> = Promise.resolve()

  return {
    /** @author ddj 2026年12月15号 @returns 读取并清洗后的用户配置；文件缺失或损坏时回落空配置 */
    load(): LspConfig {
      try {
        return parseLspPrefs(readFileSync(file, 'utf8'))
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code
        if (code !== 'ENOENT') warn?.('LSP 用户配置读取失败，已回落组合配置：' + String(error))
        return {}
      }
    },

    /** @author ddj 2026年12月15号 @param config 待保存配置 @returns 原子写入完成的 Promise */
    save(config: LspConfig): Promise<void> {
      const payload = serializeConfig(config)
      const task = writes.then(() => writeAtomic(file, payload))
      writes = task.catch(() => {})
      return task
    },
  }
}
