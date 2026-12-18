/** 规则界面纯逻辑测试：新建默认范围、表单校验、筛选与分发标签。作者 ddj 2026年12月18号 */
import { describe, expect, it } from 'vitest'
import {
  createEditForm, createNewForm, distributionOfForm, filterRules, findWorkspace, hasStaleTarget,
  rebuildRuleContent, ruleStats, syncFormFromContent, targetLabel, validateRuleForm,
} from '../src/client/rules/ruleUi.js'
import type { RuleInfo, RuleWorkspace } from '../src/shared/rules.js'

const A: RuleWorkspace = { path: 'D:\\ws\\A', title: '项目 A' }
const B: RuleWorkspace = { path: 'D:\\ws\\B', title: '项目 B' }
const workspaces = [A, B]
const content = '---\ndescription: 原描述\nalwaysApply: true\nenabled: true\n---\n正文\n'

function info(id: string, filename: string, extra: Partial<RuleInfo> = {}): RuleInfo {
  return {
    id, filename, absPath: 'C:\\rules\\' + id + '.mdc', description: '', type: 'always', globs: [],
    enabled: true, size: 10, mtime: 1, distribution: { mode: 'global' }, createdAt: 1, updatedAt: 1, ...extra,
  }
}

describe('规则表单草稿', () => {
  it('新建有当前工作区时预选指定范围，没有时默认全局', () => {
    const scoped = createNewForm(A)
    expect(scoped.filename).toBe('')
    expect(scoped.distributionMode).toBe('workspaces')
    expect(scoped.workspacePaths).toEqual([A.path])
    expect(scoped.dirty).toBe(false)
    const fallback = createNewForm(undefined)
    expect(fallback.distributionMode).toBe('global')
    expect(fallback.workspacePaths).toEqual([])
  })
  it('编辑回填文件名、范围与 frontmatter；直接改正文能双向同步', () => {
    const rule = info('r-1', '风格.mdc', { type: 'auto', globs: ['*.lua'], distribution: { mode: 'workspaces', workspacePaths: [A.path, B.path] } })
    const form = createEditForm(rule, '---\ndescription: Lua 约束\nglobs: "*.lua"\nenabled: false\n---\n正文')
    expect(form.fmType).toBe('auto')
    expect(form.desc).toBe('Lua 约束')
    expect(form.globsText).toBe('*.lua')
    expect(form.workspacePaths).toEqual([A.path, B.path])
    const synced = syncFormFromContent(form, '---\ndescription: 改为总是\nalwaysApply: true\n---\n新正文')
    expect(synced.fmType).toBe('always')
    expect(synced.desc).toBe('改为总是')
    expect(synced.dirty).toBe(true)
  })
  it('控件改类型/描述/globs 时保留正文与 enabled', () => {
    const next = rebuildRuleContent(content, 'auto', '自动规则', '**/*.ts, *.tsx')
    expect(next).toContain('description: 自动规则')
    expect(next).toContain('globs: **/*.ts, *.tsx')
    expect(next).toContain('enabled: true')
    expect(next).not.toContain('alwaysApply')
    expect(next.endsWith('正文\n')).toBe(true)
    const manual = rebuildRuleContent(next, 'manual', '手动规则', '')
    expect(manual).not.toContain('alwaysApply')
    expect(manual).not.toContain('globs')
  })
  it('提交前校验：空名、重名、自动规则无 globs、指定工作区为空', () => {
    const rules = [info('r-a', 'Team.mdc')]
    expect(validateRuleForm({ ...createNewForm(), filename: '  ' }, rules).filename).toContain('为空')
    expect(validateRuleForm({ ...createNewForm(), filename: 'team' }, rules).filename).toContain('同名')
    expect(validateRuleForm({ ...createNewForm(), filename: 'team.mdc', id: 'r-a', mode: 'edit' }, rules).filename).toBeUndefined()
    const auto = { ...createNewForm(), filename: 'auto.mdc', fmType: 'auto' as const, globsText: ' , ' }
    expect(validateRuleForm(auto, rules).globs).toContain('至少一个 glob')
    const scoped = { ...createNewForm(A), filename: ' scoped ', workspacePaths: [] }
    expect(validateRuleForm(scoped, rules).workspaces).toContain('至少要选择一个')
    const valid = { ...createNewForm(A), filename: '新规则', content: rebuildRuleContent(content, 'always', '', ''), dirty: true }
    expect(validateRuleForm(valid, rules)).toEqual({})
    expect(distributionOfForm(valid)).toEqual({ mode: 'workspaces', workspacePaths: [A.path] })
  })
})

