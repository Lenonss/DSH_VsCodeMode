/**
 * dsh-vscode-mode host — 新对话默认模式（Agent 预设）读写。
 *
 * 直接读写 DSH 官方的 agent-preset-registry 设置，与官方「新任务默认值」共用同一份状态：
 * 本模块不落第二份存储、不缓存写入结果，官方设置页与插件设置页永远看到同一个值。
 * @author ddj 2026年11月30号
 */
import { sectionOf, updateSection } from './fileOpenSettings.js'
import { PRESET_DEFAULT_FIELD, PRESET_SETTINGS_NS, presetOptionsOf } from './shared/presetDefault.js'
import type { PresetRow } from './shared/presetDefault.js'
import type { RpcResult } from './shared/rpc.js'
import type { Ctx } from './store.js'

/** 宿主 agentPresets 服务的最小结构面。 */
interface PresetRegistryLike {
  list?: () => Promise<PresetRow[]>
  defaultId?: string
}

/** 读取结果：成功带预设表与写入可用性，失败只带原因。 */
export type PresetDefaultState = RpcResult<'vscode.presetDefaultGet'>

/** 写入结果。 */
export type PresetDefaultWrite = RpcResult<'vscode.presetDefaultSet'>

/**
 * @private
 * @author ddj 2026年11月30号
 * @description 取宿主预设服务（旧版 DSH 没有该服务时返回 undefined）。
 * @param ctx 宿主上下文
 * @returns 预设服务最小面或 undefined
 */
function registryOf(ctx: Ctx): PresetRegistryLike | undefined {
  const registry = ctx?.get?.('agentPresets')
  return registry && typeof registry === 'object' ? (registry as PresetRegistryLike) : undefined
}

/**
 * @public
 * @author ddj 2026年11月30号
 * @description 读取预设表、当前默认值与写入可用性。
 * @param ctx 宿主上下文
 * @returns 预设视图；预设服务缺失时 ok=false 并带原因
 */
export async function readPresetDefault(ctx: Ctx): Promise<PresetDefaultState> {
  const registry = registryOf(ctx)
  const list = registry?.list
  if (typeof list !== 'function' || !registry) return { ok: false, error: '当前 DSH 没有 Agent 预设服务' }

  let rows: PresetRow[]
  try { rows = await list.call(registry) } catch (error) {
    return { ok: false, error: '读取预设失败：' + String(error) }
  }

  const settings = ctx.get('settings')
  const section = sectionOf(settings, PRESET_SETTINGS_NS)
  const stored = (section?.value as Record<string, unknown> | undefined)?.[PRESET_DEFAULT_FIELD]
  const storedId = typeof stored === 'string' ? stored : ''
  const hostDefault = typeof registry.defaultId === 'string' ? registry.defaultId : ''

  return {
    ok: true,
    presets: presetOptionsOf(rows),
    defaultId: storedId || hostDefault,
    revision: section?.revision,
    writable: typeof settings?.update === 'function' && section !== undefined,
  }
}

/**
 * @public
 * @author ddj 2026年11月30号
 * @description 写入新对话默认预设：先确认 id 在预设表里，再按 revision 乐观并发写官方命名空间。
 * @param ctx 宿主上下文
 * @param id 目标预设 id
 * @param expectedRevision 读侧拿到的 revision（缺省用 describe 最新值）
 * @returns 写入结果；失败带原文，绝不当作成功
 */
export async function setPresetDefault(ctx: Ctx, id: string, expectedRevision?: number): Promise<PresetDefaultWrite> {
  const next = String(id ?? '').trim()
  if (!next) return { ok: false, error: '没有选择预设' }

  const registry = registryOf(ctx)
  const list = registry?.list
  if (typeof list === 'function' && registry) {
    const rows = await list.call(registry).catch(() => [] as PresetRow[])
    if (rows.length > 0 && !rows.some((row) => row.id === next)) return { ok: false, error: '未知的预设：' + next }
  }

  const result = await updateSection(ctx.get('settings'), PRESET_SETTINGS_NS, { [PRESET_DEFAULT_FIELD]: next }, expectedRevision)
  if (!result.ok) return { ok: false, error: result.error ?? '设置写入失败' }

  return { ok: true, defaultId: next }
}
