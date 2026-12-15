/**
 * dsh-vscode-mode host — 文件类型优先级。
 * 只看最终扩展名：GuideSystemData.lua.meta 归元数据，不继承 .lua 的源码优先级。
 * 作者 ddj 2026年12月15号
 */

const SOURCE_EXTENSIONS = new Set([
  'lua', 'cs', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'c', 'cc', 'cpp', 'cxx', 'h', 'hpp',
  'py', 'go', 'rs', 'java', 'kt', 'sh', 'bash', 'md',
])

const CONFIG_EXTENSIONS = new Set([
  'json', 'xml', 'yaml', 'yml', 'txt', 'csv', 'toml', 'ini', 'conf', 'mdx',
])

const SOURCE_TIER = 0
const CONFIG_TIER = 1
const NOISE_TIER = 2

/**
 * 取路径的最终扩展名（不含点，已转小写；无扩展名返回空串）。
 * @author ddj 2026年12月15号
 * @param path 文件路径
 * @returns 最终扩展名
 */
function finalExtension(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1).toLocaleLowerCase('en-US')
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1) : ''
}

/**
 * 返回文件类型层级：源码 0，配置和数据 1，元数据、生成物、二进制与未知扩展名 2。
 * @author ddj 2026年12月15号
 * @param path 文件路径
 * @returns 类型层级
 */
export function fileKindTier(path: string): number {
  const ext = finalExtension(path)
  if (SOURCE_EXTENSIONS.has(ext)) return SOURCE_TIER
  if (CONFIG_EXTENSIONS.has(ext)) return CONFIG_TIER
  return NOISE_TIER
}
