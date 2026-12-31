/**
 * 流程图与 live 原型的运行时契约：运行时不进 DOM 也能静态断言的部分。
 *
 * 交互行为（点选高亮、详情条、← → 步进、iframe 高度回传）在计划签里手测；
 * 这里锁住「解析器输出的属性 → 运行时能认」这条链，避免两边各改各的。
 * @author ddj 2026年12月8号
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const RUNTIME = join(ROOT, 'skills/dsh-vscodemode-html-plan/runtime')
const JS = readFileSync(join(RUNTIME, 'htmlplan.js'), 'utf8')
const CSS = readFileSync(join(RUNTIME, 'htmlplan.css'), 'utf8')

describe('计划页选择回传与恢复契约', () => {
  it('运行时暴露答复查询与选择恢复，表单变化会回传选择', () => {
    expect(JS).toContain('window.__htmlplan')
    expect(JS).toContain('function restoreAnswers')
    expect(JS).toContain('function applyRestored')
    expect(JS).toContain("type: 'answers'")
    expect(JS).toContain('save(); notifyHostAnswers(); }')
  })
})

describe('doc-flow 交互契约', () => {
  it('每条边带 from/to，点选时才能找邻接', () => {
    expect(JS).toContain("'data-from': e.from")
    expect(JS).toContain("'data-to': e.to")
  })

  it('有图下详情条与沿边走读的顺序', () => {
    expect(JS).toContain("class: 'nw-flow-panel'")
    expect(JS).toContain('function flowWalkOrder')
    expect(JS).toContain("e.key === 'ArrowRight'")
    expect(JS).toContain("e.key === 'Escape'")
  })

  it('点节点是选中，不再直接弹评论；评论挪进详情条', () => {
    expect(JS).toContain("g.addEventListener('click', () => pick(n.id))")
    expect(JS).toContain("nodeOpen.set(n.id, open)")
  })

  it('样式里有点选、邻接与淡出三态', () => {
    for (const rule of ['svg.nw.flow .node.sel', 'svg.nw.flow .node.near', 'svg.nw.flow .node.dim', 'svg.nw.flow .edge.hot']) {
      expect(CSS).toContain(rule)
    }
  })
})

describe('doc-mock live 契约', () => {
  it('live 走 srcdoc iframe，且不给 allow-same-origin', () => {
    expect(JS).toContain('function liveSrcDocOf')
    expect(JS).toContain("sandbox: 'allow-scripts allow-forms'")
    expect(JS).toContain('liveFrame.srcdoc')
    expect(JS).not.toContain('allow-same-origin')
  })

  it('原型自己回传高度，父页按来源校验', () => {
    expect(JS).toContain('__nwHeight')
    expect(JS).toContain('ev.source !== liveFrame.contentWindow')
  })

  it('主题与重置经 postMessage 下发给 iframe', () => {
    expect(JS).toContain('__nwTheme')
    expect(JS).toContain('liveFrame.contentWindow?.postMessage')
  })

  it('没有 live 的 mock 仍然走 shadow root', () => {
    expect(JS).toContain('hostEl.attachShadow')
    expect(JS).toContain('const liveOn = el.hasAttribute(\'live\') && !!tpl')
  })
})
