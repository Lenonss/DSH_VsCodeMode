/**
 * dsh-vscode-mode host — 音视频 Range 流式读取路由。
 * 只响应已注册媒体扩展名的 GET/HEAD 请求，按分片直接读盘到响应，不整文件载入内存。
 * @author ddj 2026年12月29号
 */
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { replyJson } from './httpGuard.js'
import { resolveScope } from './registry.js'
import { resolveTargetIn, targetPathOf, type Ctx } from './store.js'
import { isMediaPath, MEDIA_RANGE_CHUNK, mediaInfoOf } from './shared/mediaPreview.js'

/** 解析后的字节区间请求。 */
export type ByteRange =
  | { kind: 'full' }
  | { kind: 'partial'; start: number; end: number }
  | { kind: 'unsatisfiable' }

/**
 * 解析单个 Range 头；多区间或非法语法按整文件响应，越界区间返回 416。
 * @author ddj 2026年12月29号
 * @param header 请求 Range 头
 * @param size 文件总字节数
 * @returns 整文件、单个有界区间或不满足的区间
 */
export function byteRangeOf(header: string | undefined, size: number): ByteRange {
  if (!header || !/^bytes=/i.test(header.trim())) return { kind: 'full' }
  const spec = header.trim().slice(6).trim()
  if (!spec || spec.includes(',')) return { kind: 'full' }
  const match = /^(\d*)-(\d*)$/.exec(spec)
  if (!match || (!match[1] && !match[2])) return { kind: 'full' }

  if (!match[1]) {
    const suffix = Number(match[2])
    if (!Number.isSafeInteger(suffix) || suffix <= 0 || size <= 0) return { kind: 'unsatisfiable' }
    const start = Math.max(0, size - suffix)
    return { kind: 'partial', start, end: Math.min(size - 1, start + MEDIA_RANGE_CHUNK - 1) }
  }

  const start = Number(match[1])
  if (!Number.isSafeInteger(start) || start < 0) return { kind: 'full' }
  if (start >= size) return { kind: 'unsatisfiable' }
  let end = match[2] ? Number(match[2]) : size - 1
  if (!Number.isSafeInteger(end) || end < start) return { kind: 'full' }
  end = Math.min(end, size - 1, start + MEDIA_RANGE_CHUNK - 1)
  return { kind: 'partial', start, end }
}

/**
 * 输出媒体读取错误。
 * @author ddj 2026年12月29号
 * @param res HTTP 响应
 * @param status HTTP 状态码
 * @param error 用户可读原因
 */
function refuseMedia(res: ServerResponse, status: number, error: string): void {
  replyJson(res, status, { ok: false, error })
}

/**
 * 校验媒体路径并还原为真实宿主文件。
 * @author ddj 2026年12月29号
 * @param ctx 宿主上下文
 * @param sessionId 会话 id
 * @param filePath 客户端媒体路径
 * @returns 真实路径、大小与 MIME，或可读错误
 */
async function mediaTargetOf(ctx: Ctx, sessionId: string | undefined, filePath: string):
Promise<{ path: string; size: number; mime: string } | { status: number; error: string }> {
  if (!isMediaPath(filePath)) return { status: 400, error: '仅支持常见音频或视频文件' }
  const sc = await resolveScope(ctx, sessionId)
  if ('err' in sc) return { status: 404, error: sc.err }
  const fs = ctx.get('fs')
  if (!fs) return { status: 500, error: '缺少 fs' }

  try {
    const target = await resolveTargetIn(ctx, sc.cwd, filePath)
    const info = await fs.stat(target)
    if (!info || info.type !== 'file') return { status: 404, error: '媒体文件不存在' }
    const hostPath = targetPathOf(ctx, target)
    if (!hostPath) return { status: 500, error: '媒体路径不可用' }
    const realPath = await realpath(hostPath)
    const hostInfo = await stat(realPath)
    if (!hostInfo.isFile()) return { status: 404, error: '媒体文件不存在' }
    return { path: realPath, size: hostInfo.size, mime: mediaInfoOf(filePath)?.mime ?? 'application/octet-stream' }
  } catch {
    return { status: 404, error: '媒体文件不存在或无法访问' }
  }
}

/**
 * 以 Range 分片流式返回音频或视频字节。
 * @author ddj 2026年12月29号
 * @param ctx 宿主上下文
 * @param req 已认证的 GET/HEAD 请求
 * @param res HTTP 响应
 * @returns 响应写出后完成
 */
export async function serveMediaStream(ctx: Ctx, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const query = new URL(req.url ?? '/', 'http://localhost').searchParams
  const prepared = await mediaTargetOf(ctx, query.get('sessionId') ?? undefined, query.get('path') ?? '')
  if ('error' in prepared) { refuseMedia(res, prepared.status, prepared.error); return }

  const rawRange = req.headers.range
  const range = byteRangeOf(Array.isArray(rawRange) ? rawRange[0] : rawRange, prepared.size)
  if (range.kind === 'unsatisfiable') {
    res.setHeader('content-range', 'bytes */' + prepared.size)
    refuseMedia(res, 416, '请求的媒体区间超出文件范围')
    return
  }

  const partial = range.kind === 'partial'
  const start = partial ? range.start : 0
  const end = partial ? range.end : Math.max(prepared.size - 1, 0)
  const length = partial ? range.end - range.start + 1 : prepared.size
  res.statusCode = partial ? 206 : 200
  res.setHeader('content-type', prepared.mime)
  res.setHeader('accept-ranges', 'bytes')
  res.setHeader('content-length', length)
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  if (partial) res.setHeader('content-range', 'bytes ' + range.start + '-' + range.end + '/' + prepared.size)
  if (req.method === 'HEAD' || prepared.size === 0) { res.end(); return }

  try {
    const stream = createReadStream(prepared.path, { start, end })
    await pipeline(stream, res)
  } catch {
    if (!res.headersSent) refuseMedia(res, 500, '媒体读取失败')
    else if (!res.destroyed) res.destroy()
  }
}
