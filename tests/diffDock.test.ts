/**
 * client diffDock 纯函数测试（不触 DOM/RPC）。
 * 作者 ddj 2026-08-26
 */
import { describe, expect, it } from 'vitest'
import { canDecideFile, diffDockText, displayDiffTotal, editorDockMode, nextDiffPath } from '../src/client/diffDock.js'
import { clearDiffDock, dockInLayout, publishDiffDock, readDiffDock, subscribeDiffDock } from '../src/client/diffDockStore.js'

describe('nextDiffPath', () => {
  it('空列表返回 null', () => {
    expect(nextDiffPath([], 0)).toEqual({ path: null, index: 0 })
  })
  it('按顺序循环', () => {
    const paths = ['a.ts', 'b.ts']
    expect(nextDiffPath(paths, 0)).toEqual({ path: 'a.ts', index: 1 })
    expect(nextDiffPath(paths, 1)).toEqual({ path: 'b.ts', index: 0 })
    expect(nextDiffPath(paths, 2)).toEqual({ path: 'a.ts', index: 1 })
  })
  it('非法和负索引安全归一', () => {
    expect(nextDiffPath(['a.ts'], -3)).toEqual({ path: 'a.ts', index: 0 })
    expect(nextDiffPath(['a.ts', 'b.ts'], Number.NaN)).toEqual({ path: 'a.ts', index: 1 })
  })
})

describe('diffDockText', () => {
  it('生成文件数量文案', () => {
    expect(diffDockText(13)).toBe('差异 13 个文件 · 查看下一个')
    expect(diffDockText(-1)).toBe('差异 0 个文件 · 查看下一个')
  })
})

describe('editorDockMode', () => {
  it('文件加载期间保持编辑态', () => {
    expect(editorDockMode('index.ts')).toBe('editor')
  })
  it('无活动文件时使用空态', () => {
    expect(editorDockMode(null)).toBe('editor-empty')
    expect(editorDockMode('')).toBe('editor-empty')
  })
})

describe('displayDiffTotal', () => {
  it('内容就绪时使用精确数量', () => {
    expect(displayDiffTotal(true, 3, 8)).toBe(3)
  })
  it('内容加载期间使用文件摘要数量', () => {
    expect(displayDiffTotal(false, 0, 8)).toBe(8)
  })
  it('非法或负数归一为零', () => {
    expect(displayDiffTotal(false, 0, -2)).toBe(0)
    expect(displayDiffTotal(false, 0, Number.NaN)).toBe(0)
  })
})

describe('canDecideFile', () => {
  it('无可定位差异且无冲突差异时不可决策', () => {
    expect(canDecideFile(0, 0)).toBe(false)
  })
  it('仅有可定位差异时可决策', () => {
    expect(canDecideFile(2, 0)).toBe(true)
  })
  it('仅有冲突差异时仍可决策', () => {
    expect(canDecideFile(0, 3)).toBe(true)
  })
  it('负数与非法值按 0 处理', () => {
    expect(canDecideFile(-1, -1)).toBe(false)
    expect(canDecideFile(Number.NaN, 0)).toBe(false)
  })
})

