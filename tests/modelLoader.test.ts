/**
 * GLB 解析入口测试：用最小合法 GLB 验证场景产出与错误传递。
 * @author ddj 2026年12月29号
 */
import { describe, expect, it, vi } from 'vitest'
import { LoadingManager } from 'three'
import type { Mesh } from 'three'
import { loadModel } from '../src/client/model/loader.js'
import { makeAssetManager } from '../src/client/model/resources.js'

/**
 * 构造只有一个三角面、无贴图的最小 GLB 2.0。
 * @author ddj 2026年12月29号
 * @returns 完整 GLB 字节
 */
function minimalGlb(): Uint8Array {
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] }],
  }
  const jsonRaw = Buffer.from(JSON.stringify(json), 'utf8')
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4
  const jsonChunk = Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)])
  const binChunk = Buffer.alloc(36)
  let offset = 0
  for (const value of [0, 0, 0, 1, 0, 0, 0, 1, 0]) {
    binChunk.writeFloatLE(value, offset)
    offset += 4
  }
  const total = 12 + 8 + jsonChunk.length + 8 + binChunk.length
  const out = Buffer.alloc(total)
  out.writeUInt32LE(0x46546c67, 0)
  out.writeUInt32LE(2, 4)
  out.writeUInt32LE(total, 8)
  out.writeUInt32LE(jsonChunk.length, 12)
  out.writeUInt32LE(0x4e4f534a, 16)
  jsonChunk.copy(out, 20)
  const binHeader = 20 + jsonChunk.length
  out.writeUInt32LE(binChunk.length, binHeader)
  out.writeUInt32LE(0x004e4942, binHeader + 4)
  binChunk.copy(out, binHeader + 8)
  return new Uint8Array(out)
}

describe('3D model loader', () => {
  it('parses a GLB into a scene with renderable geometry', async () => {
    const loaded = await loadModel('glb', minimalGlb(), new LoadingManager())
    const meshes: Mesh[] = []
    loaded.object.traverse((node) => { if ((node as Mesh).isMesh) meshes.push(node as Mesh) })
    expect(meshes).toHaveLength(1)
    expect(meshes[0].geometry.attributes.position.count).toBe(3)
    expect(loaded.animations).toEqual([])
  })

  it('parses OBJ geometry without an MTL file', async () => {
    const source = 'o triangle\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'
    const loaded = await loadModel('obj', new TextEncoder().encode(source), new LoadingManager())
    const meshes: Mesh[] = []
    loaded.object.traverse((node) => { if ((node as Mesh).isMesh) meshes.push(node as Mesh) })
    expect(meshes).toHaveLength(1)
    expect(meshes[0].geometry.attributes.position.count).toBe(3)
    expect(loaded.animations).toEqual([])
  })

  it('loads mtllib material definitions through the managed resource route', async () => {
    const originalFetch = globalThis.fetch
    const calls: string[] = []
    vi.stubGlobal('document', { baseURI: 'https://app.local/' })
    vi.stubGlobal('ProgressEvent', class ProgressEvent {
      type: string
      lengthComputable = false
      loaded = 0
      total = 0
      constructor(type: string, init: Record<string, unknown> = {}) {
        this.type = type
        Object.assign(this, init)
      }
    })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      calls.push(input instanceof Request ? input.url : String(input))
      return new Response('newmtl red\nKd 1 0 0\n', { status: 200, headers: { 'content-type': 'text/plain' } })
    }))
    try {
      const source = 'mtllib hero.mtl\no triangle\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl red\nf 1 2 3\n'
      const manager = makeAssetManager({ sessionId: 's1', modelPath: 'models/prop.obj', onMissing: () => {} })
      const loaded = await loadModel('obj', new TextEncoder().encode(source), manager)
      const meshes: Mesh[] = []
      loaded.object.traverse((node) => { if ((node as Mesh).isMesh) meshes.push(node as Mesh) })
      expect(meshes).toHaveLength(1)
      const material = Array.isArray(meshes[0].material) ? meshes[0].material[0] : meshes[0].material
      expect((material as { color?: { r: number; g: number } }).color?.r).toBeCloseTo(1)
      expect((material as { color?: { r: number; g: number } }).color?.g).toBeCloseTo(0)
      expect(calls.some((url) => url.includes('/edrv/model-asset') && url.includes('relative=hero.mtl'))).toBe(true)
    } finally {
      globalThis.fetch = originalFetch
      vi.unstubAllGlobals()
    }
  })

  it('rejects malformed model bytes with an error', async () => {
    await expect(loadModel('glb', new Uint8Array([1, 2, 3, 4]), new LoadingManager())).rejects.toThrow()
    await expect(loadModel('fbx', new Uint8Array([1, 2, 3, 4]), new LoadingManager())).rejects.toThrow()
  })
})
