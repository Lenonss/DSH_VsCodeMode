import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const harness = vi.hoisted(() => ({ scope: '', index: 0, states: new Map<string, any[]>(), effects: new Map<string, any[]>(), pending: [] as Array<() => void>, request: vi.fn() }))
vi.mock('../src/client/rpc.js', () => ({ rpc: harness.request }))
// 官方 UI 原语桩。图标导出必须是函数：src/client/ui/icons.ts 在模块加载期按名探测候选图标，
// 缺一个就会在导入期抛 “No 'IconXxx' export is defined on the mock”。
// 工厂会被 vitest 提升到文件顶部，所以桩只能内联，不能引用外部常量。
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: 'button',
  Input: 'input',
  IconFolderClose16: () => null,
  IconFolderOpen16: () => null,
  IconFolderOpenOutline16: () => null,
  IconRefreshOutline16: () => null,
  IconSearchOutline16: () => null,
  IconListPenOutline16: () => null,
  IconCodeOutline16: () => null,
  IconBranchOutline16: () => null,
  FileTypeIcon: () => null,
  classifyFileType: () => 'other',
}))
vi.mock('../src/client/ui/LspSettings.js', () => ({ LspSettings: () => null }))
vi.mock('../src/client/ui/PerfSettings.js', () => ({ PerfSettings: () => null }))
vi.mock('../src/client/ui/IntegrationSettings.js', () => ({ IntegrationSettings: () => null }))
vi.mock('../src/client/ui/AiSettings.js', () => ({ AiSettings: () => null }))
// 思考强度改挂通用页签后，本文件会渲染到它的共享状态：桩成固定快照，避免真 store 发 RPC。
vi.mock('../src/client/think/store.js', () => ({
  subscribeThink: () => () => {},
  thinkSnapshot: () => ({
    status: 'ready',
    enabled: true,
    map: {},
    mapText: '',
    models: [{ provider: 'deepseek', model: 'v4', name: 'V4', efforts: [{ id: 'low', name: '低' }, { id: 'high', name: '高' }] }],
    last: null,
  }),
  loadThink: () => Promise.resolve(),
  refreshThinkStatus: () => Promise.resolve(),
  setThinkEnabled: () => Promise.resolve(),
  saveThinkMap: () => Promise.resolve(),
  autoThinkMap: () => Promise.resolve(),
}))
vi.mock('react', async (original) => {
  const real = await original<any>()
  const React = { ...real.default }
  /** @author ddj 2026年10月08号 @param initial Hook initial value. @returns State and setter. */
  React.useState = (initial: any) => {
    const index = harness.index++
    const values = harness.states.get(harness.scope) ?? []
    harness.states.set(harness.scope, values)
    if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial
    return [values[index], (next: any) => { values[index] = typeof next === 'function' ? next(values[index]) : next }]
  }
  /** @author ddj 2026年10月08号 @param initial Ref initial value. @returns Stable ref. */
  React.useRef = (initial: any) => React.useState({ current: initial })[0]
  /** @author ddj 2026年10月08号 @param effect Effect callback. @param deps Dependencies. */
  React.useEffect = (effect: any, deps: any[]) => {
    const index = harness.index++
    const effects = harness.effects.get(harness.scope) ?? []
    harness.effects.set(harness.scope, effects)
    const old = effects[index]
    if (old && deps.every((value, i) => value === old.deps[i])) return
    harness.pending.push(() => { old?.cleanup?.(); effects[index] = { deps, cleanup: effect() } })
  }
  /** @author ddj 2026年10月08号 @param callback Callback. @param deps Dependencies. @returns Stable callback. */
  React.useCallback = (callback: any, deps: any[]) => {
    const index = harness.index++
    const values = harness.states.get(harness.scope) ?? []
    harness.states.set(harness.scope, values)
    const old = values[index]
    if (!old || !deps.every((value, i) => value === old.deps[i])) values[index] = { deps, callback }
    return values[index].callback
  }
  /**
   * 官方 MCP 面板用 useSyncExternalStore 订阅共享轮询器；没有真实渲染器时直接读一次快照。
   * @author ddj 2026年11月30号
   * @param subscribe 订阅函数
   * @param getSnapshot 快照读取
   * @returns 当前快照
   */
  React.useSyncExternalStore = (subscribe: any, getSnapshot: any) => { subscribe(() => {}); return getSnapshot() }
  return { ...real, default: React }
})
import { McpSettings } from '../src/client/ui/McpSettings.js'
import { OfficialMcpPanel } from '../src/client/ui/OfficialMcpPanel.js'

