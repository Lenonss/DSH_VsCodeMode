/**
 * dsh-vscode-mode client — 按需加载 3D 查看器脚本并挂载到编辑区节点。
 * @author ddj 2026年12月29号
 */
import { loadChunk } from '../lazyPanel.js'
import type { ModelPanel, ModelViewHandle, ModelViewOptions } from './types.js'

const FILE = './client.model.js'

/**
 * 加载查看器脚本并挂载。
 * @author ddj 2026年12月29号
 * @param host 编辑区节点
 * @param options 模型字节与回调
 * @returns 查看器句柄
 */
export async function mountModel(host: HTMLElement, options: ModelViewOptions): Promise<ModelViewHandle> {
  const exports = await loadChunk(FILE)
  const { modelPanel } = exports
  if (typeof modelPanel !== 'function') throw new Error('3D 查看器脚本缺少面板导出')
  return (modelPanel as ModelPanel)(host, options)
}
