/**
 * dsh-vscode-mode host — 从官方工作区注册表读取各工作区的主目录。
 * DSH 0.4.0-rc.1 起工作区记录不再带 path，主目录归属默认环境。
 * 作者 ddj 2026年12月28号
 */
import { basename } from 'node:path'
import type { Ctx } from './store.js'

/** 一个已注册工作区的主目录与显示标题。 */
export interface WorkspaceDirectory {
  path: string
  title: string
}

interface WorkspaceRegistryLike {
  list?: () => unknown
  environments?: {
    mainDirectory?: (id: string) => unknown
  }
}

interface WorkspaceRecord {
  title?: unknown
  defaultEnvironmentId?: unknown
}

/** @private @author ddj 2026年12月28号 @param value 工作区主目录 @returns 用于去重的归一化路径。 */
function workspaceKey(value: string): string {
  return value.trim().replace(/\\/g, '/').replace(/\/+$/g, '').toLowerCase()
}

/**
 * 读取所有已注册工作区的主目录；多个工作区共享同一主目录时只保留首个。
 * @public @author ddj 2026年12月28号
 * @param ctx DSH 宿主上下文
 * @returns 工作区目录列表；注册表或环境服务缺失时返回空列表
 */
export function listWorkspaceDirs(ctx: Ctx): WorkspaceDirectory[] {
  const registry = ctx?.get?.('workspaceRegistry') as WorkspaceRegistryLike | undefined
  const environments = registry?.environments
  const readMain = environments?.mainDirectory
  if (typeof readMain !== 'function') return []
  const rows = registry?.list?.()
  if (!Array.isArray(rows)) return []

  const out: WorkspaceDirectory[] = []
  const seen = new Set<string>()
  for (const row of rows as WorkspaceRecord[]) {
    const environmentId = row?.defaultEnvironmentId
    if (typeof environmentId !== 'string' || environmentId === '') continue
    let path: unknown
    try {
      path = readMain.call(environments, environmentId)
    } catch {
      continue
    }
    if (typeof path !== 'string' || path.trim() === '') continue

    const key = workspaceKey(path)
    if (seen.has(key)) continue
    seen.add(key)
    const title = typeof row.title === 'string' && row.title.trim() !== '' ? row.title : basename(path)
    out.push({ path, title })
  }
  return out
}
