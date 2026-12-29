/**
 * 3D 模型同目录贴图读取路由：成功读取、路径限制、类型白名单和大小上限。
 * @author ddj 2026年12月29号
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, stat as statNode, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { serveModelAsset } from '../src/modelAsset.js'
import { MODEL_ASSET_PATH, MODEL_READ_CAP } from '../src/shared/modelPreview.js'

const roots: string[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

/**
 * 创建真实临时工作区与最小宿主替身。
 * @author ddj 2026年12月29号
 * @returns 工作区、模型目录和请求执行器
 */
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'edrv-model-route-'))
  roots.push(root)
  const modelDir = join(root, 'models')
  await mkdir(join(modelDir, 'textures'), { recursive: true })
  await writeFile(join(modelDir, 'hero.fbx'), Buffer.from('fbx'))
  await writeFile(join(modelDir, 'hero.mtl'), Buffer.from('newmtl body\nKd 1 0 0\n'))
  await writeFile(join(modelDir, 'huge.glb'), Buffer.from('glb'))
  await writeFile(join(modelDir, 'wood.png'), Buffer.from([1, 2, 3]))
  await writeFile(join(modelDir, 'textures', 'steel.jpg'), Buffer.from([4, 5]))
  await writeFile(join(root, 'outside.png'), Buffer.from([9]))
  await writeFile(join(modelDir, 'notes.txt'), Buffer.from('not an image'))

  const session = { id: 's1', header: { cwd: root } }
  const fs = {
    resolve: async (path: string, options: { cwd?: string } = {}) => resolve(options.cwd ?? root, path),
    stat: async (target: string) => {
      const info = await statNode(target)
      return { type: info.isFile() ? 'file' : info.isDirectory() ? 'directory' : 'other', size: target.endsWith('huge.glb') ? MODEL_READ_CAP + 1 : info.size }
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
  return { root, modelDir, ctx }
}

/**
 * 执行一次资源路由请求。
 * @author ddj 2026年12月29号
 * @param ctx 宿主上下文
 * @param query 查询参数
 * @param method 请求方法
 * @returns 状态码、响应头与响应体
 */
async function requestAsset(ctx: unknown, query: Record<string, string>, method = 'GET') {
  const url = MODEL_ASSET_PATH + '?' + new URLSearchParams(query).toString()
  const req = { url, method, headers: {} } as unknown as IncomingMessage
  const headers = new Map<string, string | number>()
  const holder: { statusCode: number; body?: unknown } = { statusCode: 0 }
  const res = {
    get statusCode() { return holder.statusCode },
    set statusCode(value: number) { holder.statusCode = value },
    headersSent: false,
    setHeader: (key: string, value: string | number) => headers.set(key.toLowerCase(), value),
    end: (body?: unknown) => { holder.body = body; (res as { headersSent: boolean }).headersSent = true },
  } as unknown as ServerResponse
  await serveModelAsset(ctx, req, res)
  return { status: holder.statusCode, headers, body: holder.body, res: res as unknown as { headersSent: boolean } }
}

const modelQuery = { sessionId: 's1', model: 'models/hero.fbx' }

describe('model asset route', () => {
  it('serves a same-directory texture with its MIME type and no caching', async () => {
    const { ctx, modelDir } = await setup()
    const out = await requestAsset(ctx, { ...modelQuery, relative: 'textures/steel.jpg' })
    expect(out.status).toBe(200)
    expect(out.headers.get('content-type')).toBe('image/jpeg')
    expect(out.headers.get('cache-control')).toBe('no-store')
    expect(Buffer.from(out.body as Buffer)).toEqual(await readFile(join(modelDir, 'textures', 'steel.jpg')))
  })

  it('serves a same-directory material library for an OBJ model', async () => {
    const { ctx } = await setup()
    const out = await requestAsset(ctx, { ...modelQuery, relative: 'hero.mtl' })
    expect(out.status).toBe(200)
    expect(out.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(String(out.body)).toBe('newmtl body\nKd 1 0 0\n')
  })

  it('maps an absolute local reference to the same-directory basename', async () => {
    const { ctx } = await setup()
    const out = await requestAsset(ctx, { ...modelQuery, relative: 'C:\\OldArt\\wood.png' })
    expect(out.status).toBe(200)
    expect(out.headers.get('content-type')).toBe('image/png')
  })

  it('honors HEAD without returning file bytes', async () => {
    const { ctx } = await setup()
    const out = await requestAsset(ctx, { ...modelQuery, relative: 'wood.png' }, 'HEAD')
    expect(out.status).toBe(200)
    expect(out.body).toBeUndefined()
  })

  it.each(['../outside.png', 'textures/../../outside.png', '%2e%2e/outside.png', 'https://example.com/wood.png', '//cdn.example.com/wood.png'])('refuses escaping or network reference %s', async (relative) => {
    const { ctx } = await setup()
    const out = await requestAsset(ctx, { ...modelQuery, relative })
    expect(out.status).toBe(403)
  })

  it('refuses non-image sidecar files and non-model owners', async () => {
    const { ctx } = await setup()
    expect((await requestAsset(ctx, { ...modelQuery, relative: 'notes.txt' })).status).toBe(403)
    expect((await requestAsset(ctx, { ...modelQuery, relative: 'hero.fbx' })).status).toBe(403)
    expect((await requestAsset(ctx, { sessionId: 's1', model: 'models/readme.txt', relative: 'wood.png' })).status).toBe(400)
  })

  it('reports missing resources and unknown sessions', async () => {
    const { ctx } = await setup()
    expect((await requestAsset(ctx, { ...modelQuery, relative: 'missing.png' })).status).toBe(404)
    expect((await requestAsset(ctx, { sessionId: 'other', model: 'models/hero.fbx', relative: 'wood.png' })).status).toBe(404)
  })

  it('rejects a model file above the 256MB preview limit', async () => {
    const { ctx } = await setup()
    const out = await requestAsset(ctx, { sessionId: 's1', model: 'models/huge.glb', relative: 'wood.png' })
    expect(out.status).toBe(413)
  })
})
