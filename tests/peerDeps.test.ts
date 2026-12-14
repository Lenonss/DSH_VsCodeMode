/**
 * Test peer declarations using real semver rules.
 * npm excludes undeclared prerelease tuples; DSH's compatibility gate passes includePrerelease.
 * @author ddj 2026年09月28号
 */
import { satisfies } from 'semver'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  peerDependencies?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  engines?: Record<string, string>
}

/** 跨版本样本用于验证宽松策略，不构成安装白名单。 */
const RELEASES = ['0.0.1', '0.1.7', '0.2.0', '1.0.0', '9.0.0']
const PRERELEASES = ['0.0.1-rc.1', '0.1.5-rc.3', '0.1.6-alpha.2', '0.1.7-alpha.2', '0.1.7-rc.2', '0.2.0-rc.1', '0.2.0-rc.2', '0.2.0-rc.3', '0.3.0-alpha.1', '1.0.0-rc.1', '9.0.0-alpha.1']
const dshPeers = Object.entries(pkg.peerDependencies ?? {}).filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))

for (const [name, range] of dshPeers) {
  describe(name + ' semantic range', () => {
    it.each(RELEASES)('accepts release %s in npm and the DSH gate', (version) => {
      expect(satisfies(version, range)).toBe(true)
      expect(satisfies(version, range, { includePrerelease: true })).toBe(true)
    })
    it.each(PRERELEASES)('accepts prerelease %s in DSH; npm retains its default exclusion', (version) => {
      expect(satisfies(version, range)).toBe(false)
      expect(satisfies(version, range, { includePrerelease: true })).toBe(true)
    })
  })
}

describe('peerDependencies', () => {
  const peers = pkg.peerDependencies ?? {}

  it('不再声明已从核心树消失的 dsh-client-runtime（G5）', () => {
    // 该包自 0.1.2-alpha.1 起移除（slots 改由 dsh-client-ui-renderer 提供），
    // 声明它会让 module-fallback 图指向不存在的包。
    expect(Object.keys(peers)).not.toContain('@deepseek-ai/dsh-client-runtime')
  })

  it('声明浏览器半实际 require 的 dsh-client-ui-primitives（G5）', () => {
    // 构建产物 lib/client.js 顶部 require 该虚拟模块，未声明属依赖清单缺失。
    expect(Object.keys(peers)).toContain('@deepseek-ai/dsh-client-ui-primitives')
  })

  it('六项 DSH peer 统一使用 *，不再枚举版本线或设置上界', () => {
    expect(dshPeers.map(([name]) => name).sort()).toEqual([
      '@deepseek-ai/dsh-client-ui-primitives',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-ui-slots',
      '@deepseek-ai/dsh-llm',
      '@deepseek-ai/dsh-settings',
      '@deepseek-ai/dsh-tools',
    ])
    for (const [name, range] of dshPeers) {
      expect(range, name).toBe('*')
    }
  })

  it('schema 库新名进 dependencies 钉 volatile 版，bare peer 保留旧安装树', () => {
    // 0.1.7 设置页需要 .volatile()（@deepseek-ai/schemastery 3.18.4 提供，3.18.1 无该方法）；
    // 且 npm 安装形态只装 dependencies（v0.5.2 教训：peer 在用户端解析不到）。
    expect(pkg.dependencies?.['@deepseek-ai/schemastery']).toBe('~3.18.4')
    expect(peers['@deepseek-ai/schemastery']).toBeUndefined()
    expect(peers.schemastery).toBeTruthy()
  })

  it('开发期 DSH 版本独立固定，不随宽松 peer 自动漂移', () => {
    const expected = {
      '@deepseek-ai/dsh-client-ui-primitives': '0.1.6-alpha.1',
      '@deepseek-ai/dsh-client-ui-settings': '0.1.0-rc.8',
      '@deepseek-ai/dsh-client-ui-slots': '0.0.1-rc.1',
      '@deepseek-ai/dsh-llm': '0.0.1-rc.1',
      '@deepseek-ai/dsh-settings': '0.1.0-rc.8',
      '@deepseek-ai/dsh-tools': '0.0.1-rc.1',
    }
    for (const [name, version] of Object.entries(expected)) {
      expect(pkg.devDependencies?.[name], name).toBe(version)
    }
  })

  it('React 与 Cordis 约束按版本隔离放宽，但不缩小下限', () => {
    expect(peers.cordis).toBe('>=4.0.0-rc <5')
    // 客户端 React 由宿主模块表提供：0.2.3-alpha.3 起宿主是 19，旧宿主是 18，
    // 所以声明必须同时接受两条线，换成单边 ^19 会拦住旧宿主安装。
    expect(peers.react).toBe('^18.2.0 || ^19.0.0')
    expect(peers['react-dom']).toBe('^18.2.0 || ^19.0.0')
    expect(peers.schemastery).toBe('^3.18.0')
  })

  it('React peer 区间同时放行 18.3 与 19.3（两端真实宿主版本）', () => {
    for (const range of [peers.react, peers['react-dom']]) {
      expect(satisfies('18.3.1', range as string), 'React 18 宿主').toBe(true)
      expect(satisfies('19.3.1', range as string), 'React 19 宿主').toBe(true)
    }
  })

  it('peer 区间不出现空串或占位值', () => {
    for (const [name, range] of Object.entries(peers)) {
      expect(typeof range, name).toBe('string')
      expect(range.trim(), name).not.toBe('')
      expect(range, name).not.toContain('workspace:')
    }
  })
})

