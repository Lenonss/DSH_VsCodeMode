/**
 * AI 重新定位官方差异块：请求挑选 / 输出校验 / 区域叠加 / 任务调用。
 * @author ddj 2026年12月16日
 */
import { describe, expect, it } from 'vitest'
import { applyPlacements, relocateTargets } from '../src/shared/reviewRelocate.js'
import type { RelocateBlock, RelocateInput } from '../src/ai/reviewRelocate.js'
import { normalizeRelocate, relocatePromptOf, relocateReview } from '../src/ai/reviewRelocate.js'
import { reviewRegions } from '../src/shared/reviewRegions.js'
import type { OfficialDiff } from '../src/shared/review.js'
import type { Ctx } from '../src/store.js'
import type { AiConfigView } from '../src/shared/ai.js'
import type { LlmRuntimeLike } from '../src/ai/llmTypes.js'

const diff: OfficialDiff = {
  kind: 'text', path: 'a', display: 'a', before: true, after: true, coarse: false,
  hunks: [{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 3, lines: [' head', '-old', '+new', ' tail'] }],
}
const block = reviewRegions(diff, 'r', [], 'head\nnew\ntail')[0]
function inputOf(over: Partial<RelocateInput> = {}): RelocateInput {
  const target: RelocateBlock = {
    id: block.id, oldLines: block.oldLines, newLines: block.newLines,
    contextBefore: block.contextBefore, contextAfter: block.contextAfter, newStart: block.newStart,
  }
  return { path: 'a.txt', content: 'head\nnew\ntail', blocks: [target], ...over }
}

describe('relocateTargets', () => {
  it('只挑仍是待审且 missing/ambiguous 的块', () => {
    const located = reviewRegions(diff, 'r', [], 'head\nnew\ntail')
    expect(relocateTargets(located)).toEqual([])
    const missing = reviewRegions(diff, 'r', [], 'head\nchanged\ntail')
    expect(missing[0].staleReason).toBe('missing')
    expect(relocateTargets(missing)).toHaveLength(1)
    expect(relocateTargets(missing)[0].id).toBe(block.id)
    const ambiguous = reviewRegions(diff, 'r', [], 'head\nnew\ntail\nhead\nnew\ntail')
    expect(ambiguous[0].staleReason).toBe('ambiguous')
    expect(relocateTargets(ambiguous)).toHaveLength(1)
  })

  it('内容未就绪、已判定或其他状态的块不送 AI', () => {
    expect(relocateTargets(reviewRegions(diff, 'r', [], null))).toEqual([])
    const decided = reviewRegions(diff, 'r', [{ id: block.id, decision: 'accepted' }], 'head\nchanged\ntail')
    expect(decided[0].status).toBe('accepted')
    expect(relocateTargets(decided)).toEqual([])
  })
})

