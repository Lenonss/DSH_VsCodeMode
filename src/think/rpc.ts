/**
 * dsh-vscode-mode host — edrv.think.* RPC handlers。
 *
 * configGet/configUpdate 读写自动思考强度设置；autoMap 按模型目录一键生成三档映射
 * 并落盘；status 回报开关与最近一次判决（设置页预览与验收取证用）。
 * 映射表在写入前统一归一：非法 JSON 直接拒绝，不把坏配置写进磁盘。
 * @author ddj 2026年12月14号
 */
import type { RpcHandlerMap } from '../shared/rpc.js'
import type { AiDirectoryView } from '../shared/ai.js'
import type { PluginThinkSettings, ThinkConfigPatch } from '../fileOpenSettings.js'
import { parseTierMap, serializeMap, type ModelTierMap } from '../shared/thinkingLevel.js'
import { buildAutoMap } from './autoMap.js'
import { lastThinkTrace } from './apply.js'

/** 设置读写面（由 index.ts 桥接 setupOpenSettings）。 */
export interface ThinkSettingsPort {
  think: () => PluginThinkSettings
  thinkUpdate: (patch: ThinkConfigPatch, expectedRevision?: number) => Promise<PluginThinkSettings>
}

/** RPC 依赖。 */
export interface ThinkRpcDeps {
  settings: ThinkSettingsPort
  /** 读模型目录（复用 edrv.ai.models 的实现）。 */
  models: () => Promise<AiDirectoryView>
}

/** 设置视图（client 渲染用）。 */
function viewOf(view: PluginThinkSettings): {
  ok: true
  enabled: boolean
  mapText: string
  map: ModelTierMap
  scoreText: string
  judge: boolean
  judgeWaitMs: number
} {
  return {
    ok: true,
    enabled: view.enabled === true,
    mapText: view.mapText,
    map: parseTierMap(view.mapText),
    scoreText: view.scoreText ?? '',
    judge: view.judge === true,
    judgeWaitMs: view.judgeWaitMs ?? 0,
  }
}

/**
 * 归一写入补丁：只接受布尔与 JSON 文本，非法映射表整条拒绝。
 * @author ddj 2026年12月14号
 * @param args 客户端入参
 * @returns 补丁，或错误文案
 */
function patchOf(args: unknown): { patch: ThinkConfigPatch } | { error: string } {
  if (typeof args !== 'object' || args === null) return { patch: {} }
  const record = args as { enabled?: unknown; mapText?: unknown; scoreText?: unknown; judge?: unknown; judgeWaitMs?: unknown }
  const patch: ThinkConfigPatch = {}
  if (typeof record.enabled === 'boolean') patch.enabled = record.enabled
  if (typeof record.judge === 'boolean') patch.judge = record.judge
  if (record.judgeWaitMs !== undefined) {
    const wait = Number(record.judgeWaitMs)
    if (!Number.isFinite(wait) || wait < 200 || wait > 10000) return { error: '评估等待预算必须是 200–10000 的毫秒数' }
    patch.judgeWaitMs = Math.round(wait)
  }
  if (record.scoreText !== undefined) {
    if (typeof record.scoreText !== 'string') return { error: '评分配置必须是字符串' }
    if (record.scoreText.trim() !== '') {
      try {
        JSON.parse(record.scoreText)
      } catch {
        return { error: '评分配置不是合法 JSON' }
      }
    }
    patch.scoreText = record.scoreText.trim()
  }
  if (record.mapText !== undefined) {
    if (typeof record.mapText !== 'string') return { error: '映射表必须是字符串' }
    if (record.mapText.trim() !== '') {
      const parsed = parseTierMap(record.mapText)
      if (Object.keys(parsed).length === 0) return { error: '映射表不是合法 JSON，或条目缺少 low/mid/high' }
      patch.mapText = serializeMap(parsed)
    } else {
      patch.mapText = ''
    }
  }
  return { patch }
}

/**
 * 构造 edrv.think.* handlers。
 * @author ddj 2026年12月14号
 * @param deps 依赖（设置端口与模型目录读取）
 * @returns handlers
 */
export function createThinkRpc(deps: ThinkRpcDeps): { handlers: Partial<RpcHandlerMap> } {
  const handlers: Partial<RpcHandlerMap> = {
    'edrv.think.configGet': async () => viewOf(deps.settings.think()),
    'edrv.think.configUpdate': async (args) => {
      const result = patchOf(args)
      if ('error' in result) return { ok: false, error: result.error }
      return viewOf(await deps.settings.thinkUpdate(result.patch))
    },
    'edrv.think.autoMap': async (args) => {
      const overwrite = typeof args === 'object' && args !== null && (args as { overwrite?: unknown }).overwrite === true
      const dir = await deps.models()
      const current = parseTierMap(deps.settings.think().mapText)
      const built = buildAutoMap(dir, current, overwrite)
      const saved = await deps.settings.thinkUpdate({ mapText: built.text })
      return { ok: true, ...built, enabled: saved.enabled === true }
    },
    'edrv.think.status': async () => ({
      ok: true,
      enabled: deps.settings.think().enabled === true,
      last: lastThinkTrace(),
    }),
  }
  return { handlers }
}
