/**
 * dsh-vscode-mode host — 宿主能力探测。
 *
 * 0.48.0 起 `engines.dsh` 下限为 0.2.3-alpha.3：注册表换代、React 19、`writeBytes` 都已是
 * 既成事实，插件不再按版本分支；这里只保留"宿主对象上是否真有该能力"的判定，供写盘入口
 * 在文件系统服务缺席时回落 node:fs。
 * 作者 ddj 2026年11月30号
 */

/**
 * 纯能力判定：文件系统服务是否提供 writeBytes（0.2.3-alpha.3 起）。
 * @public @author ddj 2026年11月30号
 * @param fs 宿主文件系统服务（可为空）
 * @returns 能否按字节原样写入
 */
export function hasWriteBytes(fs: unknown): boolean {
  const write = (fs as { writeBytes?: unknown } | undefined)?.writeBytes
  return typeof write === 'function'
}
