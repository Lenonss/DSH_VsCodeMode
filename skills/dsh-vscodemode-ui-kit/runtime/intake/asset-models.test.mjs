/** @author ddj 2026年11月27号 模型目录拉取测试，不访问真实供应商。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fetchVisionModels } from './asset-models.mjs'
import { saveVision } from './asset-settings.mjs'
/** @private @author ddj 2026年11月27号 @returns {Promise<object>} 项目与设置均在临时目录。 */
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'ui-model-directory-'))
  await mkdir(join(root, '.dsh/ui-kit'), { recursive: true })
  await writeFile(join(root, '.dsh/ui-kit/config.json'), '{}')
  return { root, deps: { env: {}, storeDir: join(root, 'settings') } }
}
const input = { baseUrl: 'https://models.example/v1/', apiKey: 'fake-directory-key' }
test('未填写模型名也能携带密钥读取目录，去重并过滤明确无图片输入的模型', async () => {
  const { root, deps } = await fixture()
  try {
    const fetch = async (url, request) => {
      assert.equal(url, 'https://models.example/v1/models')
      assert.equal(request.method, 'GET')
      assert.equal(request.headers.Authorization, 'Bearer fake-directory-key')
      return Response.json({ data: [{ id: 'vision', input_modalities: ['text', 'image'] }, { id: 'unknown' }, { id: 'vision' }, { id: 'text-only', input_modalities: ['text'] }, { id: 'no-vision', capabilities: { vision: false } }] })
    }
    const result = await fetchVisionModels(root, input, { ...deps, fetch })
    await fetchVisionModels(root, { ...input, model: 'x'.repeat(200) }, { ...deps, fetch })
    assert.deepEqual(result.models.map((item) => item.id), ['unknown', 'vision'])
    assert.equal(result.models[1].knownVision, true)
    assert.ok(!JSON.stringify(result).includes(input.apiKey))
    await assert.rejects(readdir(deps.storeDir), { code: 'ENOENT' })
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('兼容完整聊天地址；只复用同一接口已保存的密钥，不修改配置', async () => {
  const { root, deps } = await fixture()
  try {
    await saveVision(root, { ...input, model: 'original' }, deps)
    const file = join(deps.storeDir, (await readdir(deps.storeDir))[0]); const before = await readFile(file, 'utf8')
    const fetch = async (url, request) => {
      assert.equal(url, 'https://models.example/v1/models')
      assert.equal(request.headers.Authorization, 'Bearer fake-directory-key')
      return Response.json({ data: [{ id: 'first' }] })
    }
    await fetchVisionModels(root, { baseUrl: 'https://models.example/v1/chat/completions/' }, { ...deps, fetch })
    await fetchVisionModels(root, { baseUrl: 'https://other.example/v1' }, { ...deps, fetch: async (_url, request) => { assert.equal(request.headers.Authorization, undefined); return Response.json({ data: [] }) } })
    assert.equal(await readFile(file, 'utf8'), before)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('鉴权失败和非模型响应可手填回退，不回显供应商错误正文', async () => {
  const { root, deps } = await fixture()
  try {
    await assert.rejects(fetchVisionModels(root, input, { ...deps, fetch: async () => new Response('private-upstream-message', { status: 401 }) }), /HTTP 401.*手动/)
    await assert.rejects(fetchVisionModels(root, input, { ...deps, fetch: async () => Response.json({ unexpected: [] }) }), /未返回模型列表/)
    await assert.rejects(fetchVisionModels(root, input, { ...deps, fetch: async () => new Response('not-json') }), /有效的模型列表/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('模型目录有界，异常标识不进入选项，兼容 models 数组', async () => {
  const { root, deps } = await fixture()
  try {
    const result = await fetchVisionModels(root, input, { ...deps, fetch: async () => Response.json({ models: ['valid', { name: 'named' }, { id: '\u0000invalid' }] }) })
    assert.deepEqual(result.models.map((item) => item.id), ['named', 'valid'])
    await assert.rejects(fetchVisionModels(root, input, { ...deps, fetch: async () => new Response('x'.repeat(1024 * 1024 + 1)) }), /超过 1 MB/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
