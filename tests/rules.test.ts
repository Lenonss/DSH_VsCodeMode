/**
 * host rules.ts 定向测试：frontmatter、文件名、中央库 CRUD、分发范围、注入、迁移与失败回退。
 * 作者 ddj 2026年09月03号 / 2026年12月18号
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  parseRuleMdc, ruleTypeOf, normalizeRuleFilename, validateRuleFilename, toggleEnabledLine,
  renderRulesSection, ruleAppliesTo, ruleAppliesToCwd, rulesList, rulesRead, rulesSave, rulesAssign,
  rulesRemove, rulesReveal, rulesToggle, installRulesSection, userRuleDirs, projectRulesDir,
  type LoadedRule, type RuleHostOptions,
} from '../src/rules.js'
import { ruleLibraryDir } from '../src/paths.js'
import type { RuleInfo } from '../src/shared/rules.js'
import { legacyRuleAliasKey } from '../src/shared/rules.js'
import { fakeWorkspaces } from './workspaceFixture.js'

const always = (body: string, enabled = true): string => `---\ndescription: d\nalwaysApply: true\nenabled: ${enabled}\n---\n${body}`

describe('parseRuleMdc', () => {
  it('标准 frontmatter：description/alwaysApply/enabled 缺省 true', () => {
    const parsed = parseRuleMdc('---\ndescription: 码风规范\nalwaysApply: true\n---\n\n正文A\n')
    expect(parsed.description).toBe('码风规范')
    expect(parsed.alwaysApply).toBe(true)
    expect(parsed.enabled).toBe(true)
    expect(parsed.body).toBe('\n正文A\n')
  })
  it('无 frontmatter 或无闭合 ---：整体当正文、手动、启用', () => {
    expect(parseRuleMdc('# 只是 markdown\n').body).toBe('# 只是 markdown\n')
    const half = '---\ndescription: 半截\n没有结束'
    expect(parseRuleMdc(half).body).toBe(half)
    expect(ruleTypeOf(parseRuleMdc(half))).toBe('manual')
  })
  it('globs 内联与 YAML 短横列表；enabled:false 显式停用', () => {
    expect(parseRuleMdc('---\nglobs: "*.ts, *.tsx"\n---\nB').globs).toEqual(['*.ts', '*.tsx'])
    expect(parseRuleMdc('---\nglobs:\n  - "*.lua"\n  - "*.ts"\n---\nB').globs).toEqual(['*.lua', '*.ts'])
    expect(parseRuleMdc('---\nenabled: false\n---\nB').enabled).toBe(false)
    expect(ruleTypeOf(parseRuleMdc('---\nglobs: "*.ts"\n---\nB'))).toBe('auto')
    expect(ruleTypeOf(parseRuleMdc('---\nalwaysApply: true\nglobs: "*.ts"\n---\nB'))).toBe('always')
  })
})

describe('文件名归一与校验', () => {
  it('支持中文与空格，未写后缀自动补 .mdc', () => {
    expect(normalizeRuleFilename('团队规范')).toBe('团队规范.mdc')
    expect(normalizeRuleFilename('  team style.MDC  ')).toBe('team style.MDC')
    expect(validateRuleFilename('团队规范')).toBeNull()
    expect(validateRuleFilename('team style')).toBeNull()
    expect(validateRuleFilename('my-rule.mdc')).toBeNull()
  })
  it('空名、路径穿越、系统非法字符、保留设备名与超长名拒绝', () => {
    expect(validateRuleFilename('   ')).toContain('为空')
    expect(validateRuleFilename('../evil.mdc')).not.toBeNull()
    expect(validateRuleFilename('a\\b.mdc')).not.toBeNull()
    expect(validateRuleFilename('a/b.mdc')).not.toBeNull()
    expect(validateRuleFilename('bad:name.mdc')).not.toBeNull()
    expect(validateRuleFilename('CON.mdc')).not.toBeNull()
    expect(validateRuleFilename('tail..mdc')).not.toBeNull()
    expect(validateRuleFilename('x'.repeat(130))).not.toBeNull()
  })
})

describe('toggleEnabledLine', () => {
  const base = '---\ndescription: d\nalwaysApply: true\n---\n正文'
  it('已有 enabled 行原位改写；缺行插入；保留 CRLF', () => {
    expect(toggleEnabledLine('---\ndescription: d\nenabled: true\n---\n正文', false)).toBe('---\ndescription: d\nenabled: false\n---\n正文')
    expect(toggleEnabledLine(base, false)?.startsWith('---\nenabled: false\ndescription: d')).toBe(true)
    const crlf = base.replace(/\n/g, '\r\n')
    expect(toggleEnabledLine(crlf, true)).toBe('---\r\nenabled: true\r\ndescription: d\r\nalwaysApply: true\r\n---\r\n正文')
    expect(toggleEnabledLine('纯正文', true)).toBeNull()
  })
})

function loaded(id: string, filename: string, type: LoadedRule['info']['type'], body: string, opts: Partial<RuleInfo> = {}): LoadedRule {
  return {
    info: {
      id, filename, absPath: join('~', 'rules', filename), description: '描述-' + filename, type,
      globs: type === 'auto' ? ['*.ts'] : [], enabled: true, size: body.length, mtime: 0,
      distribution: { mode: 'global' }, createdAt: 0, updatedAt: 0, ...opts,
    },
    body,
  }
}

describe('注入渲染与分发匹配', () => {
  it('三类型分段；手动只给索引；空列表空串', () => {
    expect(renderRulesSection([])).toBe('')
    const rules = [
      loaded('r-a', 'a.mdc', 'always', 'AAA'), loaded('r-b', 'b.mdc', 'auto', 'BBB'),
      loaded('r-c', 'c.mdc', 'manual', 'CCC'), loaded('r-off', 'off.mdc', 'always', 'OFF', { enabled: false }),
      loaded('r-bad', 'bad.mdc', 'always', 'BAD', { error: '解析失败' }),
    ]
    const text = renderRulesSection(rules)
    expect(text).toContain('规则（全局，必须遵守）')
    expect(text).toContain('### 总是生效')
    expect(text).toContain('AAA')
    expect(text).toContain('当处理匹配 *.ts 的文件时应用')
    expect(text).toContain('BBB')
    expect(text).toContain('### 可按需读取')
    expect(text).toContain('- c.mdc — 描述-c.mdc（路径: ')
    expect(text).not.toContain('\nCCC')
    expect(text).not.toContain('OFF')
    expect(text).not.toContain('BAD')
  })
  it('全局与指定工作区规则按目标命中，同一条只出现一次', () => {
    const rules = [
      loaded('r-global', 'global.mdc', 'always', 'GLOBAL'),
      loaded('r-a', 'only-a.mdc', 'always', 'ONLY_A', { distribution: { mode: 'workspaces', workspacePaths: ['D:/ws/A'] } }),
      loaded('r-b', 'only-b.mdc', 'always', 'ONLY_B', { distribution: { mode: 'workspaces', workspacePaths: ['D:/ws/B'] } }),
    ]
    const textA = renderRulesSection(rules, 'D:/ws/A')
    expect(textA).toContain('GLOBAL')
    expect(textA).toContain('ONLY_A')
    expect(textA).not.toContain('ONLY_B')
    expect(textA.match(/GLOBAL/g)).toHaveLength(1)
    const textNoWs = renderRulesSection(rules)
    expect(textNoWs).toContain('GLOBAL')
    expect(textNoWs).not.toContain('ONLY_A')
    expect(ruleAppliesTo({ mode: 'global' }, undefined)).toBe(true)
    expect(ruleAppliesTo({ mode: 'workspaces', workspacePaths: ['D:/ws/A'] }, 'd:\\ws\\a')).toBe(true)
    expect(ruleAppliesTo({ mode: 'workspaces', workspacePaths: ['D:/ws/A'] }, undefined)).toBe(false)
  })
  it('cwd 解析到已注册工作区，子目录也算命中；未注册目录只命中全局', () => {
    const ctx = { get: (name: string) => name === 'workspaceRegistry' ? fakeWorkspaces([{ path: 'D:/ws/A', title: 'A' }]) : undefined }
    const scoped = { mode: 'workspaces' as const, workspacePaths: ['D:/ws/A'] }
    expect(ruleAppliesToCwd(ctx as any, scoped, 'D:/ws/A/packages/app')).toBe(true)
    expect(ruleAppliesToCwd(ctx as any, scoped, 'D:/ws/AB')).toBe(false)
    expect(ruleAppliesToCwd(ctx as any, scoped, undefined)).toBe(false)
    expect(ruleAppliesToCwd(ctx as any, { mode: 'global' }, undefined)).toBe(true)
  })
  it('单条正文超 16KB 截断；总预算超限省略并留说明', () => {
    const big = loaded('r-big', 'big.mdc', 'always', 'X'.repeat(17 * 1024))
    const many = Array.from({ length: 6 }, (_, i) => loaded('r-m' + i, 'm' + i + '.mdc', 'always', 'Y'.repeat(14 * 1024)))
    const text = renderRulesSection([big])
    expect(text).toContain('规则正文超长已截断')
    expect(text.length).toBeLessThan(17 * 1024 + 500)
    expect(renderRulesSection(many)).toContain('部分规则因总长度预算被省略')
  })
})

describe('中央规则库 IO', () => {
  let root = ''
  let home = ''
  let projectA = ''
  let projectB = ''
  let projectC = ''
  let options: RuleHostOptions
  let ctx: any

  const workspaceCtx = (paths: string[]): any => ({
    get(name: string) {
      if (name === 'workspaceRegistry') return fakeWorkspaces(paths.map((path) => ({ path, title: path.split(/[\\/]/).pop() ?? '' })))
      return undefined
    },
  })

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'edrv-rules-'))
    home = join(root, 'home')
    projectA = join(root, 'projA')
    projectB = join(root, 'projB')
    projectC = join(root, 'projC')
    for (const path of [projectA, projectB, projectC]) mkdirSync(path, { recursive: true })
    options = { home, dirs: userRuleDirs(home, join(root, 'isolated-system')) }
    ctx = workspaceCtx([projectA, projectB])
  })
  afterAll(() => { rmSync(root, { recursive: true, force: true }) })

  it('新建（中文名、自动补后缀）→ 列表 → 读取 → 改名保 ID → 启停 → 删除', async () => {
    const content = '---\ndescription: 测试规则\nalwaysApply: true\ndescription: x\nenabled: true\n---\n规则正文'
    const saved = await rulesSave(ctx, { filename: '团队规范', content, distribution: { mode: 'global' } }, options)
    expect(saved.filename).toBe('团队规范.mdc')
    expect(saved.id).toMatch(/^r-[a-z0-9-]+$/)
    expect(saved.type).toBe('always')
    expect(saved.absPath.startsWith(ruleLibraryDir(home))).toBe(true)
    expect(existsSync(saved.absPath)).toBe(true)

    const list = await rulesList(ctx, options)
    expect(list.migration).toMatchObject({ status: 'done', imported: 0 })
    expect(list.workspaces.map((item) => item.path)).toEqual([projectA, projectB])
    expect(list.rules.map((item) => item.id)).toContain(saved.id)
    expect(await rulesRead(ctx, { id: saved.id }, options)).toBe(content)
    // 正文落在中央库，不写回旧目录或工作区
    expect(existsSync(join(options.dirs!.current, saved.id + '.mdc'))).toBe(false)
    expect(existsSync(projectRulesDir(projectA))).toBe(false)

    const renamed = await rulesSave(ctx, { id: saved.id, filename: '团队规范-v2.mdc', content, distribution: { mode: 'global' } }, options)
    expect(renamed.id).toBe(saved.id)
    expect(renamed.filename).toBe('团队规范-v2.mdc')
    expect(await rulesRead(ctx, { id: saved.id }, options)).toBe(content)

    const off = await rulesToggle(ctx, { id: saved.id }, false, options)
    expect(off.enabled).toBe(false)
    expect(readFileSync(renamed.absPath, 'utf8')).toContain('enabled: false')
    expect(readFileSync(renamed.absPath, 'utf8')).toContain('alwaysApply: true')

    await rulesRemove(ctx, { id: saved.id }, options)
    expect(existsSync(renamed.absPath)).toBe(false)
    expect((await rulesList(ctx, options)).rules).toEqual([])
  })

  it('定位规则正文：ID 不存在或正文文件缺失时返回明确错误', async () => {
    const saved = await rulesSave(ctx, { filename: '待定位.mdc', content: always('LOCATE'), distribution: { mode: 'global' } }, options)
    await expect(rulesReveal(ctx, { id: 'r-missing-id' }, options)).rejects.toThrow('不存在')
    rmSync(saved.absPath, { force: true })
    await expect(rulesReveal(ctx, { id: saved.id }, options)).rejects.toThrow('规则正文文件缺失')
    await rulesRemove(ctx, { id: saved.id }, options)
  })

  it('拒绝空名、路径穿越、重名（忽略大小写）；自动规则正文与开关可往返', async () => {
    await expect(rulesSave(ctx, { filename: '  ', content: 'x', distribution: { mode: 'global' } }, options)).rejects.toThrow('为空')
    await expect(rulesSave(ctx, { filename: '../evil.mdc', content: 'x', distribution: { mode: 'global' } }, options)).rejects.toThrow('文件名')
    const first = await rulesSave(ctx, { filename: 'Team.mdc', content: always('A'), distribution: { mode: 'global' } }, options)
    await expect(rulesSave(ctx, { filename: 'team', content: 'x', distribution: { mode: 'global' } }, options)).rejects.toThrow('同名')
    const plain = await rulesSave(ctx, { filename: 'plain.mdc', content: '纯正文', distribution: { mode: 'global' } }, options)
    await expect(rulesToggle(ctx, { id: plain.id }, false, options)).rejects.toThrow('frontmatter')
    await rulesRemove(ctx, { id: first.id }, options)
    await rulesRemove(ctx, { id: plain.id }, options)
  })

  it('分发范围：全局 / 多工作区；新未注册目标拒绝；失效目标可保留但不能新增', async () => {
    const saved = await rulesSave(ctx, { filename: '范围规则.mdc', content: always('SCOPED'), distribution: { mode: 'workspaces', workspacePaths: [projectA, projectB] } }, options)
    expect(saved.distribution).toEqual({ mode: 'workspaces', workspacePaths: [projectA, projectB] })
    await expect(rulesSave(ctx, { filename: 'bad-target.mdc', content: always('X'), distribution: { mode: 'workspaces', workspacePaths: [projectC] } }, options)).rejects.toThrow('未注册')
    await expect(rulesAssign(ctx, { id: saved.id, distribution: { mode: 'workspaces', workspacePaths: [] } }, options)).rejects.toThrow('至少')

    const partialCtx = workspaceCtx([projectA])
    const edited = await rulesSave(partialCtx, { id: saved.id, filename: saved.filename, content: always('UPDATED'), distribution: saved.distribution }, options)
    expect(edited.distribution).toEqual({ mode: 'workspaces', workspacePaths: [projectA, projectB] })
    await expect(rulesAssign(partialCtx, { id: saved.id, distribution: { mode: 'workspaces', workspacePaths: [projectB, projectC] } }, options)).rejects.toThrow('未注册')
    const dropped = await rulesAssign(partialCtx, { id: saved.id, distribution: { mode: 'workspaces', workspacePaths: [projectA] } }, options)
    expect(dropped.distribution).toEqual({ mode: 'workspaces', workspacePaths: [projectA] })
    expect(await rulesRead(ctx, { id: saved.id }, options)).toContain('UPDATED')

    const global = await rulesAssign(ctx, { id: saved.id, distribution: { mode: 'global' } }, options)
    expect(global.distribution).toEqual({ mode: 'global' })
    await rulesRemove(ctx, { id: saved.id }, options)
  })
})

describe('旧规则迁移与注入', () => {
  let root = ''
  let projectA = ''
  let projectB = ''
  let projectC = ''
  let home = ''
  let options: RuleHostOptions
  const makeCtx = (paths: string[], sessionCwd: Record<string, string> = {}): any => ({
    get(name: string) {
      if (name === 'workspaceRegistry') return fakeWorkspaces(paths.map((path) => ({ path, title: path === projectB ? '项目B' : path.split(/[\\/]/).pop() ?? '' })))
      if (name === 'sessions') return { get: (id: string) => sessionCwd[id] ? { header: { cwd: sessionCwd[id] } } : undefined }
      return undefined
    },
    effect: (fn: () => unknown) => { fn(); return () => {} },
  })

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'edrv-rules-migrate-'))
    home = join(root, 'home')
    projectA = join(root, 'projA')
    projectB = join(root, 'projB')
    projectC = join(root, 'projC')
    for (const path of [projectA, projectB, projectC]) mkdirSync(path, { recursive: true })
    options = { home, dirs: userRuleDirs(home, join(root, 'system')) }
  })
  afterAll(() => { rmSync(root, { recursive: true, force: true }) })

  it('自动导入用户当前/旧目录与各工作区规则：保留语义、重名加后缀、旧目录不删、幂等、新工作区补扫', async () => {
    const cur = options.dirs!.current
    const legacy = options.dirs!.legacy!
    mkdirSync(cur, { recursive: true })
    mkdirSync(legacy, { recursive: true })
    writeFileSync(join(cur, 'always.mdc'), always('CURRENT_BODY'), 'utf8')
    writeFileSync(join(cur, 'same.mdc'), always('CURRENT_SHADOW', false), 'utf8')
    writeFileSync(join(cur, 'shared.mdc'), always('GLOBAL_SHARED'), 'utf8')
    writeFileSync(join(legacy, 'old.mdc'), always('LEGACY_ONLY'), 'utf8')
    writeFileSync(join(legacy, 'same.mdc'), always('LEGACY_SHADOWED'), 'utf8')
    mkdirSync(projectRulesDir(projectA), { recursive: true })
    mkdirSync(projectRulesDir(projectB), { recursive: true })
    writeFileSync(join(projectRulesDir(projectA), 'proj.mdc'), always('PROJ_A'), 'utf8')
    writeFileSync(join(projectRulesDir(projectB), 'proj.mdc'), always('PROJ_B'), 'utf8')
    writeFileSync(join(projectRulesDir(projectA), 'shared.mdc'), always('PROJECT_SHARED'), 'utf8')

    const ctx = makeCtx([projectA, projectB], { s1: projectA, s2: projectB, s3: join(root, 'unregistered') })
    const first = await rulesList(ctx, options)
    expect(first.migration.status).toBe('done')
    expect(first.migration.imported).toBe(7)
    expect(first.migration.skipped).toBe(1)
    expect(first.migration.conflicts.length).toBeGreaterThanOrEqual(2)
    expect(first.rules).toHaveLength(7)
    const byName = (name: string): RuleInfo => first.rules.find((rule) => rule.filename === name)!
    expect(byName('always.mdc').distribution).toEqual({ mode: 'global' })
    expect(byName('old.mdc').distribution).toEqual({ mode: 'global' })
    expect(byName('same.mdc').enabled).toBe(false)
    expect(byName('proj.mdc').distribution).toEqual({ mode: 'workspaces', workspacePaths: [projectA] })
    const renamedB = first.rules.find((rule) => rule.filename.startsWith('proj（') && rule.distribution.mode === 'workspaces')!
    expect(renamedB.distribution).toEqual({ mode: 'workspaces', workspacePaths: [projectB] })
    expect(first.rules.some((rule) => rule.filename === 'shared（' + 'projA' + '）.mdc' || rule.filename.startsWith('shared（'))).toBe(true)

    expect(await rulesRead(ctx, { id: byName('always.mdc').id }, options)).toContain('CURRENT_BODY')
    expect(await rulesRead(ctx, { id: byName('old.mdc').id }, options)).toContain('LEGACY_ONLY')
    expect(await rulesRead(ctx, { id: byName('same.mdc').id }, options)).toContain('CURRENT_SHADOW')
    expect(await rulesRead(ctx, { id: byName('proj.mdc').id }, options)).toContain('PROJ_A')
    expect(await rulesRead(ctx, { id: renamedB.id }, options)).toContain('PROJ_B')
    expect(existsSync(join(cur, 'always.mdc'))).toBe(true)
    expect(existsSync(join(legacy, 'same.mdc'))).toBe(true)
    expect(existsSync(join(projectRulesDir(projectA), 'proj.mdc'))).toBe(true)

    expect(first.aliases[legacyRuleAliasKey({ scope: 'user', file: 'always.mdc' })]).toBe(byName('always.mdc').id)
    expect(first.aliases[legacyRuleAliasKey({ scope: 'project', workspacePath: projectA, file: 'proj.mdc' })]).toBe(byName('proj.mdc').id)
    expect(first.aliases[legacyRuleAliasKey({ scope: 'project', workspacePath: projectB, file: 'proj.mdc' })]).toBe(renamedB.id)

    // 再列一次不产生副本；首次见到的新工作区补扫一次；已扫过工作区新增的旧文件不再生效。
    writeFileSync(join(projectRulesDir(projectA), 'late-in-scanned.mdc'), always('SHOULD_NOT_IMPORT'), 'utf8')
    mkdirSync(projectRulesDir(projectC), { recursive: true })
    writeFileSync(join(projectRulesDir(projectC), 'late-workspace.mdc'), always('LATE_WORKSPACE'), 'utf8')
    const second = await rulesList(makeCtx([projectA, projectB, projectC]), options)
    expect(second.rules).toHaveLength(8)
    expect(second.migration.imported).toBe(8)
    expect(second.rules.some((rule) => rule.filename === 'late-in-scanned.mdc')).toBe(false)
    expect(second.rules.find((rule) => rule.filename === 'late-workspace.mdc')?.distribution).toEqual({ mode: 'workspaces', workspacePaths: [projectC] })

    // 注入只读中央库：A 命中全局 + A 规则，B 命中全局 + B 规则，无工作区只命中全局。
    let captured: { name: string; order: number; text: unknown } | null = null
    const promptCtx = makeCtx([projectA, projectB, projectC], { s1: projectA, s2: projectB, s3: join(root, 'unregistered') })
    promptCtx.get = ((original) => (name: string) => name === 'systemPrompt'
      ? { section: (section: typeof captured) => { captured = section; return () => {} } }
      : original(name))(promptCtx.get)
    expect(installRulesSection(promptCtx, options)).toBe(true)
    expect(captured!.name).toBe('dsh-vscode-mode:rules')
    expect(captured!.order).toBe(400)
    const provider = captured!.text as (asm: unknown) => string
    const textA = provider({ agent: { id: 's1' } })
    expect(textA).toContain('CURRENT_BODY')
    expect(textA).toContain('LEGACY_ONLY')
    expect(textA).toContain('PROJ_A')
    expect(textA).toContain('PROJECT_SHARED')
    expect(textA).not.toContain('PROJ_B')
    expect(textA.match(/CURRENT_BODY/g)).toHaveLength(1)
    const textB = provider({ agent: { id: 's2' } })
    expect(textB).toContain('PROJ_B')
    expect(textB).not.toContain('PROJ_A')
    const textNone = provider({ agent: { id: 's3' } })
    expect(textNone).toContain('CURRENT_BODY')
    expect(textNone).not.toContain('PROJ_A')
    expect(textNone).not.toContain('LATE_WORKSPACE')
    expect(provider({})).toContain('CURRENT_BODY')
  })
})

describe('迁移失败回退', () => {
  it('中央索引不可用时继续读取旧目录；索引修复后自动迁移并切回中央库', async () => {
    const root = mkdtempSync(join(tmpdir(), 'edrv-rules-fallback-'))
    try {
      const home = join(root, 'home')
      const project = join(root, 'proj')
      mkdirSync(join(project, '.dsh', 'rules'), { recursive: true })
      writeFileSync(join(project, '.dsh', 'rules', 'p.mdc'), always('FALLBACK_PROJECT'), 'utf8')
      const options: RuleHostOptions = { home, dirs: userRuleDirs(home, join(root, 'system')) }
      mkdirSync(options.dirs!.current, { recursive: true })
      writeFileSync(join(options.dirs!.current, 'u.mdc'), always('FALLBACK_USER'), 'utf8')
      const central = ruleLibraryDir(home)
      mkdirSync(central, { recursive: true })
      writeFileSync(join(central, 'index.json'), '{broken', 'utf8')
      const ctx: any = {
        get(name: string) {
          if (name === 'workspaceRegistry') return fakeWorkspaces([{ path: project, title: 'P' }])
          if (name === 'sessions') return { get: (id: string) => id === 's1' ? { header: { cwd: project } } : undefined }
          if (name === 'systemPrompt') return { section: (section: any) => { ctx.captured = section; return () => {} } }
          return undefined
        },
        effect: (fn: () => unknown) => { fn(); return () => {} },
      }
      expect(installRulesSection(ctx, options)).toBe(true)
      const provider = ctx.captured.text as (asm: unknown) => string
      const fallback = provider({ agent: { id: 's1' } })
      expect(fallback).toContain('FALLBACK_USER')
      expect(fallback).toContain('FALLBACK_PROJECT')
      const failed = await rulesList(ctx, options)
      expect(failed.migration.status).toBe('failed')
      expect(failed.migration.error).toBeTruthy()
      await expect(rulesSave(ctx, { filename: 'new', content: always('N'), distribution: { mode: 'global' } }, options)).rejects.toThrow()

      rmSync(join(central, 'index.json'), { force: true })
      const recovered = await rulesList(ctx, options)
      expect(recovered.migration).toMatchObject({ status: 'done', imported: 2 })
      const centralText = provider({ agent: { id: 's1' } })
      expect(centralText).toContain('FALLBACK_USER')
      expect(centralText).toContain('FALLBACK_PROJECT')
      expect(centralText).toContain('规则（工作区 ' + project)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('installRulesSection', () => {
  it('无 systemPrompt 服务 → false 不抛错', () => {
    expect(installRulesSection({ get: () => undefined, effect: () => () => {} } as any)).toBe(false)
  })
})
