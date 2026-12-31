import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('../src/client/openReceipt.js', () => ({ requestOpen: vi.fn().mockResolvedValue(true) }))
import { requestOpen } from '../src/client/openReceipt.js'
import { installResultTab } from '../src/client/htmlResult/resultBridge.js'
import { createResultFeed, resultDocumentOf, resultMessageOf, resultPageVerified, resultPayloadOf, type ResultEntry, type ResultWindow } from '../src/client/htmlResult/resultDocument.js'
afterEach(() => { vi.clearAllMocks() })

/** 构造一条结果页工具回执 JSON 文本。 */
function payloadText(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    ok: true,
    pagePath: 'results/demo/result.html',
    absolutePath: '/work/results/demo/result.html',
    title: '示例结果',
    hint: '可在页面里回复',
    ...overrides,
  })
}

/** 构造一条事件窗口条目。 */
function entry(seq: number, type: string, data: unknown): ResultEntry {
  return { type: 'event', event: { type, seq, data } }
}

/** 构造一次工具调用事件。 */
function callEntry(seq: number, id: string, name = 'html_result_page'): ResultEntry {
  return entry(seq, 'tool/call', { callId: id, name, arguments: '{}' })
}

/** 构造一次工具结果事件。 */
function resultEntry(seq: number, id: string, text: string, isError = false, extra: Record<string, unknown> = {}): ResultEntry {
  return entry(seq, 'tool/result', {
    ...extra,
    message: { toolCallId: id, isError, content: [{ type: 'text', text }] },
  })
}

/** 构造事件窗口快照。 */
function windowOf(revision: number, entries: ResultEntry[], kind = 'append'): ResultWindow {
  return { revision, entries, change: { kind, entries } }
}

describe('resultPayloadOf', () => {
  it('解析成功的工具回执并保留可选字段', () => {
    expect(resultPayloadOf(payloadText())).toEqual({
      pagePath: 'results/demo/result.html',
      absolutePath: '/work/results/demo/result.html',
      title: '示例结果',
    })
    expect(resultPayloadOf(JSON.stringify({ ok: true, pagePath: 'results/a/result.html' }))).toEqual({
      pagePath: 'results/a/result.html',
    })
  })

  it('失败回执、缺路径与畸形 JSON 返回 null', () => {
    expect(resultPayloadOf(JSON.stringify({ ok: false, error: '生成失败' }))).toBeNull()
    expect(resultPayloadOf(JSON.stringify({ ok: true, pagePath: '' }))).toBeNull()
    expect(resultPayloadOf('not json')).toBeNull()
    expect(resultPayloadOf('')).toBeNull()
    expect(resultPayloadOf(null)).toBeNull()
  })
})

describe('resultDocumentOf', () => {
  it('生成带编码地址的结果页文档', () => {
    const document = resultDocumentOf('s/1', 'c:2', { pagePath: 'results/a/result.html', title: '验收结果' })
    expect(document).toEqual({
      address: 'html-result://s%2F1/c%3A2',
      title: '验收结果',
      htmlPath: 'results/a/result.html',
    })
  })

  it('缺标题时用默认标题，非法输入返回 null', () => {
    expect(resultDocumentOf('s', 'c', { pagePath: 'results/a/result.html' })?.title).toBe('结果页')
    expect(resultDocumentOf('', 'c', { pagePath: 'results/a/result.html' })).toBeNull()
    expect(resultDocumentOf('s', '', { pagePath: 'results/a/result.html' })).toBeNull()
    expect(resultDocumentOf('s', 'c', null)).toBeNull()
    expect(resultDocumentOf('s', 'c', { pagePath: '   ' })).toBeNull()
  })
})

describe('createResultFeed', () => {
  it('baseline 历史回放不产出，live 追加的工具调用与结果产出一次', () => {
    const feed = createResultFeed('s')
    expect(feed.consume(windowOf(0, [callEntry(1, 'old'), resultEntry(2, 'old', payloadText())], 'replace'))).toEqual([])
    expect(feed.consume(windowOf(1, [callEntry(3, 'c1'), resultEntry(4, 'c1', payloadText())]))).toEqual([{
      address: 'html-result://s/c1',
      title: '示例结果',
      htmlPath: 'results/demo/result.html',
    }])
    expect(feed.consume(windowOf(1, [callEntry(3, 'c1'), resultEntry(4, 'c1', payloadText())]))).toEqual([])
  })

  it('同一调用重复出现结果时去重', () => {
    const feed = createResultFeed('s')
    feed.consume(windowOf(0, [], 'replace'))
    expect(feed.consume(windowOf(1, [callEntry(1, 'c1'), resultEntry(2, 'c1', payloadText())]))).toHaveLength(1)
    expect(feed.consume(windowOf(2, [callEntry(3, 'c1'), resultEntry(4, 'c1', payloadText())]))).toEqual([])
  })

  it('失败结果、带 data.error、其他工具或失败回执不产出', () => {
    const feed = createResultFeed('s')
    feed.consume(windowOf(0, [], 'replace'))
    expect(feed.consume(windowOf(1, [
      callEntry(1, 'err'), resultEntry(2, 'err', payloadText(), true),
      callEntry(3, 'dataerr'), resultEntry(4, 'dataerr', payloadText(), false, { error: 'boom' }),
      callEntry(5, 'other', 'write'), resultEntry(6, 'other', payloadText()),
      callEntry(7, 'bad'), resultEntry(8, 'bad', JSON.stringify({ ok: false, error: '生成失败' })),
    ]))).toEqual([])
  })

  it('baseline 里尚未完成的调用可接住后续 live 结果', () => {
    const feed = createResultFeed('s')
    expect(feed.consume(windowOf(0, [callEntry(1, 'running')], 'replace'))).toEqual([])
    expect(feed.consume(windowOf(1, [resultEntry(2, 'running', payloadText())]))).toHaveLength(1)
  })

  it('run_code 内的 PTC 派发结果也能打开，历史与失败不产出', () => {
    const ptc = (seq: number, id: string, isError = false, name = 'html_result_page'): ResultEntry => entry(seq, 'tool/ptc-dispatch', {
      subCallId: id,
      name,
      arguments: {},
      isError,
      content: [{ type: 'text', text: payloadText() }],
    })
    const feed = createResultFeed('s')
    expect(feed.consume(windowOf(0, [ptc(1, 'old')], 'replace'))).toEqual([])
    expect(feed.consume(windowOf(1, [ptc(2, 'c1')]))).toEqual([{
      address: 'html-result://s/c1',
      title: '示例结果',
      htmlPath: 'results/demo/result.html',
    }])
    expect(feed.consume(windowOf(2, [ptc(3, 'c1')]))).toEqual([])
    expect(feed.consume(windowOf(3, [ptc(4, 'bad', true), ptc(5, 'other', false, 'write')]))).toEqual([])
  })
})

