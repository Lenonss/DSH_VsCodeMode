import { describe, expect, it } from 'vitest'
import {
  anchorLauncher,
  bindingKey,
  canCreateAt,
  centerScale,
  childrenOf,
  composePrompt,
  defaultDoc,
  depthOf,
  descendantIds,
  inheritWorkspaces,
  itemStatus,
  itemVisibleIn,
  matchWorkspace,
  normalizeDoc,
  normalizePath,
  parseDoc,
  placeColumn,
  serializeDoc,
  validateItem,
  validateRule,
  validateSkill,
} from '../src/shared/quickMenu.js'
import type { QuickButton, QuickMenuDoc, RuleListSnapshot } from '../src/shared/quickMenu.js'
import type { RuleDistribution, RuleInfo } from '../src/shared/rules.js'

/** 构造一条中央规则（默认全局生效）。 */
function rule(id: string, file: string, extra: Partial<RuleInfo> = {}): RuleInfo {
  return {
    id, filename: file, absPath: 'C:\\Users\\1\\.dsh\\dsh-vscode-mode\\data\\rules\\files\\' + id + '.mdc',
    description: '', type: 'always', globs: [], enabled: true, size: 10, mtime: 1,
    distribution: { mode: 'global' }, createdAt: 1, updatedAt: 1, ...extra,
  }
}

const PROJECT_A = 'D:\\proj\\a'
const PROJECT_B = 'D:\\proj\\b'
const scoped = (paths: string[]): RuleDistribution => ({ mode: 'workspaces', workspacePaths: paths })

/** 构造一个按钮项（默认顶层、全部工作区）。 */
function button(id: string, extra: Partial<QuickButton> = {}): QuickButton {
  return {
    id, type: 'button', name: id, order: 100, parentId: null, workspaces: null,
    prompt: '检查提交', skills: [], rules: [], ruleMode: 'reference', ...extra,
  }
}

/** 构造一份含三层结构的文档。 */
function tree(): QuickMenuDoc {
  return normalizeDoc({
    maxDepth: 3,
    items: [
      { id: 'g1', type: 'group', name: '代码审查', order: 10 },
      { id: 'b1', type: 'button', name: '审查改动', order: 10, parentId: 'g1', prompt: '审查' },
      { id: 'b2', type: 'button', name: '顶层按钮', order: 20, prompt: '直接执行' },
      { id: 'g2', type: 'group', name: '子组', order: 20, parentId: 'g1' },
      { id: 'b3', type: 'button', name: '深层按钮', order: 10, parentId: 'g2', prompt: '深层' },
      { id: 'g3', type: 'group', name: '三层组', order: 20, parentId: 'g2' },
    ],
  })
}

describe('normalizeDoc', () => {
  it('falls back to defaults on non-object input', () => {
    const doc = normalizeDoc(null)
    expect(doc.items).toEqual([])
    expect(doc.clickAction).toBe('send')
    expect(doc.maxDepth).toBe(3)
  })
  it('drops duplicate ids and items without id', () => {
    const doc = normalizeDoc({ items: [{ id: 'a', type: 'group' }, { id: 'a', type: 'group' }, { type: 'group' }] })
    expect(doc.items.map((item) => item.id)).toEqual(['a'])
  })
  it('hoists orphan children and children of buttons to root', () => {
    const doc = normalizeDoc({
      items: [
        { id: 'b1', type: 'button', name: 'b1' },
        { id: 'x', type: 'button', name: 'x', parentId: 'b1' },
        { id: 'y', type: 'group', name: 'y', parentId: 'missing' },
      ],
    })
    expect(doc.items.find((item) => item.id === 'x')?.parentId).toBeNull()
    expect(doc.items.find((item) => item.id === 'y')?.parentId).toBeNull()
  })
  it('breaks parent cycles', () => {
    const doc = normalizeDoc({
      items: [
        { id: 'g1', type: 'group', name: 'g1', parentId: 'g2' },
        { id: 'g2', type: 'group', name: 'g2', parentId: 'g1' },
      ],
    })
    const g1 = doc.items.find((item) => item.id === 'g1')
    const g2 = doc.items.find((item) => item.id === 'g2')
    // 至少有一个被上抬到顶层，不能两边互指
    expect(g1?.parentId === null || g2?.parentId === null).toBe(true)
  })
  it('normalizes sibling order to stable steps', () => {
    const doc = normalizeDoc({
      items: [
        { id: 'a', type: 'group', name: 'a', order: 500 },
        { id: 'b', type: 'group', name: 'b', order: 5 },
      ],
    })
    expect(doc.items.find((item) => item.id === 'b')?.order).toBe(10)
    expect(doc.items.find((item) => item.id === 'a')?.order).toBe(20)
  })
  it('clamps maxDepth and truncates over-long text', () => {
    const doc = normalizeDoc({ maxDepth: 99, items: [{ id: 'b', type: 'button', name: 'n'.repeat(60), prompt: 'p'.repeat(9000) }] })
    expect(doc.maxDepth).toBe(5)
    expect(doc.items[0]?.name.length).toBeLessThanOrEqual(40)
    expect((doc.items[0] as QuickButton).prompt.length).toBeLessThanOrEqual(8192)
  })
  it('keeps only kebab-case skills and normalizes workspaces', () => {
    const doc = normalizeDoc({
      items: [{ id: 'b', type: 'button', name: 'b', skills: ['ok-skill', 'Bad_Skill', ''], workspaces: ['D:/Proj/A/', 'd:\\proj\\a'] }],
    })
    const item = doc.items[0] as QuickButton
    expect(item.skills).toEqual(['ok-skill'])
    expect(item.workspaces).toEqual(['d:\\proj\\a'])
  })
})

