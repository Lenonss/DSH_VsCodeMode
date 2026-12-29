/**
 * client officialSidebar 纯函数与装配测试（不触 DOM/窗口事件，mock ctx/slots）。
 * 作者 ddj 2026-09-09
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  detectOfficial,
  installOfficial,
  markEditorActive,
  isEditorTabActive,
  parseOfficialFileAddress,
  officialFileTitle,
  buildFileAddress,
  deferToOfficial,
  forwardToEditor,
  registerOfficialFileClaim,
  resolveNavLine,
  resolveNavOpen,
  restoreEditorTab,
  BLIND_EXT,
  OFFICE_EXT,
  OFFICIAL_FILE_TAB_ID,
  OFFICIAL_SERVICE,
  OFFICIAL_SLOT_NAME,
  OFFICIAL_TAB_ID,
  OFFICIAL_TAB_KIND,
  OFFICIAL_TAB_TITLE,
  OFFICIAL_TABS_SERVICE,
} from '../src/client/officialSidebar.js'
import { routeSideEditor, setEnsureSideEditor } from '../src/client/sidebarBridge.js'
import { setNativeCsv, resetNativeOpen } from '../src/client/nativeOpenStore.js'
import { resetHtmlPreviewProbe, setOfficialHtmlPreview } from '../src/client/htmlPreview.js'

/** 构造探测用 ctx：name→value 映射，可注入抛错。 */
function ctxOf(map: Record<string, unknown>, boom = false): { get: (name: string) => unknown } {
  return {
    get: (name: string) => {
      if (boom) throw new Error('ctx get failed')
      return map[name]
    },
  }
}

/** 合格的一对官方服务。 */
const goodTabs = { register: () => () => {} }
const goodService = { openTab: () => {} }

describe('detectOfficial', () => {
  it('缺服务/缺 register 或 openTab 时返回 undefined', () => {
    expect(detectOfficial(ctxOf({}))).toBeUndefined()
    expect(detectOfficial(ctxOf({ [OFFICIAL_TABS_SERVICE]: { register: () => () => {} } }))).toBeUndefined()
    expect(detectOfficial(ctxOf({ [OFFICIAL_SERVICE]: goodService }))).toBeUndefined()
  })
  it('get 抛错时安全降级', () => {
    expect(detectOfficial(ctxOf({}, true))).toBeUndefined()
  })
  it('一对完整服务通过探测', () => {
    const hit = detectOfficial(ctxOf({ [OFFICIAL_TABS_SERVICE]: goodTabs, [OFFICIAL_SERVICE]: goodService }))
    expect(hit?.tabs).toBe(goodTabs)
    expect(hit?.service).toBe(goodService)
  })
})

describe('resolveNavOpen', () => {
  it('openPath/focusDiff 正常解析', () => {
    expect(resolveNavOpen({ openPath: 'src/a.ts', focusDiff: true }))
      .toEqual({ path: 'src/a.ts', focusDiff: true })
  })
  it('缺参/坏类型安全降级为空请求', () => {
    expect(resolveNavOpen(undefined)).toEqual({ path: null, focusDiff: false })
    expect(resolveNavOpen(null)).toEqual({ path: null, focusDiff: false })
    expect(resolveNavOpen({ openPath: 42, focusDiff: 'yes' })).toEqual({ path: null, focusDiff: false })
    expect(resolveNavOpen({ openPath: '' })).toEqual({ path: null, focusDiff: false })
  })
})

describe('resolveNavLine', () => {
  it('正整数行号透传，小数向下取整', () => {
    expect(resolveNavLine({ line: 12 })).toBe(12)
    expect(resolveNavLine({ line: 12.7 })).toBe(12)
  })
  it('缺参/坏类型/非正数一律视为未指定', () => {
    expect(resolveNavLine(undefined)).toBeUndefined()
    expect(resolveNavLine(null)).toBeUndefined()
    expect(resolveNavLine({})).toBeUndefined()
    expect(resolveNavLine({ line: '12' })).toBeUndefined()
    expect(resolveNavLine({ line: 0 })).toBeUndefined()
    expect(resolveNavLine({ line: -3 })).toBeUndefined()
    expect(resolveNavLine({ line: Number.NaN })).toBeUndefined()
    expect(resolveNavLine({ line: Number.POSITIVE_INFINITY })).toBeUndefined()
  })
})

