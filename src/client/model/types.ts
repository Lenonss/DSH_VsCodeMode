/**
 * dsh-vscode-mode client — 3D 查看器与编辑区之间的选项和句柄类型。
 * @author ddj 2026年12月29号
 */
import type { ModelFormat } from '../../shared/modelPreview.js'

/** 挂载 3D 查看器所需的模型与回调。 */
export interface ModelViewOptions {
  /** 模型文件路径（用于显示与同目录资源相对地址）。 */
  path: string
  /** 已判定的模型格式。 */
  format: ModelFormat
  /** 当前会话 id（宿主读取同目录资源时校验作用域）。 */
  sessionId: string
  /** 模型文件原始字节。 */
  bytes: Uint8Array
  /** 更新编辑器状态栏。 */
  onStatus?: (text: string) => void
  /** 首个画面已渲染，模型页签可标记就绪。 */
  onReady?: () => void
  /** 解析或创建画面失败，传入用户可读原因。 */
  onError?: (message: string) => void
}

/** 查看器控制器句柄。 */
export interface ModelViewHandle {
  /** 停止绘制并释放画布、几何体、材质和贴图。 */
  destroy: () => void
}

/** 查看器脚本导出的挂载函数。 */
export type ModelPanel = (host: HTMLElement, options: ModelViewOptions) => ModelViewHandle
