/**
 * dsh-vscode-mode client — 自动思考强度（VSCodeMode 设置「通用」页签内的一组）。
 *
 * 三档（低/中/高）逐模型映射到该模型自己声明的 wire 档位：模型按供应商分成可折叠的卡片，
 * 头部给出该供应商的可配模型数与已配置进度，展开后逐行配三档下拉。
 * 开关、映射与一键配置都即时写盘，不用重启——host 每步现读内存态。
 * @author ddj 2026年12月14号
 */
import React from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { SettingNotice, SettingRow } from './SettingsUi.js'
import type { AiModelEntry } from '../../shared/ai.js'
import type { ThinkTraceView } from '../../shared/rpc.js'
import {
  mapKeyOf, THINK_TIERS, type ModelTierMap, type ThinkTier, type TierMap,
} from '../../shared/thinkingLevel.js'
import {
  autoThinkMap, loadThink, refreshThinkStatus, saveThinkExtra, saveThinkMap,
  setThinkEnabled, subscribeThink, thinkSnapshot,
} from '../think/store.js'

/** 三档的中文标签。 */
const TIER_LABEL: Record<ThinkTier, string> = { low: '低', mid: '中', high: '高' }

/** 档位来源的中文标签。 */
const SRC_LABEL: Record<string, string> = {
  score: '评分', judge: 'AI 评估', floor: '轮下限', failure: '失败升档',
}

/** 分项的中文标签。 */
const PART_LABEL: Record<string, string> = {
  prompt: '语义', tools: '工具', write: '写操作', files: '文件',
  skills: '技能', mcp: 'MCP', context: '上下文', history: '历史',
}

/** 空映射条目（编辑起点）。 */
const EMPTY_ENTRY: TierMap = { low: '', mid: '', high: '' }

/** 分项摘要（title 提示用）。 */
function partsText(parts: Record<string, number>): string {
  return Object.keys(parts)
    .map((key) => (PART_LABEL[key] ?? key) + ' ' + String(parts[key]))
    .join(' / ')
}

/** 一个供应商名下的模型集合。 */
interface ProviderGroup {
  id: string
  models: AiModelEntry[]
}

/**
 * 改动一档后返回新的映射表（三档全空则移除该模型条目）。
 * @author ddj 2026年12月14号
 * @param map 原映射表
 * @param key provider/model
 * @param tier 目标档
 * @param wire 目标 wire 值（空串 = 清空）
 * @returns 新映射表
 */
function withTier(map: ModelTierMap, key: string, tier: ThinkTier, wire: string): ModelTierMap {
  const entry: TierMap = { ...(map[key] ?? EMPTY_ENTRY), [tier]: wire }
  const next: ModelTierMap = { ...map }
  if (entry.low === '' && entry.mid === '' && entry.high === '') delete next[key]
  else next[key] = entry
  return next
}

/**
 * 按 provider 首现顺序分组成卡片数据（模型目录本身就是按供应商排的）。
 * @author ddj 2026年12月14号
 * @param models 扁平化的模型目录
 * @returns 供应商分组
 */
function groupByProvider(models: AiModelEntry[]): ProviderGroup[] {
  const buckets = new Map<string, AiModelEntry[]>()
  for (const entry of models) {
    const bucket = buckets.get(entry.provider)
    if (bucket) bucket.push(entry)
    else buckets.set(entry.provider, [entry])
  }
  return [...buckets].map(([id, items]) => ({ id, models: items }))
}

/**
 * 该条目声明的思考档位数（0 = 不参与自动调度）。
 * @author ddj 2026年12月14号
 * @param entry 模型条目
 * @returns 档位数量
 */
function effortCount(entry: AiModelEntry): number {
  return (entry.efforts ?? []).length
}

/** 单个模型行的 props。 */
interface ThinkRowProps {
  entry: AiModelEntry
  value: TierMap | undefined
  disabled: boolean
  onPick: (tier: ThinkTier, wire: string) => void
}

/**
 * 卡片里的一行模型：名称 + 声明档位说明，右侧低/中/高三个下拉各占一格；
 * 没声明档位的模型只占一格说明，不渲染下拉。
 * @author ddj 2026年12月14号
 * @param props 模型条目、当前映射、是否禁用、改动回调
 * @returns 行元素
 */