describe('forwardToEditor', () => {
  it('转发进编辑器页类型并透传 openPath/line（不产生新实例）', () => {
    const calls: Array<{ kind: string; params?: unknown }> = []
    const service = { openTab: (kind: string, options?: { params?: unknown }) => { calls.push({ kind, params: options?.params }) } }
    expect(forwardToEditor(service, 'src/a.ts', 7)).toBe(true)
    expect(calls).toEqual([{ kind: OFFICIAL_TAB_KIND, params: { openPath: 'src/a.ts', line: 7 } }])
  })
  it('未指定行号时 params 只带 openPath', () => {
    const calls: Array<{ params?: unknown }> = []
    forwardToEditor({ openTab: (_kind: string, options?: { params?: unknown }) => { calls.push({ params: options?.params }) } }, 'src/b.ts')
    expect(calls).toEqual([{ params: { openPath: 'src/b.ts' } }])
  })
  it('缺服务/空路径返回 false 且不触发打开', () => {
    const calls: string[] = []
    const service = { openTab: (kind: string) => { calls.push(kind) } }
    expect(forwardToEditor(undefined, 'a.ts')).toBe(false)
    expect(forwardToEditor(null, 'a.ts')).toBe(false)
    expect(forwardToEditor({} as never, 'a.ts')).toBe(false)
    expect(forwardToEditor(service, null)).toBe(false)
    expect(forwardToEditor(service, '')).toBe(false)
    expect(calls).toEqual([])
  })
  it('openTab 抛错返回 false（由调用方重试或兜底）', () => {
    expect(forwardToEditor({ openTab: () => { throw new Error('no seat') } }, 'a.ts', 3)).toBe(false)
  })
})

