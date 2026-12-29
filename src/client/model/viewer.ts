/**
 * dsh-vscode-mode client — 3D 模型查看器：解析、渲染、相机控制、动画与释放。
 * @author ddj 2026年12月29号
 */
import {
  AmbientLight,
  AnimationAction,
  AnimationClip,
  AnimationMixer,
  Box3,
  DirectionalLight,
  GridHelper,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import type { Material, Mesh, Object3D } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { disposeObject } from './dispose.js'
import { loadModel, type LoadedModel } from './loader.js'
import { makeAssetManager } from './resources.js'
import type { ModelViewHandle, ModelViewOptions } from './types.js'
import { buildModelDom, type ModelDom } from './ui.js'

/** 模型几何统计。 */
interface ModelStats {
  meshes: number
  triangles: number
}

/**
 * 统计模型网格数与三角面数。
 * @author ddj 2026年12月29号
 * @param root 模型根节点
 * @returns 统计结果
 */
function countModel(root: Object3D): ModelStats {
  let meshes = 0
  let triangles = 0
  root.traverse((node) => {
    const geometry = (node as Mesh).geometry
    if (!(node as Mesh).isMesh || !geometry) return
    meshes++
    const count = geometry.index ? geometry.index.count : geometry.attributes.position?.count ?? 0
    triangles += Math.floor(count / 3)
  })
  return { meshes, triangles }
}

/**
 * 设置模型所有材质的线框开关。
 * @author ddj 2026年12月29号
 * @param root 模型根节点
 * @param enabled 是否启用线框
 */
function setWireframe(root: Object3D, enabled: boolean): void {
  root.traverse((node) => {
    const mesh = node as Mesh
    if (!mesh.isMesh) return
    const list: Material[] = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    for (const material of list) {
      if ('wireframe' in material) (material as Material & { wireframe: boolean }).wireframe = enabled
    }
  })
}

/**
 * 把加载错误转成用户能看懂的提示。
 * @author ddj 2026年12月29号
 * @param error 解析或渲染错误
 * @param format 模型格式
 * @returns 中文错误说明
 */
function errorMessageOf(error: unknown, format: ModelViewOptions['format']): string {
  const raw = error instanceof Error ? error.message : String((error as { message?: string } | null)?.message ?? error ?? '')
  if (/webgl|context/i.test(raw)) return '浏览器无法创建 3D 画布，请检查硬件加速是否开启'
  const detail = raw.replace(/^THREE\.[A-Za-z]+:\s*/, '').trim() || '文件格式不正确'
  return '模型加载失败：' + detail + (format === 'fbx' ? '（请确认 FBX 文件完整且版本受支持）' : '')
}

/**
 * 单个模型页签的查看器实例。
 * @author ddj 2026年12月29号
 */
class ModelViewer {
  private readonly host: HTMLElement
  private readonly options: ModelViewOptions
  private dom!: ModelDom
  private renderer!: WebGLRenderer
  private scene!: Scene
  private camera!: PerspectiveCamera
  private controls!: OrbitControls
  private model: Object3D | null = null
  private grid: GridHelper | null = null
  private mixer: AnimationMixer | null = null
  private action: AnimationAction | null = null
  private readonly clips: AnimationClip[] = []
  private readonly missing = new Set<string>()
  private resizeObserver: ResizeObserver | null = null
  private raf = 0
  private lastTime = 0
  private dirty = true
  private playing = false
  private autoRotate = false
  private wireframe = false
  private destroyed = false
  private disposed = false

  /**
   * 创建查看器实例，DOM 与引擎在 mount 时建立。
   * @author ddj 2026年12月29号
   * @param host 编辑区挂载节点
   * @param options 模型字节与生命周期回调
   */
  constructor(host: HTMLElement, options: ModelViewOptions) {
    this.host = host
    this.options = options
  }

  /**
   * 搭建界面并开始加载模型。
   * @author ddj 2026年12月29号
   * @returns 加载完成后结束；错误通过回调上报
   */
  async mount(): Promise<void> {
    this.dom = buildModelDom(this.options.path)
    this.host.textContent = ''
    this.host.appendChild(this.dom.root)
    this.bindButtons()

    try {
      this.setupScene()
    } catch (error) {
      this.fail(error)
      return
    }

    try {
      this.options.onStatus?.('解析 3D 模型…')
      const manager = makeAssetManager({
        sessionId: this.options.sessionId,
        modelPath: this.options.path,
        onMissing: (name) => this.showMissing(name),
      })
      const loaded = await loadModel(this.options.format, this.options.bytes, manager)
      if (this.destroyed) {
        disposeObject(loaded.object)
        return
      }
      this.attachModel(loaded)
    } catch (error) {
      if (!this.destroyed) this.fail(error)
    }
  }

  /**
   * 绑定工具栏与双击重置按钮。
   * @author ddj 2026年12月29号
   */
  private bindButtons(): void {
    this.dom.resetBtn.addEventListener('click', () => this.resetView())
    this.dom.wireBtn.addEventListener('click', () => this.toggleWire())
    this.dom.spinBtn.addEventListener('click', () => this.toggleSpin())
    this.dom.playBtn.addEventListener('click', () => this.togglePlay())
    this.dom.clipSelect.addEventListener('change', () => this.selectClip(Number(this.dom.clipSelect.value)))
  }

  /**
   * 创建 3D 画布、相机、灯光与轨道控制。
   * @author ddj 2026年12月29号
   */
  private setupScene(): void {
    this.scene = new Scene()
    this.camera = new PerspectiveCamera(45, 1, 0.01, 10000)
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.domElement.className = 'edrv-model-canvas'
    this.renderer.domElement.setAttribute('aria-label', '3D 模型画布')
    this.dom.stage.appendChild(this.renderer.domElement)

    this.scene.add(new AmbientLight(0xffffff, 0.45))
    this.scene.add(new HemisphereLight(0xffffff, 0x394255, 1.35))
    const key = new DirectionalLight(0xffffff, 2.1)
    key.position.set(4, 7, 5)
    this.scene.add(key)
    const fill = new DirectionalLight(0xdfe8ff, 0.8)
    fill.position.set(-5, 2, -4)
    this.scene.add(fill)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = false
    this.controls.screenSpacePanning = true
    this.controls.autoRotateSpeed = 2
    this.controls.addEventListener('change', () => { this.dirty = true })
    this.renderer.domElement.addEventListener('dblclick', () => this.resetView())

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(this.dom.stage)
    this.resize()
  }

  /**
   * 根据容器尺寸更新画布和相机宽高比。
   * @author ddj 2026年12月29号
   */
  private resize(): void {
    const width = this.dom.stage.clientWidth
    const height = this.dom.stage.clientHeight
    if (width < 1 || height < 1) return
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.dirty = true
  }

  /**
   * 把解析好的模型放进场景，完成相机、网格、统计和首帧渲染。
   * @author ddj 2026年12月29号
   * @param loaded 解析后的模型与动画
   */
  private attachModel(loaded: LoadedModel): void {
    this.model = loaded.object
    this.clips.splice(0, this.clips.length, ...loaded.animations)
    this.scene.add(this.model)

    const box = new Box3().setFromObject(this.model)
    if (box.isEmpty()) box.set(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
    const center = box.getCenter(new Vector3())
    const size = box.getSize(new Vector3())
    this.addGrid(box, center, size)
    this.fitCamera(center, size)
    this.updateStats(countModel(this.model))

    if (this.clips.length > 0) this.setupAnimations()
    this.lastTime = performance.now()
    this.raf = requestAnimationFrame(this.frame)
    this.renderer.render(this.scene, this.camera)
    this.options.onStatus?.('3D 模型 · 只读预览')
    this.options.onReady?.()
  }

  /**
   * 添加与模型尺度匹配的参考地面网格。
   * @author ddj 2026年12月29号
   * @param box 模型包围盒
   * @param center 模型中心
   * @param size 模型尺寸
   */
  private addGrid(box: Box3, center: Vector3, size: Vector3): void {
    const maxDim = Math.max(size.x, size.y, size.z, 0.1)
    const grid = new GridHelper(maxDim * 2.2, 24, 0x8794aa, 0x516078)
    grid.position.set(center.x, box.min.y, center.z)
    const materials = Array.isArray(grid.material) ? grid.material : [grid.material]
    for (const material of materials) {
      material.transparent = true
      material.opacity = 0.28
      material.depthWrite = false
    }
    this.scene.add(grid)
    this.grid = grid
  }

  /**
   * 让相机完整框住模型，并保存初始视角供重置使用。
   * @author ddj 2026年12月29号
   * @param center 模型中心
   * @param size 模型尺寸
   */
  private fitCamera(center: Vector3, size: Vector3): void {
    const radius = Math.max(size.length() / 2, 0.01)
    const verticalFov = this.camera.fov * Math.PI / 180
    const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * Math.max(this.camera.aspect, 0.1))
    const halfFov = Math.min(verticalFov, horizontalFov) / 2
    const distance = radius / Math.sin(halfFov) * 1.12
    const direction = new Vector3(1, 0.7, 1.3).normalize()
    this.camera.position.copy(center).addScaledVector(direction, distance)
    this.camera.near = Math.max(distance / 1000, 0.001)
    this.camera.far = Math.max(distance * 100, 100)
    this.camera.updateProjectionMatrix()
    this.controls.target.copy(center)
    this.controls.minDistance = radius * 0.1
    this.controls.maxDistance = radius * 50
    this.controls.update()
    this.controls.saveState()
  }

  /**
   * 更新底部统计文字。
   * @author ddj 2026年12月29号
   * @param stats 网格与三角面统计
   */
  private updateStats(stats: ModelStats): void {
    this.dom.meshStat.textContent = stats.meshes + ' 个网格'
    this.dom.triangleStat.textContent = stats.triangles.toLocaleString('zh-CN') + ' 个三角面'
    this.dom.animationStat.textContent = this.clips.length + ' 段动画'
  }

  /**
   * 创建动画混合器，填充片段选择器并默认暂停在第一段。
   * @author ddj 2026年12月29号
   */
  private setupAnimations(): void {
    if (!this.model) return
    this.mixer = new AnimationMixer(this.model)
    this.clips.forEach((clip, index) => {
      const option = document.createElement('option')
      option.value = String(index)
      option.textContent = clip.name || '片段 ' + (index + 1)
      this.dom.clipSelect.appendChild(option)
    })
    this.dom.clipSelect.hidden = false
    this.dom.playBtn.hidden = false
    this.selectClip(0)
  }

  /**
   * 切换当前动画片段，保持播放/暂停状态。
   * @author ddj 2026年12月29号
   * @param index 片段下标
   */
  private selectClip(index: number): void {
    const clip = this.clips[index]
    if (!this.mixer || !clip) return
    this.action?.stop()
    this.action = this.mixer.clipAction(clip)
    this.action.reset()
    this.action.play()
    this.action.paused = !this.playing
    this.mixer.setTime(0)
    this.dom.clipSelect.value = String(index)
    this.dirty = true
  }

  /**
   * 播放或暂停当前动画。
   * @author ddj 2026年12月29号
   */
  private togglePlay(): void {
    if (!this.action) return
    this.playing = !this.playing
    this.action.paused = !this.playing
    this.dom.playBtn.textContent = this.playing ? '暂停' : '播放'
    this.dom.playBtn.setAttribute('aria-pressed', String(this.playing))
    this.options.onStatus?.(this.playing ? '正在播放模型动画' : '模型动画已暂停')
    this.dirty = true
  }

  /**
   * 切换线框显示。
   * @author ddj 2026年12月29号
   */
  private toggleWire(): void {
    this.wireframe = !this.wireframe
    if (this.model) setWireframe(this.model, this.wireframe)
    this.dom.wireBtn.setAttribute('aria-pressed', String(this.wireframe))
    this.dirty = true
  }

  /**
   * 切换自动旋转。
   * @author ddj 2026年12月29号
   */
  private toggleSpin(): void {
    this.autoRotate = !this.autoRotate
    this.controls.autoRotate = this.autoRotate
    this.dom.spinBtn.setAttribute('aria-pressed', String(this.autoRotate))
    this.dirty = true
  }

  /**
   * 恢复模型刚加载时的初始视角。
   * @author ddj 2026年12月29号
   */
  private resetView(): void {
    if (!this.controls) return
    this.controls.reset()
    this.dirty = true
    this.options.onStatus?.('视角已重置')
  }

  /**
   * 每帧按需更新动画和自动旋转，并在有变化时绘制。
   * @author ddj 2026年12月29号
   * @param now 浏览器帧时间戳
   */
  private frame = (now: number): void => {
    if (this.destroyed) return
    this.raf = requestAnimationFrame(this.frame)
    if (document.hidden) { this.lastTime = now; return }
    const delta = Math.min(Math.max((now - this.lastTime) / 1000, 0), 0.1)
    this.lastTime = now
    let changed = this.dirty
    this.dirty = false
    if (this.mixer && this.playing) { this.mixer.update(delta); changed = true }
    if (this.autoRotate) { this.controls.update(); changed = true }
    if (changed) this.renderer.render(this.scene, this.camera)
  }

  /**
   * 记录一个未加载的外部资源并刷新提示。
   * @author ddj 2026年12月29号
   * @param name 资源显示名
   */
  private showMissing(name: string): void {
    if (!this.dom?.notice) return
    this.missing.add(name)
    this.renderMissing()
  }

  /**
   * 把缺失的外部资源列表显示在画布左上角。
   * @author ddj 2026年12月29号
   */
  private renderMissing(): void {
    const names = [...this.missing]
    this.dom.notice.hidden = names.length === 0
    if (names.length === 0) return
    const listed = names.slice(0, 3).join('、')
    const more = names.length > 3 ? ' 等' : ''
    this.dom.notice.textContent = '有 ' + names.length + ' 个外部资源未加载，当前仅显示内嵌内容与已读取资源：' + listed + more
  }

  /**
   * 上报启动失败，交给编辑区显示错误与重试。
   * @author ddj 2026年12月29号
   * @param error 错误对象
   */
  private fail(error: unknown): void {
    this.options.onStatus?.('模型加载失败')
    this.options.onError?.(errorMessageOf(error, this.options.format))
  }

  /**
   * 停止绘制并释放全部查看器资源，可重复调用。
   * @author ddj 2026年12月29号
   */
  private dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    this.controls?.dispose()
    this.mixer?.stopAllAction()
    if (this.model) {
      this.scene.remove(this.model)
      disposeObject(this.model)
      this.model = null
    }
    if (this.grid) {
      this.scene.remove(this.grid)
      this.grid.geometry.dispose()
      const materials = Array.isArray(this.grid.material) ? this.grid.material : [this.grid.material]
      for (const material of materials) material.dispose()
      this.grid = null
    }
    this.scene?.clear()
    this.renderer?.dispose()
    this.renderer?.domElement.remove()
    this.dom?.root.remove()
  }

  /**
   * 向外部返回稳定句柄。
   * @author ddj 2026年12月29号
   * @returns 只有 destroy 的句柄
   */
  handle(): ModelViewHandle {
    return { destroy: () => this.dispose() }
  }
}

/**
 * 创建并挂载一个 3D 查看器。
 * @author ddj 2026年12月29号
 * @param host 编辑区节点
 * @param options 模型与回调
 * @returns 销毁句柄
 */
export function createModelViewer(host: HTMLElement, options: ModelViewOptions): ModelViewHandle {
  const viewer = new ModelViewer(host, options)
  void viewer.mount()
  return viewer.handle()
}
