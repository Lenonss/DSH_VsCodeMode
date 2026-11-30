/** @author ddj 2026年11月27号 独立技能读图与提交进程回归；不加载 DSH 插件。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { visionModels, detectNeeds, cancelVision } from './asset-vision.mjs'
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5WQAAAAASUVORK5CYII='
const env = { UI_BUILDER_VISION_URL: 'http://127.0.0.1:9999/v1', UI_BUILDER_VISION_MODEL: 'vision-test', UI_BUILDER_VISION_API_KEY: 'test-only-value' }
/** @private @author ddj 2026年11月27号 @returns {Promise<string>} 测试项目。 */
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'ui-independent-'))
  await mkdir(join(root, '.dsh/ui-kit'), { recursive: true })
  await writeFile(join(root, '.dsh/ui-kit/config.json'), JSON.stringify({ pages: { dir: 'plans/ui' }, ui: { refResolution: [1080, 2400] } }))
  return root
}
/** @private @author ddj 2026年11月27号 @param {string} finish 结束原因 @param {boolean} partial 是否只返回半截正文 @returns {Response} OpenAI 兼容响应。 */
function response(finish = 'stop', partial = false) {
  const text = JSON.stringify({ needs: [{ label: '按钮', kind: 'image', box: [0, 0, 1, 1], choice: { id: 'forged' }, manual: 'forged.png' }] })
  return new Response(JSON.stringify({ choices: [{ finish_reason: finish, message: { content: partial ? text.slice(0, 40) : text } }] }))
}
test('未配置模型时返回空目录，显式配置不泄露密钥', async () => {
  const root = await fixture()
  try {
    assert.deepEqual(await visionModels(root, {}), [])
    const models = await visionModels(root, env)
    assert.equal(models.length, 1)
    assert.ok(!JSON.stringify(models).includes(env.UI_BUILDER_VISION_API_KEY))
    assert.notEqual((await visionModels(root, { ...env, UI_BUILDER_VISION_MODEL: 'other' }))[0].key, models[0].key)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('独立接口使用 image_url，缓存复用且完整校验 PNG', async () => {
  const root = await fixture(); let calls = 0
  try {
    const model = (await visionModels(root, env))[0].key
    const fetch = async (url, request) => {
      calls += 1
      assert.equal(url, 'http://127.0.0.1:9999/v1/chat/completions')
      assert.equal(request.headers.Authorization, 'Bearer test-only-value')
      assert.equal(JSON.parse(request.body).messages[1].content[1].image_url.url, png)
      return response()
    }
    const first = await detectNeeds(root, 'page', { png, model }, { env, fetch })
    assert.equal(first.needs[0].required, true)
    assert.equal(first.needs[0].choice, undefined)
    assert.equal(first.needs[0].manual, undefined)
    assert.equal((await detectNeeds(root, 'page', { png, model }, { env, fetch })).cached, true)
    assert.equal(calls, 1)
    await assert.rejects(detectNeeds(root, 'page', { png: 'data:image/png;base64,YWJj', model }, { env, fetch }), /有效 PNG/)
    assert.equal(calls, 1)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('截断和 HTTP 失败不缓存，重试可以成功', async () => {
  const root = await fixture(); let calls = 0
  try {
    const model = (await visionModels(root, env))[0].key
    const fetch = async () => { calls += 1; return calls <= 2 ? response('length', true) : calls === 3 ? new Response('fail', { status: 503 }) : response() }
    const input = { png, model }
    await assert.rejects(detectNeeds(root, 'page', input, { env, fetch }), /未完整返回（finish_reason=length）/)
    await assert.rejects(detectNeeds(root, 'page', input, { env, fetch }), /HTTP 503/)
    assert.equal((await detectNeeds(root, 'page', input, { env, fetch })).cached, false)
    assert.equal(calls, 4)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('输出被截断时先加大输出额度重试一次', async () => {
  const root = await fixture(); const limits = []
  try {
    const model = (await visionModels(root, env))[0].key
    const half = JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '{"needs":[{"label":"按钮","kind":"imag' } }] })
    const fetch = async (_url, init) => { limits.push(JSON.parse(init.body).max_tokens); return limits.length === 1 ? new Response(half) : response() }
    assert.equal((await detectNeeds(root, 'page', { png, model }, { env, fetch })).needs[0].label, '按钮')
    assert.deepEqual(limits, [4000, 12000])
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('上游错误与空回复给出明确原因，不伪装成截断', async () => {
  const root = await fixture(); let calls = 0
  try {
    const model = (await visionModels(root, env))[0].key
    const replies = [
      () => new Response(JSON.stringify({ error: { message: 'model not found', type: 'api_error' } })),
      () => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '' } }] })),
      () => new Response('not json at all'),
      () => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { reasoning_content: JSON.stringify({ needs: [{ label: '按钮', kind: 'image', box: [0, 0, 1, 1] }] }) } }] })),
    ]
    const fetch = async () => { calls += 1; return replies[calls - 1]() }
    const input = { png, model }
    await assert.rejects(detectNeeds(root, 'page', input, { env, fetch }), /读图接口报错：model not found/)
    await assert.rejects(detectNeeds(root, 'page', input, { env, fetch }), /返回了空内容/)
    await assert.rejects(detectNeeds(root, 'page', input, { env, fetch }), /非 JSON 内容/)
    assert.equal((await detectNeeds(root, 'page', input, { env, fetch })).needs[0].label, '按钮')
    assert.equal(calls, 4)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('同页并发拒绝；其它页面不能取消本页模型调用', async () => {
  const root = await fixture(); let entered
  const ready = new Promise((resolve) => { entered = resolve })
  try {
    const model = (await visionModels(root, env))[0].key
    const fetch = async (_url, request) => { entered(); return new Promise((_resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true })) }
    const first = detectNeeds(root, 'page', { png, model }, { env, fetch })
    const rejected = assert.rejects(first, /取消/)
    await ready
    await assert.rejects(detectNeeds(root, 'page', { png, model }, { env, fetch }), /已有读图任务/)
    assert.equal(cancelVision(root, 'other'), false)
    assert.equal(cancelVision(root, 'page'), true)
    await rejected
    let earlyCalls = 0
    const early = detectNeeds(root, 'early', { png, model }, { env, fetch: async () => { earlyCalls += 1; return response() } })
    assert.equal(cancelVision(root, 'early'), true)
    await assert.rejects(early, /取消/)
    assert.equal(earlyCalls, 0)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('纯 Node CLI 等待本次提交，输出真实清单并关闭服务', { timeout: 15000 }, async () => {
  const root = await fixture(); let child
  try {
    const entry = fileURLToPath(new URL('../intake.mjs', import.meta.url))
    child = spawn(process.execPath, [entry, '--project', root, '--slug', 'check', '--serve', '--wait-submit'], { stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''; let error = ''; let resolveUrl; let rejectUrl
    const urlReady = new Promise((resolve, reject) => { resolveUrl = resolve; rejectUrl = reject })
    const exited = new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', (code) => { if (!output.includes('UI_INTAKE_URL=')) rejectUrl(new Error(error)); resolve(code) }) })
    child.stdout.on('data', (chunk) => { output += chunk; const match = /UI_INTAKE_URL=(.+)/u.exec(output); if (match) resolveUrl(match[1].trim()) })
    child.stderr.on('data', (chunk) => { error += chunk })
    const url = (await urlReady).replace(/\/$/u, '')
    const html = await (await fetch(url)).text()
    assert.match(html, /"waitSubmit": true/u)
    assert.ok(!html.includes("type: 'assets'"))
    const modelResponse = await fetch(url + '/assets', { method: 'POST', body: JSON.stringify({ action: 'models' }) })
    assert.equal(modelResponse.status, 200)
    const form = new FormData()
    for (const [key, value] of Object.entries({ title: '独立检查', width: '1080', height: '2400', notes: '说明', textRevision: '1', assetRevision: '0', replaceAssets: '0' })) form.append(key, value)
    assert.equal((await fetch(url + '/draft', { method: 'POST', body: form })).status, 200)
    const submit = new FormData(); submit.append('textRevision', '1'); submit.append('assetRevision', '0'); submit.append('submissionId', 'standalone-submit-001')
    const result = await (await fetch(url + '/submit', { method: 'POST', body: submit })).json()
    assert.equal(result.ok, true)
    assert.equal(await exited, 0, error)
    assert.ok(output.includes('UI_INTAKE_REQUEST=' + result.requestPath))
    assert.ok(output.includes('/ui-builder 继续设计'))
  } finally { child?.kill(); await rm(root, { recursive: true, force: true }) }
})