describe('serializeDoc / parseDoc', () => {
  it('round-trips a document', () => {
    const doc = tree()
    const parsed = parseDoc(serializeDoc(doc))
    expect(parsed.doc.items.length).toBe(doc.items.length)
    expect(parsed.warning).toBeUndefined()
  })
  it('reports a warning and defaults on broken JSON', () => {
    const parsed = parseDoc('{ not json')
    expect(parsed.doc.items).toEqual([])
    expect(parsed.warning).toContain('解析失败')
  })
})

describe('workspace matching', () => {
  it('normalizes separators, trailing slash and case', () => {
    expect(normalizePath('D:/Work/Proj/')).toBe('d:\\work\\proj')
    expect(normalizePath('')).toBe('')
  })
  it('respects directory boundaries', () => {
    expect(matchWorkspace(['C:\\a'], 'C:\\a')).toBe(true)
    expect(matchWorkspace(['C:\\a'], 'C:\\a\\sub')).toBe(true)
    expect(matchWorkspace(['C:\\a'], 'C:\\ab')).toBe(false)
  })
  it('treats null/empty list and unknown cwd as visible', () => {
    expect(matchWorkspace(null, 'C:\\a')).toBe(true)
    expect(matchWorkspace([], 'C:\\a')).toBe(true)
    expect(matchWorkspace(['C:\\a'], '')).toBe(true)
  })
})

describe('tree helpers', () => {
  it('computes depth with root children as level 1', () => {
    const doc = tree()
    expect(depthOf(doc, 'b2')).toBe(1)
    expect(depthOf(doc, 'b1')).toBe(2)
    expect(depthOf(doc, 'b3')).toBe(3)
  })
  it('blocks creating deeper than maxDepth', () => {
    const doc = tree()
    expect(canCreateAt(doc, null)).toBe(true)
    expect(canCreateAt(doc, 'g1')).toBe(true)
    expect(canCreateAt(doc, 'g2')).toBe(true)
    // 三层组下再建子项会到第 4 层，超出 maxDepth=3
    expect(canCreateAt(doc, 'g3')).toBe(false)
  })
  it('lists sorted visible children', () => {
    const doc = tree()
    expect(childrenOf(doc, null).map((item) => item.id)).toEqual(['g1', 'b2'])
    expect(childrenOf(doc, 'g1').map((item) => item.id)).toEqual(['b1', 'g2'])
  })
  it('inherits workspace limit from ancestors', () => {
    const doc = normalizeDoc({
      items: [
        { id: 'g1', type: 'group', name: 'g1', workspaces: ['D:\\proj\\a'] },
        { id: 'b1', type: 'button', name: 'b1', parentId: 'g1' },
        { id: 'g2', type: 'group', name: 'g2', parentId: 'g1', workspaces: ['D:\\proj\\b'] },
        { id: 'b2', type: 'button', name: 'b2', parentId: 'g2' },
      ],
    })
    const byId = (id: string) => doc.items.find((item) => item.id === id)!
    expect(inheritWorkspaces(doc, byId('b1'))).toEqual(['d:\\proj\\a'])
    expect(inheritWorkspaces(doc, byId('b2'))).toEqual(['d:\\proj\\b'])
    expect(itemVisibleIn(doc, byId('b1'), 'D:\\proj\\a\\src')).toBe(true)
    expect(itemVisibleIn(doc, byId('b1'), 'D:\\proj\\b')).toBe(false)
  })
  it('collects descendants for cycle protection', () => {
    const doc = tree()
    expect(descendantIds(doc, 'g1').sort()).toEqual(['b1', 'b3', 'g1', 'g2', 'g3'])
  })
})

