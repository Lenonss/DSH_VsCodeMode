/**
 * dsh-vscode-mode client — 音视频播放器与编辑区之间的类型。
 * @author ddj 2026年12月29号
 */
import type { MediaKind } from '../../shared/mediaPreview.js'

/** 挂载媒体播放器所需的流地址与回调。 */
export interface MediaViewOptions {
  path: string
  sessionId: string
  kind: MediaKind
  mime: string
  label: string
  streamUrl: string
  onStatus?: (text: string) => void
  onReady?: () => void
  onError?: (message: string) => void
}

/** 媒体播放器句柄。 */
export interface MediaViewHandle {
  destroy: () => void
}

/** 按需媒体脚本导出的挂载函数。 */
export type MediaPanel = (host: HTMLElement, options: MediaViewOptions) => MediaViewHandle
