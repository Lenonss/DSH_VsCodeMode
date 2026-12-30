/**
 * 编辑区 Markdown 预览的本地路径解析纯函数。
 *
 * 不依赖 DOM / React / node:path，可在 node 环境的 vitest 直接运行。
 * 解析结果交给 `api/file?path=` 同源文件路由，地址口径与官方 fileMediaUrl 保持一致。
 * 作者 ddj 2026年12月30号
 */

/** 路径中不允许出现的控制字符。 */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/u

/** 绝对路径拆出的根与路径段。 */
interface PathRoots {
  /** 根前缀：POSIX 为 `/`，Windows 盘符为 `C:/`。 */
  root: string
  /** 已过滤空段的路径段。 */
  segments: string[]
}

/**
 * 去掉目标里第一个 `?` 或 `#` 及其后内容。
 * @author ddj 2026年12月30号
 * @param destination Markdown 作者写的目标原文
 * @returns 仅保留路径部分的目标
 */
function stripQueryHash(destination: string): string {
  const cut = destination.search(/[?#]/u)
  if (cut === -1) return destination
  return destination.slice(0, cut)
}

/**
 * 解码目标文本并去掉首尾空白。
 * @author ddj 2026年12月30号
 * @param raw 去掉 `?` / `#` 后的目标文本
 * @returns 解码后的非空路径；坏百分号编码或空串返回 undefined
 */
function decodeTargetPath(raw: string): string | undefined {
  let decoded: string
  try {
    decoded = decodeURIComponent(raw)
  } catch (_error) {
    return undefined
  }

  const trimmed = decoded.trim()
  if (trimmed === '') return undefined
  return trimmed
}

/**
 * 把绝对路径拆成根与路径段，分隔符统一按 `/` 和 `\` 处理。
 * @author ddj 2026年12月30号
 * @param path 已去空白的路径文本
 * @returns 根与路径段；不是 POSIX 绝对路径或 Windows 盘符绝对路径时返回 undefined
 */
function splitAbsPath(path: string): PathRoots | undefined {
  const drive = /^([A-Za-z]:)[/\\]/u.exec(path)
  let root: string
  let rest: string
  if (drive) {
    root = `${drive[1]}/`
    rest = path.slice(drive[0].length)
  } else if (path.startsWith('/')) {
    root = '/'
    rest = path.slice(1)
  } else {
    return undefined
  }

  const segments = rest.split(/[/\\]+/u).filter(segment => segment !== '')
  return { root, segments }
}

/**
 * 按 `.` / `..` 规则把待处理段并入根的路径段。
 * @author ddj 2026年12月30号
 * @param parts 根与已有路径段
 * @param rawSegments 待并入的路径段
 * @returns 拼好的绝对路径；`..` 越过根时返回 undefined
 */
function applySegments(parts: PathRoots, rawSegments: string[]): string | undefined {
  const segments = parts.segments.slice()
  for (const segment of rawSegments) {
    if (segment === '' || segment === '.') continue

    if (segment === '..') {
      if (segments.length === 0) return undefined
      segments.pop()
      continue
    }

    segments.push(segment)
  }
  return parts.root + segments.join('/')
}

/**
 * 取 Markdown 文件所在目录的根与路径段，作为相对目标的基准。
 * @author ddj 2026年12月30号
 * @param docPath 当前 Markdown 文件的绝对路径
 * @returns 基准目录；缺失、非绝对路径或 UNC 形式返回 undefined
 */
function resolveBaseDir(docPath: string | undefined): PathRoots | undefined {
  if (docPath === undefined) return undefined
  const trimmed = docPath.trim()
  if (trimmed === '' || /^[/\\]{2}/u.test(trimmed)) return undefined

  const base = splitAbsPath(trimmed)
  if (base === undefined) return undefined
  base.segments.pop()
  return base
}

/**
 * 把 Markdown 里的图片或链接目标解析成绝对本地路径。
 * @author ddj 2026年12月30号
 * @param docPath 当前 Markdown 文件的绝对路径，可缺省（无 cwd 或工作区外）
 * @param destination Markdown 作者写的图片或链接目标原文
 * @returns 用 `/` 分隔的绝对路径；网络协议、UNC、控制字符、坏编码或越根等非法情况返回 undefined
 */
export function resolveDocTarget(docPath: string | undefined, destination: string): string | undefined {
  const target = decodeTargetPath(stripQueryHash(destination))
  if (target === undefined) return undefined
  if (CONTROL_CHARS.test(target)) return undefined
  if (/^[/\\]{2}/u.test(target)) return undefined

  const isDriveAbs = /^[A-Za-z]:[/\\]/u.test(target)
  if (!isDriveAbs && /^[a-z][a-z\d+.-]*:/iu.test(target)) return undefined

  const absolute = splitAbsPath(target)
  if (absolute !== undefined) return applySegments({ root: absolute.root, segments: [] }, absolute.segments)

  const baseDir = resolveBaseDir(docPath)
  if (baseDir === undefined) return undefined
  return applySegments(baseDir, target.split(/[/\\]+/u))
}

/**
 * 判断基址是否为受支持的文件路由来源。
 * @author ddj 2026年12月30号
 * @param baseUri 部署基址
 * @returns 以 http://、https:// 或 dsh-app://app/ 开头时为 true
 */
function isSupportedBase(baseUri: string): boolean {
  return baseUri.startsWith('http://')
    || baseUri.startsWith('https://')
    || baseUri.startsWith('dsh-app://app/')
}

/**
 * 把 Markdown 里的图片目标转成可显示的本地文件路由地址。
 * @author ddj 2026年12月30号
 * @param docPath 当前 Markdown 文件的绝对路径，可缺省
 * @param destination Markdown 作者写的图片目标原文
 * @param baseUri 部署基址，仅接受 http(s)://… 或 dsh-app://app/…
 * @returns `api/file?path=…` 绝对 URL；基址或目标非法、URL 构造失败时返回 undefined
 */
export function docImageUrl(docPath: string | undefined, destination: string, baseUri: string): string | undefined {
  if (!isSupportedBase(baseUri)) return undefined

  const target = resolveDocTarget(docPath, destination)
  if (target === undefined) return undefined

  try {
    return new URL('api/file?path=' + encodeURIComponent(target), baseUri).href
  } catch (_error) {
    return undefined
  }
}

/**
 * 从渲染后的 `<img src>` 反查本地文件绝对路径。
 * @author ddj 2026年12月30号
 * @param src 渲染后的图片地址（`api/file?path=…` 的绝对 URL）
 * @returns `path` 查询参数的非空值；非文件路由、缺少路径或 URL 非法时返回 undefined
 */
export function localImagePathOf(src: string): string | undefined {
  let url: URL
  try {
    url = new URL(src)
  } catch (_error) {
    return undefined
  }

  if (!url.pathname.endsWith('/api/file')) return undefined

  const localPath = url.searchParams.get('path')
  if (localPath === null || localPath === '') return undefined
  return localPath
}
