/**
 * dsh-vscode-mode host — 官方 MCP 接管信息。
 *
 * 0.2.3-alpha.3 起官方 `mcpManager` 与插件页「连接器」接管 MCP；`engines.dsh` 已把下限定在
 * 这一版，低于它的宿主根本加载不了本插件，所以这里不再做版本比较，只把运行中版本交给界面显示。
 * 作者 ddj 2026年11月30号
 */
import { detectVersionLive } from './dshVersion.js'

/** 给客户端的接管信息：官方接管恒成立，版本仅用于展示。 */
export interface OfficialMcpInfo {
  /** 运行中 DSH 的版本串；探测失败为空串。 */
  version: string
  /** 恒为 true：插件不再提供自管 MCP。 */
  official: true
}

/**
 * 读接管信息。
 * @public @author ddj 2026年11月30号
 * @returns 运行中版本与恒真的接管标记
 */
export async function officialMcpInfo(): Promise<OfficialMcpInfo> {
  return { version: await detectVersionLive(), official: true }
}