function ThinkRow(props: ThinkRowProps): React.ReactElement {
  const { entry, value, disabled } = props
  const efforts = entry.efforts ?? []
  const name = entry.name || entry.model
  const idle = efforts.length === 0

  return React.createElement('div', { className: idle ? 'vsm-think-mrow is-idle' : 'vsm-think-mrow' },
    React.createElement('div', { className: 'vsm-think-model' },
      React.createElement('span', { className: 'vsm-think-name', title: name }, name),
      React.createElement('small', { className: 'vsm-think-sub' },
        idle ? '未声明思考档位，不参与自动调度' : efforts.map((effort) => effort.id).join(' / '))),
    idle ? null : THINK_TIERS.map((tier) => React.createElement('select', {
      key: tier,
      value: value?.[tier] ?? '',
      disabled,
      'aria-label': name + ' 的' + TIER_LABEL[tier] + '档',
      onChange: (event: React.ChangeEvent<HTMLSelectElement>) => props.onPick(tier, event.target.value),
    },
      React.createElement('option', { value: '' }, '未配置'),
      efforts.map((effort) => React.createElement('option', { key: effort.id, value: effort.id },
        effort.name || effort.id)))))
}

/** 供应商卡片的 props。 */
interface ProviderProps {
  group: ProviderGroup
  map: ModelTierMap
  disabled: boolean
  open: boolean
  onToggle: () => void
  onPick: (key: string, tier: ThinkTier, wire: string) => void
}

/**
 * 一张供应商卡片：头部是「供应商 + 可配模型数 + 已配置进度」，展开后列出该供应商的模型。
 * @author ddj 2026年12月14号
 * @param props 分组数据、当前映射、禁用态、展开态与回调
 * @returns 供应商卡片元素
 */
function ProviderCard(props: ProviderProps): React.ReactElement {
  const { group, map, disabled, open } = props
  const configurable = group.models.filter((entry) => effortCount(entry) > 0)
  const configured = configurable.filter((entry) => map[mapKeyOf(entry.provider, entry.model)]).length

  return React.createElement('section', { className: open ? 'vsm-think-provider is-open' : 'vsm-think-provider' },
    React.createElement('button', {
      type: 'button',
      className: 'vsm-think-head',
      'aria-expanded': open,
      onClick: props.onToggle,
    },
      React.createElement('span', { className: 'vsm-think-caret', 'aria-hidden': 'true' }),
      React.createElement('span', { className: 'vsm-think-provider-name', title: group.id }, group.id),
      React.createElement('span', { className: 'vsm-think-count' }, configurable.length + ' 个可配模型'),
      React.createElement('span', { className: 'vsm-think-headmeta' }, '已配置 ' + configured + ' / ' + configurable.length)),
    open && React.createElement('div', { className: 'vsm-think-body' },
      configurable.length > 0 && React.createElement('div', { className: 'vsm-think-colhead', 'aria-hidden': 'true' },
        React.createElement('span', null, '模型'),
        THINK_TIERS.map((tier) => React.createElement('span', { key: tier }, TIER_LABEL[tier]))),
      group.models.map((entry) => {
        const key = mapKeyOf(entry.provider, entry.model)
        return React.createElement(ThinkRow, {
          key,
          entry,
          value: map[key],
          disabled,
          onPick: (tier: ThinkTier, wire: string) => props.onPick(key, tier, wire),
        })
      })))
}

/** 映射区的渲染入参。 */
interface MapperProps {
  models: AiModelEntry[]
  map: ModelTierMap
  disabled: boolean
  expanded: ReadonlySet<string>
  onToggle: (id: string) => void
  onPick: (key: string, tier: ThinkTier, wire: string) => void
}

/**
 * 映射区：总进度 + 一列供应商卡片。
 * @author ddj 2026年12月14号
 * @param props 模型目录、当前映射、禁用态、折叠集合与回调
 * @returns 映射区元素
 */
