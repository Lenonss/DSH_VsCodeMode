/**
 * host officialMcp 测试：接管信息恒为真，版本只用于展示。
 * 版本比较已随 engines.dsh 下限移除；这里守住"别再把 official 变回可假"的契约。
 * 作者 ddj 2026年11月30号
 */
import { describe, expect, it } from 'vitest'
import { officialMcpInfo } from '../src/officialMcp.js'

describe('officialMcpInfo', () => {
  it('接管标记恒为 true，版本串原样给出（探测不到时为空串）', async () => {
    const info = await officialMcpInfo()
    expect(info.official).toBe(true)
    expect(typeof info.version).toBe('string')
  })
})
