/** ctx.fs 写入参数新旧签名兼容层测试。 */
import { describe, expect, it, vi } from 'vitest'
import { writeHostBytes, writeHostText } from '../src/hostFsWrite.js'

const GUARD = { kind: 'replaceIfVersion', version: 'v1' } as const
const SIGNAL = { aborted: false }
const POLICY = { allowWrite: true }
const NEW_HOST_MESSAGE = 'cannot write "demo": set createMode to an integer from 0o000 through 0o777 and put the write guard in options.expected'

/** 构造新宿主的参数错误（与宿主实际抛出的错误同形）。 */
function invalidArgumentError(message = NEW_HOST_MESSAGE): Error {
  return Object.assign(new Error(message), { code: 'FS_INVALID_ARGUMENT' })
}

/** 旧宿主：第三参直接是 guard。 */
function legacyHost() {
  const calls: unknown[][] = []
  const record = async function (this: unknown, ...args: unknown[]) {
    calls.push([this, ...args])
    return { generation: 'legacy' }
  }
  return { calls, writeText: vi.fn(record), writeBytes: vi.fn(record) }
}

/** 新宿主：第三参必须是带整数 createMode 的 options，否则按真实宿主报参数错误。 */
function optionsHost(kind: 'text' | 'bytes') {
  const calls: unknown[][] = []
  const impl = async function (this: unknown, target: unknown, payload: unknown, options?: any, signal?: unknown, policy?: unknown) {
    calls.push([this, target, payload, options, signal, policy])
    if (!options || typeof options.createMode !== 'number') throw invalidArgumentError()
    return { generation: 'options' }
  }
  return kind === 'text'
    ? { calls, writeText: vi.fn(impl) }
    : { calls, writeBytes: vi.fn(impl) }
}

describe('writeHostText', () => {
  it('旧宿主按原签名透传 guard/signal/policy，且方法 this 绑定到 fs 实例', async () => {
    const host = legacyHost()
    const target = { targetKey: 'a.txt' }
    await expect(writeHostText(host, target, 'text', GUARD, SIGNAL, POLICY)).resolves.toEqual({ generation: 'legacy' })
    expect(host.calls).toHaveLength(1)
    expect(host.calls[0]).toEqual([host, target, 'text', GUARD, SIGNAL, POLICY])
    await writeHostText(host, target, 'second', GUARD)
    expect(host.calls).toHaveLength(2)
    expect(host.calls[1]?.slice(0, 4)).toEqual([host, target, 'second', GUARD])
  })

  it('新宿主命中参数错误后改用 options 重试，并按 fs 实例缓存签名代际', async () => {
    const host = optionsHost('text')
    const target = { targetKey: 'a.txt' }
    await expect(writeHostText(host, target, 'text', GUARD, SIGNAL, POLICY)).resolves.toEqual({ generation: 'options' })
    expect(host.writeText).toHaveBeenCalledTimes(2)
    expect(host.calls[0]?.slice(0, 6)).toEqual([host, target, 'text', GUARD, SIGNAL, POLICY])
    expect(host.calls[1]?.slice(0, 6)).toEqual([host, target, 'text', { createMode: 0o644, expected: GUARD }, SIGNAL, POLICY])
    await writeHostText(host, target, 'second', GUARD, SIGNAL, POLICY)
    expect(host.writeText).toHaveBeenCalledTimes(3)
    expect(host.calls[2]?.[3]).toEqual({ createMode: 0o644, expected: GUARD })
  })

  it('无 guard 时新签名只带 createMode，不携带 expected 字段', async () => {
    const host = optionsHost('text')
    await writeHostText(host, { targetKey: 'a.txt' }, 'text')
    const options = host.calls[1]?.[3] as Record<string, unknown>
    expect(options).toEqual({ createMode: 0o644 })
    expect('expected' in options).toBe(false)
  })

  it('其它错误原样抛出且不重试（含缺少新宿主参数错误特征的 FS_INVALID_ARGUMENT）', async () => {
    const conflict = Object.assign(new Error('version conflict'), { code: 'FS_CONFLICT' })
    const host = { writeText: vi.fn(async () => { throw conflict }) }
    await expect(writeHostText(host, { targetKey: 'a.txt' }, 'text', GUARD)).rejects.toBe(conflict)
    expect(host.writeText).toHaveBeenCalledTimes(1)

    const otherArgumentError = invalidArgumentError('invalid argument: missing createMode hint')
    const host2 = { writeText: vi.fn(async () => { throw otherArgumentError }) }
    await expect(writeHostText(host2, { targetKey: 'a.txt' }, 'text', GUARD)).rejects.toBe(otherArgumentError)
    expect(host2.writeText).toHaveBeenCalledTimes(1)

    const wrongCode = Object.assign(new Error(NEW_HOST_MESSAGE), { code: 'FS_OTHER' })
    const host3 = { writeText: vi.fn(async () => { throw wrongCode }) }
    await expect(writeHostText(host3, { targetKey: 'a.txt' }, 'text', GUARD)).rejects.toBe(wrongCode)
    expect(host3.writeText).toHaveBeenCalledTimes(1)
  })
})

describe('writeHostBytes', () => {
  it('旧宿主按原签名写入字节并透传 guard', async () => {
    const host = legacyHost()
    const target = { targetKey: 'a.bin' }
    const data = new Uint8Array([1, 2, 3])
    await expect(writeHostBytes(host, target, data, GUARD)).resolves.toEqual({ generation: 'legacy' })
    expect(host.calls).toHaveLength(1)
    expect(host.calls[0]?.slice(0, 4)).toEqual([host, target, data, GUARD])
  })

  it('新宿主按 options 重试并保留字节内容与守卫', async () => {
    const host = optionsHost('bytes')
    const target = { targetKey: 'a.bin' }
    const data = new Uint8Array([4, 5, 6])
    await expect(writeHostBytes(host, target, data, GUARD, SIGNAL, POLICY)).resolves.toEqual({ generation: 'options' })
    expect(host.calls).toHaveLength(2)
    expect(host.calls[0]?.slice(0, 6)).toEqual([host, target, data, GUARD, SIGNAL, POLICY])
    expect(host.calls[1]?.slice(0, 6)).toEqual([host, target, data, { createMode: 0o644, expected: GUARD }, SIGNAL, POLICY])
  })
})
