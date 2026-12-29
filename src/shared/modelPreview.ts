/**
 * dsh-vscode-mode shared — GLB/FBX 模型判定、大小上限与同目录资源规则。
 * 宿主读取、路由校验和浏览器查看器共用，避免两端对格式和路径的理解不一致。
 * @author ddj 2026年12月29号
 */

/** 支持的模型格式。 */
export type ModelFormat = 'glb' | 'fbx' | 'obj'

/** 单个模型文件的最大读取字节数。 */
export const MODEL_READ_CAP = 256 * 1024 * 1024

/** 单个同目录外部资源的最大读取字节数。 */
export const MODEL_ASSET_CAP = 64 * 1024 * 1024

/** 模型贴图与外部缓冲的受限读取路由。 */
export const MODEL_ASSET_PATH = '/edrv/model-asset'

/** 透明占位图（外部贴图被拦截时交给加载器，避免发起网络请求）。 */
export const MODEL_PLACEHOLDER_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

const MODEL_INFO: Record<ModelFormat, { label: string; mime: string }> = {
  glb: { label: 'GLB', mime: 'model/gltf-binary' },
  fbx: { label: 'FBX', mime: 'application/octet-stream' },
  obj: { label: 'OBJ', mime: 'text/plain; charset=utf-8' },
}

const ASSET_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  bin: 'application/octet-stream',
  mtl: 'text/plain; charset=utf-8',
}

/** 外部引用分类：inline=原样放行，local=读取模型目录内文件，blocked=拒绝。 */
export interface ModelRef {
  kind: 'inline' | 'local' | 'blocked'
  path?: string
}

/**
 * 取小写扩展名。
 * @author ddj 2026年12月29号
 * @param path 文件路径
 * @returns 无点小写扩展名；无扩展名返回空串
 */
function extensionOf(path: string): string {
  const base = String(path || '').split(/[\\/]/).pop() || ''
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

/**
 * 识别可预览的模型格式。
 * @author ddj 2026年12月29号
 * @param path 文件路径（`/` 或 `\` 分隔均可）
 * @returns 模型格式；不是 GLB/FBX/OBJ 时返回 null
 */
export function modelFormatOf(path: string): ModelFormat | null {
  const ext = extensionOf(path)
  return ext === 'glb' || ext === 'fbx' || ext === 'obj' ? ext : null
}

/**
 * 判断路径是否为可预览的 3D 模型。
 * @author ddj 2026年12月29号
 * @param path 文件路径
 * @returns 是否为 GLB、FBX 或 OBJ 文件
 */
export function isModelPath(path: string): boolean {
  return modelFormatOf(path) !== null
}

/**
 * 模型文件响应使用的 MIME。
 * @author ddj 2026年12月29号
 * @param path 模型文件路径
 * @returns 模型对应 MIME；未知格式回退 octet-stream
 */
export function modelMimeOf(path: string): string {
  const format = modelFormatOf(path)
  return format ? MODEL_INFO[format].mime : 'application/octet-stream'
}

/**
 * 模型格式在界面上的显示名称。
 * @author ddj 2026年12月29号
 * @param path 模型文件路径
 * @returns GLB、FBX、OBJ 或空串
 */
export function modelLabelOf(path: string): string {
  const format = modelFormatOf(path)
  return format ? MODEL_INFO[format].label : ''
}

/**
 * 判断同目录资源是否属于允许读取的贴图、材质库或外部缓冲类型。
 * @author ddj 2026年12月29号
 * @param path 资源路径或相对引用
 * @returns 是否为允许读取的资源
 */
export function isModelAsset(path: string): boolean {
  return Object.hasOwn(ASSET_MIME, extensionOf(path))
}

/**
 * 同目录资源的响应 MIME。
 * @author ddj 2026年12月29号
 * @param path 资源路径或相对引用
 * @returns 对应 MIME；不在白名单内返回 null
 */
export function modelAssetMime(path: string): string | null {
  return ASSET_MIME[extensionOf(path)] ?? null
}

/**
 * 规范化模型内部引用的外部资源。
 * 网络地址一律拦截；绝对本机路径只取文件名，仍限制在模型所在目录内。
 * @author ddj 2026年12月29号
 * @param raw 模型文件里的资源引用
 * @returns 分类结果；local 带相对模型目录的路径
 */
export function modelRefOf(raw: string): ModelRef {
  const text = String(raw || '').trim()
  if (!text || text.includes('\0')) return { kind: 'blocked' }
  if (/^(?:blob:|data:|https?:|\/\/)/i.test(text)) {
    return text.startsWith('blob:') || text.startsWith('data:') ? { kind: 'inline' } : { kind: 'blocked' }
  }
  if (text.startsWith(MODEL_ASSET_PATH + '?') || text === MODEL_ASSET_PATH) return { kind: 'inline' }

  const normalized = text.replace(/\\/g, '/')
  const fileUrl = /^file:/i.test(normalized)
  const absolute = fileUrl || /^[A-Za-z]:\//.test(normalized) || normalized.startsWith('/')
  const segments = normalized.split('/').filter((part) => part !== '' && part !== '.')
  if (absolute) {
    const tail = segments.pop() ?? ''
    const base = decodeRef(tail.split(/[?#]/)[0] ?? '')
    return base && !/[\\/]/.test(base) && base !== '.' && base !== '..' ? { kind: 'local', path: base } : { kind: 'blocked' }
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(normalized)) return { kind: 'blocked' }
  if (segments.length === 0) return { kind: 'blocked' }

  const parts = segments.map((part) => decodeRef(part.split(/[?#]/)[0] ?? ''))
  if (parts.some((part) => !part || part === '.' || part === '..' || /[\\/]/.test(part))) return { kind: 'blocked' }
  return { kind: 'local', path: parts.join('/') }
}

/**
 * 解码资源路径中的百分号转义，坏转义保持原文。
 * @author ddj 2026年12月29号
 * @param text 单段路径
 * @returns 解码后的路径段
 */
function decodeRef(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}
