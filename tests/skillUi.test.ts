/**
 * 技能库客户端纯逻辑测试：frontmatter 校验、表单命名规则、分发筛选与文案。
 * 作者 ddj 2026年12月21号
 */
import { describe, expect, it } from 'vitest'
import {
  createEditForm, createNewForm, filterSkills, parseSkillMeta, skillStats, targetLabel, validateSkillForm,
} from '../src/client/skills/skillUi.js'
import type { ManagedSkillInfo, SkillWorkspace } from '../src/shared/skillLibrary.js'

const text = (name: string, description = '描述'): string => '---\nname: ' + name + '\ndescription: ' + description + '\n---\n\n正文\n'

const workspaces: SkillWorkspace[] = [
  { path: 'C:\\work\\alpha', title: 'Alpha' },
  { path: 'C:\\work\\beta', title: 'Beta' },
]

function skill(name: string, mode: 'global' | 'workspaces', enabled = true): ManagedSkillInfo {
  return {
    id: 'sk-' + name, name, description: '描述 ' + name, absPath: '/x/' + name + '/SKILL.md', directory: '/x/' + name,
    enabled, invocation: { modelInvocable: true, userInvocable: true }, size: 1, mtime: 1,
    distribution: mode === 'global' ? { mode: 'global' } : { mode: 'workspaces', workspacePaths: [workspaces[0].path] },
    deployed: [], createdAt: 1, updatedAt: 1,
  }
}

describe('parseSkillMeta', () => {
  it('读取 frontmatter 名称与描述，忽略正文里的冒号行', () => {
    expect(parseSkillMeta(text('demo-skill', '何时使用：处理任务'))).toEqual({ name: 'demo-skill', description: '何时使用：处理任务' })
  })

  it('拒绝缺 frontmatter、非法名称、保留前缀与空描述', () => {
    expect(parseSkillMeta('正文').error).toMatch(/frontmatter/)
    expect(parseSkillMeta(text('bad_name')).error).toMatch(/kebab-case/)
    expect(parseSkillMeta(text('dsh-vscodemode-x')).error).toMatch(/保留前缀/)
    expect(parseSkillMeta(text('demo-skill', '')).error).toMatch(/description/)
  })
})

describe('表单与筛选', () => {
  it('新建默认当前工作区，无工作区时全局', () => {
    const scoped = createNewForm(workspaces[0])
    expect(scoped.distributionMode).toBe('workspaces')
    expect(scoped.workspacePaths).toEqual([workspaces[0].path])
    expect(createNewForm().distributionMode).toBe('global')
  })

  it('编辑时名称不可改，且拒绝与托管库其他技能重名', () => {
    const existing = skill('alpha-skill', 'global')
    const form = createEditForm(existing, text('beta-skill'))
    expect(validateSkillForm(form, [existing]).name).toMatch(/名称不可修改/)
    const duplicate = createNewForm()
    duplicate.content = text('alpha-skill')
    expect(validateSkillForm(duplicate, [existing]).name).toMatch(/同名技能/)
  })

  it('按范围、状态与当前工作区筛选，并生成目标文案', () => {
    const list = [skill('alpha-skill', 'global'), skill('beta-skill', 'workspaces'), skill('off-skill', 'global', false)]
    expect(filterSkills(list, workspaces, { query: '', status: 'enabled', scope: 'all' }).map((item) => item.name)).toEqual(['alpha-skill', 'beta-skill'])
    expect(filterSkills(list, workspaces, { query: '', status: 'all', scope: 'current', currentWorkspace: workspaces[0].path }).map((item) => item.name)).toEqual(['alpha-skill', 'beta-skill', 'off-skill'])
    expect(filterSkills(list, workspaces, { query: '', status: 'all', scope: 'current', currentWorkspace: workspaces[1].path }).map((item) => item.name)).toEqual(['alpha-skill', 'off-skill'])
    expect(filterSkills(list, workspaces, { query: 'beta', status: 'all', scope: 'all' }).map((item) => item.name)).toEqual(['beta-skill'])
    expect(targetLabel(list[0], workspaces)).toBe('所有工作区')
    expect(targetLabel(list[1], workspaces)).toBe('Alpha')
    expect(skillStats(list)).toEqual({ total: 3, global: 2, workspace: 1, disabled: 1 })
  })
})
