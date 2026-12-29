/**
 * dsh-vscode-mode host — 计划页修复 RPC：开关读写与打包失败后的修复入口。
 * @author ddj 2026年12月29号
 */
import type { RpcHandlerMap } from './shared/rpc.js'
import type { Ctx } from './store.js'
import type { OpenSettingsHandle } from './fileOpenSettings.js'
import type { RepairOutcome } from './planPageRepair.js'
import { resolveScope } from './registry.js'
import { planRuntimeAssets } from './planAutoPage.js'
import { wrapAuthoredHtml } from './planPageShell.js'

/** 修复 RPC 依赖。 */
export interface PlanRepairRpcDeps {
  ctx: Ctx
  settings: Pick<OpenSettingsHandle, 'planRepair' | 'planRepairUpdate'>
  repair: (args: { cwd: string; pagePath: string; error: string; sessionId?: string; manual?: boolean }) => Promise<RepairOutcome>
}

/**
 * 构造计划页修复相关 handlers（开关读写 + 修复入口）。
 * @author ddj 2026年12月29号
 * @param deps 依赖（ctx / 设置 / 修复服务）
 * @returns handlers
 */
export function createRepairRpc(deps: PlanRepairRpcDeps): { handlers: Partial<RpcHandlerMap> } {
  const handlers: Partial<RpcHandlerMap> = {
    'edrv.planRepair.configGet': async () => ({ ok: true, enabled: deps.settings.planRepair() }),
    'edrv.planRepair.configUpdate': async (args) => ({
      ok: true,
      enabled: await deps.settings.planRepairUpdate(args.enabled === true),
    }),
    'edrv.planPage.repair': async (args) => {
      const sc = await resolveScope(deps.ctx, args.sessionId)
      if ('err' in sc) return { ok: false, error: sc.err }
      const manual = args.manual === true
      // 自动修复受开关控制；手动重试不受开关影响，只试一次（由服务按 manual 限制）。
      if (!manual && !deps.settings.planRepair()) return { ok: false, error: '自动修复已关闭' }
      const outcome = await deps.repair({
        cwd: sc.cwd,
        pagePath: String(args.path ?? ''),
        error: String(args.error ?? ''),
        sessionId: args.sessionId,
        manual,
      })
      if (!outcome.ok) return { ok: false, error: outcome.error }
      try {
        const assets = await planRuntimeAssets()
        return { ok: true, html: wrapAuthoredHtml(outcome.html, assets.shell, assets), backup: outcome.backup }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
  }
  return { handlers }
}
