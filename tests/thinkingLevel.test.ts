/**
 * 自动思考强度纯逻辑与 pre-step 接线：映射表读写、一键配置分档、wire 值求解、写入位置。
 * @author ddj 2026年12月14号
 */
import { describe, expect, it, vi } from 'vitest'
import { installThinkScheduler, resetThinkRuntime } from '../src/think/apply.js'
import type { PluginThinkSettings } from '../src/fileOpenSettings.js'
import {
  autoTierMap,
  mapKeyOf,
  maxTier,
  parseTierMap,
  serializeMap,
  wireOf,
} from '../src/shared/thinkingLevel.js'

describe('parseTierMap', () => {
  it('空值与非法 JSON 都归一成空表', () => {
    expect(parseTierMap('')).toEqual({})
    expect(parseTierMap(undefined)).toEqual({})
    expect(parseTierMap('{oops')).toEqual({})
    expect(parseTierMap('[]')).toEqual({})
  })

  it('保留完整条目，丢弃缺项与无斜杠键', () => {
    const text = JSON.stringify({
      'p/m': { low: 'low', mid: 'high', high: 'max' },
      'p/n': { low: 'low', mid: '', high: 'max' },
      broken: { low: 'low', mid: 'high', high: 'max' },
    })
    expect(parseTierMap(text)).toEqual({ 'p/m': { low: 'low', mid: 'high', high: 'max' } })
  })
})

describe('serializeMap', () => {
  it('空表序列化成空串，键按字典序稳定输出', () => {
    expect(serializeMap({})).toBe('')
    const text = serializeMap({
      'p/z': { low: 'low', mid: 'high', high: 'max' },
      'p/a': { low: 'minimal', mid: 'low', high: 'high' },
    })
    expect(text.indexOf('p/a')).toBeLessThan(text.indexOf('p/z'))
    expect(parseTierMap(text)).toEqual({
      'p/z': { low: 'low', mid: 'high', high: 'max' },
      'p/a': { low: 'minimal', mid: 'low', high: 'high' },
    })
  })
})

describe('autoTierMap', () => {
  it('无思考档位的模型不产生条目', () => {
    expect(autoTierMap([{ provider: 'p', model: 'm', efforts: [{ id: 'off' }] }])).toEqual({})
    expect(autoTierMap([{ provider: 'p', model: 'm', efforts: [] }])).toEqual({})
  })

  it('单档模型三档同值', () => {
    const map = autoTierMap([{ provider: 'p', model: 'm', efforts: [{ id: 'high' }, { id: 'off' }] }])
    expect(map[mapKeyOf('p', 'm')]).toEqual({ low: 'high', mid: 'high', high: 'high' })
  })

  it('两档模型中档落在较弱的那个', () => {
    const map = autoTierMap([{ provider: 'p', model: 'm', efforts: [{ id: 'low' }, { id: 'high' }] }])
    expect(map[mapKeyOf('p', 'm')]).toEqual({ low: 'low', mid: 'low', high: 'high' })
  })

  it('四档模型取首/次/尾', () => {
    const efforts = [{ id: 'minimal' }, { id: 'low' }, { id: 'high' }, { id: 'max' }]
    const map = autoTierMap([{ provider: 'p', model: 'm', efforts }])
    expect(map[mapKeyOf('p', 'm')]).toEqual({ low: 'minimal', mid: 'low', high: 'max' })
  })

  it('多个模型各自成条目', () => {
    const map = autoTierMap([
      { provider: 'a', model: 'x', efforts: [{ id: 'low' }, { id: 'high' }] },
      { provider: 'b', model: 'y', efforts: [{ id: 'high' }, { id: 'max' }] },
    ])
    expect(Object.keys(map).sort()).toEqual(['a/x', 'b/y'])
  })
})

