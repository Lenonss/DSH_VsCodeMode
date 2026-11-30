/**
 * dsh-vscode-mode client — 设置页「新对话」分组：新对话默认使用的 Agent 预设。
 *
 * 读写 DSH 官方 agent-preset-registry，与官方「新任务默认值」共用同一份状态：
 * 这里只做入口，不落第二份存储。写入失败一律回滚到读到的旧值并就地报错。
 * @author ddj 2026年11月30号
 */
import React from 'react'
import { SettingRow, SettingNotice } from './SettingsUi.js'
import { rpc } from '../rpc.js'
import { defaultOptionOf } from '../../shared/presetDefault.js'
import type { PresetOption } from '../../shared/presetDefault.js'

/** 需要「代码工作工具」才生效的内置预设。 */
const CODING_TOOLS_PRESETS = ['ptc', 'minimal']

/** 默认模式的读取状态与写入口。 */
interface PresetState {
  presets: PresetOption[]
  defaultId: string
  revision?: number
  writable: boolean
  loading: boolean
  saving: boolean
  error: string
  note: string
}

/** 读取初始态。 */
const PRESET_STATE_INITIAL: PresetState = {
  presets: [], defaultId: '', revision: undefined, writable: true, loading: true, saving: false, error: '', note: '',
}

/**
 * @private
 * @author ddj 2026年11月30号
 * @description 当前默认值不在预设表里时补一条占位项，避免下拉框显示成空白。
 * @param presets 可选项
 * @param defaultId 当前默认预设 id
 * @returns 渲染用的可选项（含占位项）
 */
function optionsFor(presets: readonly PresetOption[], defaultId: string): PresetOption[] {
  if (!defaultId || defaultOptionOf(presets, defaultId)) return [...presets]
  return [{ id: defaultId, name: defaultId + '（已不在预设表里）', description: '', disabled: true }, ...presets]
}

/**
 * @private
 * @author ddj 2026年11月30号
 * @description 挂载时读一次预设表与默认值；卸载后迟到的响应直接丢弃。
 * @param apply 状态写入器
 * @sideEffects 调 vscode.presetDefaultGet
 */
function usePresetLoad(apply: (patch: Partial<PresetState>) => void): void {
  const sequence = React.useRef(0)

  React.useEffect(() => {
    const generation = ++sequence.current

    void (async () => {
      try {
        const result = await rpc('vscode.presetDefaultGet', {})
        if (generation !== sequence.current) return
        if (!result.ok) {
          apply({ error: result.error })
          return
        }
        apply({
          presets: result.presets,
          defaultId: result.defaultId,
          revision: result.revision,
          writable: result.writable,
        })
      } catch (failure) {
        if (generation === sequence.current) apply({ error: String(failure) })
      } finally {
        if (generation === sequence.current) apply({ loading: false })
      }
    })()

    return () => { sequence.current++ }
  }, [apply])
}

/**
 * @private
 * @author ddj 2026年11月30号
 * @description 提交新的默认预设：先乐观切档，写失败回滚并保留原文错误。
 * @param id 目标预设 id
 * @param state 当前读取状态
 * @param apply 状态写入器
 * @sideEffects 写 DSH 官方 agent-preset-registry 设置
 */
function commitPreset(id: string, state: PresetState, apply: (patch: Partial<PresetState>) => void): void {
  const previous = state.defaultId
  apply({ defaultId: id, saving: true, error: '', note: '' })

  rpc('vscode.presetDefaultSet', { id, expectedRevision: state.revision }).then((result) => {
    if (!result.ok) {
      apply({ defaultId: previous, error: result.error })
      return
    }
    const applied = result.defaultId
    // revision 已被这次写入消耗，下次写入改走 describe 最新值（冲突仍由宿主侧重试一次）。
    apply({
      defaultId: applied,
      revision: undefined,
      note: CODING_TOOLS_PRESETS.includes(applied)
        ? '已保存。PTC / 极简需要开启「代码工作工具」，关闭时 DSH 会回退到标准模式。'
        : '已保存，新开的对话会使用这个模式。',
    })
  }).catch((failure) => {
    apply({ defaultId: previous, error: String(failure) })
  }).finally(() => apply({ saving: false }))
}

/**
 * @private
 * @author ddj 2026年11月30号
 * @description 预设立即渲染下拉框；无预设、只读或读取中时禁用。
 * @param options 可选项
 * @param state 读取状态
 * @param onChange 选择回调
 * @returns 原生 select 控件
 */
function presetControl(options: readonly PresetOption[], state: PresetState, onChange: (id: string) => void): React.ReactElement<Record<string, unknown>> {
  const disabled = state.loading || state.saving || !state.writable || options.length === 0

  return React.createElement('select', {
    className: 'vsm-select',
    value: state.defaultId,
    disabled,
    'aria-label': '新对话默认模式',
    onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
      const next = event.target.value
      if (next && next !== state.defaultId) onChange(next)
    },
  }, options.length === 0
    ? React.createElement('option', { value: '' }, state.loading ? '读取中…' : '没有可用预设')
    : options.map((option) => React.createElement('option', {
      key: option.id,
      value: option.id,
      disabled: option.disabled,
      title: option.description || option.name,
    }, option.name)))
}

/**
 * @public
 * @author ddj 2026年11月30号
 * @description 「新对话默认模式」一行：下拉选择 Agent 预设，选中即写，失败回滚。
 * @returns 设置行与就地提示
 */
export function ModeSettings(): React.ReactElement {
  const [state, setState] = React.useState<PresetState>(PRESET_STATE_INITIAL)
  const apply = React.useCallback((patch: Partial<PresetState>) => { setState((old) => ({ ...old, ...patch })) }, [])

  usePresetLoad(apply)
  const options = optionsFor(state.presets, state.defaultId)
  const choose = (id: string): void => { commitPreset(id, state, apply) }

  return React.createElement(React.Fragment, null,
    React.createElement(SettingRow, {
      label: '新对话默认模式',
      description: '新对话开始时使用的 Agent 预设；与 DSH 官方「新任务默认值」是同一份设置。',
      children: presetControl(options, state, choose),
    }),
    !state.writable && !state.loading && !state.error && React.createElement(SettingNotice, { message: '当前 DSH 的设置文档没有暴露预设命名空间，暂时无法在这里修改。' }),
    React.createElement(SettingNotice, { message: state.note }),
    React.createElement(SettingNotice, { message: state.error, error: true }))
}