describe('installOfficial', () => {
  it('注册类型定义 + keyed slot 正文，路由透传到 openTab', () => {
    const definitions: unknown[] = []
    const slotSpecs: unknown[] = []
    const slotRenders: unknown[] = []
    const openCalls: Array<{ kind: string; options?: { params?: unknown } }> = []
    const tabs = { register: (d: unknown) => { definitions.push(d); return () => {} } }
    const service = { openTab: (kind: string, options?: { params?: unknown }) => { openCalls.push({ kind, options }) } }
    const slots = {
      inject: (name: string, register: () => unknown) => {
        expect(name).toBe(OFFICIAL_SLOT_NAME)
        const disposer = register() as () => void
        expect(typeof disposer).toBe('function')
        return () => {}
      },
      register: (spec: object, render: unknown) => { slotSpecs.push(spec); slotRenders.push(render); return () => {} },
    }
    setEnsureSideEditor(null)
    const dispose = installOfficial({
      tabs, service, slots,
      renderTab: () => null,
      guide: { title: () => OFFICIAL_TAB_TITLE, description: () => 'd' },
    })
    expect(typeof dispose).toBe('function')
    // 类型定义形状：id/kind/priority/title/guide
    const definition = definitions[0] as Record<string, unknown>
    expect(definition['id']).toBe(OFFICIAL_TAB_ID)
    expect(definition['kind']).toBe(OFFICIAL_TAB_KIND)
    expect(definition['priority']).toBe('extension')
    expect((definition['title'] as () => string)()).toBe(OFFICIAL_TAB_TITLE)
    // 正文 slot：key = 定义 id
    expect(slotSpecs[0]).toEqual({ name: OFFICIAL_SLOT_NAME, key: OFFICIAL_TAB_ID })
    expect(typeof slotRenders[0]).toBe('function')
    // 路由：ensure → openTab(kind, params)
    expect(routeSideEditor('src/a.ts', true)).toBe(true)
    expect(openCalls).toEqual([{ kind: OFFICIAL_TAB_KIND, options: { params: { openPath: 'src/a.ts', focusDiff: true } } }])
    // 卸载后路由撤销
    dispose!()
    expect(routeSideEditor('src/a.ts', false)).toBe(false)
  })
  it('空路径打开时 params.openPath 为 undefined', () => {
    const openCalls: Array<{ params?: unknown } | undefined> = []
    setEnsureSideEditor(null)
    const dispose = installOfficial({
      tabs: { register: () => () => {} },
      service: { openTab: (_kind: string, options?: { params?: unknown }) => { openCalls.push(options) } },
      slots: { inject: (_n: string, register: () => unknown) => { (register() as () => void)(); return () => {} }, register: () => () => {} },
      renderTab: () => null,
      guide: { title: () => 't', description: () => 'd' },
    })
    expect(routeSideEditor(null, false)).toBe(true)
    expect(openCalls[0]?.params).toEqual({ openPath: undefined, focusDiff: false })
    dispose!()
  })
  it('openTab 抛错时路由返回 false（降级其他打开器）', () => {
    setEnsureSideEditor(null)
    const dispose = installOfficial({
      tabs: { register: () => () => {} },
      service: { openTab: () => { throw new Error('no seat mounted') } },
      slots: { inject: (_n: string, register: () => unknown) => { (register() as () => void)(); return () => {} }, register: () => () => {} },
      renderTab: () => null,
      guide: { title: () => 't', description: () => 'd' },
    })
    expect(routeSideEditor('a.ts', false)).toBe(false)
    dispose!()
  })
  it('类型注册抛错时返回 null 且不接管路由', () => {
    setEnsureSideEditor(null)
    const dispose = installOfficial({
      tabs: { register: () => { throw new Error('id taken') } },
      service: goodService,
      slots: { inject: () => { throw new Error('should not reach') }, register: () => () => {} },
      renderTab: () => null,
      guide: { title: () => 't', description: () => 'd' },
    })
    expect(dispose).toBeNull()
    expect(routeSideEditor('a.ts', false)).toBe(false)
  })
})

describe('parseOfficialFileAddress', () => {
  it('session 域：解码 sessionId 与逐段编码路径', () => {
    expect(parseOfficialFileAddress('dsh-resource://file/session/s1/src/a%20b.txt'))
      .toEqual({ path: 'src/a b.txt', sessionId: 's1' })
  })
  it('absolute 域：POSIX 补前导 /', () => {
    expect(parseOfficialFileAddress('dsh-resource://file/absolute/home/ys/notes.txt'))
      .toEqual({ path: '/home/ys/notes.txt' })
  })
  it('absolute 域：Windows 盘符原样', () => {
    expect(parseOfficialFileAddress('dsh-resource://file/absolute/C:/x/y.txt'))
      .toEqual({ path: 'C:/x/y.txt' })
  })
  it('absolute 域：UNC 保留空首段', () => {
    expect(parseOfficialFileAddress('dsh-resource://file/absolute//server/share/x.txt'))
      .toEqual({ path: '//server/share/x.txt' })
  })
  it('非 file 地址/缺路径/坏编码/空会话 id 一律 null', () => {
    expect(parseOfficialFileAddress('sidebar://guide')).toBeNull()
    expect(parseOfficialFileAddress('dsh-resource://file/absolute')).toBeNull()
    expect(parseOfficialFileAddress('dsh-resource://file/absolute/')).toBeNull()
    expect(parseOfficialFileAddress('dsh-resource://file/session//x.txt')).toBeNull()
    expect(parseOfficialFileAddress('dsh-resource://file/session/s1')).toBeNull()
    expect(parseOfficialFileAddress('dsh-resource://file/session/s1/%zz.txt')).toBeNull()
    expect(parseOfficialFileAddress(undefined)).toBeNull()
    expect(parseOfficialFileAddress(42)).toBeNull()
  })
})

