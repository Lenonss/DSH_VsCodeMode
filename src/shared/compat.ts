/**
 * dsh-vscode-mode 双面契约 — 开发形态信息。
 * Purity rule: no node/react imports (same as types.ts / rpc.ts)。
 * 作者 ddj 2026-08-24 / 2026年11月30号
 */

/** 开发形态信息：profile 中以 link: 依赖 + junction 指向工作区的安装形态。 */
export interface DevFormInfo {
  enabled: boolean
  path?: string
}
