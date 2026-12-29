/**
 * dsh-vscode-mode client — 模型资源地址映射与缺失记录。
 * 站内贴图改走受限读取路由；内嵌资源原样放行；网络地址不发起请求。
 * @author ddj 2026年12月29号
 */
import { LoadingManager } from 'three'
import { appUrl } from '../../shared/appUrl.js'
import { MODEL_ASSET_PATH, MODEL_PLACEHOLDER_URL, modelRefOf } from '../../shared/modelPreview.js'

/** 资源加载器选项。 */
export interface AssetManagerOptions {
  sessionId: string
  modelPath: string
  /** 外部资源被拦截或读取失败时回调，参数为简短显示名。 */
  onMissing: (name: string) => void
}

/**
 * 取资源引用的简短显示名。
 * @author ddj 2026年12月29号
 * @param raw 原始引用或地址
 * @returns 不超过 80 个字符的文件名
 */
function shortName(raw: string): string {
  const clean = String(raw || '').split(/[?#]/)[0]
  const base = clean.split(/[\\/]/).pop() || clean
  return base.slice(0, 80)
}

/**
 * 创建模型解析使用的加载管理器，把同目录引用映射到站内受限读取路由。
 * @author ddj 2026年12月29号
 * @param options 会话、模型路径与缺失回调
 * @returns 配置好地址转换的 LoadingManager
 */
export function makeAssetManager(options: AssetManagerOptions): LoadingManager {
  const manager = new LoadingManager()
  const labels = new Map<string, string>()

  /** @author ddj 2026年12月29号 @param name 资源显示名 */
  function markMissing(name: string): void {
    options.onMissing(shortName(name))
  }

  manager.setURLModifier((url) => {
    const ref = modelRefOf(url)
    if (ref.kind === 'inline') return url
    if (ref.kind === 'blocked' || !ref.path) {
      markMissing(url)
      return MODEL_PLACEHOLDER_URL
    }

    const params = new URLSearchParams({
      sessionId: options.sessionId,
      model: options.modelPath,
      relative: ref.path,
    })
    const target = appUrl(MODEL_ASSET_PATH + '?' + params.toString())
    labels.set(target, ref.path)
    return target
  })

  manager.onError = (url) => markMissing(labels.get(url) ?? url)
  return manager
}
