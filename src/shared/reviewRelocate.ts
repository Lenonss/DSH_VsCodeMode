/**
 * 官方差异块 AI 重新定位的共享契约：待定位块、定位结果与区域叠加。
 * 只放纯函数与类型，宿主校验和客户端显示共用同一套形状。
 * @author ddj 2026年12月16日
 */
import type { ReviewRegion } from './reviewRegions.js'

/** 交给 AI 确认位置的一个差异块（内容来自冻结的官方差异）。 */
export interface RelocateBlock {
  id: string
  oldLines: string[]
  newLines: string[]
  contextBefore: string[]
  contextAfter: string[]
  /** 官方记录里的原始新位置（1 起始行号，仅作参考）。 */
  newStart: number
}

/** AI 确认后的位置：当前文件中的 1 起始、左闭右开行号区间 [start, end)。 */
export interface RelocatePlacement {
  id: string
  start: number
  end: number
  reason?: string
}

/** 一次 AI 重新定位的归一结果：成功定位 / 确认不存在 / 无法确认。 */
export interface RelocateOutcome {
  placements: RelocatePlacement[]
  /** AI 明确确认已不在当前文件中的块 id。 */
  missing: string[]
  /** 模型未回答、回答不合法或校验未通过的块 id（不得当作已消失）。 */
  unresolved: string[]
  model?: string
}

/**
 * @author ddj 2026年12月16日
 * @description: 挑出需要 AI 确认位置的块：仍是待审、已定位失败且原因不是内容未就绪。
 * @param regions 当前行内区域
 * @returns 待定位块列表
 */
export function relocateTargets(regions: readonly ReviewRegion[]): RelocateBlock[] {
  const targets: RelocateBlock[] = []
  for (const region of regions) {
    if (region.status !== 'pending' || !region.stale) continue
    if (region.staleReason !== 'missing' && region.staleReason !== 'ambiguous') continue
    targets.push({
      id: region.id,
      oldLines: region.oldLines,
      newLines: region.newLines,
      contextBefore: region.contextBefore,
      contextAfter: region.contextAfter,
      newStart: region.newStart,
    })
  }
  return targets
}

/**
 * @author ddj 2026年12月16日
 * @description: 把 AI 确认的位置叠加到行内区域；只改仍是待审且失败的区域，其余原样保留。
 * @param regions 当前行内区域
 * @param placements AI 确认的位置（已由宿主校验）
 * @returns 新的行内区域列表
 */
export function applyPlacements(regions: readonly ReviewRegion[], placements: readonly RelocatePlacement[]): ReviewRegion[] {
  if (!placements.length) return regions.slice()
  const byId = new Map(placements.map((placement) => [placement.id, placement]))
  return regions.map((region) => {
    if (region.status !== 'pending' || !region.stale) return region
    const placement = byId.get(region.id)
    if (!placement) return region
    return { ...region, start: placement.start, end: placement.end, stale: false, staleReason: undefined, locatedBy: 'ai' as const }
  })
}
