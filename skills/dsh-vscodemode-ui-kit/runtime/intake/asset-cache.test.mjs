/** @author ddj 2026年11月27号 素材缓存和提交边界的最小回归。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readIndex, startScan, scanState, spritesOf, saveFeatures, searchAssets, validateNeeds, needsOf, collectionDraft } from './asset-cache.mjs'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5WQAAAAASUVORK5CYII=', 'base64')
const thumb = 'data:image/png;base64,' + png.toString('base64')
/** @private @author ddj 2026年11月27号 @returns {Promise<string>} 独立项目，调用方负责清理。 */
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'ui-assets-'))
  await mkdir(join(root, 'Assets/GameData/Sprite'), { recursive: true })
  await writeFile(join(root, 'Assets/GameData/Sprite/a.png'), png)
  await writeFile(join(root, 'Assets/GameData/Sprite/a.png.meta'), 'guid: ' + 'a'.repeat(32) + '\nTextureImporter:\n  spriteMode: 1\n  spriteBorder: {x: 1, y: 2, z: 3, w: 4}\n')
  return root
}
/** @private @author ddj 2026年11月27号 @param {string} root 项目 @returns {Promise<object>} 等待实际异步扫描结束。 */
async function scan(root) {
  startScan(root, 'page')
  let state
  for (let attempt = 0; attempt < 200; attempt += 1) {
    state = scanState(root, 'page')
    if (state.state !== 'running') break
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.equal(state.state, 'done', state.error)
  return state
}
/** @private @author ddj 2026年11月27号 @param {number} shift 颜色偏移 @returns {object} 带变化的特征用于验证匹配保守阈值。 */
function feature(shift = 0) {
  return { version: 'rgba-grid-1', pixels: Array.from({ length: 1024 }, (_, index) => index % 4 === 3 ? 255 : (Math.floor(index / 4) % 2 ? 20 + shift : 220 - shift)), thumb }
}
/** @private @author ddj 2026年11月27号 @param {object|undefined} choice 已选素材 @returns {object} 一项必要需求。 */
function collection(choice) {
  return { version: 1, mockHash: 'mock', model: '', needs: [{ id: 'n1', label: '图标', kind: 'image', required: true, box: [0, 0, 1, 1], ...(choice ? { choice } : {}) }] }
}
test('扫描复用未改文件、保留同图多路径、删除失效条目', async () => {
  const root = await fixture()
  try {
    assert.equal((await scan(root)).reused, 0)
    assert.equal((await scan(root)).reused, 1)
    await writeFile(join(root, 'Assets/GameData/Sprite/b.png'), png)
    await scan(root)
    const index = await readIndex(root)
    assert.equal(index.entries.length, 2)
    assert.equal(index.entries[0].featureKey, index.entries[1].featureKey)
    await rm(join(root, 'Assets/GameData/Sprite/a.png'))
    await scan(root)
    assert.equal((await readIndex(root)).entries.length, 1)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('Sprite 多切图保留区域、边框、GUID 和内部编号', () => {
  const meta = 'guid: ' + 'b'.repeat(32) + '\nTextureImporter:\n  spriteMode: 2\n  spriteSheet:\n    serializedVersion: 2\n    sprites:\n    - serializedVersion: 2\n      name: icon_a\n      rect:\n        serializedVersion: 2\n        x: 1\n        y: 2\n        width: 10\n        height: 20\n      border: {x: 1, y: 2, z: 3, w: 4}\n      internalID: 42\n    - serializedVersion: 2\n      name: icon_b\n      rect:\n        x: 20\n        y: 0\n        width: 8\n        height: 8\n      border: {x: 0, y: 0, z: 0, w: 0}\n      internalID: 43\n    outline: []\n'
  const sprites = spritesOf(meta, { width: 64, height: 64 })
  assert.equal(sprites.length, 2)
  assert.deepEqual(sprites[0].rect, { x: 1, y: 2, w: 10, h: 20 })
  assert.deepEqual(sprites[0].border, [1, 2, 3, 4])
  assert.equal(sprites[0].localId, '42')
})
test('像素一致进入前五且允许自动选择，复合和纯色不自动填', async () => {
  const root = await fixture()
  try {
    await scan(root); const entry = (await readIndex(root)).entries[0]
    await saveFeatures(root, [{ id: entry.id, featureKey: entry.featureKey, feature: feature() }])
    const result = await searchAssets(root, { feature: feature(), aspect: 1 })
    assert.equal(result.candidates[0].entry.id, entry.id)
    assert.equal(result.auto, true)
    assert.equal((await searchAssets(root, { feature: feature(), aspect: 1, kind: 'compound' })).auto, false)
    const flat = feature(); flat.pixels = flat.pixels.map((channel, index) => index % 4 === 3 ? 255 : 100)
    await saveFeatures(root, [{ id: entry.id, featureKey: entry.featureKey, feature: flat }])
    assert.equal((await searchAssets(root, { feature: flat, aspect: 1 })).auto, false)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('候选库特征未齐时禁止自动填入', async () => {
  const root = await fixture()
  try {
    await scan(root)
    const entry = (await readIndex(root)).entries[0]
    await saveFeatures(root, [{ id: entry.id, featureKey: entry.featureKey, feature: feature() }])
    await writeFile(join(root, 'Assets/GameData/Sprite/b.png'), Buffer.concat([png, Buffer.from('other')]))
    await scan(root)
    const result = await searchAssets(root, { feature: feature(), aspect: 1 })
    assert.equal(result.candidates[0].entry.id, entry.id)
    assert.equal(result.auto, false)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('必要缺失拒绝，非必要允许，手动文件必须确实上传', async () => {
  const root = await fixture()
  try {
    await assert.rejects(validateNeeds(root, collection()), /缺少必要素材/)
    const optional = collection(); optional.needs[0].required = false
    assert.equal((await validateNeeds(root, optional)).needs.length, 1)
    const manual = collection(); manual.needs[0].manual = 'icon.png'
    await assert.rejects(validateNeeds(root, manual), /手动素材未上传/)
    assert.equal((await validateNeeds(root, manual, [{ role: 'material', originalName: 'icon.png' }])).needs[0].manual, 'icon.png')
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('提交固定源路径与哈希，源图及 meta 改变后拒绝', async () => {
  const root = await fixture()
  try {
    await scan(root); const entry = (await readIndex(root)).entries[0]
    assert.equal((await validateNeeds(root, collection(entry))).needs[0].choice.path, entry.path)
    await writeFile(join(root, entry.path + '.meta'), 'guid: changed')
    await assert.rejects(validateNeeds(root, collection(entry)), /元数据已变化/)
    await writeFile(join(root, entry.path), Buffer.concat([png, Buffer.from('changed')]))
    await assert.rejects(validateNeeds(root, collection(entry)), /源图已变化/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('取消属于页面自身，其他页面不能中止；草稿隔离', async () => {
  const root = await fixture()
  try {
    startScan(root, 'one'); scanState(root, 'other', true)
    assert.equal(scanState(root, 'one').state, 'running')
    assert.equal(scanState(root, 'one', true).state, 'cancelled')
    const draft = collection(); draft.needs[0].required = false
    await collectionDraft(root, 'one', draft)
    assert.equal((await collectionDraft(root, 'one')).needs.length, 1)
    assert.equal((await collectionDraft(root, 'other')).needs.length, 0)
    await new Promise((resolve) => setTimeout(resolve, 50))
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('错误项目根和越界区域不接受', async () => {
  const root = await fixture()
  try {
    await mkdir(join(root, '.dsh/ui-kit'), { recursive: true })
    await writeFile(join(root, '.dsh/ui-kit/config.json'), JSON.stringify({ assets: { collection: { roots: ['../outside'] } } }))
    startScan(root, 'page'); await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(scanState(root, 'page').state, 'failed')
    const invalid = collection(); invalid.needs[0].box = [.8, 0, .3, 1]
    assert.throws(() => needsOf(invalid), /选区超出/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('材料页所有内联脚本语法通过', async () => {
  const { Script } = await import('node:vm')
  const html = await readFile(new URL('./materials.html', import.meta.url), 'utf8')
  let count = 0
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/giu)) {
    if (/application\/json/iu.test(match[1])) continue
    new Script(match[2]); count += 1
  }
  assert.equal(count, 3)
})
