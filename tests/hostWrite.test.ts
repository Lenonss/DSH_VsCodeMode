/**
 * host hostWrite 测试：统一写盘入口的两条路径与回落。
 * 关键约束：旧宿主（无 writeBytes）行为必须与升级前完全一致；flag/mode 语义不能被 ctx.fs 吞掉。
 * 作者 ddj 2026年11月30号
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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

describe('writeFile', () => {
  it('未绑定宿主服务时走 node:fs，内容按 utf8 落盘', async () => {
    const target = join(dir, 'plain.txt')
    await writeFile(target, '你好', 'utf8')
    expect(await readFile(target, 'utf8')).toBe('你好')
  })

  it('绑定 writeBytes 后由文件系统服务写入，字节即 utf8', async () => {
    const seen: Array<{ target: string; text: string }> = []
    bindHostFs({ writeBytes: async (target: string, data: Uint8Array) => { seen.push({ target, text: Buffer.from(data).toString('utf8') }) } })
    const target = join(dir, 'via-fs.txt')
    await writeFile(target, '沙箱写入', 'utf8')

    expect(seen).toHaveLength(1)
    expect(seen[0]?.target).toBe(target)
    expect(seen[0]?.text).toBe('沙箱写入')
  })

  it('文件系统服务拒绝时回落 node:fs，不让写入丢失', async () => {
    bindHostFs({ writeBytes: async () => { throw new Error('outside workspace') } })
    const target = join(dir, 'fallback.txt')
    await writeFile(target, '回落内容', 'utf8')
    expect(await readFile(target, 'utf8')).toBe('回落内容')
  })

  it('带 flag 的写入不进文件系统服务（wx 语义只能由 node:fs 保证）', async () => {
    let called = 0
    bindHostFs({ writeBytes: async () => { called += 1 } })
    const target = join(dir, 'once.txt')
    await writeFile(target, 'a', { flag: 'wx' })
    await expect(writeFile(target, 'b', { flag: 'wx' })).rejects.toThrow()
    expect(called).toBe(0)
    expect(await readFile(target, 'utf8')).toBe('a')
  })
})
