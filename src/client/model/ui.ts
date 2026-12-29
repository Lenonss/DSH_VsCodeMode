/**
 * dsh-vscode-mode client — 3D 查看器的工具栏、画布容器和统计栏 DOM。
 * @author ddj 2026年12月29号
 */
import { modelLabelOf } from '../../shared/modelPreview.js'

/** 查看器界面元素集合。 */
export interface ModelDom {
  root: HTMLDivElement
  stage: HTMLDivElement
  title: HTMLSpanElement
  badge: HTMLSpanElement
  resetBtn: HTMLButtonElement
  wireBtn: HTMLButtonElement
  spinBtn: HTMLButtonElement
  clipSelect: HTMLSelectElement
  playBtn: HTMLButtonElement
  notice: HTMLDivElement
  meshStat: HTMLSpanElement
  triangleStat: HTMLSpanElement
  animationStat: HTMLSpanElement
}

/**
 * 创建带类名与可选文字的节点。
 * @author ddj 2026年12月29号
 * @param tag 标签名
 * @param className 类名
 * @param text 可选的文字内容
 * @returns 新建节点
 */
function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/**
 * 创建工具按钮。
 * @author ddj 2026年12月29号
 * @param text 按钮文字
 * @param title 悬停说明
 * @returns 按钮节点
 */
function toolButton(text: string, title: string): HTMLButtonElement {
  const button = element('button', 'edrv-model-btn', text)
  button.type = 'button'
  button.title = title
  return button
}

/**
 * 构建查看器骨架；不负责事件绑定。
 * @author ddj 2026年12月29号
 * @param path 模型路径
 * @returns 全部界面节点引用
 */
export function buildModelDom(path: string): ModelDom {
  const root = element('div', 'edrv-model')
  const bar = element('div', 'edrv-model-bar')
  const title = element('span', 'edrv-model-name', path.split(/[\\/]/).pop() || path)
  title.title = path
  const badge = element('span', 'edrv-model-badge', (modelLabelOf(path) || '3D') + ' · 只读')
  const resetBtn = toolButton('重置视角', '把模型重新放回完整可见的初始视角')
  const wireBtn = toolButton('线框', '切换线框显示')
  wireBtn.setAttribute('aria-pressed', 'false')
  const spinBtn = toolButton('自动旋转', '打开或关闭自动旋转')
  spinBtn.setAttribute('aria-pressed', 'false')
  const clipSelect = element('select', 'edrv-model-clip')
  clipSelect.title = '选择动画片段'
  clipSelect.hidden = true
  const playBtn = toolButton('播放', '播放或暂停当前动画片段')
  playBtn.hidden = true
  playBtn.setAttribute('aria-pressed', 'false')
  bar.append(title, badge, resetBtn, wireBtn, spinBtn, clipSelect, playBtn)

  const stage = element('div', 'edrv-model-stage')
  const notice = element('div', 'edrv-model-notice')
  notice.hidden = true
  stage.appendChild(notice)

  const foot = element('div', 'edrv-model-foot')
  const meshStat = element('span', 'edrv-model-stat', '0 个网格')
  const triangleStat = element('span', 'edrv-model-stat', '0 个三角面')
  const animationStat = element('span', 'edrv-model-stat', '0 段动画')
  const hint = element('span', 'edrv-model-hint', '左键拖动旋转 · 滚轮缩放 · 右键拖动平移 · 双击重置')
  foot.append(meshStat, triangleStat, animationStat, hint)

  root.append(bar, stage, foot)
  return { root, stage, title, badge, resetBtn, wireBtn, spinBtn, clipSelect, playBtn, notice, meshStat, triangleStat, animationStat }
}
