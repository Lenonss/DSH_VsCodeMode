/**
 * dsh-vscode-mode host — 一键自动配置三档映射。
 *
 * 输入是已有的模型目录（`edrv.ai.models`），输出是新的映射表文本：
 * 每个声明了思考档位的模型按顺序取首/中/尾三档；已有配置默认保留，
 * 要覆盖必须显式传参（避免手调过的映射被一次点击抹掉）。
 * @author ddj 2026年12月14号
 */
import type { AiDirectoryView } from '../shared/ai.js'
import {
  autoTierMap, serializeMap, type AutoTierInput, type ModelTierMap,
} from '../shared/thinkingLevel.js'

/** 一次自动配置的结果。 */
export interface AutoMapResult {
  /** 新的映射表文本（可直接写入设置字段）。 */
  text: string
  /** 合并后的映射表。 */
  map: ModelTierMap
  /** 本次补上的模型数。 */
  added: number
  /** 已有配置被保留的模型数。 */
  kept: number
  /** 目录里没有思考档位、因而被跳过的模型数。 */
  skipped: number
}

/**
 * 由模型目录生成三档映射，并与现有配置合并。
 * @author ddj 2026年12月14号
 * @param dir 模型目录
 * @param current 现有映射表
 * @param overwrite 是否覆盖已有条目
 * @returns 合并结果与计数
 */
export function buildAutoMap(dir: AiDirectoryView, current: ModelTierMap, overwrite: boolean): AutoMapResult {
  const inputs: AutoTierInput[] = []
  let total = 0
  for (const provider of dir.providers ?? []) {
    for (const entry of provider.models ?? []) {
      total += 1
      inputs.push({ provider: entry.provider, model: entry.model, efforts: entry.efforts ?? [] })
    }
  }

  const generated = autoTierMap(inputs)
  const map: ModelTierMap = { ...current }
  let added = 0
  let kept = 0
  for (const [key, entry] of Object.entries(generated)) {
    if (map[key] !== undefined && !overwrite) {
      kept += 1
      continue
    }
    map[key] = entry
    added += 1
  }

  return { text: serializeMap(map), map, added, kept, skipped: total - Object.keys(generated).length }
}