describe('officialFileTitle', () => {
  it('取解码后的 basename，解码失败回退原始切片', () => {
    expect(officialFileTitle('dsh-resource://file/session/s1/src/a%20b.txt')).toBe('a b.txt')
    expect(officialFileTitle('dsh-resource://file/absolute/C:/x/y.ts')).toBe('y.ts')
    expect(officialFileTitle('dsh-resource://file/session/s1/%zz.ts')).toBe('%zz.ts')
    expect(officialFileTitle(undefined)).toBe('')
  })
})

describe('buildFileAddress', () => {
  it('相对路径 → session 域（逐段编码）', () => {
    expect(buildFileAddress('src/a b.ts', 's1')).toBe('dsh-resource://file/session/s1/src/a%20b.ts')
    expect(buildFileAddress('./src/a.ts', 's1')).toBe('dsh-resource://file/session/s1/src/a.ts')
  })
  it('绝对路径 → absolute 域（POSIX/Windows/UNC）', () => {
    expect(buildFileAddress('/home/ys/notes.txt')).toBe('dsh-resource://file/absolute/home/ys/notes.txt')
    expect(buildFileAddress('C:\\repo\\x.ts')).toBe('dsh-resource://file/absolute/C:/repo/x.ts')
    expect(buildFileAddress('//server/share/x.txt')).toBe('dsh-resource://file/absolute//server/share/x.txt')
  })
  it('空路径/相对路径缺会话 id 抛错', () => {
    expect(() => buildFileAddress('  ')).toThrow()
    expect(() => buildFileAddress('src/a.ts')).toThrow()
  })
  it('构造→解析往返一致', () => {
    const parsed = parseOfficialFileAddress(buildFileAddress('src/a b.txt', 's1'))
    expect(parsed).toEqual({ path: 'src/a b.txt', sessionId: 's1' })
  })
})

