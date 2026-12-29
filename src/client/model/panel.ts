/**
 * dsh-vscode-mode client — 按需加载的 3D 查看器脚本入口。
 * @author ddj 2026年12月29号
 */
import './viewer.css'
import type { ModelPanel } from './types.js'
import { createModelViewer } from './viewer.js'

/**
 * 在指定节点挂载 3D 查看器。
 * @author ddj 2026年12月29号
 * @param host 编辑区挂载节点
 * @param options 模型字节与回调
 * @returns 销毁句柄
 */
export const modelPanel: ModelPanel = (host, options) => createModelViewer(host, options)
