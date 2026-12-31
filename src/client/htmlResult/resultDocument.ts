/**
 * dsh-vscode-mode client — HTML 结果页纯逻辑（工具结果解析 / 地址生成 / live-only 事件归约）。
 * @author ddj 2026年12月31号
 */
import { HTML_RESULT_TOOL } from '../../shared/htmlResult.js'
import { toolTextOf } from '../uiIntakeProtocol.js'

/** 一个可打开的结果页文档。 */
export interface ResultDocument {
  /** 虚拟页签地址（html-result://会话/调用）。 */
  address: string
  /** 页签标题。 */
  title: string
  /** 结果页路径（相对工作区或绝对路径）。 */
  htmlPath: string
}

/** 工具结果里解析出的页面信息。 */
export interface ResultToolPayload {
  pagePath: string
  absolutePath?: string
  title?: string
}

/** 结果页内嵌桥发来的回复消息。 */
export interface ResultPageMessage {
  type: 'respond' | 'copy'
  text: string
  nonce: string
  pagePath: string
}

/** 事件窗口条目最小形状。 */
export interface ResultEntry {
  type?: string
  event: { type: string; seq?: number; data: unknown }
}

/** 会话事件窗口快照最小形状。 */
export interface ResultWindow {
  revision: number
  entries: readonly ResultEntry[]
  change: { kind: string; entries?: readonly ResultEntry[] }
}

/** 记录窄化（非对象返回空记录）。 */
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {}
}

/** 取非空字符串（去首尾空白）。 */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * 解析 html_result_page 工具结果文本。
 * @author ddj 2026年12月31号
 * @param text 工具结果文本（JSON）
 * @returns 成功页面信息；失败/畸形返回 null
 */
export function resultPayloadOf(text: unknown): ResultToolPayload | null {
  const raw = textOf(text)
  if (!raw) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  const row = record(value)
  if (row.ok !== true) return null
  const pagePath = textOf(row.pagePath)
  if (!pagePath) return null

  const absolutePath = textOf(row.absolutePath)
  const title = textOf(row.title)
  return {
    pagePath,
    ...(absolutePath ? { absolutePath } : {}),
    ...(title ? { title } : {}),
  }
}

/**
 * 生成结果页文档（地址带会话与调用 id）。
 * @author ddj 2026年12月31号
 * @param sessionId 归属会话
 * @param callId 工具调用 id
 * @param payload 工具结果页面信息
 * @returns 结果页文档；非法输入返回 null
 */
export function resultDocumentOf(sessionId: unknown, callId: unknown, payload: ResultToolPayload | null | undefined): ResultDocument | null {
  const owner = textOf(sessionId)
  const id = textOf(callId)
  if (!owner || !id || !payload || typeof payload !== 'object') return null
  const htmlPath = textOf(payload.pagePath)
  if (!htmlPath) return null
  const title = textOf(payload.title) || '结果页'
  return {
    address: 'html-result://' + encodeURIComponent(owner) + '/' + encodeURIComponent(id),
    title,
    htmlPath,
  }
}

/**
 * 解析结果页内嵌桥发来的消息。
 * @author ddj 2026年12月31号
 * @param data postMessage 载荷
 * @returns 规范化消息；非法返回 null
 */
export function resultMessageOf(data: unknown): ResultPageMessage | null {
  const row = record(data)
  if (row.source !== 'edrv-html-result' || (row.type !== 'respond' && row.type !== 'copy')) return null
  const text = typeof row.text === 'string' ? row.text : ''
  if (!text.trim()) return null
  const nonce = textOf(row.nonce)
  const pagePath = textOf(row.pagePath)
  if (!nonce || !pagePath) return null
  return { type: row.type, text, nonce, pagePath }
}

/**
 * 校验页面文件确实带同一个 nonce 的生成标记。
 * @author ddj 2026年12月31号
 * @param html 页面文件文本
 * @param nonce 消息携带的 nonce
 * @returns 是否匹配
 */
export function resultPageVerified(html: unknown, nonce: unknown): boolean {
  const text = typeof html === 'string' ? html : ''
  const token = textOf(nonce)
  if (!text || !token) return false
  return text.includes('data-result-generated="1"') && text.includes('data-result-nonce="' + token + '"')
}

/**
 * 结果页事件归约器：只处理 live 追加，历史回放不打开。
 * @author ddj 2026年12月31号
 * @param sessionId 归属会话
 * @returns 带 consume 的归约器
 */
export function createResultFeed(sessionId: string) {
  let revision: number | undefined
  let watermark = -1
  const pending = new Map<string, string>()
  const seen = new Set<string>()

  /** 记下已处理的调用 id，超出上限按插入序淘汰。 */
  function remember(id: string): void {
    seen.add(id)
    if (seen.size > 256) seen.delete(seen.values().next().value as string)
  }

  /** 处理单条事件，命中结果页工具成功结果时返回文档。 */
  function reduce(entry: ResultEntry, live: boolean): ResultDocument | undefined {
    const event = entry?.event
    if (!event || typeof event.type !== 'string') return undefined
    const data = record(event.data)

    if (event.type === 'tool/call') {
      const callId = textOf(data.callId)
      const name = textOf(data.name)
      if (callId) pending.set(callId, name)
      return undefined
    }
    if (event.type === 'tool/ptc-dispatch') {
      if (!live) return undefined
      const callId = textOf(data.subCallId) || textOf(data.callId)
      if (!callId || textOf(data.name) !== HTML_RESULT_TOOL || seen.has(callId)) return undefined
      if (data.isError === true || data.error) return undefined
      return openOf(callId, data.content)
    }
    if (event.type !== 'tool/result') return undefined

    const message = record(data.message)
    const callId = textOf(message.toolCallId)
    const name = callId ? pending.get(callId) : undefined
    if (callId) pending.delete(callId)
    if (!live || !callId || name !== HTML_RESULT_TOOL || seen.has(callId)) return undefined
    if (message.isError === true || data.error) return undefined
    return openOf(callId, message.content)
  }

  /** 解析工具回执并记下已处理的调用 id。 */
  function openOf(callId: string, content: unknown): ResultDocument | undefined {
    const payload = resultPayloadOf(toolTextOf(content))
    if (!payload) return undefined
    const document = resultDocumentOf(sessionId, callId, payload)
    if (!document) return undefined
    remember(callId)
    return document
  }

  /** 消费一次事件窗口增量。 */
  function consume(snapshot: ResultWindow): ResultDocument[] {
    if (!snapshot || snapshot.revision === revision) return []
    const baseline = revision === undefined || snapshot.change?.kind === 'replace'
    revision = snapshot.revision
    if (baseline) {
      pending.clear()
      watermark = -1
    }
    const entries = baseline
      ? snapshot.entries ?? []
      : snapshot.change?.kind === 'append' ? snapshot.change.entries ?? [] : []

    const documents: ResultDocument[] = []
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object' || entry.type === 'transient') continue
      const seq = entry.event?.seq
      const live = !baseline && (seq === undefined || seq > watermark)
      if (typeof seq === 'number') watermark = Math.max(watermark, seq)
      const document = reduce(entry, live)
      if (document) documents.push(document)
    }
    while (pending.size > 256) pending.delete(pending.keys().next().value as string)
    return documents
  }

  return { consume }
}