describe('registerOfficialFileClaim', () => {
  it('注册 file 资源类型 + keyed 正文，canOpen 否决畸形地址', () => {
    const definitions: unknown[] = []
    const slotKeys: unknown[] = []
    const tabs = { register: (d: unknown) => { definitions.push(d); return () => {} } }
    const slots = {
      inject: (_name: string, register: () => unknown) => { register(); return () => {} },
      register: (spec: object) => { slotKeys.push((spec as { key?: string }).key); return () => {} },
    }
    const dispose = registerOfficialFileClaim({ tabs, slots, renderTab: () => null })
    expect(typeof dispose).toBe('function')
    const definition = definitions[0] as Record<string, unknown>
    expect(definition['id']).toBe(OFFICIAL_FILE_TAB_ID)
    expect(definition['kind']).toBe('edrvEditorFile')
    expect(definition['patterns']).toEqual(['dsh-resource://file/**', '*.univer'])
    expect(definition['priority']).toBe('extension')
    expect(slotKeys).toEqual([OFFICIAL_FILE_TAB_ID])
    const canOpen = definition['canOpen'] as (a: string) => boolean
    expect(canOpen('dsh-resource://file/session/s1/a.ts')).toBe(true)
    expect(canOpen('sidebar://guide')).toBe(false)
    expect(canOpen('dsh-resource://file/session/s1/%zz.ts')).toBe(false)
    // G2：Office/不可预览后缀让位官方（不认领 → 回落官方预览/提示）
    expect(canOpen('dsh-resource://file/session/s1/a.docx')).toBe(false)
    expect(canOpen('dsh-resource://file/session/s1/a.xlsx')).toBe(true)
    expect(canOpen('dsh-resource://file/session/s1/a.pptx')).toBe(false)
    expect(canOpen('dsh-resource://file/session/s1/a.zip')).toBe(false)
    expect(canOpen('dsh-resource://file/session/s1/a.avi')).toBe(false)
    // 已支持的音视频改由插件播放器接管
    expect(canOpen('dsh-resource://file/session/s1/a.mp4')).toBe(true)
    expect(canOpen('dsh-resource://file/session/s1/a.wav')).toBe(true)
    expect(canOpen('dsh-resource://file/session/s1/a.mp3')).toBe(true)
    // 自研保留：文本/代码/图片/PDF/Markdown 仍归本插件编辑器
    expect(canOpen('dsh-resource://file/session/s1/a.md')).toBe(true)
    expect(canOpen('dsh-resource://file/session/s1/a.png')).toBe(true)
    expect(canOpen('dsh-resource://file/session/s1/a.avif')).toBe(true)
    expect(canOpen('dsh-resource://file/session/s1/a.pdf')).toBe(true)
    const title = definition['title'] as (a: string) => string
    expect(title('dsh-resource://file/session/s1/src/a%20b.txt')).toBe('a b.txt')
    dispose!()
  })
  it('类型注册抛错时返回 null（回落官方查看器）', () => {
    const dispose = registerOfficialFileClaim({
      tabs: { register: () => { throw new Error('id taken') } },
      slots: { inject: () => { throw new Error('should not reach') }, register: () => () => {} },
      renderTab: () => null,
    })
    expect(dispose).toBeNull()
  })

  it('用户配置 nativeOpenExts 后缀 → canOpen 同步让位（原生打开不被认领截胡）', () => {
    resetNativeOpen()
    const definitions: unknown[] = []
    const tabs = { register: (d: unknown) => { definitions.push(d); return () => {} } }
    const slots = { inject: (_n: string, register: () => unknown) => { register(); return () => {} }, register: () => () => {} }
    const dispose = registerOfficialFileClaim({ tabs, slots, renderTab: () => null })
    const canOpen = (definitions[0] as { canOpen: (a: string) => boolean }).canOpen
    // 默认集外的后缀（md）：未配置 → 认领进编辑器
    expect(canOpen('dsh-resource://file/session/s1/notes.md')).toBe(true)
    // 用户把 md 加入原生打开范围 → 同步让位（否则 openResource 被认领转发回本插件）
    setNativeCsv('md,mdx')
    expect(canOpen('dsh-resource://file/session/s1/notes.md')).toBe(false)
    expect(canOpen('dsh-resource://file/session/s1/other.mdx')).toBe(false)
    expect(canOpen('dsh-resource://file/session/s1/a.ts')).toBe(true)
    // 旧设置里残留的媒体后缀被清理，不会把音视频重新交给官方预览
    setNativeCsv('wav,mp3,mp4,md')
    expect(canOpen('dsh-resource://file/session/s1/a.wav')).toBe(true)
    expect(canOpen('dsh-resource://file/session/s1/a.mp4')).toBe(true)
    expect(canOpen('dsh-resource://file/session/s1/notes.md')).toBe(false)
    // 复位默认 → 恢复认领（防状态泄漏到后续用例）
    resetNativeOpen()
    expect(canOpen('dsh-resource://file/session/s1/notes.md')).toBe(true)
    dispose!()
  })
})