/** @author ddj 2026年10月08号 @param component Hook component. @param props Props. @returns Element tree with effects flushed. */
function render(component: any, props: any = {}) {
  harness.scope = component.name
  harness.index = 0
  const tree = component(props)
  harness.pending.splice(0).forEach((run) => run())
  return tree
}
/** @author ddj 2026年10月08号 @param tree Element subtree. @param test Element predicate. @returns First matching element. */
function find(tree: any, test: (node: any) => boolean): any {
  if (!tree || typeof tree !== 'object') return undefined
  if (test(tree)) return tree
  const children = [tree.props?.children].flat(Infinity)
  for (const child of children) {
    const found = find(child, test)
    if (found) return found
  }
}
/**
 * 顶层页签按钮：新布局的 children 是 `[图标元素, <span>文案</span>]`，按文案定位。
 * @author ddj 2026年11月30号
 * @param tree 元素树
 * @param label 页签文案
 * @returns 命中的按钮元素
 */
function tabButton(tree: any, label: string): any {
  return find(tree, (node) => node.type === 'button'
    && [node.props?.children].flat(Infinity).some((child: any) => child?.props?.children === label))
}
/**
 * 二级工具栏已抽成 SettingsSubTabs，测试里手动把它渲染出来再查 tablist 与面板。
 * @author ddj 2026年12月31号
 * @param element 二级页签容器元素
 * @returns 渲染后的二级页签树
 */
function renderSubTabs(element: any) {
  const host = find(element, (node) => node.type?.name === 'SettingsSubTabs')
  expect(host).toBeTruthy()
  return render(host.type, host.props)
}
/** @author ddj 2026年10月08号 @returns Settled immediate promise reactions. */
async function settle() { await vi.advanceTimersByTimeAsync(0) }

describe('设置页骨架', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    harness.states.clear(); harness.effects.clear(); harness.pending.length = 0
    harness.request.mockReset().mockResolvedValue({ ok: true })
    const document = new EventTarget()
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    vi.stubGlobal('document', document)
    vi.stubGlobal('window', { confirm: vi.fn(() => true) })
  })
  afterEach(() => {
    for (const effects of harness.effects.values()) for (const effect of effects) effect?.cleanup?.()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('keeps all six categories reachable and exposes the current category', () => {
    for (const label of ['通用', '编辑器', '集成', 'Agent 配置', '语言服务', '诊断']) {
      const tree = render(McpSettings)
      tabButton(tree, label).props.onClick()
      const selected = render(McpSettings)
      expect(tabButton(selected, label).props['aria-current']).toBe('page')
      expect(find(selected, (node) => node.props?.id === 'vsm-settings-content')).toBeTruthy()
    }
  })

  it('Agent 配置内置 MCP、规则、AI 配置二级工具栏，语言服务不再重复放 AI 配置', async () => {
    let tree = render(McpSettings)
    tabButton(tree, 'Agent 配置').props.onClick()
    tree = render(McpSettings)
    const agent = find(tree, (node) => node.type?.name === 'AgentSettings')
    expect(agent).toBeTruthy()
    let agentTree = renderSubTabs(render(agent.type, agent.props))
    expect(find(agentTree, (node) => node.props?.role === 'tablist')).toBeTruthy()
    for (const label of ['MCP', '规则', 'AI 配置']) expect(tabButton(agentTree, label)).toBeTruthy()

    tabButton(agentTree, '规则').props.onClick()
    agentTree = renderSubTabs(render(agent.type, agent.props))
    expect(find(agentTree, (node) => node.type?.name === 'RuleLibrary')).toBeTruthy()

    tabButton(agentTree, 'AI 配置').props.onClick()
    agentTree = renderSubTabs(render(agent.type, agent.props))
    expect(find(agentTree, (node) => node.type?.name === 'AiSettings')).toBeTruthy()

    let shell = render(McpSettings)
    tabButton(shell, '语言服务').props.onClick()
    shell = render(McpSettings)
    expect(find(shell, (node) => node.type?.name === 'LspSettings')).toBeTruthy()
    expect(find(shell, (node) => node.type?.name === 'AiSettings')).toBeUndefined()
  })

  it('集成页用二级工具栏区分系统集成、SVN 与安装更新', () => {
    let tree = render(McpSettings)
    tabButton(tree, '集成').props.onClick()
    tree = render(McpSettings)
    const integration = find(tree, (node) => node.type?.name === 'IntegrationTabs')
    expect(integration).toBeTruthy()
    let subTree = renderSubTabs(render(integration.type, integration.props))
    expect(find(subTree, (node) => node.props?.role === 'tablist')).toBeTruthy()
    for (const label of ['系统集成', 'SVN', '安装与更新']) expect(tabButton(subTree, label)).toBeTruthy()
    expect(find(subTree, (node) => node.type?.name === 'IntegrationSettings')).toBeTruthy()

    tabButton(subTree, 'SVN').props.onClick()
    subTree = renderSubTabs(render(integration.type, integration.props))
    expect(find(subTree, (node) => node.type?.name === 'SvnSettingsSection')).toBeTruthy()
    expect(find(subTree, (node) => node.type?.name === 'IntegrationSettings')).toBeUndefined()

    tabButton(subTree, '安装与更新').props.onClick()
    subTree = renderSubTabs(render(integration.type, integration.props))
    const install = find(subTree, (node) => node.type?.name === 'GeneralSettings')
    expect(install).toBeTruthy()
    expect(install.props.groups).toEqual(['install'])
  })

  it('思考强度并进通用页签，且不再出现新对话默认模式', () => {
    const tree = render(McpSettings)
    expect(find(tree, (node: any) => node.props?.title === '思考强度')).toBeTruthy()
    expect(find(tree, (node: any) => node.type?.name === 'ThinkingLevelSettings')).toBeTruthy()
    expect(find(tree, (node: any) => node.type?.name === 'ModeSettings')).toBeUndefined()
    expect(JSON.stringify(tree)).not.toContain('新对话')
    expect(readFileSync(new URL('../src/client/index.ts', import.meta.url), 'utf8')).not.toContain('dsh-think')
  })
})

