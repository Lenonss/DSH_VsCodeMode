/**
 * dsh-vscode-mode client — GLB/FBX 字节解析。
 * @author ddj 2026年12月29号
 */
import type { AnimationClip, LoadingManager, Object3D } from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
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
 * 解析模型字节。
 * @author ddj 2026年12月29号
 * @param format 模型格式
 * @param bytes 文件原始字节
 * @param manager 同目录资源管理器
 * @returns 场景对象与动画；解析失败时抛出错误
 */
export async function loadModel(format: ModelFormat, bytes: Uint8Array, manager: LoadingManager): Promise<LoadedModel> {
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