describe('deferToOfficial（G2：Office / 不可预览后缀让位官方）', () => {
  it('Office 文档后缀让位（含同类文档补全）', () => {
    expect(OFFICE_EXT).toContain('docx')
    for (const ext of OFFICE_EXT) expect(deferToOfficial('a.' + ext)).toBe(ext !== 'xlsx')
  })

  it('官方不可预览二进制容器让位，已支持音视频不让位', () => {
    for (const ext of BLIND_EXT) expect(deferToOfficial('a.' + ext)).toBe(true)
    expect(deferToOfficial('dir/sub/a.zip')).toBe(true)
    expect(deferToOfficial('D:\\w\\a.avi')).toBe(true)
    for (const ext of ['mp4', 'mov', 'webm', 'm4v', 'mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus']) {
      expect(deferToOfficial('a.' + ext), ext).toBe(false)
    }
  })

  it('大小写不敏感，且无后缀/隐藏文件不误判', () => {
    expect(deferToOfficial('a.DOCX')).toBe(true)
    expect(deferToOfficial('a.Zip')).toBe(true)
    expect(deferToOfficial('a.ts')).toBe(false)
    expect(deferToOfficial('Makefile')).toBe(false)
    expect(deferToOfficial('.gitignore')).toBe(false)
    expect(deferToOfficial('')).toBe(false)
    expect(deferToOfficial(undefined)).toBe(false)
    expect(deferToOfficial(42)).toBe(false)
  })

  it('自研能力不受影响：图片/文本/代码/PDF/Markdown 不 让位', () => {
    for (const p of ['a.png', 'a.jpg', 'a.jpeg', 'a.gif', 'a.webp', 'a.bmp', 'a.ico', 'a.svg', 'a.md', 'a.ts', 'a.lua', 'a.cs', 'a.json', 'a.pdf']) {
      expect(deferToOfficial(p)).toBe(false)
    }
  })

  it('avif 为例外：官方列不可预览，但本插件支持图片预览故不让位', () => {
    expect(BLIND_EXT).not.toContain('avif')
    expect(deferToOfficial('a.avif')).toBe(false)
  })

  it('csv/tsv 不让位：0.1.7 官方只读表格预览 vs 本插件 Monaco 可编辑', () => {
    expect(OFFICE_EXT).not.toContain('csv')
    expect(OFFICE_EXT).not.toContain('tsv')
    expect(BLIND_EXT).not.toContain('csv')
    expect(BLIND_EXT).not.toContain('tsv')
    expect(deferToOfficial('a.csv')).toBe(false)
    expect(deferToOfficial('a.tsv')).toBe(false)
    expect(deferToOfficial('dir/sub/a.CSV')).toBe(false)
  })

  it('清单取自官方常量（防止漏抄）：计数与去重自洽', () => {
    // 官方 UNVIEWABLE_BINARY_EXTENSIONS 共 64 项；本表移除 Office 类后缀（已入 OFFICE_EXT 让位）、
    // avif（本插件支持图片预览）与已支持音视频 11 项 → 64 - 11 - 1 - 11 = 41。
    expect(OFFICE_EXT.length).toBe(11)
    expect(BLIND_EXT.length).toBe(41)
    const all = [...OFFICE_EXT, ...BLIND_EXT]
    expect(new Set(all).size).toBe(all.length)
    expect(all.every((e) => /^[a-z0-9]+$/.test(e))).toBe(true)
    // Office 后缀不得重复出现在 BLIND_EXT（避免两表职责重叠）
    for (const ext of OFFICE_EXT) expect(BLIND_EXT).not.toContain(ext)
  })
})

describe('markEditorActive / isEditorTabActive', () => {  beforeEach(() => { markEditorActive(false) })
  it('标记翻转生效', () => {
    expect(isEditorTabActive()).toBe(false)
    markEditorActive(true)
    expect(isEditorTabActive()).toBe(true)
    markEditorActive(false)
    expect(isEditorTabActive()).toBe(false)
  })
})