// @author ddj 2026年10月08号：覆盖空差异隐藏及各布局的待处理差异入口。
describe('dockInLayout', () => {
  it('侧栏快照只在侧栏显示，页签快照保留中央 dock', () => {
    expect(dockInLayout({ mode: 'editor', layout: 'side', fileTotal: 1 }, 'side')).toBe(true)
    expect(dockInLayout({ mode: 'editor', layout: 'side', fileTotal: 1 }, 'tab')).toBe(false)
    expect(dockInLayout({ mode: 'editor', layout: 'tab', fileTotal: 1 }, 'tab')).toBe(true)
    expect(dockInLayout({ mode: 'editor', fileTotal: 1 }, 'tab')).toBe(true)
    expect(dockInLayout({ mode: 'editor', layout: 'narrow', fileTotal: 1 }, 'narrow')).toBe(true)
    expect(dockInLayout({ mode: 'editor', layout: 'narrow', fileTotal: 1 }, 'side')).toBe(false)
    expect(dockInLayout({ mode: 'editor', layout: 'side', fileTotal: 1 }, 'narrow')).toBe(false)
  })
  it.each(['side', 'tab', 'narrow'] as const)('%s 布局打开文件但没有任何差异时隐藏', (layout) => {
    expect(dockInLayout({
      mode: 'editor', layout, activePath: 'clean.ts', fileTotal: 0,
      allPendingCount: 0, diffTotal: 0, pendingRegions: [], staleRegions: [],
    }, layout)).toBe(false)
    expect(dockInLayout({ mode: 'editor', layout }, layout)).toBe(false)
  })
  it.each(['side', 'tab', 'narrow'] as const)('%s 布局保留其他文件的差异入口', (layout) => {
    expect(dockInLayout({
      mode: 'editor', layout, activePath: 'clean.ts', fileTotal: 2,
      diffTotal: 0, pendingRegions: [], staleRegions: [],
    }, layout)).toBe(true)
  })
  it.each([
    { pendingRegions: [{}] },
    { staleRegions: [{}] },
    { diffTotal: 1 },
    { allPendingCount: 1 },
  ])('摘要尚未更新时仍保留待处理差异入口 %j', (pending) => {
    expect(dockInLayout({ mode: 'editor', fileTotal: 0, ...pending }, 'tab')).toBe(true)
    expect(dockInLayout({ mode: 'editor', layout: 'side', fileTotal: 0, ...pending }, 'side')).toBe(true)
    expect(dockInLayout({ mode: 'editor', layout: 'narrow', fileTotal: 0, ...pending }, 'narrow')).toBe(true)
  })
  it('零数量和无效摘要不构成待处理差异', () => {
    expect(dockInLayout({
      mode: 'editor', fileTotal: -1, diffTotal: Number.NaN, allPendingCount: 0,
      pendingRegions: null, staleRegions: {},
    }, 'tab')).toBe(false)
  })
  it('无活动文件且无差异不占位，有差异时提供下一个文件入口', () => {
    expect(dockInLayout({ mode: 'editor-empty', layout: 'side', fileTotal: 0 }, 'side')).toBe(false)
    expect(dockInLayout({ mode: 'editor-empty', layout: 'side', fileTotal: 2 }, 'side')).toBe(true)
    expect(dockInLayout({ mode: 'editor-empty', layout: 'side', fileTotal: 2 }, 'tab')).toBe(false)
    expect(dockInLayout(null, 'tab')).toBe(false)
  })
})

describe('diffDockStore', () => {
  // @author ddj 2026年10月08号：通过真实快照发布验证隐藏/恢复，不清除编辑上下文。
  it.each(['side', 'tab'] as const)('%s 布局最后一项处理后隐藏，新差异到达后恢复', (layout) => {
    const sessionId = 'session-diff-visibility-' + layout
    const source = {}
    try {
      publishDiffDock(sessionId, { mode: 'editor', layout, fileTotal: 1 }, source)
      expect(dockInLayout(readDiffDock(sessionId), layout)).toBe(true)
      publishDiffDock(sessionId, {
        mode: 'editor', layout, fileTotal: 0, allPendingCount: 0,
        diffTotal: 0, pendingRegions: [], staleRegions: [],
      }, source)
      expect(dockInLayout(readDiffDock(sessionId), layout)).toBe(false)
      expect(readDiffDock(sessionId)?.mode).toBe('editor')
      publishDiffDock(sessionId, { mode: 'editor', layout, fileTotal: 1 }, source)
      expect(dockInLayout(readDiffDock(sessionId), layout)).toBe(true)
    } finally {
      clearDiffDock(sessionId, source)
    }
  })

  it('侧栏卸载与会话切换后恢复原有摘要路由', () => {
    const source = {}
    publishDiffDock('session-side-switch', { mode: 'editor', layout: 'side', fileTotal: 1 }, source)
    expect(dockInLayout(readDiffDock('session-side-switch'), 'tab')).toBe(false)
    expect(dockInLayout(readDiffDock('session-side-switch'), 'side')).toBe(true)
    expect(readDiffDock('other-side-switch')).toBeNull()
    publishDiffDock('session-side-switch', { mode: 'editor', layout: 'tab', fileTotal: 1 }, {})
    clearDiffDock('session-side-switch', source)
    expect(dockInLayout(readDiffDock('session-side-switch'), 'tab')).toBe(true)
    clearDiffDock('session-side-switch')
    expect(readDiffDock('session-side-switch')).toBeNull()
  })

  it('按会话隔离快照并通知订阅者', () => {
    const source = {}
    let notices = 0
    const stop = subscribeDiffDock('session-store-test', () => { notices++ })
    publishDiffDock('session-store-test', { mode: 'editor', fileTotal: 2 }, source)
    publishDiffDock('other-session-store-test', { mode: 'chat', fileTotal: 1 })
    expect(readDiffDock('session-store-test')?.mode).toBe('editor')
    expect(readDiffDock('other-session-store-test')?.mode).toBe('chat')
    expect(notices).toBe(1)
    clearDiffDock('session-store-test', {})
    expect(readDiffDock('session-store-test')?.mode).toBe('editor')
    clearDiffDock('session-store-test', source)
    expect(readDiffDock('session-store-test')).toBeNull()
    stop()
    clearDiffDock('other-session-store-test')
  })
})