function mapperBlock(props: MapperProps): React.ReactElement {
  const groups = groupByProvider(props.models)
  if (groups.length === 0) {
    return React.createElement('div', { className: 'vsm-mcp-empty' }, '正在读取模型目录…')
  }

  const configurable = props.models.filter((entry) => effortCount(entry) > 0)
  const configured = configurable.filter((entry) => props.map[mapKeyOf(entry.provider, entry.model)]).length

  return React.createElement('div', { className: 'vsm-think-mapper' },
    React.createElement('div', { className: 'vsm-think-meta' },
      React.createElement('span', null,
        groups.length + ' 个供应商 · ' + configured + ' / ' + configurable.length + ' 个可配模型已设映射'),
      React.createElement('span', null, '映射值是发给模型的实际档位')),
    groups.map((group) => React.createElement(ProviderCard, {
      key: group.id,
      group,
      map: props.map,
      disabled: props.disabled,
      open: props.expanded.has(group.id),
      onToggle: () => props.onToggle(group.id),
      onPick: props.onPick,
    })))
}

/**
 * 最近一次判决的 chips（没有记录时给一句话）。
 * @author ddj 2026年12月14号
 * @param last 最近一次判决
 * @returns chips 或空态文案
 */
function trailOf(last: ThinkTraceView | null): React.ReactElement {
  if (last === null) return React.createElement('span', { className: 'vsm-think-chip' }, '还没有调度记录')

  const parts = typeof last.parts === 'object' && last.parts !== null ? last.parts : {}
  return React.createElement(React.Fragment, null,
    React.createElement('code', { title: last.provider + '/' + last.model }, last.provider + '/' + last.model),
    React.createElement('span', { className: 'vsm-think-chip', title: partsText(parts) }, '分 ' + String(last.score)),
    React.createElement('span', { className: 'vsm-think-chip' }, '档 ' + TIER_LABEL[last.tier]),
    React.createElement('span', { className: 'vsm-think-chip' }, '来源 ' + (SRC_LABEL[last.src] ?? last.src)),
    React.createElement('span', { className: 'vsm-think-chip out' }, '→ 发送 ' + last.wire))
}

/**
 * 把原生控件交给 SettingRow：它的 children 契约是「任意可加 id 的控件」，而 createElement
 * 返回的是带具体属性表的元素，这里按契约收窄一次，免得每个控件都写一遍断言。
 * @author ddj 2026年12月14号
 * @param node 原生控件元素
 * @returns 符合 SettingRow children 契约的元素
 */
function rowControl(node: React.ReactElement): React.ReactElement<Record<string, unknown>> {
  return node as unknown as React.ReactElement<Record<string, unknown>>
}

/**
 * 评分配置编辑器：失焦或回车保存，空串表示用默认权重与阈值。
 * @author ddj 2026年12月14号
 * @param props 当前文本与禁用态
 * @returns 输入框元素
 */
function ScoreEditor(props: { value: string; disabled: boolean }): React.ReactElement {
  const [text, setText] = React.useState(props.value)
  React.useEffect(() => { setText(props.value) }, [props.value])
  const commit = (): void => {
    const next = text.trim()
    if (next !== props.value.trim()) void saveThinkExtra({ scoreText: next })
  }
  return React.createElement(Input, {
    type: 'text',
    value: text,
    disabled: props.disabled,
    placeholder: '{"bands":{"low":20,"high":60},"inherit":0.3}',
    title: 'JSON：weights / bands / inherit；留空用默认',
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => setText(event.target.value),
    onBlur: commit,
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') commit() },
  })
}

/**
 * 评估等待预算编辑器（毫秒，失焦或回车保存）。
 * @author ddj 2026年12月14号
 * @param props 当前值、禁用与保存回调
 * @returns 数字输入框元素
 */
function WaitEditor(props: { value: number; disabled: boolean; onSave: (ms: number) => void }): React.ReactElement {
  const [text, setText] = React.useState(String(props.value))
  React.useEffect(() => { setText(String(props.value)) }, [props.value])
  const commit = (): void => {
    const wait = Number(text)
    if (Number.isFinite(wait) && wait >= 200 && wait <= 10000 && Math.round(wait) !== props.value) {
      props.onSave(Math.round(wait))
      return
    }
    setText(String(props.value))
  }
  return React.createElement(Input, {
    type: 'number',
    min: 200,
    max: 10000,
    step: 100,
    value: text,
    disabled: props.disabled,
    title: '评估最多等多久；超时先按评分出档，结果到了在同轮下一步生效',
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => setText(event.target.value),
    onBlur: commit,
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') commit() },
  })
}

