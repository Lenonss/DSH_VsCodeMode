/**
 * dsh-vscode-mode shared — 新对话默认模式（Agent 预设）的协议形状与纯整形。
 *
 * 设置位置与字段名跟官方 dsh-client-ui-agent-preset 完全一致：
 * settings 命名空间 `agent-preset-registry` 的 `selectedDefault`。
 * 因此本插件只做读写入口，不落第二份状态。
 * @author ddj 2026年11月30号
 */

/** 官方设置命名空间（与 dsh-client-ui-agent-preset 的 AGENT_PRESET_SETTINGS_NS 同值）。 */
export const PRESET_SETTINGS_NS = 'agent-preset-registry'

/** 官方记录新任务默认预设的字段。 */
export const PRESET_DEFAULT_FIELD = 'selectedDefault'

/** 宿主 agentPresets.list() 返回的一行（字段可缺省）。 */
export interface PresetRow {
  id: string
  name?: string
  description?: string
  /** 预设装配失败原因；存在即不可选。 */
  broken?: string
}

/** 界面上可选的一项预设。 */
export interface PresetOption {
  id: string
  name: string
  description: string
  /** 装配失败（broken）时为真：只展示不提供选择。 */
  disabled: boolean
}

/**
 * @public
 * @author ddj 2026年11月30号
 * @description 把宿主预设行整形成可选项：缺名回落 id，装配失败标记为不可选，顺序保持宿主给的 order。
 * @param rows 宿主 agentPresets.list() 的结果
 * @returns 可选项列表
 */
export function presetOptionsOf(rows: readonly PresetRow[]): PresetOption[] {
  return rows.map((row) => ({
    id: row.id,
    name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : row.id,
    description: typeof row.description === 'string' ? row.description.trim() : '',
    disabled: typeof row.broken === 'string' && row.broken.length > 0,
  }))
}

/**
 * @public
 * @author ddj 2026年11月30号
 * @description 找出当前默认值对应的选项（默认预设被删或不在表里时返回 undefined，交给界面说明）。
 * @param options 可选项列表
 * @param defaultId 当前默认预设 id
 * @returns 命中的选项或 undefined
 */
export function defaultOptionOf(options: readonly PresetOption[], defaultId: string): PresetOption | undefined {
  return options.find((option) => option.id === defaultId)
}
