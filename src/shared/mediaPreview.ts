/**
 * dsh-vscode-mode shared — 音频/视频格式判定、MIME 与流式读取地址。
 * 浏览器播放器和宿主 Range 路由共用同一套格式表。
 * @author ddj 2026年12月29号
 */
import { transportUrl } from './remoteChannel.js'

/** 支持的媒体大类。 */
export type MediaKind = 'audio' | 'video'

/** 单个 Range 响应的最大字节数，避免一次请求拉回过大的分片。 */
export const MEDIA_RANGE_CHUNK = 8 * 1024 * 1024

/** 音视频流式读取路由。 */
export const MEDIA_STREAM_PATH = '/edrv/media'

/** 媒体格式表。 */
export interface MediaInfo {
  kind: MediaKind
  label: string
  mime: string
}

const AUDIO_INFO: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  opus: 'audio/ogg',
}

const VIDEO_INFO: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  ogv: 'video/ogg',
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
 * 根据路径识别媒体类型、显示名称与 MIME。
 * @author ddj 2026年12月29号
 * @param path 文件路径
 * @returns 媒体信息；非音视频返回 null
 */
export function mediaInfoOf(path: string): MediaInfo | null {
  const ext = extensionOf(path)
  if (Object.hasOwn(AUDIO_INFO, ext)) return { kind: 'audio', label: '音频', mime: AUDIO_INFO[ext] }
  if (Object.hasOwn(VIDEO_INFO, ext)) return { kind: 'video', label: '视频', mime: VIDEO_INFO[ext] }
  return null
}

/**
 * 判断路径是否为可预览的音视频文件。
 * @author ddj 2026年12月29号
 * @param path 文件路径
 * @returns 是否为音频或视频
 */
export function isMediaPath(path: string): boolean {
  return mediaInfoOf(path) !== null
}

/**
 * 媒体文件响应使用的 MIME。
 * @author ddj 2026年12月29号
 * @param path 文件路径
 * @returns 对应 MIME；非媒体回退 octet-stream
 */
export function mediaMimeOf(path: string): string {
  return mediaInfoOf(path)?.mime ?? 'application/octet-stream'
}

/**
 * 媒体类型在界面上的显示名称。
 * @author ddj 2026年12月29号
 * @param path 文件路径
 * @returns 音频、视频或空串
 */
export function mediaLabelOf(path: string): string {
  return mediaInfoOf(path)?.label ?? ''
}

/**
 * 构造当前页面可访问的媒体流地址（含远程通道与反向代理前缀）。
 * @author ddj 2026年12月29号
 * @param sessionId 会话 id
 * @param path 媒体文件路径
 * @returns 同源媒体流地址
 */
export function mediaUrlOf(sessionId: string, path: string): string {
  const query = new URLSearchParams({ sessionId: String(sessionId || ''), path: String(path || '') })
  return transportUrl(MEDIA_STREAM_PATH + '?' + query.toString())
}
