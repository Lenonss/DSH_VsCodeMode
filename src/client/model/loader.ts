/**
 * dsh-vscode-mode client — GLB/FBX/OBJ 字节解析。
 * OBJ 的 mtllib 经受限资源路由读取，MTL 文本合并后交给 Three.js 解析材质。
 * @author ddj 2026年12月29号
 */
import { FileLoader } from 'three'
import type { AnimationClip, LoadingManager, Object3D } from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { modelRefOf } from '../../shared/modelPreview.js'
import type { ModelFormat } from '../../shared/modelPreview.js'

/** 解析完成的模型与动画片段。 */
export interface LoadedModel {
  object: Object3D
  animations: AnimationClip[]
}

/**
 * 复制成独立的 ArrayBuffer，避免 Uint8Array 带偏移时解析错位。
 * @author ddj 2026年12月29号
 * @param bytes 原始字节
 * @returns 仅包含本文件的 ArrayBuffer
 */
function bufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

/**
 * 从 OBJ 文本提取 mtllib 引用；一行多个 .mtl 时拆分，否则保留含空格的文件名。
 * @author ddj 2026年12月29号
 * @param text OBJ 文本
 * @returns 去重后的 MTL 引用列表
 */
function mtlRefsOf(text: string): string[] {
  const refs: string[] = []
  const lines = text.split(/\r?\n/)
  for (const line of lines) {
    const match = /^\s*mtllib\s+(.+?)\s*$/i.exec(line)
    if (!match) continue
    const rest = match[1].trim()
    const tokens = rest.split(/\s+/).filter(Boolean)
    const names = tokens.length > 1 && tokens.every((token) => /\.mtl$/i.test(token)) ? tokens : [rest]
    for (const name of names) {
      if (name && !refs.includes(name)) refs.push(name)
    }
  }
  return refs
}

/**
 * 读取单个 MTL 文本；缺失或被拦截时记录提示但不阻断几何体解析。
 * @author ddj 2026年12月29号
 * @param manager 资源加载管理器
 * @param ref MTL 引用
 * @returns MTL 文本；失败时为空串
 */
function loadMtlText(manager: LoadingManager, ref: string): Promise<string> {
  if (modelRefOf(ref).kind === 'blocked') {
    manager.itemError(ref)
    return Promise.resolve('')
  }
  return new Promise((resolve) => {
    const loader = new FileLoader(manager)
    loader.load(ref, (text) => resolve(String(text ?? '')), undefined, () => {
      manager.itemError(ref)
      resolve('')
    })
  })
}

/**
 * 解析 OBJ 文本并加载一个或多个同目录 MTL。
 * @author ddj 2026年12月29号
 * @param bytes OBJ 原始字节
 * @param manager 资源加载管理器
 * @returns 场景对象与空动画列表
 */
async function loadObj(bytes: Uint8Array, manager: LoadingManager): Promise<LoadedModel> {
  const text = new TextDecoder('utf-8').decode(bytes)
  const refs = mtlRefsOf(text)
  const objLoader = new OBJLoader(manager)
  const mtlTexts: string[] = []
  for (const ref of refs) {
    const mtlText = await loadMtlText(manager, ref)
    if (mtlText) mtlTexts.push(mtlText)
  }
  if (mtlTexts.length > 0) {
    try {
      const creator = new MTLLoader(manager).parse(mtlTexts.join('\n'), '')
      creator.preload()
      objLoader.setMaterials(creator)
    } catch {
      manager.itemError(refs[0] ?? 'MTL')
    }
  }
  return { object: objLoader.parse(text), animations: [] }
}

/**
 * 解析模型字节。
 * @author ddj 2026年12月29号
 * @param format 模型格式
 * @param bytes 文件原始字节
 * @param manager 同目录资源管理器
 * @returns 场景对象与动画；解析失败时抛出错误
 */
export async function loadModel(format: ModelFormat, bytes: Uint8Array, manager: LoadingManager): Promise<LoadedModel> {
  if (format === 'obj') return await loadObj(bytes, manager)
  const buffer = bufferOf(bytes)
  if (format === 'fbx') {
    const object = new FBXLoader(manager).parse(buffer, '')
    return { object, animations: object.animations ?? [] }
  }

  const loader = new GLTFLoader(manager)
  return await new Promise<LoadedModel>((resolve, reject) => {
    loader.parse(buffer, '', (gltf) => {
      resolve({ object: gltf.scene, animations: gltf.animations ?? [] })
    }, (error) => {
      const detail = error instanceof Error ? error.message : String((error as { message?: string } | null)?.message ?? error ?? 'GLB 解析失败')
      reject(new Error(detail))
    })
  })
}
