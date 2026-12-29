/**
 * GLB/FBX 格式判定、读取上限与同目录资源引用的共享规则测试。
 * @author ddj 2026年12月29号
 */
import { describe, expect, it } from 'vitest'
import {
  isModelAsset,
  isModelPath,
  MODEL_ASSET_CAP,
  MODEL_ASSET_PATH,
  MODEL_PLACEHOLDER_URL,
  MODEL_READ_CAP,
  modelAssetMime,
  modelFormatOf,
  modelLabelOf,
  modelMimeOf,
  modelRefOf,
} from '../src/shared/modelPreview.js'
import { makeAssetManager } from '../src/client/model/resources.js'

describe('model format detection', () => {
  it('recognizes GLB and FBX case-insensitively from the basename', () => {
    expect(modelFormatOf('art/hero.glb')).toBe('glb')
    expect(modelFormatOf('art/HERO.FBX')).toBe('fbx')
    expect(modelFormatOf('C:\\art\\weapon.Glb')).toBe('glb')
    expect(modelFormatOf('folder.glb/readme.txt')).toBeNull()
    expect(modelFormatOf('notes.glb.txt')).toBeNull()
    expect(modelFormatOf('.glb')).toBeNull()
    expect(modelFormatOf('glb')).toBeNull()
    expect(modelFormatOf('model.gltf')).toBeNull()
    expect(modelFormatOf('prop.OBJ')).toBe('obj')
    expect(modelFormatOf('library/pack.mtl')).toBeNull()
  })

  it('shares limits, labels and MIME with the host', () => {
    expect(isModelPath('hero.FBX')).toBe(true)
    expect(isModelPath('hero.png')).toBe(false)
    expect(modelLabelOf('hero.FBX')).toBe('FBX')
    expect(modelLabelOf('a.txt')).toBe('')
    expect(modelMimeOf('hero.GLB')).toBe('model/gltf-binary')
    expect(modelMimeOf('hero.fbx')).toBe('application/octet-stream')
    expect(modelLabelOf('prop.obj')).toBe('OBJ')
    expect(modelMimeOf('prop.obj')).toBe('text/plain; charset=utf-8')
    expect(MODEL_READ_CAP).toBe(256 * 1024 * 1024)
    expect(MODEL_ASSET_CAP).toBe(64 * 1024 * 1024)
    expect(modelAssetMime('textures/skin.PNG')).toBe('image/png')
    expect(modelAssetMime('buffer.bin')).toBe('application/octet-stream')
    expect(modelAssetMime('materials/hero.MTL')).toBe('text/plain; charset=utf-8')
    expect(modelAssetMime('secret.js')).toBeNull()
    expect(isModelAsset('textures/skin.jpg')).toBe(true)
    expect(isModelAsset('materials/hero.mtl')).toBe(true)
    expect(isModelAsset('scripts/run.js')).toBe(false)
  })
})

describe('external resource references', () => {
  it('keeps relative and subdirectory paths inside the model directory', () => {
    expect(modelRefOf('textures/wood.png')).toEqual({ kind: 'local', path: 'textures/wood.png' })
    expect(modelRefOf('textures\\wood.png')).toEqual({ kind: 'local', path: 'textures/wood.png' })
    expect(modelRefOf('./textures/wood.png')).toEqual({ kind: 'local', path: 'textures/wood.png' })
    expect(modelRefOf('textures/wood.png?v=2')).toEqual({ kind: 'local', path: 'textures/wood.png' })
    expect(modelRefOf('my%20texture.png')).toEqual({ kind: 'local', path: 'my texture.png' })
  })

  it('maps absolute local paths to their basename inside the model directory', () => {
    expect(modelRefOf('C:\\Art\\Robot\\wood.png')).toEqual({ kind: 'local', path: 'wood.png' })
    expect(modelRefOf('/home/artist/wood.png')).toEqual({ kind: 'local', path: 'wood.png' })
    expect(modelRefOf('file:///C:/Art/Robot/wood.png')).toEqual({ kind: 'local', path: 'wood.png' })
  })

  it('passes embedded resources and blocks network or escaping references', () => {
    expect(modelRefOf('data:image/png;base64,AAAA')).toEqual({ kind: 'inline' })
    expect(modelRefOf('blob:https://app.local/123')).toEqual({ kind: 'inline' })
    expect(modelRefOf(MODEL_ASSET_PATH + '?model=hero.fbx')).toEqual({ kind: 'inline' })
    expect(modelRefOf('https://example.com/wood.png')).toEqual({ kind: 'blocked' })
    expect(modelRefOf('http://example.com/wood.png')).toEqual({ kind: 'blocked' })
    expect(modelRefOf('//cdn.example.com/wood.png')).toEqual({ kind: 'blocked' })
    expect(modelRefOf('../outside.png')).toEqual({ kind: 'blocked' })
    expect(modelRefOf('textures/../outside.png')).toEqual({ kind: 'blocked' })
    expect(modelRefOf('textures/%2e%2e/outside.png')).toEqual({ kind: 'blocked' })
    expect(modelRefOf('textures%2Foutside.png')).toEqual({ kind: 'blocked' })
    expect(modelRefOf('')).toEqual({ kind: 'blocked' })
  })
})

describe('browser resource manager', () => {
  it('maps local references to the restricted host route', () => {
    const manager = makeAssetManager({ sessionId: 's1', modelPath: 'art/hero.fbx', onMissing: () => {} })
    const mapped = manager.resolveURL('textures/wood.png')
    expect(mapped.startsWith(MODEL_ASSET_PATH + '?')).toBe(true)
    const query = new URL(mapped, 'https://app.local').searchParams
    expect(query.get('sessionId')).toBe('s1')
    expect(query.get('model')).toBe('art/hero.fbx')
    expect(query.get('relative')).toBe('textures/wood.png')
  })

  it('keeps embedded URLs and reports blocked or failed references', () => {
    const missing: string[] = []
    const manager = makeAssetManager({ sessionId: 's1', modelPath: 'art/hero.fbx', onMissing: (name) => missing.push(name) })
    expect(manager.resolveURL('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA')
    expect(manager.resolveURL('https://example.com/wood.png')).toBe(MODEL_PLACEHOLDER_URL)
    const asset = manager.resolveURL('textures/missing.png')
    manager.itemError(asset)
    expect(missing).toEqual(['wood.png', 'missing.png'])
  })
})
