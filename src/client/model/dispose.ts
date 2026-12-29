/**
 * dsh-vscode-mode client — 释放模型几何体、材质与贴图。
 * @author ddj 2026年12月29号
 */
import type { Mesh, Object3D, Texture } from 'three'

/**
 * 释放材质上挂载的全部贴图。
 * @author ddj 2026年12月29号
 * @param material 材质对象
 * @param seen 已释放贴图集合，避免重复释放共享贴图
 */
function disposeTextures(material: object, seen: Set<Texture>): void {
  for (const value of Object.values(material)) {
    const texture = value as Texture | null
    if (!texture?.isTexture || seen.has(texture)) continue
    seen.add(texture)
    const image = texture.image as { src?: unknown } | undefined
    if (typeof image?.src === 'string' && image.src.startsWith('blob:')) URL.revokeObjectURL(image.src)
    texture.dispose()
  }
}

/**
 * 释放模型树里的几何体、材质和贴图。
 * @author ddj 2026年12月29号
 * @param root 模型根节点
 */
export function disposeObject(root: Object3D): void {
  const textures = new Set<Texture>()
  const materials = new Set<object>()
  root.traverse((node) => {
    const mesh = node as Mesh
    mesh.geometry?.dispose()
    const list = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    for (const material of list) {
      if (materials.has(material)) continue
      materials.add(material)
      disposeTextures(material, textures)
      material.dispose()
    }
  })
}
