/**
 * dsh-vscode-mode client — 按需加载音视频播放器脚本并挂载到编辑区节点。
 * @author ddj 2026年12月29号
 */
import { loadChunk } from '../lazyPanel.js'
import type { MediaPanel, MediaViewHandle, MediaViewOptions } from './types.js'

const FILE = './client.media.js'

/**
 * 加载媒体播放器脚本并挂载。
 * @author ddj 2026年12月29号
 * @param host 编辑区节点
 * @param options 流地址与回调
 * @returns 播放器句柄
 */
export async function mountMedia(host: HTMLElement, options: MediaViewOptions): Promise<MediaViewHandle> {
  const exports = await loadChunk(FILE)
  const { mediaPanel } = exports
  if (typeof mediaPanel !== 'function') throw new Error('媒体播放器脚本缺少面板导出')
  return (mediaPanel as MediaPanel)(host, options)
}