describe('restoreEditorTab', () => {
  beforeEach(() => { markEditorActive(false) })

  /** 收集重试任务的调度器（返回 flush 手动触发）。 */
  function collector(): { schedule: (fn: () => void, ms: number) => void; flush: () => void; delays: number[] } {
    const queue: Array<() => void> = []
    const delays: number[] = []
    return {
      schedule: (fn, ms) => { queue.push(fn); delays.push(ms) },
      flush: () => { const next = queue.shift(); if (next) next() },
      delays,
    }
  }

  it('未标记激活/缺服务/缺 openTab 时直接返回', () => {
    const openCalls: string[] = []
    restoreEditorTab(undefined, () => {})
    restoreEditorTab({ openTab: (kind) => openCalls.push(kind) }, () => {})
    markEditorActive(true)
    restoreEditorTab({ active: () => undefined } as never, () => {})
    expect(openCalls).toEqual([])
  })

  it('编辑 Tab 已激活（kind 命中）时跳过', () => {
    markEditorActive(true)
    const openCalls: string[] = []
    restoreEditorTab({ active: () => ({ kind: OFFICIAL_TAB_KIND }), openTab: (kind) => openCalls.push(kind) }, () => {})
    expect(openCalls).toEqual([])
  })

  it('未激活时调用 openTab(kind, {})', () => {
    markEditorActive(true)
    const openCalls: Array<[string, unknown]> = []
    restoreEditorTab({ active: () => ({ kind: 'other' }), openTab: (kind, options) => openCalls.push([kind, options]) }, () => {})
    expect(openCalls).toEqual([[OFFICIAL_TAB_KIND, {}]])
  })

  it('openTab 抛错时有界重试，恢复后停止', () => {
    markEditorActive(true)
    const timer = collector()
    let calls = 0
    const service = {
      active: () => undefined,
      openTab: () => {
        calls += 1
        if (calls < 3) throw new Error('no seat mounted')
      },
    }
    restoreEditorTab(service, timer.schedule, 5)
    expect(calls).toBe(1)
    timer.flush()
    expect(calls).toBe(2)
    timer.flush()
    expect(calls).toBe(3)
    timer.flush()
    expect(calls).toBe(3) // 已恢复，不再重试
    expect(timer.delays).toEqual([150, 150])
  })

  it('重试次数耗尽后放弃（不无限循环）', () => {
    markEditorActive(true)
    const timer = collector()
    let calls = 0
    restoreEditorTab({ active: () => undefined, openTab: () => { calls += 1; throw new Error('still no seat') } }, timer.schedule, 3)
    timer.flush(); timer.flush(); timer.flush(); timer.flush()
    expect(calls).toBe(3)
    expect(timer.delays).toEqual([150, 150])
  })
})

describe('HTML 让位（官方 HTML 渲染器探针）', () => {
  afterEach(() => { resetHtmlPreviewProbe(); resetNativeOpen() })

  it('探针可用时 html/htm 让位官方（大小写/反斜杠）', () => {
    setOfficialHtmlPreview(true)
    expect(deferToOfficial('a.html')).toBe(true)
    expect(deferToOfficial('A.HTM')).toBe(true)
    expect(deferToOfficial('dir\\sub\\x.html')).toBe(true)
  })

  it('探针不可用时不让位（旧版 DSH 回退到本插件文本编辑）', () => {
    setOfficialHtmlPreview(false)
    expect(deferToOfficial('a.html')).toBe(false)
    expect(deferToOfficial('a.htm')).toBe(false)
  })

  it('claim canOpen：session 域让位，绝对域仍由本插件打开（官方 fallback 只认 session 域）', () => {
    resetNativeOpen()
    const definitions: unknown[] = []
    const tabs = { register: (d: unknown) => { definitions.push(d); return () => {} } }
    const slots = { inject: (_n: string, register: () => unknown) => { register(); return () => {} }, register: () => () => {} }
    const dispose = registerOfficialFileClaim({ tabs, slots, renderTab: () => null })
    const canOpen = (definitions[0] as { canOpen: (a: string) => boolean }).canOpen
    setOfficialHtmlPreview(false)
    expect(canOpen('dsh-resource://file/session/s1/a.html')).toBe(true)
    setOfficialHtmlPreview(true)
    expect(canOpen('dsh-resource://file/session/s1/a.html')).toBe(false)
    expect(canOpen('dsh-resource://file/absolute/C:/repo/a.html')).toBe(true)
    expect(canOpen('dsh-resource://file/session/s1/a.md')).toBe(true)
    dispose!()
  })
})