describe('MCP 页签交给官方连接器', () => {
  /** 官方状态轮询器桩：只提供面板需要的 get/subscribe。 */
  function officialStore(snapshot: any) {
    return { get: () => snapshot, subscribe: () => () => {} } as any
  }
  const officialView = { official: true, version: '0.2.3-alpha.3', pending: false }

  beforeEach(() => {
    vi.useFakeTimers()
    harness.states.clear(); harness.effects.clear(); harness.pending.length = 0
    harness.request.mockReset().mockImplementation(async (method) => (method === 'mcp.manager.views'
      ? { ok: true, available: true, views: [{ name: 'docs', state: 'connected' }] }
      : { ok: true }))
    const document = new EventTarget()
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    vi.stubGlobal('document', document)
    vi.stubGlobal('window', { confirm: vi.fn(() => true) })
  })
  afterEach(() => {
    for (const effects of harness.effects.values()) for (const effect of effects) effect?.cleanup?.()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  /** @author ddj 2026年11月30号 @param props 设置页入参 @returns MCP 页签内容元素树 */
  async function officialTab(props: any) {
    render(McpSettings, props)
    await settle()
    const tree = render(McpSettings, props)
    tabButton(tree, 'Agent 配置').props.onClick()
    const selected = render(McpSettings, props)
    const agent = find(selected, (node) => node.type?.name === 'AgentSettings')
    expect(agent).toBeTruthy()
    return renderSubTabs(render(agent.type, agent.props))
  }

  it('MCP 页签渲染官方映射面板，不出现插件自己的管理子页签', async () => {
    const tree = await officialTab({ getOfficial: () => officialView, officialStore: officialStore({ rows: [], available: true, stale: false }) })
    expect(find(tree, (node) => node.type?.name === 'OfficialMcpPanel')).toBeTruthy()
    for (const label of ['我的 MCP', '项目 MCP', 'MCP 市场']) {
      expect(find(tree, (node) => node.props?.children === label)).toBeUndefined()
    }
  })

  it('不再轮询插件自己的 MCP 台账', async () => {
    await officialTab({ getOfficial: () => officialView, officialStore: officialStore({ rows: [], available: true, stale: false }) })
    await vi.advanceTimersByTimeAsync(3000)
    const methods = harness.request.mock.calls.map((call: any[]) => call[0])
    expect(methods).not.toContain('mcp.snapshot')
    expect(methods).not.toContain('mcp.list')
    expect(methods).not.toContain('mcp.sessionSnapshot')
  })

  it('面板给出版本、官方状态摘要与失败说明', () => {
    const store = officialStore({
      rows: [
        { name: 'docs', state: 'connected', label: '已连接', tone: 'ok' },
        { name: 'remote', state: 'failed', label: '失败', tone: 'bad', error: '连接被拒绝' },
      ],
      available: true, stale: false,
    })
    const tree = render(OfficialMcpPanel, { version: '0.2.3-alpha.3', store, openConnectors: () => true })
    const dump = JSON.stringify(tree)
    expect(dump).toContain('0.2.3-alpha.3')
    expect(dump).toContain('共 2 台 · 已连接 1 · 连接中 0 · 失败 1 · 已关闭 0')
    expect(dump).toContain('连接被拒绝')
    expect(dump).toContain('项目根目录的 .mcp.json 不再被本插件读取')
  })

  it('跳转按钮先关设置页再打开插件页', () => {
    const closeSettings = vi.fn()
    const openConnectors = vi.fn(() => true)
    const store = officialStore({ rows: [], available: true, stale: false })
    const tree = render(OfficialMcpPanel, { version: '', store, openConnectors, closeSettings })
    find(tree, (node) => node.type === 'button' && node.props.children === '打开插件页的「连接器」').props.onClick()
    expect(closeSettings).toHaveBeenCalledTimes(1)
    expect(openConnectors).toHaveBeenCalledTimes(1)
  })

  it('缺少官方状态通道时退回手动路径说明，不留白屏', async () => {
    const tree = await officialTab({ getOfficial: () => officialView })
    const dump = JSON.stringify(tree)
    expect(dump).toContain('MCP 已由官方连接器接管')
    expect(dump).toContain('连接器')
  })
})