describe('normalizeRelocate', () => {
  it('接受起点原文一致的合法位置，保留理由', () => {
    const result = normalizeRelocate({
      results: [{ id: block.id, status: 'found', startLine: 2, endLine: 3, quote: 'new', reason: '原块未变' }],
    }, inputOf())
    expect(result.placements).toEqual([{ id: block.id, start: 2, end: 3, reason: '原块未变' }])
    expect(result.missing).toEqual([])
    expect(result.unresolved).toEqual([])
  })

  it('起点原文不符或越界的位置不采用，记为无法确认', () => {
    const wrongQuote = normalizeRelocate({
      results: [{ id: block.id, status: 'found', startLine: 2, endLine: 3, quote: 'other' }],
    }, inputOf())
    expect(wrongQuote.placements).toEqual([])
    expect(wrongQuote.unresolved).toEqual([block.id])

    const outOfRange = normalizeRelocate({
      results: [{ id: block.id, status: 'found', startLine: 9, endLine: 10, quote: 'new' }],
    }, inputOf())
    expect(outOfRange.placements).toEqual([])
    expect(outOfRange.unresolved).toEqual([block.id])
  })

  it('missing 才是确认不存在；unsure、遗漏与未知 id 都不算', () => {
    const missing = normalizeRelocate({ results: [{ id: block.id, status: 'missing', reason: '已还原' }] }, inputOf())
    expect(missing.missing).toEqual([block.id])
    expect(missing.placements).toEqual([])
    const unsure = normalizeRelocate({ results: [{ id: block.id, status: 'unsure' }] }, inputOf())
    expect(unsure.missing).toEqual([])
    expect(unsure.unresolved).toEqual([block.id])
    const omitted = normalizeRelocate({ results: [] }, inputOf())
    expect(omitted.unresolved).toEqual([block.id])
    const extra = normalizeRelocate({ results: [{ id: 'unknown', status: 'found', startLine: 1, endLine: 2, quote: 'head' }] }, inputOf())
    expect(extra.placements).toEqual([])
    expect(extra.unresolved).toEqual([block.id])
  })

  it('纯删除块用零长度区间和插入点原文确认', () => {
    const deleted: OfficialDiff = {
      ...diff,
      hunks: [{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 2, lines: [' head', '-old', ' tail'] }],
    }
    const region = reviewRegions(deleted, 'r', [], 'head\ntail')[0]
    expect(region.newLines).toEqual([])
    const input: RelocateInput = {
      path: 'a.txt', content: 'head\ntail',
      blocks: [{ id: region.id, oldLines: region.oldLines, newLines: [], contextBefore: region.contextBefore, contextAfter: region.contextAfter, newStart: region.newStart }],
    }
    expect(normalizeRelocate({ results: [{ id: region.id, status: 'found', startLine: 2, endLine: 2, quote: 'tail' }] }, input).placements)
      .toEqual([{ id: region.id, start: 2, end: 2 }])
    expect(normalizeRelocate({ results: [{ id: region.id, status: 'found', startLine: 2, endLine: 3, quote: 'tail' }] }, input).unresolved)
      .toEqual([region.id])
    expect(normalizeRelocate({ results: [{ id: region.id, status: 'found', startLine: 2, endLine: 2, quote: 'head' }] }, input).unresolved)
      .toEqual([region.id])
  })
})

describe('applyPlacements', () => {
  it('把 AI 位置叠加成可定位区域，其余待审块保持原样', () => {
    const regions = reviewRegions(diff, 'r', [], 'head\nchanged\ntail')
    expect(regions[0].stale).toBe(true)
    const applied = applyPlacements(regions, [{ id: block.id, start: 2, end: 3 }])
    expect(applied[0]).toMatchObject({ start: 2, end: 3, stale: false, locatedBy: 'ai' })
    expect(applied[0].staleReason).toBeUndefined()
    expect(regions[0].stale).toBe(true)
    expect(applyPlacements(regions, [])).toEqual(regions)
    expect(applyPlacements(regions, [{ id: 'other', start: 2, end: 3 }])[0].stale).toBe(true)
  })
})

describe('relocatePromptOf 与 relocateReview', () => {
  it('提示里带行号全文和待定位块', () => {
    const prompt = relocatePromptOf(inputOf())
    expect(prompt).toContain('1 | head')
    expect(prompt).toContain('2 | new')
    expect(prompt).toContain('id=' + block.id)
    expect(prompt).toContain('+ new')
  })

  it('输入不合法或文件过大时不请求模型', async () => {
    const ctx = {} as Ctx
    const cfg: AiConfigView = { enabled: false, provider: 'p', model: 'm', effort: '' }
    expect((await relocateReview(ctx, cfg, inputOf({ blocks: [] }))).ok).toBe(false)
    const huge = await relocateReview(ctx, cfg, inputOf({ content: 'x'.repeat(300_000) }))
    expect(huge.ok).toBe(false)
    if (!huge.ok) expect(huge.error).toContain('上限')
  })

  it('经统一任务层调用并归一结果', async () => {
    const text = JSON.stringify({ results: [{ id: block.id, status: 'found', startLine: 2, endLine: 3, quote: 'new' }] })
    const llm = {
      listProviders: () => [{ id: 'p', name: 'P' }],
      listModels: async () => [{ provider: 'p', id: 'm', name: 'M' }],
      resolveModelInfo: async () => ({ provider: 'p', id: 'm', name: 'M' }),
      stream: () => (async function* () {
        yield { type: 'text-delta', index: 0, text }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })(),
    } as unknown as LlmRuntimeLike
    const ctx = { get: (name: string) => (name === 'llm' ? llm : undefined) } as unknown as Ctx
    const cfg: AiConfigView = { enabled: false, provider: 'p', model: 'm', effort: '' }
    const result = await relocateReview(ctx, cfg, inputOf(), 'session-1')
    expect(result).toEqual({
      ok: true,
      value: { placements: [{ id: block.id, start: 2, end: 3 }], missing: [], unresolved: [], model: 'p/m' },
    })
  })
})
