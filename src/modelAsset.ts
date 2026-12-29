/**
 * dsh-vscode-mode host — 3D 模型同目录贴图/外部缓冲的受限读取路由。
 * 只接受模型目录内的贴图或 .bin 文件；拒绝穿越目录、符号链接逃逸与网络地址。
 * @author ddj 2026年12月29号
 */
import { readFile, realpath, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { replyJson } from './httpGuard.js'
import { resolveScope } from './registry.js'
import { resolveTargetIn, targetPathOf, type Ctx } from './store.js'
import { isModelAsset, isModelPath, MODEL_ASSET_CAP, modelAssetMime, modelRefOf, MODEL_READ_CAP } from './shared/modelPreview.js'

/**
 * 判断候选路径位于目录内部（不是目录本身）。
 * @author ddj 2026年12月29号
 * @param root 规范化的根目录
 * @param target 规范化的候选路径
 * @returns 是否严格位于根目录下
 */
function insideDirectory(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

/**
 * 输出受限资源读取错误。
 * @author ddj 2026年12月29号
 * @param res HTTP 响应
 * @param status HTTP 状态码
 * @param error 用户可读原因
 */
function refuseAsset(res: ServerResponse, status: number, error: string): void {
  replyJson(res, status, { ok: false, error })
}

/**
 * 校验模型路径并返回其宿主目录与启动目录。
 * @author ddj 2026年12月29号
 * @param ctx 宿主上下文
 * @param sessionId 会话 id
 * @param modelPath 客户端模型路径
 * @returns 目录与文件句柄，或已写出的错误响应
 */
async function modelDirOf(ctx: Ctx, sessionId: string | undefined, modelPath: string):
Promise<{ dir: string } | { error: string; status: number }> {
  if (!isModelPath(modelPath)) return { error: '仅支持读取 GLB/FBX 模型的同目录资源', status: 400 }
  const sc = await resolveScope(ctx, sessionId)
  if ('err' in sc) return { error: sc.err, status: 404 }
  const fs = ctx.get('fs')
  if (!fs) return { error: '缺少 fs', status: 500 }

  try {
    const target = await resolveTargetIn(ctx, sc.cwd, modelPath)
    const info = await fs.stat(target)
    if (!info || info.type !== 'file') return { error: '模型文件不存在', status: 404 }
    if ((info.size ?? 0) > MODEL_READ_CAP) return { error: '模型超过 256MB 上限', status: 413 }
    const hostPath = targetPathOf(ctx, target)
    if (!hostPath) return { error: '模型路径不可用', status: 500 }
    return { dir: dirname(hostPath) }
  } catch {
    return { error: '模型文件不存在或无法访问', status: 404 }
  }
}

/**
 * 读取模型目录内的同目录贴图或外部缓冲。
 * @author ddj 2026年12月29号
 * @param ctx 宿主上下文
 * @param req 已认证的 GET/HEAD 请求
 * @param res HTTP 响应
 * @returns 响应写出后完成
 */
export async function serveModelAsset(ctx: Ctx, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const query = new URL(req.url ?? '/', 'http://localhost').searchParams
  const model = query.get('model') ?? ''
  const prepared = await modelDirOf(ctx, query.get('sessionId') ?? undefined, model)
  if ('error' in prepared) { refuseAsset(res, prepared.status, prepared.error); return }

  const ref = modelRefOf(query.get('relative') ?? '')
  if (ref.kind !== 'local' || !ref.path || !isModelAsset(ref.path)) {
    refuseAsset(res, 403, '仅允许读取模型目录内的贴图或 .bin 文件')
    return
  }

  try {
    const baseDir = await realpath(prepared.dir)
    const realTarget = await realpath(resolve(baseDir, ...ref.path.split('/')))
    if (!insideDirectory(baseDir, realTarget)) {
      refuseAsset(res, 403, '不允许读取模型目录之外的文件')
      return
    }
    const info = await stat(realTarget)
    if (!info.isFile()) { refuseAsset(res, 404, '资源不存在'); return }
    if (info.size > MODEL_ASSET_CAP) { refuseAsset(res, 413, '单个外部贴图超过 64MB 上限'); return }

    res.statusCode = 200
    res.setHeader('content-type', modelAssetMime(ref.path) ?? 'application/octet-stream')
    res.setHeader('content-length', info.size)
    res.setHeader('cache-control', 'no-store')
    res.setHeader('x-content-type-options', 'nosniff')
    res.end(req.method === 'HEAD' ? undefined : await readFile(realTarget))
  } catch {
    refuseAsset(res, 404, '模型引用的资源不存在或无法读取')
  }
}
