/** @author ddj 2026年11月27号 读图弹窗的本机配置；密钥只暂存内存或交给 Windows 当前用户加密。 */
import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
const sessionKeys = new Map()

/** @private @author ddj 2026年11月27号 @param {string} root 项目 @param {object} deps 本机目录覆盖 @returns {string} 用户目录内按项目隔离的配置路径。 */
function settingsPath(root, deps) {
  let identity = resolve(root)
  if (process.platform === 'win32') identity = identity.toLowerCase()
  const digest = createHash('sha256').update(identity).digest('hex')
  return join(deps.storeDir || join(homedir(), '.ui-builder', 'vision'), digest + '.json')
}
/** @private @author ddj 2026年11月27号 @param {string} path 文件 @returns {Promise<object|null>} 有界配置，缺失返回空。 */
async function readSettings(path) {
  try {
    const content = await readFile(path, 'utf8')
    if (content.length > 65536) throw new Error('配置超过限制')
    return JSON.parse(content)
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw new Error('无法读取本机读图配置')
  }
}
/** @public @author ddj 2026年11月27号 @param {object} input 地址和模型 @returns {object} 规范化地址，不接受凭据或查询串。 */
export function normalizeVision(input) {
  const baseUrl = String(input.baseUrl || '').trim()
  const model = String(input.model || '').trim()
  if (!baseUrl || baseUrl.length > 2048 || !model || model.length > 160 || /[\u0000-\u001f]/u.test(model)) throw new Error('请填写有效的接口地址和模型名')
  let url
  try { url = new URL(baseUrl) } catch { throw new Error('接口地址格式无效，请填写 HTTP(S) 地址') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('接口地址不能包含密钥、账号、查询参数或片段')
  const cleanUrl = url.href.replace(/\/+$/u, '')
  const endpoint = cleanUrl + (url.pathname.replace(/\/+$/u, '').endsWith('/chat/completions') ? '' : '/chat/completions')
  const key = createHash('sha256').update(JSON.stringify([endpoint, model])).digest('hex')
  return { baseUrl: cleanUrl, endpoint, model, key }
}
/** @private @author ddj 2026年11月27号 @param {string} content 密钥或密文 @param {boolean} encrypt 加密方向 @returns {Promise<string>} DPAPI 密文或解密后的密钥；不通过命令行传值。 */
async function windowsSecret(content, encrypt) {
  if (process.platform !== 'win32') throw new Error('当前系统仅支持本次服务暂存密钥，请取消加密保存选项')
  const operation = encrypt ? 'Protect' : 'Unprotect'
  const script = 'Add-Type -AssemblyName System.Security; $bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $result=[Security.Cryptography.ProtectedData]::' + operation + '($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($result))'
  return new Promise((resolveSecret, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let output = ''; let settled = false
    const timer = setTimeout(() => { child.kill(); finish(new Error('Windows 密钥处理超时')) }, 10000)
    /** @private @author ddj 2026年11月27号 @param {Error|null} error 系统结果 只返回固定错误，避免将进程输出写入响应。 */
    function finish(error) {
      if (settled) return
      settled = true; clearTimeout(timer)
      if (error) reject(error)
      else resolveSecret(encrypt ? output.trim() : Buffer.from(output.trim(), 'base64').toString('utf8'))
    }
    child.once('error', () => finish(new Error('无法使用 Windows 加密服务，请取消加密保存选项')))
    child.stdin.on('error', () => {})
    child.stderr.resume()
    child.stdout.on('data', (chunk) => { output += chunk; if (output.length > 65536) child.kill() })
    child.once('close', (code) => finish(code === 0 && output.trim() ? null : new Error('Windows 密钥处理失败，请取消加密保存选项')))
    child.stdin.end(encrypt ? Buffer.from(content, 'utf8').toString('base64') : content)
  })
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {object} env 环境 @param {object} deps 目录和加密测试替身 @returns {Promise<object|null>} 服务内部配置，包含密钥，不得直接返回页面。 */
export async function visionSetup(root, env = process.env, deps = {}) {
  const path = settingsPath(root, deps)
  const local = await readSettings(path)
  const project = await readSettings(join(root, '.dsh/ui-kit/config.json'))
  const fallback = project?.assets?.collection?.vision || {}
  const selected = local || { baseUrl: env.UI_BUILDER_VISION_URL || fallback.baseUrl, model: env.UI_BUILDER_VISION_MODEL || fallback.model }
  if (!selected.baseUrl || !selected.model) return null
  const setup = normalizeVision(selected)
  let secret = ''; let keySource = 'none'
  const session = sessionKeys.get(path)
  if (session?.endpoint === setup.endpoint) { secret = session.secret; keySource = 'session' }
  else if (local?.sealed) {
    if (local.sealed.method !== 'dpapi') throw new Error('本机密钥存储格式不支持')
    if (!deps.publicOnly) secret = await (deps.unprotect || windowsSecret)(local.sealed.content, false)
    keySource = 'encrypted'
  } else if (!local) { secret = env[fallback.apiKeyEnv || 'UI_BUILDER_VISION_API_KEY'] || ''; if (secret) keySource = 'environment' }
  return { ...setup, secret, keySource, rememberKey: Boolean(local?.sealed), source: local ? 'local' : 'environment' }
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {object} env 环境 @param {object} deps 存储覆盖 @returns {Promise<object>} 公开配置，只暴露密钥是否存在。 */
export async function visionConfig(root, env = process.env, deps = {}) {
  const setup = await visionSetup(root, env, { ...deps, publicOnly: true })
  return { modelKey: setup?.key || '', baseUrl: setup?.baseUrl || '', model: setup?.model || '', hasKey: Boolean(setup?.secret) || setup?.keySource === 'encrypted', keySource: setup?.keySource || 'none', rememberKey: setup?.rememberKey || false, canRemember: process.platform === 'win32' }
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {object} input 弹窗输入 @param {object} deps 环境与存储 @returns {Promise<object>} 尚未保存的内部配置，同一接口才保留空白密钥。 */
export async function draftVision(root, input, deps = {}) {
  const setup = normalizeVision(input)
  const typedKey = String(input.apiKey || '').trim()
  let previous
  if (!typedKey && !input.clearKey) previous = await visionSetup(root, deps.env, { ...deps, publicOnly: true })
  if (typedKey.length > 16384 || /[\u0000-\u0020\u007f]/u.test(typedKey)) throw new Error('密钥不能包含空格或换行，且长度不能超过限制')
  let secret = typedKey
  if (!input.clearKey && !typedKey && previous?.endpoint === setup.endpoint) secret = (await visionSetup(root, deps.env, deps)).secret
  if (input.clearKey) secret = ''
  return { ...setup, secret }
}
/** @public @author ddj 2026年11月27号 @param {string} root 项目 @param {object} input 弹窗输入 @param {object} deps 环境与存储 @returns {Promise<object>} 保存后公开配置；不写项目或原始密钥。 */
export async function saveVision(root, input, deps = {}) {
  const setup = await draftVision(root, input, deps)
  const path = settingsPath(root, deps)
  const saved = { version: 1, baseUrl: setup.baseUrl, model: setup.model }
  if (input.rememberKey && setup.secret) saved.sealed = { method: 'dpapi', content: await (deps.protect || windowsSecret)(setup.secret, true) }
  const directory = join(path, '..')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temporary = path + '.' + randomUUID() + '.tmp'
  try { await writeFile(temporary, JSON.stringify(saved), { mode: 0o600, flag: 'wx' }); await rename(temporary, path) }
  finally { await rm(temporary, { force: true }) }
  if (setup.secret && !saved.sealed) sessionKeys.set(path, { endpoint: setup.endpoint, secret: setup.secret })
  else sessionKeys.delete(path)
  return visionConfig(root, deps.env, deps)
}
