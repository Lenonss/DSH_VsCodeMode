/**
 * 评分与分档的单测：配置解析、权重打分、阈值、AI 分折算、跨轮继承。
 * @author ddj 2026年12月14号
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BANDS, DEFAULT_WEIGHTS, inheritScore, judgeTierOf, parseScoreConfig,
  scoreFeatures, tierOfScore,
} from '../src/shared/thinkScore.js'
import type { ThinkFeatures } from '../src/shared/thinkFeatures.js'

/** 造一份零特征。 */
function feat(overrides: Partial<ThinkFeatures> = {}): ThinkFeatures {
  return {
    promptChars: 0, intents: [], demands: 0, toolCount: 0, simpleRatio: 1,
    writeCount: 0, cmdCount: 0, fileKinds: [], languages: [], dirRoots: [],
    skills: [], mcpServers: [], mcpWrites: 0, failed: 0, contextRatio: 0,
    turn: 1, repeated: 0, ...overrides,
  }
}

describe('parseScoreConfig', () => {
  it('空值与非法 JSON 回落默认', () => {
    expect(parseScoreConfig('')).toEqual({ weights: DEFAULT_WEIGHTS, bands: DEFAULT_BANDS, inherit: 0.3 })
    expect(parseScoreConfig('{oops')).toEqual({ weights: DEFAULT_WEIGHTS, bands: DEFAULT_BANDS, inherit: 0.3 })
    expect(parseScoreConfig(undefined).weights.files).toBe(DEFAULT_WEIGHTS.files)
  })

  it('只覆盖给出的字段', () => {
    const cfg = parseScoreConfig('{"weights":{"files":30},"bands":{"low":30,"high":80}}')
    expect(cfg.weights.files).toBe(30)
    expect(cfg.weights.tools).toBe(DEFAULT_WEIGHTS.tools)
    expect(cfg.bands).toEqual({ low: 30, high: 80 })
  })

  it('阈值写反时自动排序，继承比例夹到 0–1', () => {
    const cfg = parseScoreConfig('{"bands":{"low":70,"high":40},"inherit":5}')
    expect(cfg.bands).toEqual({ low: 40, high: 70 })
    expect(cfg.inherit).toBe(1)
  })
})

describe('scoreFeatures', () => {
  it('纯问答不加分', () => {
    const { total } = scoreFeatures(feat({ promptChars: 12, turn: 1 }))
    expect(total).toBeLessThan(DEFAULT_BANDS.low)
  })

  it('短问题加普通意图判低档', () => {
    const { total } = scoreFeatures(feat({ promptChars: 80, intents: ['explain'], turn: 1 }))
    expect(tierOfScore(total)).toBe('low')
  })

  it('跨文件重构拿高档', () => {
    const { total, parts } = scoreFeatures(feat({
      promptChars: 800, intents: ['refactor', 'fix'], demands: 2,
      toolCount: 8, simpleRatio: 0.2, writeCount: 3, cmdCount: 2,
      fileKinds: ['cs', 'lua', 'json', 'md'], languages: ['csharp', 'lua'],
      dirRoots: ['D:/Work', 'D:/Work2'], skills: ['svn-workflow'],
      mcpServers: ['unityMCP', 'codegraph'], mcpWrites: 2,
      contextRatio: 0.6, turn: 4, repeated: 2,
    }))
    expect(total).toBeGreaterThanOrEqual(DEFAULT_BANDS.high)
    expect(tierOfScore(total)).toBe('high')
    expect(parts.files).toBeGreaterThan(0)
  })

  it('只有工具量也能升到中档', () => {
    const { total } = scoreFeatures(feat({ toolCount: 12, simpleRatio: 0.2, writeCount: 1, cmdCount: 2 }))
    expect(tierOfScore(total)).toBe('mid')
  })
})

describe('tierOfScore', () => {
  it('按阈值切三段', () => {
    expect(tierOfScore(0)).toBe('low')
    expect(tierOfScore(19)).toBe('low')
    expect(tierOfScore(20)).toBe('mid')
    expect(tierOfScore(59)).toBe('mid')
    expect(tierOfScore(60)).toBe('high')
  })

  it('自定义阈值生效', () => {
    expect(tierOfScore(30, { low: 31, high: 90 })).toBe('low')
  })
})

describe('judgeTierOf', () => {
  it('1–5 折算三档，越界夹取', () => {
    expect(judgeTierOf(1)).toBe('low')
    expect(judgeTierOf(2)).toBe('low')
    expect(judgeTierOf(3)).toBe('mid')
    expect(judgeTierOf(4)).toBe('high')
    expect(judgeTierOf(5)).toBe('high')
    expect(judgeTierOf(9)).toBe('high')
  })

  it('非法值返回 null', () => {
    expect(judgeTierOf('abc')).toBeNull()
    expect(judgeTierOf(undefined)).toBeNull()
  })
})

describe('inheritScore', () => {
  it('上一轮分数按比例衰减', () => {
    expect(inheritScore(80, 0.3)).toBe(24)
    expect(inheritScore(0, 0.3)).toBe(0)
    expect(inheritScore(50, 2)).toBe(50)
  })
})
