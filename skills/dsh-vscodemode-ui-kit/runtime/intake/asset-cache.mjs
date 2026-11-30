/**
 * 项目 UI 图片缓存：只读源素材，索引与派生数据写在 .dsh/ui-kit/cache/assets。
 * @author ddj 2026年11月27号
 */
import { createHash, randomBytes } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, relative } from 'node:path'
import { imageInfoOf } from './shared.mjs'

export const CACHE_VERSION = 1
export const FEATURE_VERSION = 'rgba-grid-1'
const DEFAULT_ROOTS = ['Assets/GameData/Sprite', 'Assets/GameData/Texture', 'Assets/GameData/TextureDynamic']
const scans = new Map()
const locks = new Map()
const featureMemo = new Map()
const labelMemo = new Map()

/** @private @author ddj 2026年11月27号 @param {string|Uint8Array} bytes 内容 @returns {string} 哈希 */
function hashOf(bytes) { return createHash('sha256').update(bytes).digest('hex') }
/** @private @author ddj 2026年11月27号 @param {string} path 路径 @returns {string} 统一路径 */
function slash(path) { return path.replaceAll('\\', '/') }
/** @private @author ddj 2026年11月27号 @param {string} parent 根 @param {string} child 目标 @returns {boolean} 是否包含 */
function under(parent, child) {
  const fold = (path) => process.platform === 'win32' ? path.toLowerCase() : path
  const base = fold(slash(resolve(parent)))
  const target = fold(slash(resolve(child)))
  return target === base || target.startsWith(base + '/')
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @returns {string} 缓存目录 */
function cacheDir(root) { return join(root, '.dsh/ui-kit/cache/assets') }
/** @private @author ddj 2026年11月27号 @param {string} path 文件 @returns {Promise<object|null>} JSON */
async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')) } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null
    throw error
  }
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @param {string} path 目标 @returns {Promise<string>} 校验后的真实路径 */
async function safePath(root, path) {
  if (!under(root, path)) throw new Error('素材路径超出项目')
  const realRoot = await realpath(root)
  const parts = relative(resolve(root), resolve(path)).split(/[\\/]/u).filter(Boolean)
  let current = resolve(root)
  for (const part of parts) {
    current = join(current, part)
    try {
      const item = await lstat(current)
      if (item.isSymbolicLink()) throw new Error('素材与缓存不允许经过链接目录：' + slash(current))
    } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  const real = await realpath(path).catch((error) => { if (error.code === 'ENOENT') return path; throw error })
  if (!under(realRoot, real)) throw new Error('素材真实路径超出项目')
  return path
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @param {string} path 文件 @param {unknown} record JSON @returns {Promise<void>} 原子写入 */
async function putJson(root, path, record) {
  await safePath(root, path)
  await mkdir(dirname(path), { recursive: true })
  const temp = path + '.tmp-' + randomBytes(6).toString('hex')
  try { await writeFile(temp, JSON.stringify(record) + '\n', { flag: 'wx' }); await rename(temp, path) }
  finally { await rm(temp, { force: true }) }
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @param {Function} action 写任务 @returns {Promise<unknown>} 串行结果 */
async function serial(root, action) {
  const previous = locks.get(root) ?? Promise.resolve()
  const run = previous.catch(() => {}).then(action)
  locks.set(root, run)
  try { return await run } finally { if (locks.get(root) === run) locks.delete(root) }
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @returns {Promise<object>} 索引 */
export async function readIndex(root) {
  await safePath(root, cacheDir(root))
  const index = await readJson(join(cacheDir(root), 'index.json'))
  if (index?.version !== CACHE_VERSION || index.projectRoot !== slash(resolve(root))) {
    return { version: CACHE_VERSION, projectRoot: slash(resolve(root)), entries: [], files: {}, atlases: [], warnings: [] }
  }
  return index
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @returns {Promise<string[]>} 扫描范围 */
async function scanRoots(root) {
  const config = await readJson(join(root, '.dsh/ui-kit/config.json'))
  const roots = config?.assets?.collection?.roots ?? DEFAULT_ROOTS
  if (!Array.isArray(roots) || !roots.length || roots.length > 16) throw new Error('素材扫描目录配置无效')
  return roots.map((path) => {
    if (typeof path !== 'string' || !path.startsWith('Assets/') || path.includes('..') || path.includes('\\')) throw new Error('扫描目录必须在 Assets 内')
    return path.replace(/\/+$/u, '')
  })
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @param {string} rel 目录 @param {object} job 进度 @returns {Promise<string[]>} 图片路径 */
async function walk(root, rel, job) {
  const path = await safePath(root, join(root, rel))
  const children = await readdir(path, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const files = []
  for (const child of children) {
    if (job.cancelled) break
    if (child.name.startsWith('.') || child.isSymbolicLink()) continue
    const name = rel + '/' + child.name
    if (child.isDirectory()) files.push(...await walk(root, name, job))
    else if (/\.(png|jpe?g|webp|gif)$/iu.test(child.name)) files.push(name)
    if (files.length > 50000) throw new Error('单个扫描目录超过 50000 张图，请缩小素材范围')
  }
  return files
}
/** @private @author ddj 2026年11月27号 @param {string} text YAML @param {string} key 键 @returns {number[]} 四个分量 */
function vectorOf(text, key) {
  const block = new RegExp('\\b' + key + ':\\s*\\{([^}]+)\\}', 'u').exec(text)?.[1] ?? ''
  return ['x', 'y', 'z', 'w'].map((axis) => Number(new RegExp('\\b' + axis + ':\\s*([-\\d.]+)', 'u').exec(block)?.[1] ?? 0))
}
/** @public @author ddj 2026年11月27号 @param {string} text meta 内容 @param {object} image 图像尺寸 @returns {object[]} Sprite 区域；Unity 左下原点 */
export function spritesOf(text, image) {
  const guid = /^guid:\s*([a-f\d]{32})/imu.exec(text)?.[1] ?? ''
  const mode = Number(/^\s* spriteMode:\s*(\d+)/imu.exec(text)?.[1] ?? /^\s*spriteMode:\s*(\d+)/imu.exec(text)?.[1] ?? 0)
  const common = { guid, spriteMode: mode }
  if (mode !== 2) return [{ ...common, spriteName: '', rect: { x: 0, y: 0, w: image.width, h: image.height }, border: vectorOf(text, 'spriteBorder') }]
  const section = /\n {4}sprites:[ \t]*\r?\n([\s\S]*?)(?=\n {4}[A-Za-z_]|$)/u.exec(text)?.[1] ?? ''
  const sprites = []
  for (const block of section.split(/(?:^|\n) {4}-[ \t]*serializedVersion:/u).slice(1)) {
    const spriteName = /^\s*name:\s*(.+)$/mu.exec(block)?.[1]?.trim().replace(/^['"]|['"]$/gu, '')
    const rectText = /\brect:\s*\n([\s\S]*?)(?=\n\s{6}\S|$)/u.exec(block)?.[1] ?? ''
    const values = Object.fromEntries([...rectText.matchAll(/^\s*(x|y|width|height):\s*([-\d.]+)/gmu)].map((match) => [match[1], Number(match[2])]))
    const rect = { x: values.x, y: values.y, w: values.width, h: values.height }
    if (!spriteName || !Object.values(rect).every(Number.isFinite) || rect.w <= 0 || rect.h <= 0) continue
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > image.width || rect.y + rect.h > image.height) continue
    const localId = /^\s*internalID:\s*([-\d]+)/mu.exec(block)?.[1] ?? ''
    sprites.push({ ...common, spriteName, localId, rect, border: vectorOf(block, 'border') })
  }
  return sprites
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @param {string} rel 图片 @param {object} old 旧记录 @returns {Promise<object>} 文件与 Sprite */
async function fileRecord(root, rel, old) {
  const path = await safePath(root, join(root, rel))
  const metaPath = await safePath(root, path + '.meta')
  const info = await lstat(path)
  const metaInfo = await lstat(metaPath).catch((error) => { if (error.code === 'ENOENT') return null; throw error })
  const stamp = [info.size, info.mtimeMs, info.ctimeMs, metaInfo?.size ?? 0, metaInfo?.mtimeMs ?? 0, metaInfo?.ctimeMs ?? 0].join(':')
  if (old?.stamp === stamp) return old
  if (info.size > 8 * 1024 * 1024) throw new Error('超过 8 MB，略过')
  const bytes = await readFile(path)
  const parsed = imageInfoOf(bytes)
  if (!parsed.ok || parsed.info.width * parsed.info.height > 40000000) throw new Error('图片格式或像素数不支持')
  const meta = metaInfo ? await readFile(metaPath, 'utf8') : ''
  const sha256 = hashOf(bytes)
  const metaHash = hashOf(meta)
  const entries = spritesOf(meta, parsed.info).map((sprite) => {
    const featureKey = hashOf(JSON.stringify([FEATURE_VERSION, sha256, sprite.rect]))
    const id = hashOf(JSON.stringify([rel, sha256, metaHash, sprite])).slice(0, 32)
    return { id, path: rel, sha256, metaHash, featureKey, ...parsed.info, ...sprite }
  })
  return { stamp, entries }
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @param {object} job 任务 @returns {Promise<object[]>} 图集引用 */
async function atlasRefs(root, job) {
  const dir = 'Assets/GameData/Atlas'
  await safePath(root, join(root, dir))
  const refs = []
  const dirs = [dir]
  while (dirs.length && !job.cancelled) {
    const rel = dirs.shift()
    const children = await readdir(join(root, rel), { withFileTypes: true }).catch((error) => { if (error.code === 'ENOENT') return []; throw error })
    for (const child of children) {
      if (child.isSymbolicLink()) continue
      const path = rel + '/' + child.name
      if (child.isDirectory()) { await safePath(root, join(root, path)); dirs.push(path); continue }
      if (!/\.spriteatlas$/iu.test(child.name)) continue
      const text = await readFile(join(root, path), 'utf8')
      refs.push({ path, guids: [...new Set([...text.matchAll(/guid:\s*([a-f\d]{32})/giu)].map((match) => match[1]))] })
    }
  }
  return refs
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @param {object} job 任务 @returns {Promise<void>} 更新索引 */
async function buildIndex(root, job) {
  const start = Date.now()
  try {
    const old = await readIndex(root)
    const roots = await scanRoots(root)
    const paths = [...new Set((await Promise.all(roots.map((rel) => walk(root, rel, job)))).flat())].sort()
    job.total = paths.length
    const files = {}
    const warnings = []
    for (const rel of paths) {
      if (job.cancelled) return
      try { files[rel] = await fileRecord(root, rel, old.files[rel]); if (files[rel] === old.files[rel]) job.reused += 1 }
      catch (error) { warnings.push(rel + '：' + error.message) }
      job.done += 1
    }
    const atlases = await atlasRefs(root, job)
    if (job.cancelled) return
    const entries = Object.values(files).flatMap((file) => file.entries)
    await putJson(root, join(cacheDir(root), 'index.json'), { version: CACHE_VERSION, projectRoot: slash(resolve(root)), roots, files, entries, atlases, warnings, updatedAt: new Date().toISOString() })
    job.state = 'done'
    job.entries = entries.length
    job.warnings = warnings.slice(0, 20)
  } catch (error) { job.state = 'failed'; job.error = error.message }
  finally { job.elapsedMs = Date.now() - start }
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {string} owner 页面归属 @param {boolean} cancel 取消 @returns {object} 扫描状态 */
export function scanState(root, owner, cancel = false) {
  const existing = scans.get(root)
  if (cancel) {
    if (existing?.owner === owner && existing.state === 'running') { existing.cancelled = true; existing.state = 'cancelled' }
    return existing?.owner === owner ? { ...existing } : { state: 'idle' }
  }
  return existing?.owner === owner ? { ...existing } : { state: existing?.state === 'running' ? 'busy' : 'idle' }
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {string} owner 页面归属 @returns {object} 开始增量扫描 */
export function startScan(root, owner) {
  if (scans.get(root)?.state === 'running') return scanState(root, owner)
  const job = { owner, state: 'running', done: 0, total: 0, reused: 0, cancelled: false }
  scans.set(root, job)
  void buildIndex(root, job)
  return { ...job }
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @param {object} entry 条目 @returns {Promise<object|null>} 特征 */
async function featureOf(root, entry) {
  const path = join(cacheDir(root), 'features', entry.featureKey + '.json')
  if (!featureMemo.has(path)) {
    if (featureMemo.size > 10000) featureMemo.clear()
    featureMemo.set(path, readJson(path))
  }
  return featureMemo.get(path)
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {number} cursor 偏移 @returns {Promise<object>} 分批待计算的图像 */
export async function pendingBatch(root, cursor = 0) {
  const index = await readIndex(root)
  const seen = new Set()
  const unique = index.entries.filter((entry) => { if (seen.has(entry.featureKey)) return false; seen.add(entry.featureKey); return true })
  const items = []
  let offset = Math.max(0, Math.floor(Number(cursor) || 0))
  while (offset < unique.length && items.length < 4) {
    const entry = unique[offset++]
    if ((await featureOf(root, entry))?.version === FEATURE_VERSION) continue
    const path = await safePath(root, join(root, entry.path))
    const bytes = await readFile(path)
    if (hashOf(bytes) !== entry.sha256) continue
    items.push({ entry, data: bytes.toString('base64') })
  }
  return { items, cursor: offset, total: unique.length, done: offset >= unique.length }
}
/** @public @author ddj 2026年11月27号 @param {unknown} raw 特征 @returns {object} 校验后的特征 */
export function checkFeature(raw) {
  if (!raw || raw.version !== FEATURE_VERSION || !Array.isArray(raw.pixels) || raw.pixels.length !== 256 * 4) throw new Error('图片特征格式无效')
  if (!raw.pixels.every((channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255)) throw new Error('图片特征通道无效')
  if (typeof raw.thumb !== 'string' || raw.thumb.length > 180000 || !/^data:image\/png;base64,[A-Za-z\d+/=]+$/u.test(raw.thumb)) throw new Error('缩略图格式无效')
  const bytes = Buffer.from(raw.thumb.split(',')[1], 'base64')
  const image = imageInfoOf(bytes, 'image/png')
  if (!image.ok || image.info.width > 192 || image.info.height > 192) throw new Error('缩略图超过尺寸限制')
  return { version: FEATURE_VERSION, pixels: raw.pixels, thumb: raw.thumb }
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {object[]} records 特征批次 @returns {Promise<number>} 保存数量 */
export async function saveFeatures(root, records) {
  if (!Array.isArray(records) || records.length > 8) throw new Error('一次最多保存 8 个特征')
  const index = await readIndex(root)
  let saved = 0
  for (const record of records) {
    const entry = index.entries.find((item) => item.id === record.id && item.featureKey === record.featureKey)
    if (!entry) throw new Error('素材已变化，请刷新缓存')
    const feature = checkFeature(record.feature)
    const featurePath = join(cacheDir(root), 'features', entry.featureKey + '.json')
    await putJson(root, featurePath, feature)
    featureMemo.delete(featurePath)
    saved += 1
  }
  return saved
}
/** @public @author ddj 2026年11月27号 @param {number[]} left 目标像素 @param {number[]} right 候选像素 @returns {object} 相似度与像素差 */
export function comparePixels(left, right) {
  let diff = 0
  let visible = 0
  let sum = 0
  let squares = 0
  for (let pos = 0; pos < left.length; pos += 4) {
    const weight = Math.max(left[pos + 3], right[pos + 3]) / 255
    for (let channel = 0; channel < 3; channel += 1) diff += Math.abs(left[pos + channel] - right[pos + channel]) * weight
    diff += Math.abs(left[pos + 3] - right[pos + 3])
    visible += weight
    const light = (left[pos] + left[pos + 1] + left[pos + 2]) / 3
    sum += light; squares += light * light
  }
  const error = diff / (256 * 4 * 255)
  return { visual: Math.max(0, 1 - error), error, coverage: visible / 256, variance: squares / 256 - (sum / 256) ** 2 }
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {object} query 搜索条件 @returns {Promise<object>} 前五候选；模糊项绝不自动选 */
export async function searchAssets(root, query) {
  const index = await readIndex(root)
  const terms = String(query.text ?? '').trim().toLowerCase().split(/\s+/u).filter(Boolean).slice(0, 12)
  const feature = query.feature ? checkFeature(query.feature) : null
  const ranked = []
  let missingFeatures = 0
  for (const entry of index.entries) {
    const cached = await featureOf(root, entry)
    if (!cached) missingFeatures += 1
    const label = await readLabel(root, entry.featureKey + ':' + String(query.model ?? ''))
    const text = [entry.path, entry.spriteName, ...(label?.tags ?? [])].join(' ').toLowerCase()
    const matches = terms.filter((term) => text.includes(term)).length
    if (!feature && terms.length && !matches) continue
    if (!feature && !terms.length && ranked.length >= 1000) break
    const pixels = feature && cached ? comparePixels(feature.pixels, cached.pixels) : null
    const aspect = query.aspect > 0 ? Math.exp(-Math.abs(Math.log((entry.rect.w / entry.rect.h) / query.aspect))) : 1
    const score = pixels ? pixels.visual * 0.8 + aspect * 0.15 + (terms.length ? matches / terms.length : 1) * 0.05 : (terms.length ? matches / terms.length : 0)
    ranked.push({ entry, score, visual: pixels?.visual ?? 0, error: pixels?.error ?? 1, variance: pixels?.variance ?? 0, aspect, thumb: cached?.thumb ?? '', tags: label?.tags ?? [] })
  }
  ranked.sort((a, b) => b.score - a.score || a.entry.path.localeCompare(b.entry.path))
  const top = ranked[0]
  const next = ranked.find((item) => item.entry.featureKey !== top?.entry.featureKey)
  const auto = Boolean(missingFeatures === 0 && top && feature && query.kind !== 'compound' && top.error < 0.012 && top.variance > 250 && top.aspect > 0.98 && (!next || top.score - next.score > 0.045))
  const offset = Math.max(0, Math.floor(Number(query.offset) || 0))
  return { candidates: ranked.slice(offset, offset + 5), total: ranked.length, auto: offset === 0 && auto, basis: auto ? '裁切像素与比例高度一致，且没有接近的不同素材' : '需要人工确认；颜色、文字或同类外形不足以证明是同一素材', updatedAt: index.updatedAt }
}
/** @public @author ddj 2026年11月27号 @param {unknown} raw 收集结果 @param {boolean} final 是否提交 @returns {object|undefined} 结构校验 */
export function needsOf(raw, final = false) {
  if (raw == null) return undefined
  if (!raw || raw.version !== 1 || !Array.isArray(raw.needs) || raw.needs.length > 100) throw new Error('素材需求清单格式无效')
  const ids = new Set()
  const needs = raw.needs.map((need) => {
    if (!need || typeof need.id !== 'string' || !/^[a-zA-Z\d_-]{1,64}$/u.test(need.id) || ids.has(need.id)) throw new Error('素材需求编号无效或重复')
    ids.add(need.id)
    if (!['image', 'compound', 'text', 'solid'].includes(need.kind) || typeof need.required !== 'boolean') throw new Error('素材需求类型无效')
    if (!Array.isArray(need.box) || need.box.length !== 4 || !need.box.every((number) => Number.isFinite(number) && number >= 0 && number <= 1) || need.box[2] <= 0 || need.box[3] <= 0 || need.box[0] + need.box[2] > 1.001 || need.box[1] + need.box[3] > 1.001) throw new Error('素材需求选区超出效果图')
    const choice = need.choice == null ? undefined : { id: String(need.choice.id ?? ''), sha256: String(need.choice.sha256 ?? ''), featureKey: String(need.choice.featureKey ?? ''), path: String(need.choice.path ?? '').slice(0, 512), spriteName: String(need.choice.spriteName ?? '').slice(0, 120) }
    const manual = typeof need.manual === 'string' ? need.manual.slice(0, 120) : ''
    if (final && need.required && ['image', 'compound'].includes(need.kind) && !choice && !manual) throw new Error('缺少必要素材：' + String(need.label ?? need.id) + '。请补齐或改为非必要')
    return { id: need.id, label: String(need.label ?? '').slice(0, 120), kind: need.kind, required: need.required, box: need.box, ...(choice ? { choice } : {}), ...(manual ? { manual } : {}) }
  })
  return { version: 1, mockHash: String(raw.mockHash ?? '').slice(0, 64), model: String(raw.model ?? '').slice(0, 240), needs }
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {unknown} raw 清单 @param {object[]} uploads 本次上传 @returns {Promise<object|undefined>} 校验源图后固定引用 */
export async function validateNeeds(root, raw, uploads = []) {
  const collection = needsOf(raw, true)
  if (!collection) return undefined
  const index = await readIndex(root)
  const checked = []
  for (const need of collection.needs) {
    if (need.manual && !uploads.some((upload) => upload.role !== 'mock' && upload.originalName === need.manual)) throw new Error('手动素材未上传：' + need.manual)
    if (!need.choice) { checked.push(need); continue }
    const entry = index.entries.find((item) => item.id === need.choice.id && item.sha256 === need.choice.sha256 && item.featureKey === need.choice.featureKey)
    if (!entry) throw new Error('已选素材已删除或变化：' + need.label)
    const path = await safePath(root, join(root, entry.path))
    if (hashOf(await readFile(path)) !== entry.sha256) throw new Error('源图已变化：' + entry.path)
    const metaPath = await safePath(root, path + '.meta')
    const meta = await readFile(metaPath, 'utf8').catch((error) => { if (error.code === 'ENOENT') return ''; throw error })
    if (hashOf(meta) !== entry.metaHash) throw new Error('Sprite 元数据已变化：' + entry.path)
    checked.push({ ...need, choice: { ...entry } })
  }
  return { ...collection, needs: checked }
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {string} key 素材内容键 @returns {Promise<string>} 缓存中的真实缩略图，防止客户端冒用内容键。 */
export async function labelPreview(root, key) {
  const index = await readIndex(root)
  const entry = index.entries.find((item) => item.featureKey === key)
  if (!entry) throw new Error('待标注素材已不在项目索引中')
  const feature = await featureOf(root, entry)
  if (!feature) throw new Error('请先构建该素材的图片特征')
  return checkFeature(feature).thumb
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {string} key 内容与模型键 @param {object} label 标签 @returns {Promise<void>} 保存模型标签 */
export async function saveLabel(root, key, label) {
  const path = join(cacheDir(root), 'labels', hashOf(key) + '.json')
  await putJson(root, path, label)
  labelMemo.delete(path)
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {string} key 内容与模型键 @returns {Promise<object|null>} 已有标签 */
export async function readLabel(root, key) {
  const path = join(cacheDir(root), 'labels', hashOf(key) + '.json')
  if (!labelMemo.has(path)) {
    await safePath(root, path)
    if (labelMemo.size > 10000) labelMemo.clear()
    labelMemo.set(path, readJson(path))
  }
  return labelMemo.get(path)
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {string} pageKey 页面令牌哈希 @param {object|undefined} draft 草稿 @returns {Promise<object>} 读写独立收集草稿 */
export async function collectionDraft(root, pageKey, draft) {
  const path = join(cacheDir(root), 'drafts', hashOf(pageKey) + '.json')
  await safePath(root, path)
  if (draft !== undefined) return serial(root, async () => { const normalized = needsOf(draft); await putJson(root, path, normalized); return normalized })
  return await readJson(path) ?? { version: 1, mockHash: '', model: '', needs: [] }
}
