/**
 * host 托管技能库测试：中央库唯一正文、复制分发、启停/移除清理、冲突保护与原生导入。
 * 作者 ddj 2026年12月21号
 */
import { afterAll, describe, expect, it } from 'vitest'
import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  importCandidates, managedCatalog, skillsAssign, skillsImport, skillsList, skillsRead, skillsRemove,
  skillsSave, skillsToggle,
} from '../src/skillLibrary.js'
import { fakeWorkspaces } from './workspaceFixture.js'

const dirs: string[] = []
afterAll(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true })
})

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

const skillText = (name: string, description = '描述 ' + name, body = '按步骤执行。'): string => [
  '---',
  'name: ' + name,
  'description: ' + description,
  '---',
  '',
  body,
  '',
].join('\n')

const ctxWith = (workspaces: Array<{ path: string; title: string }> = []): any => ({
  get: (name: string) => name === 'workspaceRegistry' ? fakeWorkspaces(workspaces) : undefined,
})

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

describe('中央技能库与原生目录分发', () => {
  it('创建全局技能会复制到 DSH 原生技能目录，编辑后同步副本并保留资源', async () => {
    const home = await tempDir('dsh-skilllib-home-')
    const ctx = ctxWith()
    const options = { home }
    const info = await skillsSave(ctx, { content: skillText('demo-skill'), distribution: { mode: 'global' } }, options)
    const target = join(home, 'skills', 'demo-skill')

    expect(info.name).toBe('demo-skill')
    expect(info.enabled).toBe(true)
    expect(info.deployed).toEqual([target])
    expect(await readFile(join(target, 'SKILL.md'), 'utf8')).toContain('按步骤执行')
    expect(JSON.parse(await readFile(join(target, '.dsh-vscodemode-skill.json'), 'utf8')).id).toBe(info.id)

    await writeFile(join(info.directory, 'scripts', 'run.txt'), 'asset', { encoding: 'utf8', flag: 'w' }).catch(async () => {
      await mkdir(join(info.directory, 'scripts'), { recursive: true })
      await writeFile(join(info.directory, 'scripts', 'run.txt'), 'asset', 'utf8')
    })
    await skillsSave(ctx, { id: info.id, content: skillText('demo-skill', '更新后的描述', '新正文'), distribution: { mode: 'global' } }, options)
    expect(await skillsRead(ctx, { id: info.id }, options)).toContain('新正文')
    expect(await readFile(join(target, 'SKILL.md'), 'utf8')).toContain('新正文')
    expect(await readFile(join(target, 'scripts', 'run.txt'), 'utf8')).toBe('asset')

    const listed = await skillsList(ctx, options)
    expect(listed.skills).toHaveLength(1)
    expect(listed.skills[0].description).toBe('更新后的描述')
  })

  it('按工作区及子目录可见，改分发、停用、启用和移除同步清理受管副本', async () => {
    const home = await tempDir('dsh-skilllib-home-')
    const wsA = await tempDir('dsh-skilllib-wsa-')
    const wsB = await tempDir('dsh-skilllib-wsb-')
    const ctx = ctxWith([{ path: wsA, title: 'A' }, { path: wsB, title: 'B' }])
    const options = { home }
    const info = await skillsSave(ctx, {
      content: skillText('scoped-skill'), distribution: { mode: 'workspaces', workspacePaths: [wsA] },
    }, options)
    const targetA = join(wsA, '.dsh', 'skills', 'scoped-skill')
    const targetB = join(wsB, '.dsh', 'skills', 'scoped-skill')

    expect(info.deployed).toEqual([targetA])
    expect((await managedCatalog(wsA, options)).map((item) => item.name)).toEqual(['scoped-skill'])
    expect((await managedCatalog(join(wsA, 'nested', 'src'), options)).map((item) => item.source)).toEqual(['managed'])
    expect(await managedCatalog(wsB, options)).toEqual([])
    expect(await managedCatalog(undefined, options)).toEqual([])

    const both = await skillsAssign(ctx, { id: info.id, distribution: { mode: 'workspaces', workspacePaths: [wsA, wsB] } }, options)
    expect(both.deployed).toEqual([targetA, targetB])
    expect(await exists(targetA)).toBe(true)
    expect(await exists(targetB)).toBe(true)

    const off = await skillsToggle(ctx, { id: info.id }, false, options)
    expect(off.enabled).toBe(false)
    expect(off.deployed).toEqual([])
    expect(await exists(targetA)).toBe(false)
    expect(await exists(targetB)).toBe(false)
    expect(await exists(info.absPath)).toBe(true)
    expect(await managedCatalog(wsA, options)).toEqual([])

    const on = await skillsToggle(ctx, { id: info.id }, true, options)
    expect(on.enabled).toBe(true)
    expect(await exists(targetA)).toBe(true)
    expect(await exists(targetB)).toBe(true)

    const global = await skillsAssign(ctx, { id: info.id, distribution: { mode: 'global' } }, options)
    expect(global.deployed).toEqual([join(home, 'skills', 'scoped-skill')])
    expect(await exists(targetA)).toBe(false)
    expect(await exists(targetB)).toBe(false)
    expect(await exists(targetB)).toBe(false)

    await skillsRemove(ctx, { id: info.id }, options)
    expect(await exists(join(home, 'skills', 'scoped-skill'))).toBe(false)
    expect(await exists(info.directory)).toBe(false)
    expect((await skillsList(ctx, options)).skills).toEqual([])
  })

  it('拒绝覆盖非托管技能、重复名、保留前缀与已创建技能改名', async () => {
    const home = await tempDir('dsh-skilllib-home-')
    const nativeDir = join(home, 'skills', 'native-skill')
    await mkdir(nativeDir, { recursive: true })
    await writeFile(join(nativeDir, 'SKILL.md'), skillText('native-skill', '原生原件'), 'utf8')
    const ctx = ctxWith()
    const options = { home }

    await expect(skillsSave(ctx, { content: skillText('native-skill'), distribution: { mode: 'global' } }, options)).rejects.toThrow(/同名技能/)
    expect(await readFile(join(nativeDir, 'SKILL.md'), 'utf8')).toContain('原生原件')
    expect((await skillsList(ctx, options)).skills).toEqual([])
    await expect(skillsSave(ctx, { content: skillText('dsh-vscodemode-reserved'), distribution: { mode: 'global' } }, options)).rejects.toThrow(/保留前缀/)
    await expect(skillsSave(ctx, { content: skillText('bad_name'), distribution: { mode: 'global' } }, options)).rejects.toThrow(/kebab-case/)

    const first = await skillsSave(ctx, { content: skillText('own-skill'), distribution: { mode: 'global' } }, options)
    await expect(skillsSave(ctx, { content: skillText('own-skill'), distribution: { mode: 'global' } }, options)).rejects.toThrow(/同名技能/)
    await expect(skillsSave(ctx, { id: first.id, content: skillText('renamed-skill'), distribution: { mode: 'global' } }, options)).rejects.toThrow(/名称不可修改/)
    expect(await exists(join(home, 'skills', 'own-skill'))).toBe(true)
  })

  it('用户替换后的目录不再被当作受管副本删除，停用会失败并原样保留', async () => {
    const home = await tempDir('dsh-skilllib-home-')
    const ctx = ctxWith()
    const options = { home }
    const info = await skillsSave(ctx, { content: skillText('owned-skill'), distribution: { mode: 'global' } }, options)
    const target = info.deployed[0]
    await rm(target, { recursive: true, force: true })
    await mkdir(target, { recursive: true })
    await writeFile(join(target, 'SKILL.md'), '用户自己放的内容', 'utf8')

    await expect(skillsToggle(ctx, { id: info.id }, false, options)).rejects.toThrow(/不是本技能库创建的/)
    expect(await readFile(join(target, 'SKILL.md'), 'utf8')).toBe('用户自己放的内容')
    expect((await skillsList(ctx, options)).skills[0].enabled).toBe(true)
  })
})