describe('列表展示与筛选', () => {
  const rules = [
    info('r-global', 'personal.mdc', { description: '个人码风', type: 'always' }),
    info('r-a', 'unity-lua.mdc', { description: 'Lua 规范', type: 'auto', globs: ['**/*.lua'], distribution: { mode: 'workspaces', workspacePaths: [A.path] } }),
    info('r-off', 'release.mdc', { enabled: false, description: '发布检查', type: 'manual', distribution: { mode: 'workspaces', workspacePaths: [B.path] } }),
    info('r-multi', 'shared.mdc', { distribution: { mode: 'workspaces', workspacePaths: [A.path, B.path, 'D:\\ws\\gone'] } }),
  ]
  it('分发标签展示主要目标和剩余数量，注销目标被标为失效', () => {
    expect(targetLabel(rules[0], workspaces)).toBe('所有工作区')
    expect(targetLabel(rules[1], workspaces)).toBe('项目 A')
    expect(targetLabel(rules[3], workspaces)).toBe('项目 A +2')
    expect(hasStaleTarget(rules[1], workspaces)).toBe(false)
    expect(hasStaleTarget(rules[3], workspaces)).toBe(true)
    expect(ruleStats(rules)).toEqual({ total: 4, global: 1, workspace: 3, disabled: 1 })
  })
  it('搜索覆盖文件名/描述/类型/工作区；状态、范围与当前工作区可叠加', () => {
    expect(filterRules(rules, workspaces, { query: 'lua', status: 'all', scope: 'all' }).map((r) => r.id)).toEqual(['r-a'])
    expect(filterRules(rules, workspaces, { query: '项目 B', status: 'all', scope: 'all' }).map((r) => r.id)).toEqual(['r-off', 'r-multi'])
    expect(filterRules(rules, workspaces, { query: '', status: 'disabled', scope: 'all' }).map((r) => r.id)).toEqual(['r-off'])
    expect(filterRules(rules, workspaces, { query: '', status: 'all', scope: 'global' }).map((r) => r.id)).toEqual(['r-global'])
    expect(filterRules(rules, workspaces, { query: '', status: 'all', scope: 'workspaces' }).map((r) => r.id)).toEqual(['r-off', 'r-multi', 'r-a'])
    expect(filterRules(rules, workspaces, { query: '', status: 'all', scope: 'current', currentWorkspace: A.path }).map((r) => r.id)).toEqual(['r-global', 'r-multi', 'r-a'])
    expect(filterRules(rules, workspaces, { query: '', status: 'all', scope: 'current', currentWorkspace: 'D:\\ws\\unknown' }).map((r) => r.id)).toEqual(['r-global'])
  })
  it('cwd 在子目录时匹配最长注册工作区', () => {
    const nested: RuleWorkspace[] = [{ path: 'D:\\ws', title: '根' }, { path: 'D:\\ws\\app', title: '应用' }]
    expect(findWorkspace(nested, 'D:/WS/APP/packages/ui')?.title).toBe('应用')
    expect(findWorkspace(nested, 'D:\\ws\\other')?.title).toBe('根')
    expect(findWorkspace(nested, '')).toBeUndefined()
  })
})
