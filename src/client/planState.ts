/** Plan identities and live-only event reduction. @author ddj 2026年10月08号 */
import { HTML_PLAN_EXIT_TOOL, OFFICIAL_PLAN_EXIT_TOOL, planPagePathOf } from '../shared/htmlPlanMode.js'
import { submissionMarkdown, validatePlanSpec } from '../../skills/dsh-vscodemode-html-plan/runtime/spec-markdown.mjs'

export interface PlanDocument { address: string; markdown: string; title: string; htmlPath?: string; htmlPlanMode?: boolean }
export interface PlanOpen { path?: string; plan?: PlanDocument }
export interface PlanEntry { type?: string; event: { type: string; seq?: number; data: unknown } }
export interface PlanWindow { revision: number; entries: readonly PlanEntry[]; change: { kind: string; entries?: readonly PlanEntry[] } }
const associated = new Map<string, Set<string>>()
/** 地址 → 已解析计划正文（只留内存，供后续点击省掉一次资源解析）。 */
const documents = new Map<string, PlanDocument>()

/** @private @author ddj 2026年10月08号 @param value JSON candidate. @returns Object or empty record. */
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {}
}
/** @private @author ddj 2026年10月08号 @param value Tool arguments. @returns Parsed object, never throws. */
function argsOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string') return record(value)
  try { return record(JSON.parse(value)) } catch { return {} }
}
/**
 * Resolve the plan text carried by a tool call. Legacy calls store `plan`;
 * structured submissions only carry `slug` and `spec`, so rebuild the same
 * Markdown the host generator sends to plan review.
 * @author ddj 2026年12月28号
 * @param args Tool-call arguments.
 * @param allowSpec Whether this tool accepts the structured format.
 * @returns Complete Markdown or undefined when the payload is not a valid plan.
 */