describe('wireOf', () => {
  const entry = { low: 'low', mid: 'high', high: 'max' }

  it('未配置映射时不介入', () => {
    expect(wireOf(undefined, 'mid', ['low', 'high'])).toBe('')
  })

  it('精确命中直接使用', () => {
    expect(wireOf(entry, 'mid', ['off', 'low', 'high', 'max'])).toBe('high')
  })

  it('缺档时向下取不超过目标的最强档', () => {
    expect(wireOf(entry, 'high', ['off', 'low', 'high'])).toBe('high')
    expect(wireOf({ low: 'low', mid: 'medium', high: 'xhigh' }, 'mid', ['low', 'high'])).toBe('low')
  })

  it('目标档位不属于强度梯度时不发送', () => {
    expect(wireOf({ low: 'turbo', mid: 'low', high: 'high' }, 'low', ['low', 'high'])).toBe('')
  })

  it('显式映射到 off 时按模型是否接受决定', () => {
    const offEntry = { low: 'off', mid: 'high', high: 'max' }
    expect(wireOf(offEntry, 'low', ['off', 'high', 'max'])).toBe('off')
    expect(wireOf(offEntry, 'low', ['high', 'max'])).toBe('')
  })
})

describe('maxTier', () => {
  it('取更强的一方', () => {
    expect(maxTier('low', 'mid')).toBe('mid')
    expect(maxTier('high', 'mid')).toBe('high')
    expect(maxTier('low', 'low')).toBe('low')
  })
})

/** @private @author ddj 2026年12月14号 @param settings 自动思考设置 @param efforts 模型档位 @returns 已挂载的监听器与可观测点。 */
function thinkFixture(settings: PluginThinkSettings, efforts: string[] = ['low', 'high', 'max']) {
  resetThinkRuntime()
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const select = vi.fn()
  const resolveModelInfo = vi.fn(async () => ({
    reasoning: { efforts: efforts.map(id => ({ id })) },
    context: { contextWindow: 1000 },
  }))
  const session = {}
  const agent = {
    session, model: { select },
    ctx: {
      /** @author ddj 2026年12月14号 @param name 事件名 @param handler 监听器 @returns 解绑函数。 */
      on(name: string, handler: (...args: unknown[]) => unknown) {
        handlers.set(name, handler)
        return () => handlers.delete(name)
      },
    },
  }
  const ctx = {
    agents: { list: () => [agent] },
    get: () => ({ stream: vi.fn(), resolveModelInfo }),
    on: vi.fn(),
    /** @author ddj 2026年12月14号 @param services 依赖服务 @param install 安装函数。 */
    inject(_services: string[], install: (scope: unknown) => void) { install(ctx) },
  }
  const dispose = installThinkScheduler(ctx, { config: () => settings })
  return { handlers, select, resolveModelInfo, session, dispose }
}

/** @private @author ddj 2026年12月14号 @param effort 初始档位 @param frozen 是否冻结选择对象 @returns pre-step 载荷。 */
function stepPayload(effort: string, frozen = false): { modelSelection: Record<string, unknown> } {
  const selection = { provider: 'p', model: 'm', reasoningEffort: effort }
  return { modelSelection: frozen ? Object.freeze(selection) : selection }
}

const mappedThink = { enabled: true, mapText: JSON.stringify({ 'p/m': { low: 'low', mid: 'high', high: 'max' } }) }

