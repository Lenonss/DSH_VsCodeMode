/**
 * dsh-vscode-mode host — 统一写盘入口（版本隔离的落点）。
 *
 * 0.2.3-alpha.3 起宿主的 `ctx.fs` 提供 `writeBytes`：本地、沙箱、SSH 环境都按字节原样落盘。
 * 本模块把插件的工作区写入都收进这个入口：
 * - 宿主有 `writeBytes`（且调用方没要求 flag/mode 这类 node 专有语义）→ 走 ctx.fs；
 * - 旧宿主、未绑定服务、或写入被沙箱拒绝 → 原样回落 `node:fs`，行为与升级前一致。
 *
 * `writeBytes` 的第一个参数是 `resolve()` 产出的 FsTarget（`{ targetKey, displayPath }`），
 * 不是路径字符串：直接传路径会让宿主解引用 undefined（TypeError: ... reading 'startsWith'），
 * 所以每次写入都要先 resolve，两步任一失败都按"宿主不可用"回落。
 *
 * 为什么不是"全都走 ctx.fs"：`wx`（不存在才写）与 `mode`（权限位）在文件系统服务里没有等价物，
 * 而插件用它们写临时文件与凭据文件，换成 ctx.fs 会静默丢掉这两条约束。
 * 作者 ddj 2026年11月30号
 */
import { writeFile as nodeWriteFile } from 'node:fs/promises'
import { hasWriteBytes } from './hostCapabilities.js'
import { writeHostBytes } from './hostFsWrite.js'

/** 宿主文件系统服务里本模块用到的两个入口（方法须挂在服务对象上调用，宿主实现依赖 this）。 */
interface HostFs {
  /** 把路径解析成后端身份；绝对路径原样、相对路径按后端默认目录解析。 */
  resolve: (path: string) => Promise<unknown>
  /** 按字节写入 resolve 产出的目标；失败时抛出，由本模块决定是否回落。 */
  writeBytes: (target: unknown, data: Uint8Array) => Promise<unknown>
}

/** node:fs 的写入选项子集（只用于判断能否交给 ctx.fs）。 */
interface WriteOptions {
  encoding?: BufferEncoding | null
  flag?: string
  mode?: number
}

/** 已绑定的宿主写入服务；未绑定表示按旧能力运行。 */
let sink: HostFs | undefined

/** 是否已经提示过"本次运行里 ctx.fs 写入被拒、已回落 node:fs"。 */
let warned = false

/**
 * 绑定宿主文件系统服务（在插件 apply 时调用一次）。
 *
 * 缺 `resolve` 就无从产出写入所需的目标，此时按"没有这条通道"处理，由 node:fs 兜底。
 * @public @author ddj 2026年12月14号
 * @param fs 宿主 ctx.fs（可为空或形状不认识）
 * @returns 无
 */
export function bindHostFs(fs: unknown): void {
  const candidate = fs as Partial<HostFs> | undefined
  if (!hasWriteBytes(fs) || typeof candidate?.resolve !== 'function') {
    sink = undefined
    return
  }
  const host = candidate as HostFs
  sink = {
    resolve: path => host.resolve(path),
    // 第三参签名在新旧宿主间不同，交由 writeHostBytes 按实例探测并带正确的写入选项。
    writeBytes: (target, data) => writeHostBytes(host, target, data),
  }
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
 * 先 resolve 再用 ctx.fs.writeBytes，失败或不可用时回落 node:fs：沙箱拒绝、目标在工作区外、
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
      const resolved = await active.resolve(target)
      await active.writeBytes(resolved, bytesOf(data))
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