describe('resultMessageOf / resultPageVerified', () => {
  it('只接受带 nonce 与路径的回复或复制消息', () => {
    expect(resultMessageOf({ source: 'edrv-html-result', type: 'respond', text: '确认验收', nonce: 'n1', pagePath: 'results/a/result.html' })).toEqual({
      type: 'respond', text: '确认验收', nonce: 'n1', pagePath: 'results/a/result.html',
    })
    expect(resultMessageOf({ source: 'edrv-html-result', type: 'respond', text: '   ', nonce: 'n1', pagePath: 'results/a/result.html' })).toBeNull()
    expect(resultMessageOf({ source: 'edrv-html-result', type: 'respond', text: 'x', nonce: '', pagePath: 'results/a/result.html' })).toBeNull()
    expect(resultMessageOf({ source: 'other', type: 'respond', text: 'x', nonce: 'n1', pagePath: 'results/a/result.html' })).toBeNull()
  })

  it('校验页面带生成标记且 nonce 一致', () => {
    const page = '<body data-result-generated="1" data-result-nonce="n1" data-result-page="results/a/result.html">'
    expect(resultPageVerified(page, 'n1')).toBe(true)
    expect(resultPageVerified(page, 'n2')).toBe(false)
    expect(resultPageVerified('<body data-result-nonce="n1">', 'n1')).toBe(false)
    expect(resultPageVerified(page, '')).toBe(false)
  })
})

describe('installResultTab', () => {
  /** 构造可观测的会话/事件窗口夹具。 */
  function harness() {
    function store<T>(initial: T) {
      let value = initial
      const listeners = new Set<() => void>()
      return {
        getSnapshot: () => value,
        subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } },
        publish: (next: T) => { value = next; for (const fn of [...listeners]) fn() },
        listeners,
      }
    }
    const scope = store({ key: 's' })
    const list = store({ byId: { s: { cwd: '/work' }, other: { cwd: '/work' } } })
    const feeds = new Map<string, ReturnType<typeof store<ResultWindow>>>()
    for (const id of ['s', 'other']) feeds.set(id, store<ResultWindow>({ revision: 0, entries: [], change: { kind: 'replace' } }))
    const services: Record<string, unknown> = {
      uiSession: { current: scope },
      sessions: { list, binding: (id: string) => ({ eventSource: feeds.get(id) }) },
    }
    const ctx = { get: (name: string) => services[name] }
    return { ctx, scope, feeds }
  }

  it('只在 live 追加的结果页回执上自动打开，并透传 timeoutMs', () => {
    const h = harness()
    const off = installResultTab(h.ctx, { timeoutMs: 1234 })
    const feed = h.feeds.get('s')!
    feed.publish(windowOf(1, [callEntry(1, 'old'), resultEntry(2, 'old', payloadText())], 'replace'))
    expect(requestOpen).not.toHaveBeenCalled()
    feed.publish(windowOf(2, [callEntry(3, 'c1'), resultEntry(4, 'c1', payloadText())]))
    expect(requestOpen).toHaveBeenCalledWith(null, undefined, undefined, 's', {
      result: { address: 'html-result://s/c1', title: '示例结果', htmlPath: 'results/demo/result.html' },
      timeoutMs: 1234,
    })
    off()
  })

  it('切会话后重建窗口，历史回放不打开且卸载幂等', () => {
    const h = harness()
    const off = installResultTab(h.ctx)
    h.scope.publish({ key: 'other' })
    const feed = h.feeds.get('other')!
    feed.publish(windowOf(1, [callEntry(1, 'old'), resultEntry(2, 'old', payloadText())], 'replace'))
    expect(requestOpen).not.toHaveBeenCalled()
    feed.publish(windowOf(2, [callEntry(3, 'c2'), resultEntry(4, 'c2', payloadText())]))
    expect(requestOpen).toHaveBeenCalledWith(null, undefined, undefined, 'other', { result: expect.objectContaining({ address: 'html-result://other/c2' }) })
    off()
    off()
    expect(feed.listeners.size).toBe(0)
    expect(h.scope.listeners.size).toBe(0)
  })
})