describe('binding validation', () => {
  const snapshot: RuleListSnapshot = {
    rules: [
      rule('r-ok', 'ok.mdc'),
      rule('r-off', 'off.mdc', { enabled: false }),
      rule('r-bad', 'bad.mdc', { error: 'frontmatter 非法' }),
      rule('r-proj', 'proj.mdc', { distribution: scoped([PROJECT_A]) }),
    ],
    workspaces: [{ path: PROJECT_A, title: '项目A' }, { path: PROJECT_B, title: '项目B' }],
    aliases: {
      'user||ok.mdc': 'r-ok',
      'user||off.mdc': 'r-off',
      'user||bad.mdc': 'r-bad',
      'project|d:\\proj\\a|proj.mdc': 'r-proj',
    },
  }
  const ctx = { rules: snapshot, cwd: PROJECT_A, skillNames: ['frontend-design'] }

  it('passes for an existing enabled global rule by ID', () => {
    expect(validateRule({ ruleId: 'r-ok' }, ctx).state).toBe('ok')
    expect(validateRule({ ruleId: 'r-ok' }, { ...ctx, cwd: undefined }).state).toBe('ok')
  })
  it('resolves a legacy binding through migration aliases', () => {
    expect(validateRule({ scope: 'user', file: 'ok.mdc' }, ctx).state).toBe('ok')
    expect(validateRule({ scope: 'project', workspacePath: PROJECT_A, file: 'proj.mdc' }, ctx).state).toBe('ok')
  })
  it('reports missing, disabled and broken rules', () => {
    expect(validateRule({ ruleId: 'r-gone' }, ctx).reason).toContain('不存在或已移除')
    expect(validateRule({ scope: 'user', file: 'gone.mdc' }, ctx).state).toBe('error')
    expect(validateRule({ ruleId: 'r-off' }, ctx).state).toBe('warn')
    expect(validateRule({ ruleId: 'r-bad' }, ctx).reason).toContain('解析失败')
  })
  it('warns when a workspace rule is outside the current distribution range', () => {
    expect(validateRule({ ruleId: 'r-proj' }, ctx).state).toBe('ok')
    expect(validateRule({ ruleId: 'r-proj' }, { ...ctx, cwd: PROJECT_A + '\\src' }).state).toBe('ok')
    const other = validateRule({ ruleId: 'r-proj' }, { ...ctx, cwd: PROJECT_B })
    expect(other.state).toBe('warn')
    expect(other.reason).toContain('未分发到当前工作区')
    expect(validateRule({ ruleId: 'r-proj' }, { ...ctx, cwd: undefined }).state).toBe('warn')
  })
  it('returns unknown when the rule snapshot is absent', () => {
    expect(validateRule({ ruleId: 'r-ok' }, {}).state).toBe('unknown')
  })
  it('keeps new and legacy bindings through normalizeDoc and dedupes by key', () => {
    const doc = normalizeDoc({ items: [{ id: 'b', type: 'button', name: 'b', rules: [{ ruleId: 'r-ok' }, { ruleId: 'r-ok' }, { scope: 'user', file: 'old.mdc' }] }] })
    expect((doc.items[0] as QuickButton).rules).toEqual([{ ruleId: 'r-ok' }, { scope: 'user', file: 'old.mdc' }])
  })
  it('validates skills by session visibility', () => {
    expect(validateSkill('frontend-design', ctx).state).toBe('ok')
    expect(validateSkill('ghost', ctx).state).toBe('warn')
    expect(validateSkill('ghost', { skillNames: null }).state).toBe('unknown')
  })
  it('aggregates item status', () => {
    const status = itemStatus(button('b', { rules: [{ ruleId: 'r-gone' }], skills: ['ghost'] }), ctx)
    expect(status.errors.length).toBe(1)
    expect(status.warnings.length).toBe(1)
  })
})

describe('validateItem', () => {
  const doc = tree()
  it('rejects empty names and empty payloads', () => {
    const status = validateItem(button('b', { name: '  ', prompt: '' }), doc)
    expect(status.errors.join()).toContain('名称不能为空')
    expect(status.errors.join()).toContain('没有内容可发送')
  })
  it('warns on duplicate sibling names', () => {
    const status = validateItem(button('new', { name: '顶层按钮' }), doc)
    expect(status.warnings.join()).toContain('同名')
  })
  it('rejects a button as parent and self-descendant moves', () => {
    expect(validateItem(button('n1', { parentId: 'b1' }), doc).errors.join()).toContain('只能归属到组')
    expect(validateItem(button('g1', { parentId: 'g2' }), doc).errors.join()).toContain('自己的子组')
  })
  it('rejects creating beyond maxDepth', () => {
    const status = validateItem(button('deep', { parentId: 'g3' }), doc)
    expect(status.errors.join()).toContain('最大嵌套层数')
  })
})