describe('原生技能复制导入', () => {
  it('导入保留脚本与原件，同名冲突先暂存为停用；移除原件后启用才分发', async () => {
    const home = await tempDir('dsh-skilllib-home-')
    const sourceDir = join(home, 'skills', 'legacy-skill')
    await mkdir(join(sourceDir, 'scripts'), { recursive: true })
    await writeFile(join(sourceDir, 'SKILL.md'), skillText('legacy-skill', '原生旧技能'), 'utf8')
    await writeFile(join(sourceDir, 'scripts', 'run.txt'), 'echo ok', 'utf8')
    const ctx = ctxWith()
    const options = { home }

    const candidates = await importCandidates(undefined, options)
    expect(candidates.map((item) => item.name)).toContain('legacy-skill')
    const picked = candidates.find((item) => item.name === 'legacy-skill')!
    const imported = await skillsImport(ctx, { path: picked.path }, options)
    expect(imported.warning).toMatch(/暂存为停用/)
    expect(imported.skill.enabled).toBe(false)
    expect(imported.skill.deployed).toEqual([])
    expect(await readFile(join(sourceDir, 'SKILL.md'), 'utf8')).toContain('原生旧技能')
    expect(await readFile(join(imported.skill.directory, 'scripts', 'run.txt'), 'utf8')).toBe('echo ok')

    await rm(sourceDir, { recursive: true, force: true })
    const enabled = await skillsToggle(ctx, { id: imported.skill.id }, true, options)
    expect(enabled.enabled).toBe(true)
    expect(enabled.deployed).toEqual([join(home, 'skills', 'legacy-skill')])
    expect(await readFile(join(home, 'skills', 'legacy-skill', 'scripts', 'run.txt'), 'utf8')).toBe('echo ok')
    expect((await importCandidates(undefined, options)).some((item) => item.name === 'legacy-skill')).toBe(false)
  })

  it('项目来源的原生技能默认分发到来源工作区，并拒绝客户端任意路径', async () => {
    const home = await tempDir('dsh-skilllib-home-')
    const workspace = await tempDir('dsh-skilllib-ws-')
    const sourceDir = join(workspace, '.dsh', 'skills', 'project-skill')
    await mkdir(sourceDir, { recursive: true })
    await writeFile(join(sourceDir, 'SKILL.md'), skillText('project-skill'), 'utf8')
    const ctx = ctxWith([{ path: workspace, title: '项目' }])
    const options = { home }

    await expect(skillsImport(ctx, { cwd: workspace, path: join(workspace, 'outside', 'SKILL.md') }, options)).rejects.toThrow(/不在当前列表/)
    const imported = await skillsImport(ctx, { cwd: workspace, path: join(sourceDir, 'SKILL.md') }, options)
    expect(imported.skill.distribution).toEqual({ mode: 'workspaces', workspacePaths: [workspace] })
    expect(imported.skill.enabled).toBe(false)
    expect(imported.warning).toMatch(/暂存为停用/)
    expect((await stat(imported.skill.absPath)).isFile()).toBe(true)
  })
})