/**
 * 自动思考强度分组内容（挂在 VSCodeMode 设置「通用」页签里，组标题由 SettingGroup 给）。
 * @author ddj 2026年12月14号
 * @returns 分组内容元素
 */
export function ThinkingLevelSettings(): React.ReactElement {
  const state = React.useSyncExternalStore(subscribeThink, thinkSnapshot)
  const [overwrite, setOverwrite] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(() => new Set<string>())

  React.useEffect(() => {
    void loadThink()
    void refreshThinkStatus()
  }, [])

  const disabled = busy || state.status === 'loading'
  const pickTier = (key: string, tier: ThinkTier, wire: string): void => {
    void saveThinkMap(withTier(state.map, key, tier, wire))
  }
  const toggleProvider = (id: string): void => {
    setExpanded((old) => {
      const next = new Set(old)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const runAuto = (): void => {
    setBusy(true)
    void autoThinkMap(overwrite).finally(() => setBusy(false))
  }

  const toggle = rowControl(React.createElement('input', {
    type: 'checkbox',
    checked: state.enabled,
    disabled,
    onChange: () => { void setThinkEnabled(!state.enabled) },
  }))
  const trail = rowControl(React.createElement('div', { className: 'vsm-think-trail' },
    trailOf(state.last),
    React.createElement(Button, {
      variant: 'outline', size: 'sm', disabled, onClick: () => { void refreshThinkStatus() },
    }, '刷新')))
  const auto = rowControl(React.createElement('div', { className: 'vsm-think-trail' },
    React.createElement('label', { className: 'vsm-think-check' },
      React.createElement('input', {
        type: 'checkbox',
        checked: overwrite,
        disabled,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => setOverwrite(event.target.checked),
      }),
      '覆盖已有配置'),
    React.createElement(Button, {
      variant: 'primary', size: 'sm', disabled: disabled || state.models.length === 0, onClick: runAuto,
    }, busy ? '写入中…' : '自动配置')))

  return React.createElement(React.Fragment, null,
    React.createElement(SettingRow, {
      label: '自动切换',
      kind: 'switch',
      description: '关闭时不计算、不改写模型选择；开关即时生效，不用重启。',
      children: toggle,
    }),
    React.createElement(SettingRow, {
      label: '最近一次判决',
      kind: 'long',
      description: '发一条消息并让它跑一步工具后，这里显示实际发送的档位。',
      children: trail,
    }),
    React.createElement(SettingRow, {
      label: '一键自动配置',
      description: '按各模型声明的档位顺序取首/中/尾；两档模型的中档取较弱的那个。',
      children: auto,
    }),
    React.createElement(SettingRow, {
      label: 'AI 首轮评估',
      kind: 'switch',
      description: '用任务模型（设置 → AI 的任务档位）读一遍本轮提问，给 1–5 强度分再折算档位；失败或超时回落评分。',
      children: rowControl(React.createElement('input', {
        type: 'checkbox',
        checked: state.judge,
        disabled,
        onChange: () => { void saveThinkExtra({ judge: !state.judge }) },
      })),
    }),
    React.createElement(SettingRow, {
      label: '评估等待预算',
      kind: 'numeric',
      description: '超过这个时间先按评分出档，评估结果到了在同轮下一步生效。',
      children: rowControl(React.createElement(WaitEditor, {
        value: state.judgeWaitMs,
        disabled,
        onSave: (ms: number) => { void saveThinkExtra({ judgeWaitMs: ms }) },
      })),
    }),
    React.createElement(SettingRow, {
      label: '评分配置',
      kind: 'long',
      description: 'JSON：weights（各维上限）/ bands（低中高分界）/ inherit（跨轮继承比例）；留空用默认。',
      children: rowControl(React.createElement(ScoreEditor, {
        value: state.scoreText,
        disabled,
      })),
    }),
    mapperBlock({
      models: state.models,
      map: state.map,
      disabled,
      expanded,
      onToggle: toggleProvider,
      onPick: pickTier,
    }),
    React.createElement(SettingNotice, { message: state.notice }),
    React.createElement(SettingNotice, { message: state.error, error: true }))
}
