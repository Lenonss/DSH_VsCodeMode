/**
 * dsh-vscode-mode client — 音频/视频只读播放器。
 * 媒体字节交给宿主 Range 路由，这里只负责原生控件、元数据和生命周期。
 * @author ddj 2026年12月29号
 */
import type { MediaViewHandle, MediaViewOptions } from './types.js'

/**
 * 创建带类名与可选文字的节点。
 * @author ddj 2026年12月29号
 * @param tag 标签名
 * @param className 类名
 * @param text 可选文字
 * @returns 新建节点
 */
function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/**
 * 格式化媒体时长。
 * @author ddj 2026年12月29号
 * @param seconds 秒数
 * @returns mm:ss 或 h:mm:ss；未知时长返回空串
 */
function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return ''
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const pad = (value: number): string => (value < 10 ? '0' : '') + value
  return hours > 0 ? hours + ':' + pad(minutes) + ':' + pad(secs) : pad(minutes) + ':' + pad(secs)
}

/**
 * 创建音频卡片里的线性音符图标。
 * @author ddj 2026年12月29号
 * @returns SVG 节点
 */
function audioIconOf(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', '34')
  svg.setAttribute('height', '34')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '1.6')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', 'M9 18V6l10-2v12')
  const first = document.createElementNS(ns, 'circle')
  first.setAttribute('cx', '6.5')
  first.setAttribute('cy', '18')
  first.setAttribute('r', '2.5')
  const second = document.createElementNS(ns, 'circle')
  second.setAttribute('cx', '16.5')
  second.setAttribute('cy', '16')
  second.setAttribute('r', '2.5')
  svg.append(path, first, second)
  return svg
}

/**
 * 单个音频/视频页签的播放器实例。
 * @author ddj 2026年12月29号
 */
class MediaPlayer {
  private readonly host: HTMLElement
  private readonly options: MediaViewOptions
  private root!: HTMLDivElement
  private media!: HTMLMediaElement
  private meta!: HTMLSpanElement
  private disposed = false
  private started = false

  /**
   * 创建播放器。
   * @author ddj 2026年12月29号
   * @param host 编辑区节点
   * @param options 流地址与回调
   */
  constructor(host: HTMLElement, options: MediaViewOptions) {
    this.host = host
    this.options = options
  }

  /**
   * 搭建播放器界面并开始请求媒体元数据。
   * @author ddj 2026年12月29号
   */
  mount(): void {
    this.buildDom()
    this.host.textContent = ''
    this.host.appendChild(this.root)
    this.bindEvents()
    this.media.src = this.options.streamUrl
    this.media.load()
    this.options.onStatus?.('正在加载' + this.options.label + '…')
  }

  /**
   * 构建标题栏、媒体区域和底部元数据。
   * @author ddj 2026年12月29号
   */
  private buildDom(): void {
    this.root = element('div', 'edrv-media')
    const bar = element('div', 'edrv-media-bar')
    const title = element('span', 'edrv-media-name', String(this.options.path || '').split(/[\\/]/).pop() || this.options.path)
    title.title = this.options.path
    const badge = element('span', 'edrv-media-badge', this.options.label + ' · 只读')
    this.meta = element('span', 'edrv-media-meta', '加载中…')
    bar.append(title, badge, this.meta)

    if (this.options.kind === 'video') {
      const stage = element('div', 'edrv-media-stage')
      const video = document.createElement('video')
      video.className = 'edrv-media-el edrv-media-video'
      video.controls = true
      video.preload = 'metadata'
      video.playsInline = true
      video.setAttribute('aria-label', '视频播放器')
      stage.appendChild(video)
      this.media = video
      this.root.append(bar, stage)
      return
    }

    const stage = element('div', 'edrv-media-stage edrv-media-stage-audio')
    const card = element('div', 'edrv-media-card')
    const art = element('div', 'edrv-media-art')
    art.appendChild(audioIconOf())
    const info = element('div', 'edrv-media-info')
    const name = element('strong', 'edrv-media-card-name', title.textContent || '音频')
    const hint = element('span', 'edrv-media-card-hint', '音频文件 · 只读预览')
    const audio = document.createElement('audio')
    audio.className = 'edrv-media-el edrv-media-audio-el'
    audio.controls = true
    audio.preload = 'metadata'
    audio.setAttribute('aria-label', '音频播放器')
    info.append(name, hint, audio)
    card.append(art, info)
    stage.appendChild(card)
    this.media = audio
    this.root.append(bar, stage)
  }

  /**
   * 绑定元数据、时长与播放错误事件。
   * @author ddj 2026年12月29号
   */
  private bindEvents(): void {
    this.media.addEventListener('loadedmetadata', () => this.onMeta())
    this.media.addEventListener('durationchange', () => this.updateMeta())
    this.media.addEventListener('play', () => this.options.onStatus?.('正在播放' + this.options.label))
    this.media.addEventListener('pause', () => this.options.onStatus?.(this.options.label + '已暂停'))
    this.media.addEventListener('ended', () => this.options.onStatus?.(this.options.label + '播放结束'))
    this.media.addEventListener('error', () => this.onError())
  }

  /**
   * 首次元数据到达后标记就绪并上报一次。
   * @author ddj 2026年12月29号
   */
  private onMeta(): void {
    if (this.disposed) return
    this.updateMeta()
    this.options.onStatus?.(this.options.label + '已就绪')
    if (!this.started) {
      this.started = true
      this.options.onReady?.()
    }
  }

  /**
   * 更新时长与视频分辨率文字。
   * @author ddj 2026年12月29号
   */
  private updateMeta(): void {
    if (this.disposed) return
    const duration = formatTime(this.media.duration)
    const video = this.media as HTMLVideoElement
    const resolution = this.options.kind === 'video' && video.videoWidth > 0 && video.videoHeight > 0
      ? video.videoWidth + '×' + video.videoHeight
      : ''
    const parts = [resolution, duration ? '时长 ' + duration : ''].filter(Boolean)
    this.meta.textContent = parts.join(' · ') || '元数据已读取'
  }

  /**
   * 把浏览器媒体错误转成可读原因。
   * @author ddj 2026年12月29号
   */
  private onError(): void {
    if (this.disposed) return
    const code = this.media.error?.code
    const label = this.options.label
    let message = '媒体加载失败，请检查文件是否存在或格式是否受支持'
    if (code === 3) message = '浏览器无法解码此' + label + '文件'
    else if (code === 4) message = '浏览器不支持此' + label + '格式，或文件无法读取'
    this.options.onStatus?.(label + '加载失败')
    this.options.onError?.(message)
  }

  /**
   * 返回销毁句柄。
   * @author ddj 2026年12月29号
   * @returns 只有 destroy 的句柄
   */
  handle(): MediaViewHandle {
    return { destroy: () => this.dispose() }
  }

  /**
   * 停止播放、释放解码器并移除节点。
   * @author ddj 2026年12月29号
   */
  private dispose(): void {
    if (this.disposed) return
    this.disposed = true
    try {
      this.media.pause()
      this.media.removeAttribute('src')
      this.media.load()
    } catch { /* 媒体节点已销毁 */ }
    this.root?.remove()
  }
}

/**
 * 创建并挂载音频/视频播放器。
 * @author ddj 2026年12月29号
 * @param host 编辑区节点
 * @param options 流地址与回调
 * @returns 销毁句柄
 */
export function createMediaPlayer(host: HTMLElement, options: MediaViewOptions): MediaViewHandle {
  const player = new MediaPlayer(host, options)
  player.mount()
  return player.handle()
}