describe('composePrompt', () => {
  const snapshot: RuleListSnapshot = {
    rules: [
      rule('r-style', 'style.mdc'),
      rule('r-proj', 'proj.mdc', { distribution: scoped([PROJECT_A]) }),
    ],
    workspaces: [{ path: PROJECT_A, title: '项目A' }],
    aliases: { 'user||style.mdc': 'r-style', 'project|d:\\proj\\a|proj.mdc': 'r-proj' },
  }
  const ctx = { rules: snapshot, cwd: PROJECT_A, skillNames: ['frontend-design'], date: '2026-10-30' }

  it('appends skill tokens on their own line', () => {
    const { text } = composePrompt(button('b', { prompt: '审查 {{workspace}}', skills: ['frontend-design'] }), ctx)
    expect(text).toContain('审查 D:\\proj\\a')
    expect(text.split('\n').some((line) => line === '/frontend-design')).toBe(true)
  })
  it('adds rule references with absolute paths and dedupes repeated IDs', () => {
    const { text } = composePrompt(button('b', { rules: [{ ruleId: 'r-style' }, { ruleId: 'r-style' }] }), ctx)
    expect(text).toContain('引用的规则')
    expect(text).toContain('style.mdc')
    expect(text.match(/^- style\.mdc/gm)).toHaveLength(1)
  })
  it('accepts an old binding when migration alias maps it and filters by distribution', () => {
    const { text, warnings } = composePrompt(button('b', { rules: [{ scope: 'user', file: 'style.mdc' }, { ruleId: 'r-proj' }] }), ctx)
    expect(warnings).toEqual([])
    expect(text).toContain('style.mdc')
    expect(text).toContain('proj.mdc')
    const other = composePrompt(button('b', { rules: [{ ruleId: 'r-proj' }] }), { ...ctx, cwd: PROJECT_B })
    expect(other.text).not.toContain('proj.mdc')
    expect(other.warnings.join()).toContain('未分发到当前工作区')
  })
  it('skips invalid bindings and collects warnings', () => {
    const { text, warnings } = composePrompt(button('b', { rules: [{ ruleId: 'r-gone' }], skills: ['ghost'] }), ctx)
    expect(warnings.length).toBe(2)
    expect(text).not.toContain('r-gone')
  })
  it('inlines rule bodies by ID and truncates them', () => {
    const key = bindingKey({ ruleId: 'r-style' })
    const long = 'A'.repeat(9000)
    const { text } = composePrompt(
      button('b', { rules: [{ ruleId: 'r-style' }], ruleMode: 'inline' }),
      { ...ctx, inlineContents: { [key]: long } },
    )
    expect(text).toContain('已绑定规则（节选）')
    expect(text).toContain('…')
  })
  it('warns when inline body is unavailable', () => {
    const { warnings } = composePrompt(button('b', { rules: [{ ruleId: 'r-style' }], ruleMode: 'inline' }), ctx)
    expect(warnings.join()).toContain('未能读取规则正文')
  })
})

describe('geometry', () => {
  it('anchors the launcher above the composer seat', () => {
    const seat = { left: 300, top: 700, width: 600, height: 120 }
    const layer = { left: 0, top: 0, width: 1400, height: 900 }
    const pos = anchorLauncher(seat, layer, { width: 32, height: 32 }, 8)
    expect(pos.left).toBe(300)
    expect(pos.top).toBe(700 - 32 - 8)
  })
  it('clamps a launcher with no seat into the layer', () => {
    const pos = anchorLauncher(null, { left: 0, top: 0, width: 200, height: 100 }, { width: 32, height: 32 }, 8)
    expect(pos).toEqual({ left: 8, top: 8 })
  })
  it('places submenus to the right and flips when overflowing', () => {
    const size = { width: 220, height: 300 }
    const viewport = { width: 1000, height: 800 }
    expect(placeColumn({ left: 10, top: 100, width: 220, height: 300 }, size, viewport).left).toBe(10 + 220 + 6)
    expect(placeColumn({ left: 760, top: 100, width: 220, height: 300 }, size, viewport).left).toBe(760 - 220 - 6)
  })
  it('scales items around the column center', () => {
    expect(centerScale(0, 1).scale).toBe(1)
    const middle = centerScale(2, 5)
    const edge = centerScale(0, 5)
    expect(middle.scale).toBeGreaterThan(edge.scale)
    expect(middle.opacity).toBeGreaterThan(edge.opacity)
    // 幅度上限：中心行略放大但仍留在 220px 列内，边缘行不至于读不清
    expect(middle.scale).toBeGreaterThan(1)
    expect(middle.scale).toBeLessThanOrEqual(1.03)
    expect(edge.scale).toBeGreaterThanOrEqual(0.95)
    expect(edge.opacity).toBeGreaterThanOrEqual(0.6)
  })
})
