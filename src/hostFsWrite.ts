/**
 * dsh-vscode-mode host — ctx.fs 写入参数的新旧签名适配。
 *
 * DSH 0.4.1-alpha.1 起 writeText/writeBytes 的第三参改为 FsWriteOptions：
 * `{ createMode, expected?: guard }`；此前第三参直接是 guard。旧宿主收到 options 对象时
 * 无法识别其中的 guard（`kind` 不在对象顶层），会把它当成无条件写入而静默丢弃版本守卫，
 * 因此不能对旧宿主先试新签名。
 *
 * 新宿主会在任何写盘副作用之前以 FS_INVALID_ARGUMENT 拒绝旧签名（错误信息提示
 * `createMode` 与 `options.expected`），所以可以先按旧签名调用，仅在命中该参数错误时
 * 改用新签名重试，并按 fs 实例缓存签名代际，避免每次写入都多一次失败调用。
 */

/** fs 实例所使用的写入签名代际：旧宿主第三参是 guard，新宿主第三参是 options。 */
type WriteStyle = 'legacy' | 'options'

/** 按 fs 实例记录已确认的签名代际（不同宿主实例互不影响）。 */
const styles = new WeakMap<object, WriteStyle>()

/** 新宿主写入文件时使用的创建权限位。 */
const CREATE_MODE = 0o644

/**
 * 是否为“新宿主收到旧签名”的参数错误：只有这种错误才允许切换签名重试。
 * @param error 捕获到的异常
 * @returns 是否命中参数错误
 */
function isOptionsWriteError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { code, message } = error as { code?: unknown; message?: unknown }
  return code === 'FS_INVALID_ARGUMENT'
    && typeof message === 'string'
    && message.includes('createMode')
    && message.includes('options.expected')
}

/**
 * 把旧式 guard 组装成新宿主需要的 FsWriteOptions。
 * @param expected 旧式 guard（可为空）
 * @returns options 对象
 */
function optionsOf(expected: unknown): { createMode: number; expected?: unknown } {
  return expected === undefined ? { createMode: CREATE_MODE } : { createMode: CREATE_MODE, expected }
}

/**
 * 统一的写入调用：旧签名优先，命中新宿主的参数错误后按新签名重试。
 * @param fs 宿主文件系统服务
 * @param method writeText 或 writeBytes
 * @param target resolve 产出的目标
 * @param payload 文本或字节
 * @param expected 写入守卫（可为空）
 * @param signal 取消信号
 * @param sandboxPolicy 沙箱策略
 * @returns 宿主写入结果
 */
async function callWrite(
  fs: any, method: 'writeText' | 'writeBytes', target: unknown, payload: string | Uint8Array,
  expected?: unknown, signal?: unknown, sandboxPolicy?: unknown,
): Promise<any> {
  // 方法须挂在服务对象上调用（宿主实现依赖 this）。
  const write = (...args: unknown[]) => (fs[method] as (...a: unknown[]) => Promise<unknown>).apply(fs, args)
  if (styles.get(fs) !== 'options') {
    try {
      const result = await write(target, payload, expected, signal, sandboxPolicy)
      styles.set(fs, 'legacy')
      return result
    } catch (error) {
      // 其它错误（冲突、沙箱拒绝、IO 失败等）原样抛出，绝不重试。
      if (!isOptionsWriteError(error)) throw error
      styles.set(fs, 'options')
    }
  }
  return write(target, payload, optionsOf(expected), signal, sandboxPolicy)
}

/**
 * 以兼容新旧宿主的方式写入文本。
 * @param fs 宿主文件系统服务
 * @param target resolve 产出的目标
 * @param content 文本内容
 * @param expected 写入守卫（可为空）
 * @param signal 取消信号
 * @param sandboxPolicy 沙箱策略
 * @returns 宿主写入结果
 */
export function writeHostText(
  fs: any, target: unknown, content: string, expected?: unknown, signal?: unknown, sandboxPolicy?: unknown,
): Promise<any> {
  return callWrite(fs, 'writeText', target, content, expected, signal, sandboxPolicy)
}

/**
 * 以兼容新旧宿主的方式写入字节。
 * @param fs 宿主文件系统服务
 * @param target resolve 产出的目标
 * @param data 字节内容
 * @param expected 写入守卫（可为空）
 * @param signal 取消信号
 * @param sandboxPolicy 沙箱策略
 * @returns 宿主写入结果
 */
export function writeHostBytes(
  fs: any, target: unknown, data: Uint8Array, expected?: unknown, signal?: unknown, sandboxPolicy?: unknown,
): Promise<any> {
  return callWrite(fs, 'writeBytes', target, data, expected, signal, sandboxPolicy)
}