describe('自动思考 pre-step 判决', () => {
  it.each([
    { name: '开关关闭', settings: { enabled: false, mapText: '' }, effort: 'high', efforts: ['low', 'high'], want: 'high' },
    { name: '映射为空', settings: { enabled: true, mapText: '' }, effort: 'high', efforts: ['low', 'high'], want: 'high' },
    { name: '模型没有档位', settings: mappedThink, effort: 'high', efforts: [], want: 'high' },
    { name: '映射档位不可用', settings: mappedThink, effort: 'high', efforts: ['off'], want: 'high' },
    { name: '空提示判低档并改写', settings: mappedThink, effort: 'high', efforts: ['low', 'high'], want: 'low' },
    { name: '已是低档不再改写', settings: mappedThink, effort: 'low', efforts: ['low', 'high'], want: 'low' },
  ])('$name', async ({ settings, effort, efforts, want }) => {
    const fixture = thinkFixture(settings, efforts)
    const payload = stepPayload(effort)
    const decision = { kind: 'enter', messages: [], startsRequestSeries: true }
    try {
      const result = await fixture.handlers.get('agent/pre-step')!(payload, async () => decision)
      expect(result).toBe(decision)
      expect(payload.modelSelection.reasoningEffort).toBe(want)
    } finally { fixture.dispose() }
  })

  it('选择对象被冻结时退回 model.select', async () => {
    const fixture = thinkFixture(mappedThink)
    const payload = stepPayload('high', true)
    try {
      await fixture.handlers.get('agent/pre-step')!(payload, async () => ({ kind: 'enter' }))
      expect(payload.modelSelection.reasoningEffort).toBe('high')
      expect(fixture.select).toHaveBeenCalledTimes(1)
      expect(fixture.select).toHaveBeenCalledWith({ provider: 'p', model: 'm', reasoningEffort: 'low' })
    } finally { fixture.dispose() }
  })

  it('后续拒绝进入步骤时保留拒绝结果', async () => {
    const fixture = thinkFixture({ enabled: false, mapText: '' })
    const decision = { kind: 'reject' }
    try {
      expect(await fixture.handlers.get('agent/pre-step')!(stepPayload('low'), async () => decision)).toBe(decision)
    } finally { fixture.dispose() }
  })

  it('后续处理失败时向上传递原始错误', async () => {
    const fixture = thinkFixture({ enabled: false, mapText: '' })
    const failure = new Error('下游失败')
    try {
      await expect(fixture.handlers.get('agent/pre-step')!(stepPayload('low'), async () => { throw failure })).rejects.toBe(failure)
    } finally { fixture.dispose() }
  })
})

describe('证据驱动的档位', () => {
  /** @private @author ddj 2026年12月14号 @param args 参数对象 @returns tool/call 事件。 */
  function toolCall(name: string, args: unknown) {
    return { type: 'tool/call', data: { name, arguments: JSON.stringify(args) } }
  }

  it('工具与文件证据把空提示从低档抬高', async () => {
    const fixture = thinkFixture(mappedThink)
    const payload = stepPayload('low')
    const fold = fixture.handlers.get('session/event')!
    try {
      fold(fixture.session, { type: 'turn/start', data: { turn: 1 } })
      for (let index = 0; index < 8; index += 1) {
        fold(fixture.session, toolCall('mcp__unityMCP__manage_gameobject', {
          path: 'D:/Work/Game/View' + index + '.cs',
          body: 'x'.repeat(600),
        }))
      }
      await fixture.handlers.get('agent/pre-step')!(payload, async () => ({ kind: 'enter' }))
      expect(['mid', 'high']).toContain(payload.modelSelection.reasoningEffort)
    } finally { fixture.dispose() }
  })

  it('跨文件重构叠加技能、MCP 与上下文压力判高档', async () => {
    const fixture = thinkFixture(mappedThink)
    const payload: { modelSelection: Record<string, unknown>; turn: number; step: number; messages: unknown[] } = {
      ...stepPayload('low'),
      turn: 1,
      step: 1,
      messages: [{
        role: 'user',
        content: [{ type: 'text', text: '请重构这块逻辑：\n- 拆成两个文件\n- 同时修掉旧接口\n另外补测试与文档，避免再出现同类回归问题。' }],
      }],
    }
    const fold = fixture.handlers.get('session/event')!
    try {
      fold(fixture.session, { type: 'turn/start', data: { turn: 1 } })
      fold(fixture.session, toolCall('skill', { name: 'svn-workflow' }))
      for (let index = 0; index < 4; index += 1) {
        fold(fixture.session, toolCall('mcp__unityMCP__manage_gameobject', {
          path: 'D:/Work/Game/View' + index + '.cs',
          body: 'x'.repeat(600),
        }))
      }
      fold(fixture.session, toolCall('edit', { path: 'D:/Work/Game/View.cs', body: 'y'.repeat(1200) }))
      fold(fixture.session, toolCall('read', { path: 'D:/Work/Tool/conf.json' }))
      fold(fixture.session, toolCall('pwsh', { command: 'dotnet build' }))
      fold(fixture.session, toolCall('read', { path: 'D:/Work/Tool/rule.lua' }))
      fold(fixture.session, { type: 'assistant/message', data: { usage: { inputTokens: 800, outputTokens: 20 } } })
      await fixture.handlers.get('agent/pre-step')!(payload, async () => ({ kind: 'enter' }))
      expect(payload.modelSelection.reasoningEffort).toBe('max')
    } finally { fixture.dispose() }
  })
})
