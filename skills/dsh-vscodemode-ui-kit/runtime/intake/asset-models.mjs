/** @author ddj 2026年11月27号 独立拉取 OpenAI 兼容模型列表，不保存弹窗输入。 */
import { draftVision } from './asset-settings.mjs'
/** @private @author ddj 2026年11月27号 @param {unknown} payload 接口响应 @returns {object[]} 去重并过滤明确不接收图片的模型。 */
function normalizeModels(payload) {
  const entries = payload?.data || payload?.models
  if (!Array.isArray(entries)) throw new Error('接口未返回模型列表，可继续手动填写模型名')
  const models = new Map()
  for (const entry of entries) {
    const id = typeof entry === 'string' ? entry : entry?.id || entry?.name
    if (typeof id !== 'string' || !id.trim() || id.length > 160 || /[\u0000-\u001f]/u.test(id)) continue
    const modalities = entry?.input_modalities || entry?.modalities?.input
    const explicitModalities = Array.isArray(modalities) && modalities.length > 0
    if ((explicitModalities && !modalities.includes('image')) || entry?.capabilities?.vision === false) continue
    const knownVision = Boolean((explicitModalities && modalities.includes('image')) || entry?.capabilities?.vision === true)
    models.set(id, { id, knownVision: knownVision || models.get(id)?.knownVision || false })
    if (models.size >= 1000) break
  }
  return [...models.values()].sort((left, right) => left.id.localeCompare(right.id))
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {object} input 未保存的接口地址与密钥 @param {object} deps 测试替身 @returns {Promise<object>} 公开模型列表，不回传或保存密钥。 */
export async function fetchVisionModels(root, input, deps = {}) {
  const setup = await draftVision(root, { ...input, model: 'model-directory' }, deps)
  const url = setup.endpoint.replace(/\/chat\/completions$/u, '/models')
  const signal = AbortSignal.timeout(30000)
  let response
  try {
    response = await (deps.fetch || fetch)(url, { method: 'GET', signal, redirect: 'error', headers: { Accept: 'application/json', ...(setup.secret ? { Authorization: 'Bearer ' + setup.secret } : {}) } })
    if (!response.ok) throw new Error('拉取模型 HTTP ' + response.status + '，请检查地址、密钥及接口权限；也可手动填写模型名')
    const chunks = []; let bytes = 0
    for await (const chunk of response.body) {
      bytes += chunk.length
      if (bytes > 1024 * 1024) throw new Error('模型列表超过 1 MB 限制，可手动填写模型名')
      chunks.push(chunk)
    }
    let payload
    try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
    catch { throw new Error('接口未返回有效的模型列表，可手动填写模型名') }
    const models = normalizeModels(payload)
    return { models, message: models.length ? '已拉取 ' + models.length + ' 个模型。未标注图片能力的模型，建议先测试连接。' : '未找到可选模型，可手动填写支持图片的模型名。' }
  } catch (error) {
    if (signal.aborted) throw new Error('拉取模型超过 30 秒，可重试或手动填写模型名')
    throw error
  }
}
