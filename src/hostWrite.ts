/**
 * dsh-vscode-mode host — 统一写盘入口（版本隔离的落点）。
 *
 * 0.2.3-alpha.3 起宿主的 `ctx.fs` 提供 `writeBytes`：本地、沙箱、SSH 环境都按字节原样落盘。
 * 本模块把插件的工作区写入都收进这个入口：
 * - 宿主有 `writeBytes`（且调用方没要求 flag/mode 这类 node 专有语义）→ 走 ctx.fs；
 * - 旧宿主、未绑定服务、或写入被沙箱拒绝 → 原样回落 `node:fs`，行为与升级前一致。
 *
 * 为什么不是"全都走 ctx.fs"：`wx`（不存在才写）与 `mode`（权限位）在文件系统服务里没有等价物，
 * 而插件用它们写临时文件与凭据文件，换成 ctx.fs 会静默丢掉这两条约束。
 * 作者 ddj 2026年11月30号
 */
import { writeFile as nodeWriteFile } from 'node:fs/promises'
import { hasWriteBytes } from './hostCapabilities.js'

/** 只声明本模块用到的那一个写入口。 */
interface ByteSink {
  /** 按字节写入；失败时抛出，由本模块决定是否回落。 */
  writeBytes: (target: string, data: Uint8Array) => Promise<unknown>
}

/** node:fs 的写入选项子集（只用于判断能否交给 ctx.fs）。 */
interface WriteOptions {
  encoding?: BufferEncoding | null
  flag?: string
  mode?: number
}

/** 已绑定的宿主写入服务；未绑定表示按旧能力运行。 */
let sink: ByteSink | undefined

/** 是否已经提示过"本次运行里 ctx.fs 写入被拒、已回落 node:fs"。 */
let warned = false

/**
 * 绑定宿主文件系统服务（在插件 apply 时调用一次）。
 * @public @author ddj 2026年11月30号
 * @param fs 宿主 ctx.fs（可为空或形状不认识）
 * @returns 无
 */
export function bindHostFs(fs: unknown): void {
  if (!hasWriteBytes(fs)) {
    sink = undefined
    return
  }
  const candidate = fs as ByteSink
  sink = { writeBytes: (target, data) => candidate.writeBytes(target, data) }
}

/**
 * 复位绑定（测试隔离用；运行中的插件不调用）。
 * @public @author ddj 2026年11月30号
 * @returns 无
 */
export function resetHostWrite(): void {
  sink = undefined
  warned = false
}

/**
 * 该选项组合能否交给 ctx.fs：只接受编码声明，flag/mode 必须留给 node:fs。
 * @author ddj 2026年11月30号
 * @param options node:fs 的写入选项
 * @returns 能否走 ctx.fs
 */
function canUseHost(options: string | WriteOptions | undefined): boolean {
  if (options === undefined || typeof options === 'string') return true
  return options.flag === undefined && options.mode === undefined
}

/**
 * 把写入内容归一为字节：字符串按 utf8（与 node:fs 的 'utf8' 写入等价）。
 * @author ddj 2026年11月30号
 * @param data 待写入内容
 * @returns 字节视图
 */
function bytesOf(data: string | Uint8Array | ArrayBuffer): Uint8Array {
  if (typeof data === 'string') return new Uint8Array(Buffer.from(data, 'utf8'))
  if (data instanceof Uint8Array) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  return new Uint8Array(data)
}

/**
 * 统一的写盘入口（node:fs.writeFile 的可替代子集）。
 *
 * 先试 ctx.fs.writeBytes，失败或不可用时回落 node:fs：沙箱拒绝、目标在工作区外、
 * 旧宿主没有该 API 都走回落，因此调用方不需要自己判断版本。
 * @public @author ddj 2026年11月30号
 * @param target 目标路径（绝对路径）
 * @param data 文本或字节
 * @param options 编码或 node:fs 选项（含 flag/mode 时直接走 node:fs）
 * @returns 写完即 resolve
 */
export async function writeFile(
  target: string,
  data: string | Uint8Array | ArrayBuffer,
  options?: string | WriteOptions,
): Promise<void> {
  const active = sink
  if (active && canUseHost(options)) {
    try {
      await active.writeBytes(target, bytesOf(data))
      return
    } catch (error) {
      if (!warned) {
        warned = true
        // 只提示一次：工作区外写入被沙箱拒绝是常态，没必要每次刷日志。
        console.warn('[dsh-vscode-mode] ctx.fs 写入不可用，已回落 node:fs：' + String(error))
      }
    }
  }

  if (typeof data === 'string') {
    await nodeWriteFile(target, data, options as BufferEncoding | WriteOptions | undefined)
    return
  }
  await nodeWriteFile(target, data instanceof Uint8Array ? data : new Uint8Array(data))
}
