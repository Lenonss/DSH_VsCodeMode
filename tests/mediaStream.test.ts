/**
 * 音视频流式路由：整文件、Range 分片、HEAD、416 与输入边界测试。
 * @author ddj 2026年12月29号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, rm, stat as statNode, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { serveMediaStream } from '../src/mediaStream.js'

const roots: string[] = []
const closers: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const close of closers.splice(0)) await close()
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

/**
 * 建立临时工作区、模拟宿主和本机 HTTP 服务。
 * @author ddj 2026年12月29号
 * @returns 基础 URL、测试字节与模型媒体路径
 */
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'edrv-media-stream-'))
  roots.push(root)
  await mkdir(join(root, 'media'), { recursive: true })
  const bytes = Buffer.from(Array.from({ length: 100 }, (_, index) => index))
  await writeFile(join(root, 'media', 'clip.mp4'), bytes)
  await writeFile(join(root, 'media', 'notes.txt'), Buffer.from('not media'))

  const session = { id: 's1', header: { cwd: root } }
  const fs = {
    resolve: async (path: string, options: { cwd?: string } = {}) => resolve(options.cwd ?? root, path),
    stat: async (target: string) => {
      const info = await statNode(target)
      return { type: info.isFile() ? 'file' : info.isDirectory() ? 'directory' : 'other', size: info.size }
    },
    processPath: (target: string) => String(target),
  }
  const ctx = {
    get(name: string) {
      if (name === 'sessions') return { get: (id: string) => id === 's1' ? session : undefined, list: () => [session] }
      if (name === 'fs') return fs
      return undefined
    },
    effect(run: () => unknown) { run() },
  }
  const server = createServer((req, res) => {
    void serveMediaStream(ctx, req, res).catch(() => {
      if (!res.headersSent) res.statusCode = 500
      res.end()
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  closers.push(() => new Promise<void>((done) => {
    server.closeAllConnections()
    server.close(() => done())
  }))
  const address = server.address() as { port: number }
  return { base: 'http://127.0.0.1:' + address.port, bytes }
}

/**
 * 构造媒体路由地址。
 * @author ddj 2026年12月29号
 * @param base 测试服务地址
 * @param sessionId 会话 id
 * @param path 媒体路径
 * @returns 完整 URL
 */
function mediaUrl(base: string, sessionId: string, path: string): string {
  return base + '/edrv/media?' + new URLSearchParams({ sessionId, path }).toString()
}

describe('media stream route', () => {
  it('streams a full media file with range capability headers', async () => {
    const { base, bytes } = await setup()
    const res = await fetch(mediaUrl(base, 's1', 'media/clip.mp4'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('video/mp4')
    expect(res.headers.get('accept-ranges')).toBe('bytes')
    expect(res.headers.get('content-length')).toBe('100')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes)
  })

  it('serves explicit, open-ended and suffix byte ranges as 206', async () => {
    const { base, bytes } = await setup()
    const explicit = await fetch(mediaUrl(base, 's1', 'media/clip.mp4'), { headers: { Range: 'bytes=10-19' } })
    expect(explicit.status).toBe(206)
    expect(explicit.headers.get('content-range')).toBe('bytes 10-19/100')
    expect(explicit.headers.get('content-length')).toBe('10')
    expect(Buffer.from(await explicit.arrayBuffer())).toEqual(bytes.subarray(10, 20))

    const open = await fetch(mediaUrl(base, 's1', 'media/clip.mp4'), { headers: { Range: 'bytes=90-' } })
    expect(open.status).toBe(206)
    expect(open.headers.get('content-range')).toBe('bytes 90-99/100')
    expect(Buffer.from(await open.arrayBuffer())).toEqual(bytes.subarray(90))

    const suffix = await fetch(mediaUrl(base, 's1', 'media/clip.mp4'), { headers: { Range: 'bytes=-10' } })
    expect(suffix.status).toBe(206)
    expect(suffix.headers.get('content-range')).toBe('bytes 90-99/100')
    expect(Buffer.from(await suffix.arrayBuffer())).toEqual(bytes.subarray(90))
  })

  it('returns 416 with total size for an out-of-range request', async () => {
    const { base } = await setup()
    const res = await fetch(mediaUrl(base, 's1', 'media/clip.mp4'), { headers: { Range: 'bytes=200-' } })
    expect(res.status).toBe(416)
    expect(res.headers.get('content-range')).toBe('bytes */100')
  })

  it('answers HEAD with headers only', async () => {
    const { base } = await setup()
    const res = await fetch(mediaUrl(base, 's1', 'media/clip.mp4'), { method: 'HEAD' })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-length')).toBe('100')
    expect((await res.arrayBuffer()).byteLength).toBe(0)
  })

  it('rejects non-media files, missing files and unknown sessions', async () => {
    const { base } = await setup()
    expect((await fetch(mediaUrl(base, 's1', 'media/notes.txt'))).status).toBe(400)
    expect((await fetch(mediaUrl(base, 's1', 'media/missing.mp3'))).status).toBe(404)
    expect((await fetch(mediaUrl(base, 'other', 'media/clip.mp4'))).status).toBe(404)
  })
})