/**
 * engines.dsh 显式声明：DSH 的兼容闸门用 includePrerelease=true 求值，
 * 且一旦声明 engines.dsh，peerDependencies 就不参与判定（dsh-app-boot unmetRequirements）。
 * 0.48.0 起把下限定在 0.2.3-alpha.3：低于它的宿主由框架直接判 incompatible 并跳过，
 * 插件管理器的版本页会显示「新版本需要更新 DSH」，插件自身不再保留旧宿主分支。
 * 0.53.1 起去掉上限：`<0.3.0-0` 让 DSH 0.3.0-rc.1 判不兼容、装不上 0.53.0，
 * 现在只保留下限，0.3 起的新宿主放行（是否逐功能可用由运行期能力探测兜底）。
 * @author ddj 2026年10月19号 / 2026年11月30号 / 2026年12月14号
 */
describe('engines.dsh', () => {
  const range = pkg.engines?.dsh

  /** 下限及以上的版本必须放行，含 0.3 起的后续版本线。 */
  const ACCEPTED = [
    '0.2.3-alpha.3', '0.2.3-alpha.10', '0.2.3-rc.1', '0.2.3', '0.2.4-alpha.1', '0.2.3-alpha.4',
    '0.3.0-alpha.1', '0.3.0-rc.1', '0.3.0', '1.0.0-rc.1', '9.0.0-alpha.1',
  ]

  /** 低于下限的宿主必须拦住（管理器据此显示"需要更新 DSH"）。 */
  const REJECTED = [
    '0.0.1', '0.1.7-rc.2', '0.2.0-rc.1', '0.2.1', '0.2.2', '0.2.2-rc.5', '0.2.3-alpha.2',
  ]

  it('声明为字符串区间，不是空串或通配', () => {
    expect(typeof range).toBe('string')
    expect(range?.trim()).not.toBe('')
    expect(range).not.toBe('*')
  })

  it('不含上限，避免新 DSH 被旧声明挡住安装', () => {
    expect(range).toBe('>=0.2.3-alpha.3')
  })

  it.each(ACCEPTED)('放行已适配版本 %s（DSH 闸门口径）', (version) => {
    expect(satisfies(version, range as string, { includePrerelease: true })).toBe(true)
  })

  it.each(REJECTED)('拦住未适配版本 %s（DSH 闸门口径）', (version) => {
    expect(satisfies(version, range as string, { includePrerelease: true })).toBe(false)
  })
})
