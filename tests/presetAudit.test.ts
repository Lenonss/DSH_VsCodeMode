/**
 * 预设自检：用户层过期覆盖的识别与告警。
 *
 * 故障现场：用户层抄了一份 preset-claude-code 覆盖、把 office 行写回旧包名，
 * 宿主改名后那一行导入失败，整条预设 invalid，新建会话只报一句 never started。
 * 这些用例守住三件事：过期覆盖必命中告警、正常覆盖不误报、自检绝不改文件。
 * @author ddj 2026年12月14号
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { consoleSink } from '../src/shared/logger.js'
import { log } from '../src/log.js'
import {
  auditPresetUser,
  declaredOffices,
  presetBlocksOf,
  presetOfficeRefs,
  presetStaleNotice,
  PATCH_FILE,
} from '../src/presetAudit.js'

const NEW_NAME = '@deepseek-ai/dsh-tool-document'
const OLD_NAME = '@deepseek-ai/dsh-tool-office'

/** 用户层覆盖块：真实故障里的形状（顶层 id 定向覆盖 + plugins 列表）。 */
function overrideBlock(officeName: string): string {
  return [
    '- id: preset-claude-code',
    "  name: '@deepseek-ai/dsh-agent-preset'",
    '  config:',
    '    id: claude-code',
    '    plugins:',
    '      - id: tool-fs',
    "        name: '@deepseek-ai/dsh-tool-fs'",
    '      - id: tool-document',
    `        name: '${officeName}'`,
    '      - id: tool-skill',
    "        name: '@deepseek-ai/dsh-tool-skill'",
    '',
  ].join('\n')
}

describe('presetBlocksOf', () => {
  it('只取 preset-claude-code 块，前后条目不被吞', () => {
    const text = [
      '- id: mcp-server-codegraph',
      "  name: '@deepseek-ai/dsh-mcp-manager/server'",
      overrideBlock(NEW_NAME) + '- id: other-entry',
      "  name: '@deepseek-ai/dsh-tool-fs'",
      '',
    ].join('\n')

    const blocks = presetBlocksOf(text)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toContain('id: preset-claude-code')
    expect(blocks[0]).toContain('tool-skill')
    expect(blocks[0]).not.toContain('mcp-server-codegraph')
    expect(blocks[0]).not.toContain('other-entry')
  })

  it('兼容 insert 内嵌写法', () => {
    const text = ['- insert:', '    - id: preset-claude-code', '      config:', '        id: claude-code', ''].join('\n')
    expect(presetBlocksOf(text)).toHaveLength(1)
  })

  it('没有该条目时返回空数组', () => {
    expect(presetBlocksOf('- id: mcp-server-x\n  name: y\n')).toEqual([])
  })
})

describe('presetOfficeRefs', () => {
  it('认出旧包名与新包名', () => {
    expect(presetOfficeRefs(overrideBlock(OLD_NAME))).toEqual([OLD_NAME])
    expect(presetOfficeRefs(overrideBlock(NEW_NAME))).toEqual([NEW_NAME])
  })

  it('忽略被注释掉的行与注释里的包名', () => {
    const block = [
      '- id: preset-claude-code',
      '  # 当年为了 0.2.2-rc.5 把 name 改回 @deepseek-ai/dsh-tool-office',
      `  name: '${NEW_NAME}'`,
      `  # - id: tool-document`,
      `  #   name: '${OLD_NAME}'`,
      '',
    ].join('\n')
    expect(presetOfficeRefs(block)).toEqual([NEW_NAME])
  })
})

describe('presetStaleNotice', () => {
  const declared = [NEW_NAME]
  const path = '/home/u/.dsh/profiles/desktop/cordis.patch.yml'

  it('覆盖块引用旧包名 → 命中告警，点名覆盖与修复动作', () => {
    const notice = presetStaleNotice(overrideBlock(OLD_NAME), declared, path)
    expect(notice).toBeTruthy()
    expect(notice).toContain('用户层覆盖了 bundle 自带预设')
    expect(notice).toContain(OLD_NAME)
    expect(notice).toContain(NEW_NAME)
    expect(notice).toContain('preset-claude-code')
    expect(notice).toContain('删掉')
    expect(notice).toContain(path)
  })

  it('覆盖块用当前包名 → 不告警', () => {
    expect(presetStaleNotice(overrideBlock(NEW_NAME), declared, path)).toBeNull()
  })

  it('没有该 entry → 不告警', () => {
    const text = '- id: mcp-server-x\n  name: ' + OLD_NAME + '\n'
    expect(presetStaleNotice(text, declared, path)).toBeNull()
  })

  it('覆盖块里根本没有 Office 行 → 不告警', () => {
    const text = ['- id: preset-claude-code', '  config:', '    id: claude-code', ''].join('\n')
    expect(presetStaleNotice(text, declared, path)).toBeNull()
  })

  it('读不到随包声明（declared 为空）→ 一律不告警', () => {
    expect(presetStaleNotice(overrideBlock(OLD_NAME), [], path)).toBeNull()
  })
})

describe('declaredOffices', () => {
  it('从本包真实 patch 取到改名后的一代', () => {
    const own = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
    expect(declaredOffices(own)).toEqual([NEW_NAME])
  })
})

describe('auditPresetUser', () => {
  let home: string
  let profile: string
  let lines: string[]

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'dsh-preset-audit-'))
    profile = join(home, 'profiles', 'desktop')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      name: 'dsh-profile-desktop',
      private: true,
      dependencies: { 'dsh-vscode-mode': '^0.53.2' },
    }))
    lines = []
    log.bind((level, line) => { if (level === 'warn' || level === 'error') lines.push(level + ' ' + line) })
  })

  afterEach(() => {
    log.bind(consoleSink())
    rmSync(home, { recursive: true, force: true })
  })

  it('用户层写过期覆盖 → 出现一条告警，且不改动该文件', () => {
    const patchPath = join(profile, PATCH_FILE)
    const before = overrideBlock(OLD_NAME)
    writeFileSync(patchPath, before)

    auditPresetUser({ get: (name: string) => name === 'profileContext' ? { dir: profile } : undefined } as never)

    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('用户层覆盖了 bundle 自带预设')
    expect(readFileSync(patchPath, 'utf8')).toBe(before)
  })

  it('用户层覆盖是新包名 → 不告警', () => {
    writeFileSync(join(profile, PATCH_FILE), overrideBlock(NEW_NAME))

    auditPresetUser({ get: (name: string) => name === 'profileContext' ? { dir: profile } : undefined } as never)

    expect(lines).toEqual([])
  })

  it('用户层没有这个条目、或根本没有 patch 文件 → 不告警', () => {
    const ctx = { get: (name: string) => name === 'profileContext' ? { dir: profile } : undefined } as never

    auditPresetUser(ctx)
    expect(lines).toEqual([])

    writeFileSync(join(profile, PATCH_FILE), '- id: mcp-server-x\n  name: y\n')
    auditPresetUser(ctx)
    expect(lines).toEqual([])
  })
})
