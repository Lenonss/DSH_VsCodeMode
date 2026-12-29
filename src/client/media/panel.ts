/**
 * dsh-vscode-mode client — 按需加载的音频/视频播放器脚本入口。
 * @author ddj 2026年12月29号
 */
import './panel.css'
import type { MediaPanel } from './types.js'
import { createMediaPlayer } from './player.js'

/**
 * 在指定节点挂载音频/视频播放器。
 * @author ddj 2026年12月29号
 * @param host 编辑区节点
 * @param options 流地址与回调
 * @returns 销毁句柄
 */
export const mediaPanel: MediaPanel = (host, options) => createMediaPlayer(host, options)
