import { describe, expect, it, vi } from 'vitest'
import { PRESET_DEFAULT_FIELD, PRESET_SETTINGS_NS, defaultOptionOf, presetOptionsOf } from '../src/shared/presetDefault.js'
import { readPresetDefault, setPresetDefault } from '../src/presetDefault.js'

/** 宿主预设行样例（含装配失败与缺名两种边界）。 */
const ROWS = [
  { id: 'standard', name: '标准模式', description: '日常工作' },
  { id: 'creator', description: '创造模式' },
  { id: 'broken', name: '坏预设', broken: '装配失败' },
]

/**
 * @private
 * @author ddj 2026年11月30号
 * @description 造一份宿主 ctx：settings 提供 describe/update，agentPresets 提供 list/defaultId。
 * @param patch 覆盖项（预设表、describe 节、update 行为、预设服务是否可用）
 * @returns ctx 与 update 的 spy
 */
function ctxOf(patch: {
  rows?: unknown[]
  listThrows?: boolean
  section?: Record<string, unknown>
  defaultId?: string
  noRegistry?: boolean
  update?: (ns: string, body: object, revision?: number) => Promise<void>
} = {}) {
  const update = vi.fn(patch.update ?? (async () => undefined))
  const settings = {
    describe: () => (patch.section === undefined ? [] : [{ ns: PRESET_SETTINGS_NS, value: patch.section, revision: 7 }]),
    update,
  }
  const services: Record<string, unknown> = { settings }
  if (!patch.noRegistry) {
    services.agentPresets = {
      list: async () => {
        if (patch.listThrows) throw new Error('boom')
        return patch.rows ?? ROWS
      },
      defaultId: patch.defaultId ?? 'standard',
    }
  }
  return { ctx: { get: (name: string) => services[name] }, update }
}

describe('preset options', () => {
  it('shapes rows without losing order or hiding broken presets', () => {
    expect(presetOptionsOf(ROWS)).toEqual([
      { id: 'standard', name: '标准模式', description: '日常工作', disabled: false },
      { id: 'creator', name: 'creator', description: '创造模式', disabled: false },
      { id: 'broken', name: '坏预设', description: '', disabled: true },
    ])
  })

  it('finds the default option only when it is still listed', () => {
    const options = presetOptionsOf(ROWS)
    expect(defaultOptionOf(options, 'creator')?.name).toBe('creator')
    expect(defaultOptionOf(options, 'gone')).toBeUndefined()
  })
})

describe('readPresetDefault', () => {
  it('prefers the stored value and reports the settings revision', async () => {
    const { ctx } = ctxOf({ section: { [PRESET_DEFAULT_FIELD]: 'creator' } })
    const state = await readPresetDefault(ctx)

    expect(state).toMatchObject({ ok: true, defaultId: 'creator', revision: 7, writable: true })
    expect(state.ok && state.presets).toHaveLength(3)
  })

  it('falls back to the host default when nothing was stored yet', async () => {
    const { ctx } = ctxOf({ section: {}, defaultId: 'standard' })
    const state = await readPresetDefault(ctx)

    expect(state).toMatchObject({ ok: true, defaultId: 'standard', writable: true })
  })

  it('reports a read-only surface when the settings section is absent', async () => {
    const { ctx } = ctxOf()
    const state = await readPresetDefault(ctx)

    expect(state).toMatchObject({ ok: true, writable: false })
    expect(state.ok && state.revision).toBeUndefined()
  })

  it('fails loudly when the host has no preset service', async () => {
    const { ctx } = ctxOf({ noRegistry: true })
    const state = await readPresetDefault(ctx)

    expect(state).toEqual({ ok: false, error: '当前 DSH 没有 Agent 预设服务' })
  })

  it('passes the host read failure through instead of inventing a default', async () => {
    const { ctx } = ctxOf({ listThrows: true })
    const state = await readPresetDefault(ctx)

    expect(state.ok).toBe(false)
    expect(state.ok === false && state.error).toContain('boom')
  })
})

describe('setPresetDefault', () => {
  it('writes the official namespace with the read revision', async () => {
    const { ctx, update } = ctxOf({ section: { [PRESET_DEFAULT_FIELD]: 'standard' } })
    const result = await setPresetDefault(ctx, 'creator', 7)

    expect(result).toEqual({ ok: true, defaultId: 'creator' })
    expect(update).toHaveBeenCalledWith(PRESET_SETTINGS_NS, { [PRESET_DEFAULT_FIELD]: 'creator' }, 7)
  })

  it('rejects an empty or unknown preset before touching settings', async () => {
    const { ctx, update } = ctxOf()

    expect(await setPresetDefault(ctx, '  ')).toEqual({ ok: false, error: '没有选择预设' })
    expect(await setPresetDefault(ctx, 'nope')).toEqual({ ok: false, error: '未知的预设：nope' })
    expect(update).not.toHaveBeenCalled()
  })

  it('keeps the original settings error instead of reporting success', async () => {
    const { ctx } = ctxOf({ update: async () => { throw new Error('权限不足') } })
    const result = await setPresetDefault(ctx, 'creator')

    expect(result.ok).toBe(false)
    expect(result.ok === false && result.error).toContain('权限不足')
  })

  it('retries once when the revision went stale', async () => {
    let attempts = 0
    const { ctx, update } = ctxOf({
      section: { [PRESET_DEFAULT_FIELD]: 'standard' },
      update: async () => {
        attempts += 1
        if (attempts === 1) throw Object.assign(new Error('stale'), { code: 'SETTINGS_CONFLICT' })
      },
    })
    const result = await setPresetDefault(ctx, 'creator', 7)

    expect(result).toEqual({ ok: true, defaultId: 'creator' })
    expect(update).toHaveBeenCalledTimes(2)
  })
})
