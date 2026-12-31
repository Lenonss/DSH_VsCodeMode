/**
 * host hostWrite 测试：统一写盘入口的两条路径与回落。
 * 关键约束：writeBytes 的入参必须是 resolve() 产出的目标（传路径字符串会让宿主抛
 * TypeError: ... reading 'startsWith'）；旧宿主/缺 resolve 行为与升级前完全一致；
 * flag/mode 语义不能被 ctx.fs 吞掉。
 * 作者 ddj 2026年11月30号
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindHostFs, resetHostWrite, writeFile } from '../src/hostWrite.js'

let dir = ''

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dsh-edrv-hostwrite-'))
  resetHostWrite()
})

afterEach(async () => {
  resetHostWrite()
  if (dir) await rm(dir, { recursive: true, force: true })
})

/** 假宿主文件系统服务：行为对齐真实契约，路径字符串进 writeBytes 即按宿主的方式报错。 */
function fakeHostFs(options: {
  resolve?: (path: string) => Promise<unknown>
  write?: (target: unknown, data: Uint8Array) => Promise<unknown>
} = {}) {
  const resolve = options.resolve ?? (async (path: string) => ({ targetKey: path, displayPath: path }))
  const write = options.write ?? (async () => undefined)
  return {
    resolve,
    async writeBytes(target: unknown, data: Uint8Array) {
      if (typeof target !== 'object' || target === null) {
        throw new TypeError("Cannot read properties of undefined (reading 'startsWith')")
      }
      return write(target, data)
    },
  }
}

describe('writeFile', () => {
  it('未绑定宿主服务时走 node:fs，内容按 utf8 落盘', async () => {
    const target = join(dir, 'plain.txt')
    await writeFile(target, '你好', 'utf8')
    expect(await readFile(target, 'utf8')).toBe('你好')
  })

  it('绑定后由文件系统服务写入：收到的是 resolve 产出的目标，字节即 utf8', async () => {
    const seen: Array<{ target: unknown; text: string }> = []
    bindHostFs(fakeHostFs({ write: async (target, data) => { seen.push({ target, text: Buffer.from(data).toString('utf8') }) } }))
    const target = join(dir, 'via-fs.txt')
    await writeFile(target, '沙箱写入', 'utf8')

    expect(seen).toHaveLength(1)
    expect(seen[0]?.target).toEqual({ targetKey: target, displayPath: target })
    expect(seen[0]?.text).toBe('沙箱写入')
  })

  it('只有 writeBytes、没有 resolve 的宿主按未绑定处理（不走会抛 TypeError 的通道）', async () => {
    let called = 0
    bindHostFs({ writeBytes: async () => { called += 1 } })
    const target = join(dir, 'no-resolve.txt')
    await writeFile(target, '本地写入', 'utf8')

    expect(called).toBe(0)
    expect(await readFile(target, 'utf8')).toBe('本地写入')
  })

  it('resolve 失败时回落 node:fs，不让写入丢失', async () => {
    bindHostFs(fakeHostFs({ resolve: async () => { throw new Error('outside workspace') } }))
    const target = join(dir, 'fallback-resolve.txt')
    await writeFile(target, '回落内容', 'utf8')
    expect(await readFile(target, 'utf8')).toBe('回落内容')
  })

  it('文件系统服务拒绝时回落 node:fs，不让写入丢失', async () => {
    bindHostFs(fakeHostFs({ write: async () => { throw new Error('FS_SANDBOX_DENIED') } }))
    const target = join(dir, 'fallback.txt')
    await writeFile(target, '回落内容', 'utf8')
    expect(await readFile(target, 'utf8')).toBe('回落内容')
  })

  it('带 flag 的写入不进文件系统服务（wx 语义只能由 node:fs 保证）', async () => {
    let called = 0
    bindHostFs(fakeHostFs({ write: async () => { called += 1 } }))
    const target = join(dir, 'once.txt')
    await writeFile(target, 'a', { flag: 'wx' })
    await expect(writeFile(target, 'b', { flag: 'wx' })).rejects.toThrow()
    expect(called).toBe(0)
    expect(await readFile(target, 'utf8')).toBe('a')
  })

  it('新宿主 writeBytes 要求 options 第三参：参数错误后按 options 重试并写入', async () => {
    const seen: Array<{ target: unknown; data: Uint8Array; options?: unknown }> = []
    const target = join(dir, 'options-host.txt')
    bindHostFs({
      async resolve(path: string) { return { targetKey: path } },
      async writeBytes(resolved: unknown, data: Uint8Array, options?: any) {
        if (!options || typeof options.createMode !== 'number') {
          throw Object.assign(
            new Error('cannot write "x": set createMode to an integer from 0o000 through 0o777 and put the write guard in options.expected'),
            { code: 'FS_INVALID_ARGUMENT' },
          )
        }
        seen.push({ target: resolved, data, options })
      },
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await writeFile(target, 'options', 'utf8')
    expect(seen).toHaveLength(1)
    expect(seen[0]?.target).toEqual({ targetKey: target })
    expect(Buffer.from(seen[0]!.data).toString('utf8')).toBe('options')
    expect(seen[0]?.options).toEqual({ createMode: 0o644 })
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})