function submittedMarkdown(args: Record<string, unknown>, allowSpec: boolean): unknown {
  if (typeof args.plan === 'string' && args.plan.trim()) return args.plan
  if (!allowSpec || !args.spec || typeof args.spec !== 'object') return undefined
  const slug = typeof args.slug === 'string' ? args.slug.trim() : ''
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(slug) || !validatePlanSpec(args.spec).ok) return undefined
  return submissionMarkdown(args.spec as Record<string, unknown>, slug)
}
/** @private @author ddj 2026年10月08号 @param path Path identity. @returns Slash-normalized, Windows-case-folded identity. */
function pathKey(path: string): string {
  const value = path.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^(?:[a-z]:\/|\/\/)/i.test(value) ? value.toLowerCase() : value
}
/** @private @author ddj 2026年10月08号 @param path File path. @param cwd Workspace. @returns Absolute association identity. */
function absoluteKey(path: string, cwd = ''): string {
  return pathKey(/^(?:[a-z]:[\\/]|\/)/i.test(path) || !cwd ? path : cwd + '/' + path.replace(/^\.\//, ''))
}
/** @public @author ddj 2026年10月08号 @param path File path. @param cwd Workspace. @param sessionId Association owner. @returns Whether a Markdown file belongs to a plan directory or explicit submission. */
export function isPlanPath(path: string, cwd = '', sessionId = ''): boolean {
  if (!/\.(?:md|markdown)$/i.test(path) || path.replace(/\\/g, '/').split('/').includes('..')) return false
  const key = absoluteKey(path, cwd)
  const root = cwd ? pathKey(cwd) + '/plans/' : 'plans/'
  return key.startsWith(root) || /(?:^|\/)\.dsh\/plans\//.test(key)
    || Boolean(associated.get(sessionId)?.has(key))
}
/** @public @author ddj 2026年10月08号 @param address Official resource address. @returns Whether this is an official plan resource, without treating it as a disk path. */
export function isPlanAddress(address: unknown): address is string {
  if (typeof address !== 'string') return false
  try {
    const segments = address.split('/').slice(3).map(decodeURIComponent)
    if (segments.some((value) => !value || /[\\/]/.test(value))) return false
    if (address.startsWith('dsh-resource://plan-review/')) return segments.length === 2
    if (!address.startsWith('dsh-resource://plan/')) return false
    return segments.length === 2 || (segments.length === 5 && segments[0] === 'subagent'
      && ['one-shot', 'continuable', 'unknown'].includes(segments[3]))
  } catch { return false }
}

/**
 * 取计划地址里的工具调用 id（agent 地址与 subagent 地址都取最后一段）。
 * @author ddj 2026年11月25号
 * @param address 官方计划地址
 * @returns 调用 id；无法解析时 null
 */
export function planCallIdOf(address: unknown): string | null {
  if (!isPlanAddress(address)) return null
  try {
    const segments = address.split('/').slice(3).map(decodeURIComponent)
    return segments[segments.length - 1] ?? null
  } catch { return null }
}

/**
 * 在会话窗口里按调用 id 找已提交的计划（官方资源提供方只认 `exit_plan_mode`，
 * 不认 HTML 计划模式的 `exit_html_plan_mode`；刷新后缓存为空时靠这里兜底）。
 * @author ddj 2026年11月25号
 * @param sessionId 归属会话
 * @param address 计划地址
 * @param entries 会话窗口条目
 * @returns 计划文档；没找到时 undefined
 */
export function planFromEntries(sessionId: string, address: unknown, entries: readonly PlanEntry[]): PlanDocument | undefined {
  const callId = planCallIdOf(address)
  if (!callId || !Array.isArray(entries)) return undefined
  for (const entry of entries) {
    const event = entry?.event
    if (!event || (event.type !== 'tool/call' && event.type !== 'tool/ptc-dispatch-start')) continue
    const data = record(event.data)
    if (data.name !== HTML_PLAN_EXIT_TOOL && data.name !== OFFICIAL_PLAN_EXIT_TOOL) continue
    const id = typeof data.callId === 'string' ? data.callId : (typeof data.subCallId === 'string' ? data.subCallId : '')
    if (id !== callId) continue
    const plan = planDocument(address as string, {
      markdown: submittedMarkdown(argsOf(data.arguments), data.name === HTML_PLAN_EXIT_TOOL),
      htmlPlanMode: data.name === HTML_PLAN_EXIT_TOOL,
    })
    if (plan) return plan
  }
  return undefined
}
/** @public @author ddj 2026年10月08号 @param address Official address. @param value Provider or review payload. @returns Valid complete read-only plan, if available. */
export function planDocument(address: string, value: unknown): PlanDocument | undefined {
  const data = record(value)
  if (!isPlanAddress(address) || typeof data.markdown !== 'string') return undefined
  const title = /^#\s+(\S[^\r\n]*)/.exec(data.markdown.trim())?.[1]
  if (!title) return undefined
  // HTML 计划页：正文标记行命中时随文档携带路径，计划页签据此切到 iframe 渲染。
  const htmlPath = planPagePathOf(data.markdown)
  // HTML 计划模式提交的计划：客户端据此渲染自动页，并允许无标记行的计划页签走插件渲染。
  const htmlPlanMode = data.htmlPlanMode === true
  const document: PlanDocument = htmlPath
    ? { address, markdown: data.markdown, title, htmlPath }
    : { address, markdown: data.markdown, title }
  if (htmlPlanMode) document.htmlPlanMode = true
  return document
}
/** @private @author ddj 2026年10月08号 @param sessionId Current session. @param path Explicit plan path. @param cwd Workspace. Stores bounded associations, not file contents. */
function associate(sessionId: string, path: string, cwd: string): void {
  const paths = associated.get(sessionId) ?? new Set<string>()
  paths.add(absoluteKey(path, cwd))
  if (paths.size > 128) paths.delete(paths.values().next().value!)
  associated.set(sessionId, paths)
  if (associated.size > 32) associated.delete(associated.keys().next().value!)
}
/** @public @author ddj 2026年10月31号
 * 记住一份已解析计划，供「查看全文」时免去资源解析。
 * @param plan 已解析计划。
 * @returns 无；只缓存合法地址与正文，超过上限按插入序淘汰。
 */
export function rememberPlan(plan: PlanDocument): void {
  const valid = planDocument(plan.address, plan)
  if (valid === undefined) return

  documents.set(valid.address, valid)
  if (documents.size > 64) documents.delete(documents.keys().next().value!)
}

/** @public @author ddj 2026年10月31号 @param address 官方资源地址。 @returns 已缓存的计划正文。 */
export function cachedPlan(address: string): PlanDocument | undefined { return documents.get(address) }

/** @public @author ddj 2026年10月08号 Clear associations when the plugin unloads. */
export function clearPlanState(): void { associated.clear(); documents.clear() }

/** @public @author ddj 2026年10月08号
 * Reduce only live append deltas; hydration, pagination, reconnect and duplicate sequences never open plans.
 * @param sessionId Feed owner. @param cwd Workspace. @returns Revision-aware reducer.
 */
export function createPlanFeed(sessionId: string, cwd = '') {
  let revision: number | undefined
  let watermark = -1
  const pending = new Map<string, { name: string; args: Record<string, unknown> }>()
  const seen = new Set<string>()

  /** @private @author ddj 2026年10月08号 @param entry Durable entry. @param live Whether opening is permitted. @returns New plan open, if any. */
  function reduce(entry: PlanEntry, live: boolean): PlanOpen | undefined {
    const event = entry.event
    const data = record(event.data)
    const result = event.type === 'tool/result' ? record(data.message) : data
    const id = event.type === 'tool/result' ? result.toolCallId : data.subCallId ?? data.callId
    if (typeof id !== 'string') return undefined
    const isCall = event.type === 'tool/call' || event.type === 'tool/ptc-dispatch-start'
    const settled = event.type === 'tool/result' || event.type === 'tool/ptc-dispatch'
    if (!isCall && !settled) return undefined
    const args = argsOf(data.arguments)
    if (isCall) pending.set(id, { name: String(data.name), args })
    const call = event.type === 'tool/result' ? pending.get(id) : { name: String(data.name), args }
    if (settled) pending.delete(id)
    if (!call || !live || seen.has(id) || result.isError === true || data.error) return undefined
    if (call.name === OFFICIAL_PLAN_EXIT_TOOL || call.name === HTML_PLAN_EXIT_TOOL) {
      if (event.type === 'tool/result') return undefined
      const address = 'dsh-resource://plan/' + encodeURIComponent(sessionId) + '/' + encodeURIComponent(id)
      const markdown = submittedMarkdown(call.args, call.name === HTML_PLAN_EXIT_TOOL)
      const plan = planDocument(address, { markdown, htmlPlanMode: call.name === HTML_PLAN_EXIT_TOOL })
      if (plan) { rememberPlan(plan); remember(id); return { plan } }
      return undefined
    }
    if (!settled || !['write', 'edit'].includes(call.name) || typeof call.args.file_path !== 'string') return undefined
    const path = call.args.file_path
    if (call.name === 'write' && typeof call.args.content === 'string' && /^#\s*计划[：:]/.test(call.args.content.trim())) associate(sessionId, path, cwd)
    if (!isPlanPath(path, cwd, sessionId)) return undefined
    remember(id)
    return { path }
  }
  /** @private @author ddj 2026年10月08号 @param id Handled call. Bound retained identities and incomplete calls. */
  function remember(id: string): void {
    seen.add(id)
    if (seen.size > 256) seen.delete(seen.values().next().value!)
  }
  /** @public @author ddj 2026年10月08号 @param snapshot Event window. @returns Live opens, in durable order. */
  function consume(snapshot: PlanWindow): PlanOpen[] {
    if (snapshot.revision === revision) return []
    const baseline = revision === undefined || snapshot.change.kind === 'replace'
    revision = snapshot.revision
    if (baseline) pending.clear()
    const entries = baseline ? snapshot.entries : snapshot.change.kind === 'append' ? snapshot.change.entries ?? [] : []
    const opens: PlanOpen[] = []
    for (const entry of entries) {
      if (entry.type === 'transient') continue
      const seq = entry.event.seq
      const live = !baseline && (seq === undefined || seq > watermark)
      if (seq !== undefined) watermark = Math.max(watermark, seq)
      const open = reduce(entry, live)
      if (open) opens.push(open)
    }
    while (pending.size > 256) pending.delete(pending.keys().next().value!)
    return opens
  }
  return { consume }
}
