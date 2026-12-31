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

/** 一个工作区记录及其会话归属操作（会话自动补挂使用）。 */
export interface WorkspaceRecord {
  workspaceId: string
  path: string
  title: string
  sessionIds: string[]
  attachSession(id: string): Promise<void>
  accounts?(id: string): boolean
}

interface WorkspaceRegistryLike {
  list?: () => unknown
  environments?: {
    mainDirectory?: (id: string) => unknown
  }
}

interface WorkspaceRow {
  id?: unknown
  title?: unknown
  defaultEnvironmentId?: unknown
  sessionIds?: unknown
  accounts?: unknown
  attachSession?: unknown
}

/** 已解析主目录与标题的工作区行。 */
interface ResolvedWorkspace {
  row: WorkspaceRow
  path: string
  title: string
}

/** @private @author ddj 2026年12月28号 @param value 工作区主目录 @returns 用于去重的归一化路径。 */
function workspaceKey(value: string): string {
  return value.trim().replace(/\\/g, '/').replace(/\/+$/g, '').toLowerCase()
}

/**
 * 读取注册表中主目录有效的工作区行；注册表或环境服务缺失时返回空列表。
 * @private @author ddj 2026年12月31号
 * @param ctx DSH 宿主上下文
 * @returns 带主目录与标题的工作区行
 */
function resolveWorkspaces(ctx: Ctx): ResolvedWorkspace[] {
  const registry = ctx?.get?.('workspaceRegistry') as WorkspaceRegistryLike | undefined
  const environments = registry?.environments
  const readMain = environments?.mainDirectory
  if (typeof readMain !== 'function') return []
  const rows = registry?.list?.()
  if (!Array.isArray(rows)) return []

  const out: ResolvedWorkspace[] = []
  for (const row of rows as WorkspaceRow[]) {
    const environmentId = row?.defaultEnvironmentId
    if (typeof environmentId !== 'string' || environmentId === '') continue
    let path: unknown
    try {
      path = readMain.call(environments, environmentId)
    } catch {
      continue
    }
    if (typeof path !== 'string' || path.trim() === '') continue
    const title = typeof row.title === 'string' && row.title.trim() !== '' ? row.title : basename(path)
    out.push({ row, path, title })
  }
  return out
}

/**
 * 读取所有已注册工作区的主目录；多个工作区共享同一主目录时只保留首个。
 * @public @author ddj 2026年12月28号 / 2026年12月31号
 * @param ctx DSH 宿主上下文
 * @returns 工作区目录列表；注册表或环境服务缺失时返回空列表
 */
export function listWorkspaceDirs(ctx: Ctx): WorkspaceDirectory[] {
  const out: WorkspaceDirectory[] = []
  const seen = new Set<string>()
  for (const item of resolveWorkspaces(ctx)) {
    const key = workspaceKey(item.path)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ path: item.path, title: item.title })
  }
  return out
}

/** @private @author ddj 2026年12月31号 @param ids 工作区会话 id 列表 @returns 仅保留字符串 id。 */
function toIdList(ids: unknown): string[] {
  if (!Array.isArray(ids)) return []
  return ids.filter((id): id is string => typeof id === 'string')
}

/**
 * 读取每个工作区的完整记录与会话归属操作；自动补挂用它判断是否已挂并执行补挂。
 * @public @author ddj 2026年12月31号
 * @param ctx DSH 宿主上下文
 * @returns 工作区记录列表；注册表、环境服务或记录字段缺失时跳过对应项
 */
export function listWorkspaceRows(ctx: Ctx): WorkspaceRecord[] {
  const out: WorkspaceRecord[] = []
  for (const item of resolveWorkspaces(ctx)) {
    const workspaceId = item.row.id
    const attach = item.row.attachSession
    if (typeof workspaceId !== 'string' || workspaceId === '') continue
    if (typeof attach !== 'function') continue
    const row = item.row
    const record: WorkspaceRecord = {
      workspaceId,
      path: item.path,
      title: item.title,
      sessionIds: toIdList(row.sessionIds),
      attachSession: (id: string) => (attach as (id: string) => Promise<void>).call(row, id),
    }
    if (typeof row.accounts === 'function') {
      const accounts = row.accounts as (id: string) => unknown
      record.accounts = (id: string) => accounts.call(row, id) === true
    }
    out.push(record)
  }
  return out
}
