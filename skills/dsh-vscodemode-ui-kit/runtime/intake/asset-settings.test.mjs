/** @author ddj 2026年11月27号 弹窗配置和密钥边界测试；仅使用测试目录、假密钥与假接口。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { visionConfig, visionSetup, saveVision, draftVision } from './asset-settings.mjs'
import { testVision } from './asset-vision.mjs'
/** @private @author ddj 2026年11月27号 @returns {Promise<object>} 项目和用户配置均隔离在临时目录。 */
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'ui-vision-settings-'))
  await mkdir(join(root, '.dsh/ui-kit'), { recursive: true })
  await writeFile(join(root, '.dsh/ui-kit/config.json'), JSON.stringify({ assets: { collection: {} } }))
  return { root, deps: { storeDir: join(root, 'user-settings'), env: {} } }
}
const input = { baseUrl: 'https://vision.example/v1/', model: 'vision-test', apiKey: 'test-only-secret' }
/** @private @author ddj 2026年11月27号 @param {object} deps 存储目录 @returns {Promise<string>} 唯一设置文件内容。 */
async function savedFile(deps) {
  const files = await readdir(deps.storeDir)
  assert.equal(files.length, 1)
  return readFile(join(deps.storeDir, files[0]), 'utf8')
}
test('弹窗保存立即生效，公开响应和磁盘不包含暂存密钥', async () => {
  const { root, deps } = await fixture()
  try {
    const projectBefore = await readFile(join(root, '.dsh/ui-kit/config.json'), 'utf8')
    const result = await saveVision(root, input, deps)
    assert.equal(result.hasKey, true)
    assert.equal(result.model, input.model)
    assert.equal(result.keySource, 'session')
    assert.equal(result.rememberKey, false)
    assert.ok(!JSON.stringify(result).includes(input.apiKey))
    assert.ok(!(await savedFile(deps)).includes(input.apiKey))
    assert.equal((await visionSetup(root, {}, deps)).secret, input.apiKey)
    const override = { UI_BUILDER_VISION_URL: 'https://other.example/v1', UI_BUILDER_VISION_MODEL: 'other' }
    assert.equal((await visionSetup(root, override, deps)).model, input.model)
    assert.equal(await readFile(join(root, '.dsh/ui-kit/config.json'), 'utf8'), projectBefore)
    assert.equal((await visionConfig(root + '-other', {}, deps)).hasKey, false)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('同接口空白密钥保留，换接口不转发旧密钥，清除后不再使用', async () => {
  const { root, deps } = await fixture()
  try {
    await saveVision(root, input, deps)
    assert.equal((await draftVision(root, { ...input, apiKey: '', model: 'second-model' }, deps)).secret, input.apiKey)
    assert.equal((await draftVision(root, { ...input, apiKey: '', baseUrl: 'https://different.example/v1' }, deps)).secret, '')
    await saveVision(root, { ...input, apiKey: '', clearKey: true }, deps)
    assert.equal((await visionConfig(root, {}, deps)).hasKey, false)
    assert.equal((await visionSetup(root, {}, deps)).secret, '')
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('加密保存交由系统处理；公开读取不解密，失败不覆盖原配置', async () => {
  const { root, deps } = await fixture(); let decrypts = 0
  deps.protect = async (secret) => 'sealed-' + Buffer.from(secret).toString('base64')
  deps.unprotect = async (content) => { decrypts += 1; return Buffer.from(content.slice(7), 'base64').toString('utf8') }
  try {
    const result = await saveVision(root, { ...input, rememberKey: true }, deps)
    assert.equal(result.rememberKey, true)
    assert.equal(result.hasKey, true)
    assert.equal(decrypts, 0)
    const before = await savedFile(deps)
    assert.ok(!before.includes(input.apiKey))
    assert.equal((await visionSetup(root, {}, deps)).secret, input.apiKey)
    assert.equal(decrypts, 1)
    await assert.rejects(saveVision(root, { ...input, apiKey: 'replacement', rememberKey: true }, { ...deps, protect: async () => { throw new Error('encryption-unavailable') } }), /encryption-unavailable/)
    assert.equal(await savedFile(deps), before)
    await saveVision(root, { ...input, apiKey: 'replacement' }, { ...deps, unprotect: async () => { throw new Error('old-secret-unavailable') } })
    assert.equal((await visionSetup(root, {}, deps)).secret, 'replacement')
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('无效地址和密钥不会被保存，完整 endpoint 不重复拼接', async () => {
  const { root, deps } = await fixture()
  try {
    for (const baseUrl of ['file:///tmp/key', 'https://user:secret@example.com', 'https://example.com?key=secret']) await assert.rejects(saveVision(root, { ...input, baseUrl }, deps))
    await assert.rejects(saveVision(root, { ...input, apiKey: 'secret\nheader' }, deps), /不能包含/)
    const setup = await draftVision(root, { ...input, baseUrl: 'https://vision.example/v1/chat/completions/' }, deps)
    assert.equal(setup.endpoint, 'https://vision.example/v1/chat/completions')
    await assert.rejects(readdir(deps.storeDir), { code: 'ENOENT' })
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('连接测试发送小图片，成功和失败均不保存或改写配置', async () => {
  const { root, deps } = await fixture(); let calls = 0
  try {
    const fetch = async (url, request) => {
      calls += 1
      assert.equal(url, 'https://vision.example/v1/chat/completions')
      assert.equal(request.headers.Authorization, 'Bearer ' + input.apiKey)
      assert.match(JSON.parse(request.body).messages[1].content[1].image_url.url, /^data:image\/png;base64,/u)
      return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }] }))
    }
    const result = await testVision(root, 'page', input, { ...deps, fetch })
    assert.equal(result.connected, true)
    assert.ok(!JSON.stringify(result).includes(input.apiKey))
    assert.equal(calls, 1)
    await assert.rejects(readdir(deps.storeDir), { code: 'ENOENT' })
    await saveVision(root, input, deps)
    const before = await savedFile(deps)
    await assert.rejects(testVision(root, 'page', { ...input, model: 'broken-model' }, { ...deps, fetch: async () => new Response('do-not-echo-secret', { status: 401 }) }), /HTTP 401/)
    assert.equal(await savedFile(deps), before)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('Windows 当前用户加密可以往返，磁盘不保存原始密钥', { skip: process.platform !== 'win32' }, async () => {
  const { root, deps } = await fixture()
  try {
    const result = await saveVision(root, { ...input, rememberKey: true }, deps)
    assert.equal(result.rememberKey, true)
    assert.ok(!(await savedFile(deps)).includes(input.apiKey))
    assert.equal((await visionSetup(root, {}, deps)).secret, input.apiKey)
    await saveVision(root, { ...input, apiKey: '', clearKey: true }, deps)
    assert.equal((await visionConfig(root, {}, deps)).hasKey, false)
  } finally { await rm(root, { recursive: true, force: true }) }
})
