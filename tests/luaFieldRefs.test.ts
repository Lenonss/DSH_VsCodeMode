/**
 * Lua 表字段声明引用兜底测试。
 *
 * 背景：内置 EmmyLua 0.25.1 在 `EventId.Common = { Key = 1 }` 这种嵌套表字面量字段
 * 声明处查询 references 只返回声明自身，从使用点查询才返回完整引用。兜底用工作区
 * 候选 + EmmyLua 语义确认补齐结果。
 * 作者 ddj 2026年12月17号
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  dropDeclRefs,
  includesDeclRef,
  isOnlySelfRefs,
  luaFieldDeclAt,
  mergeRefLocations,
  wordPositionsIn,
} from '../src/lsp/derive.js'
import { createLspServer } from '../src/lsp/server.js'
import { pathToFileUri } from '../src/lsp/uri.js'
import type { LspLocation } from '../src/shared/lsp.js'

const mockState = vi.hoisted(() => ({
  requests: [] as Array<{ method: string; params: any }>,
  refsHandler: null as null | ((uri: string, position: any, includeDeclaration: boolean) => unknown),
}))

vi.mock('../src/lsp/transport.js', () => ({
  spawnServer: vi.fn(() => ({ dispose() {}, stderr: () => '', onExit: null })),
}))
vi.mock('../src/lsp/client.js', () => ({
  createLspClient: vi.fn((_transport: unknown, events: { onReady?: (caps: object) => void }) => ({
    async initialize() {
      const caps = { definition: true, references: true }
      events.onReady?.(caps)
      return caps
    },
    notify() {},
    async request(method: string, params: unknown) {
      mockState.requests.push({ method, params })
      if (method === 'textDocument/references') {
        const p = params as { textDocument: { uri: string }; position: unknown; context?: { includeDeclaration?: boolean } }
        return mockState.refsHandler ? mockState.refsHandler(p.textDocument.uri, p.position, p.context?.includeDeclaration !== false) : []
      }
      return null
    },
    async shutdown() {},
  })),
}))

const EVENT_TEXT = [
  'EventId = {}',
  'EventId.Common = {',
  '    UserAchieveimentDataChanged = 10875, -- 用户成就数据变化',
  '}',
].join('\n')

const USAGE_TEXT = [
  'local first = EventId.Common.UserAchieveimentDataChanged',
  'local second = EventId.Common.UserAchieveimentDataChanged',
].join('\n')

const SELF_RANGE = { start: { line: 2, character: 4 }, end: { line: 2, character: 39 } }
const SELF_LOC: LspLocation = { uri: 'file:///D:/ws/EventId.lua', range: SELF_RANGE }
const USAGE0: LspLocation = { uri: 'file:///D:/ws/Usage.lua', range: { start: { line: 0, character: 29 }, end: { line: 0, character: 56 } } }
const USAGE1: LspLocation = { uri: 'file:///D:/ws/Usage.lua', range: { start: { line: 1, character: 30 }, end: { line: 1, character: 57 } } }

beforeEach(() => {
  mockState.requests.length = 0
  mockState.refsHandler = null
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('luaFieldDeclAt：只认表字面量字段声明', () => {
  it('识别 EventId.Common 内的字段声明键并返回标识符范围', () => {
    expect(luaFieldDeclAt(EVENT_TEXT, { line: 2, character: 10 })).toEqual({
      name: 'UserAchieveimentDataChanged',
      line: 2,
      start: 4,
      end: 31,
    })
  })

  it('使用点、普通赋值与表外声明不识别', () => {
    const text = [
      'local value = EventId.Common.UserAchieveimentDataChanged',
      'local Foo = 1',
      'Foo = 2',
      'local t = { Foo = 3 }',
    ].join('\n')
    expect(luaFieldDeclAt(text, { line: 0, character: 40 })).toBeNull()
    expect(luaFieldDeclAt(text, { line: 1, character: 8 })).toBeNull()
    expect(luaFieldDeclAt(text, { line: 2, character: 2 })).toBeNull()
    // 表头与字段写在同一行、前面不是纯空白 → 不当作字段声明
    expect(luaFieldDeclAt(text, { line: 3, character: 14 })).toBeNull()
  })

  it('超过 100 行仍未找到表头 → 不识别', () => {
    const lines = ['EventId.Common = {']
    for (let i = 0; i < 103; i++) lines.push('    Padding = ' + i + ',')
    const target = lines.length - 1
    const text = lines.join('\n')
    expect(luaFieldDeclAt(text, { line: target, character: 8 })).toBeNull()
  })
})

describe('引用结果辅助纯函数', () => {
  it('isOnlySelfRefs：空结果或全部落在当前文档查询位置内才算自我命中', () => {
    const pos = { line: 2, character: 30 }
    expect(isOnlySelfRefs([], SELF_LOC.uri, pos)).toBe(true)
    expect(isOnlySelfRefs([SELF_LOC], SELF_LOC.uri, pos)).toBe(true)
    expect(isOnlySelfRefs([SELF_LOC, USAGE0], SELF_LOC.uri, pos)).toBe(false)
    expect(isOnlySelfRefs([{ ...SELF_LOC, range: { start: { line: 2, character: 35 }, end: { line: 2, character: 39 } } }], SELF_LOC.uri, pos)).toBe(false)
  })

  it('includesDeclRef 与 dropDeclRefs 只认目标声明位置', () => {
    const decl = { name: 'UserAchieveimentDataChanged', line: 2, start: 4, end: 31 }
    expect(includesDeclRef([SELF_LOC, USAGE0], SELF_LOC.uri, decl)).toBe(true)
    expect(includesDeclRef([USAGE0, USAGE1], SELF_LOC.uri, decl)).toBe(false)
    expect(dropDeclRefs([SELF_LOC, USAGE0, USAGE1], SELF_LOC.uri, decl)).toEqual([USAGE0, USAGE1])
  })

  it('mergeRefLocations 按文档和范围去重并保留首次出现顺序', () => {
    const merged = mergeRefLocations([[SELF_LOC, USAGE0], [SELF_LOC, USAGE1, USAGE0]])
    expect(merged).toEqual([SELF_LOC, USAGE0, USAGE1])
  })

  it('wordPositionsIn 返回词尾位置并受上限控制', () => {
    const pos = wordPositionsIn(USAGE_TEXT, 'UserAchieveimentDataChanged', 10)
    expect(pos).toEqual([
      { line: 0, character: 55 },
      { line: 1, character: 56 },
    ])
    expect(wordPositionsIn(USAGE_TEXT, 'Achieveiment', 10)).toEqual([])
    expect(wordPositionsIn(USAGE_TEXT, 'UserAchieveimentDataChanged', 1)).toEqual([{ line: 0, character: 55 }])
  })
})

describe('LSP server references：表字段声明引用兜底', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'edrv-lua-refs-'))
    writeFileSync(join(dir, 'EventId.lua'), EVENT_TEXT)
    writeFileSync(join(dir, 'Usage.lua'), USAGE_TEXT)
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('声明处只返回自身时，用候选语义确认补齐全部引用并按 includeDeclaration 过滤', async () => {
    const eventUri = pathToFileUri(join(dir, 'EventId.lua'))
    const usageUri = pathToFileUri(join(dir, 'Usage.lua'))
    const self: LspLocation = { uri: eventUri, range: SELF_RANGE }
    const usage0: LspLocation = { ...USAGE0, uri: usageUri }
    const usage1: LspLocation = { ...USAGE1, uri: usageUri }
    mockState.refsHandler = (uri) => {
      if (uri === eventUri) return [self]
      if (uri === usageUri) return [self, usage0, usage1]
      return []
    }

    const server = createLspServer({ languageId: 'lua', kind: 'bundled', argv: ['lua'], ready: true }, dir, 'lua')
    try {
      server.sync('EventId.lua', EVENT_TEXT, 1)
      await server.start()
      const all = await server.references('EventId.lua', 2, 10, true)
      expect(all).toHaveLength(3)
      expect(all.map((loc) => `${loc.uri}:${loc.range.start.line}:${loc.range.start.character}`)).toEqual([
        `${eventUri}:2:4`,
        `${usageUri}:0:29`,
        `${usageUri}:1:30`,
      ])
      const withoutDecl = await server.references('EventId.lua', 2, 10, false)
      expect(withoutDecl.map((loc) => `${loc.uri}:${loc.range.start.line}`)).toEqual([
        `${usageUri}:0`,
        `${usageUri}:1`,
      ])
    } finally {
      await server.dispose()
    }
  })

  it('从使用点查询已有完整引用时不走兜底（只发一次 references 请求）', async () => {
    const eventUri = pathToFileUri(join(dir, 'EventId.lua'))
    const usageUri = pathToFileUri(join(dir, 'Usage.lua'))
    const self: LspLocation = { uri: eventUri, range: SELF_RANGE }
    const usage0: LspLocation = { ...USAGE0, uri: usageUri }
    mockState.refsHandler = () => [self, usage0]

    const server = createLspServer({ languageId: 'lua', kind: 'bundled', argv: ['lua'], ready: true }, dir, 'lua')
    try {
      server.sync('EventId.lua', EVENT_TEXT, 1)
      server.sync('Usage.lua', USAGE_TEXT, 1)
      await server.start()
      const result = await server.references('Usage.lua', 0, 30, true)
      expect(result).toHaveLength(2)
      expect(mockState.requests.filter((r) => r.method === 'textDocument/references')).toHaveLength(1)
    } finally {
      await server.dispose()
    }
  })
})
