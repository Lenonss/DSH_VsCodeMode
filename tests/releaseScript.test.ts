import { describe, expect, it } from 'vitest'
import {
  DEFAULT_OPTS,
  compareVersions,
  isReleasePath,
  parseArgs,
  repoSlugOf,
  selectPaths,
  syncReadme,
} from '../scripts/release.mjs'

describe('parseArgs', () => {
  it('读取位置版本号与 --version', () => {
    expect(parseArgs(['1.2.3']).version).toBe('1.2.3')
    expect(parseArgs(['--version', '1.2.4']).version).toBe('1.2.4')
  })

  it('读取 --summary 与可重复的 --include', () => {
    const opts = parseArgs(['--summary', '修复 | 问题', '--include', 'a.txt', '--include', 'docs/b.md'])
    expect(opts.summary).toBe('修复 | 问题')
    expect(opts.include).toEqual(['a.txt', 'docs/b.md'])
  })

  it('读取所有布尔开关', () => {
    const opts = parseArgs(['--dry-run', '--no-watch', '--verify-only', '--skip-tests', '--no-push'])
    expect(opts.dryRun).toBe(true)
    expect(opts.noWatch).toBe(true)
    expect(opts.verifyOnly).toBe(true)
    expect(opts.skipTests).toBe(true)
    expect(opts.noPush).toBe(true)
  })

  it('数值参数不吞掉后续参数', () => {
    const opts = parseArgs([
      '--poll-sec', '5',
      '--watch-timeout-min', '10',
      '--verify-timeout-min', '3',
      '--max-reruns', '4',
      '--test-workers', '2',
      '1.2.3', '--dry-run',
    ])
    expect(opts.pollSec).toBe(5)
    expect(opts.watchTimeoutMin).toBe(10)
    expect(opts.verifyTimeoutMin).toBe(3)
    expect(opts.maxReruns).toBe(4)
    expect(opts.testWorkers).toBe(2)
    expect(opts.version).toBe('1.2.3')
    expect(opts.dryRun).toBe(true)
  })

  it('默认值', () => {
    const opts = parseArgs([])
    expect(opts).toEqual({ ...DEFAULT_OPTS, include: [] })
    expect(opts.version).toBe('')
    expect(opts.summary).toBe('')
    expect(opts.include).toEqual([])
    expect(opts.dryRun).toBe(false)
    expect(opts.noWatch).toBe(false)
    expect(opts.verifyOnly).toBe(false)
    expect(opts.skipTests).toBe(false)
    expect(opts.testWorkers).toBe(4)
    expect(opts.noPush).toBe(false)
    expect(opts.pollSec).toBe(20)
    expect(opts.watchTimeoutMin).toBe(45)
    expect(opts.verifyTimeoutMin).toBe(20)
    expect(opts.maxReruns).toBe(2)
    expect(opts.branch).toBe('main')
  })

  it('非法版本号报错', () => {
    expect(() => parseArgs(['1.2'])).toThrow()
    expect(() => parseArgs(['--version', 'v1.2.3'])).toThrow()
    expect(() => parseArgs(['1.2.3.4'])).toThrow()
    expect(() => parseArgs(['1.2.x'])).toThrow()
  })

  it('未知参数报错', () => {
    expect(() => parseArgs(['--bogus'])).toThrow()
    expect(() => parseArgs(['1.2.3', '2.0.0'])).toThrow()
  })

  it('缺少参数值报错', () => {
    expect(() => parseArgs(['--version'])).toThrow()
    expect(() => parseArgs(['--version', '--dry-run'])).toThrow()
    expect(() => parseArgs(['--summary'])).toThrow()
    expect(() => parseArgs(['--include'])).toThrow()
  })

  it('数值参数非正整数报错', () => {
    for (const name of ['--poll-sec', '--watch-timeout-min', '--verify-timeout-min', '--max-reruns', '--test-workers']) {
      expect(() => parseArgs([name, '0'])).toThrow()
      expect(() => parseArgs([name, '-1'])).toThrow()
      expect(() => parseArgs([name, '1.5'])).toThrow()
      expect(() => parseArgs([name, 'abc'])).toThrow()
      expect(() => parseArgs([name])).toThrow()
    }
  })

  it('拒绝预发布与带后缀的版本号（发布脚本只处理稳定 x.y.z）', () => {
    expect(() => parseArgs(['1.2.3-rc.1'])).toThrow()
    expect(() => parseArgs(['1.2.3foo'])).toThrow()
  })
})

describe('compareVersions', () => {
  it('比较主版本、次版本、修订号', () => {
    expect(compareVersions('2.0.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareVersions('1.3.0', '1.2.9')).toBeGreaterThan(0)
    expect(compareVersions('1.2.4', '1.2.3')).toBeGreaterThan(0)
    expect(compareVersions('1.2.3', '1.2.4')).toBeLessThan(0)
    expect(compareVersions('1.2.3', '1.3.0')).toBeLessThan(0)
    expect(compareVersions('1.2.3', '2.0.0')).toBeLessThan(0)
  })

  it('相等返回 0', () => {
    expect(compareVersions('1.2.3', '1.2.3')).toBe(0)
  })

  it('非法输入返回 NaN', () => {
    expect(compareVersions('abc', '1.2.3')).toBeNaN()
    expect(compareVersions('1.2.3', 'x.y.z')).toBeNaN()
    expect(compareVersions('1.2', '1.2.3')).toBeNaN()
    expect(compareVersions('', '1.2.3')).toBeNaN()
  })
})

describe('isReleasePath', () => {
  it('白名单目录与发布文档纳入', () => {
    for (const path of [
      'src/a.ts',
      'tests/a.test.ts',
      'skills/demo/SKILL.md',
      'scripts/release.mjs',
      'locale/zh.json',
      'assets/icon.svg',
      'unity/Packages/foo/package.json',
      '.dsh/skills/demo/SKILL.md',
      'docs/release-1.2.3.md',
      'src\\win\\path.ts',
    ]) {
      expect(isReleasePath(path), path).toBe(true)
    }
  })

  it('临时产物与白名单外路径跳过', () => {
    for (const path of [
      '.dsh-ops/a.txt',
      '.sansheng/auto-optimize/x.md',
      '.validation/out.json',
      '.svn-resolve-abc/x',
      'docs/acceptance-check-abc.html',
      'docs/md-preview-demo/index.html',
      'sandboxprobe_root.txt',
      'scroll-drag-trace.json.gz',
      '.dsh/cache/x',
      'docs/release-1.2.md',
      'docs/other.md',
    ]) {
      expect(isReleasePath(path), path).toBe(false)
    }
  })
})

describe('selectPaths', () => {
  const tracked = ['src/tracked.ts', '.sansheng/local.txt']
  const untracked = [
    'src/new.ts',
    'tests/new.test.ts',
    'skills/new/SKILL.md',
    'scripts/new.mjs',
    'locale/new.json',
    'assets/new.svg',
    'unity/new/file.cs',
    '.dsh/skills/new/SKILL.md',
    'docs/release-1.2.3.md',
    '.dsh-ops/ops.txt',
    '.sansheng/auto-optimize/x.md',
    '.validation/out.json',
    '.svn-resolve-abc/x',
    'docs/acceptance-check-abc.html',
    'docs/md-preview-demo/index.html',
    'sandboxprobe_root.txt',
    'scroll-drag-trace.json.gz',
  ]

  it('已跟踪改动全部纳入，未跟踪按白名单筛选并排序', () => {
    const result = selectPaths(tracked, untracked)
    expect(result.paths).toEqual([
      '.dsh/skills/new/SKILL.md',
      '.sansheng/local.txt',
      'assets/new.svg',
      'docs/release-1.2.3.md',
      'locale/new.json',
      'scripts/new.mjs',
      'skills/new/SKILL.md',
      'src/new.ts',
      'src/tracked.ts',
      'tests/new.test.ts',
      'unity/new/file.cs',
    ])
    expect(result.skipped).toEqual([
      '.dsh-ops/ops.txt',
      '.sansheng/auto-optimize/x.md',
      '.svn-resolve-abc/x',
      '.validation/out.json',
      'docs/acceptance-check-abc.html',
      'docs/md-preview-demo/index.html',
      'sandboxprobe_root.txt',
      'scroll-drag-trace.json.gz',
    ])
  })

  it('--include 显式追加未跟踪文件并归一化反斜杠', () => {
    const result = selectPaths(tracked, untracked, ['sandboxprobe_root.txt', 'docs\\md-preview-demo\\index.html'])
    expect(result.paths).toContain('sandboxprobe_root.txt')
    expect(result.paths).toContain('docs/md-preview-demo/index.html')
    expect(result.skipped).not.toContain('sandboxprobe_root.txt')
    expect(result.skipped).not.toContain('docs/md-preview-demo/index.html')
    expect(result.paths).toEqual([...result.paths].sort())
    expect(result.skipped).toEqual([...result.skipped].sort())
  })

  it('重复的 include 与 tracked/untracked 不产生重复项', () => {
    const result = selectPaths(
      ['src/a.ts'],
      ['src/a.ts', 'src/b.ts'],
      ['src/b.ts', 'src/b.ts', 'src/a.ts'],
    )
    expect(result.paths).toEqual(['src/a.ts', 'src/b.ts'])
  })
})

describe('syncReadme', () => {
  const readme = [
    '# demo',
    '',
    '```bash',
    'dsh plugin --profile web add github:Lenonss/DSH_VsCodeMode#v0.1.0',
    'dsh plugin --profile web add dsh-vscode-mode@0.1.0',
    'dsh plugin --profile web add https://github.com/Lenonss/DSH_VsCodeMode/releases/download/v0.1.0/dsh-vscode-mode-0.1.0.tgz',
    '```',
    '',
    '## 更新日志',
    '',
    '| 版本 | 要点 |',
    '| --- | --- |',
    '| v0.1.0 | 旧版本 |',
    '',
  ].join('\n')

  it('替换 git/npm/tgz 三种安装示例版本', () => {
    const out = syncReadme(readme, '0.1.0', '0.2.0')
    expect(out).toContain('DSH_VsCodeMode#v0.2.0')
    expect(out).toContain('dsh-vscode-mode@0.2.0')
    expect(out).toContain('releases/download/v0.2.0/dsh-vscode-mode-0.2.0.tgz')
    expect(out).not.toContain('DSH_VsCodeMode#v0.1.0')
    expect(out).not.toContain('dsh-vscode-mode@0.1.0')
    expect(out).not.toContain('releases/download/v0.1.0/dsh-vscode-mode-0.1.0.tgz')
  })

  it('带 summary 时在更新日志表头后插入新行', () => {
    const out = syncReadme(readme, '0.1.0', '0.2.0', '新功能')
    expect(out).toContain('| 版本 | 要点 |\n| --- | --- |\n| v0.2.0 | 新功能 |\n| v0.1.0 | 旧版本 |')
  })

  it('已有该版本行时不重复插入', () => {
    const existing = readme.replace('| v0.1.0 | 旧版本 |', '| v0.1.0 | 旧版本 |\n| v0.2.0 | 已有 |')
    const out = syncReadme(existing, '0.1.0', '0.2.0', '重复摘要')
    expect(out.match(/\| v0\.2\.0 \|/g)).toHaveLength(1)
    expect(out).not.toContain('重复摘要')
  })

  it('summary 中的竖线被转义', () => {
    const out = syncReadme(readme, '0.1.0', '0.2.0', '修复 A | B 两条')
    expect(out).toContain('| v0.2.0 | 修复 A \\| B 两条 |')
  })

  it('无 summary 时不插入更新日志行', () => {
    const out = syncReadme(readme, '0.1.0', '0.2.0', '')
    expect(out).not.toContain('| v0.2.0 |')
    expect(out).toContain('| v0.1.0 | 旧版本 |')
  })
})

describe('repoSlugOf', () => {
  it('解析 https 地址', () => {
    expect(repoSlugOf('https://github.com/Lenonss/DSH_VsCodeMode.git')).toBe('Lenonss/DSH_VsCodeMode')
    expect(repoSlugOf('https://github.com/Lenonss/DSH_VsCodeMode')).toBe('Lenonss/DSH_VsCodeMode')
    expect(repoSlugOf('https://github.com/Lenonss/DSH_VsCodeMode/')).toBe('Lenonss/DSH_VsCodeMode')
    expect(repoSlugOf('git+https://github.com/Lenonss/DSH_VsCodeMode.git')).toBe('Lenonss/DSH_VsCodeMode')
  })

  it('解析 ssh 与 git@github.com: 地址', () => {
    expect(repoSlugOf('git@github.com:Lenonss/DSH_VsCodeMode.git')).toBe('Lenonss/DSH_VsCodeMode')
    expect(repoSlugOf('ssh://git@github.com/Lenonss/DSH_VsCodeMode.git')).toBe('Lenonss/DSH_VsCodeMode')
  })

  it('非 GitHub 地址抛错', () => {
    expect(() => repoSlugOf('https://gitlab.com/owner/repo.git')).toThrow()
    expect(() => repoSlugOf('not-a-url')).toThrow()
    expect(() => repoSlugOf('')).toThrow()
    expect(() => repoSlugOf(undefined)).toThrow()
  })
})
