#!/usr/bin/env node
/**
 * dsh-vscode-mode 发布脚本：检查远端与版本占用 → 同步版本号 → 本地三门 → 精确暂存 → 提交推送 → 监视 CI/Release → 核对 npm 与 GitHub 资产。
 *
 * 用法：npm run release -- [--version x.y.z] [--summary 摘要] [--include 路径] [--test-workers N]
 *      [--dry-run] [--no-watch] [--verify-only] [--skip-tests] [--no-push]
 *      [--poll-sec 20] [--watch-timeout-min 45] [--verify-timeout-min 20] [--max-reruns 2]
 *
 * 只走 GitHub Actions 的 OIDC 发布，不在本地执行 npm publish，不读取任何凭据。
 * 作者 ddj 2026年12月30号
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PKG = 'dsh-vscode-mode'
const REGISTRY = 'https://registry.npmjs.org/' + PKG
const WIN = process.platform === 'win32'

/** 发布命令行参数默认值。 */
export const DEFAULT_OPTS = {
  version: '',
  summary: '',
  include: [],
  dryRun: false,
  noWatch: false,
  verifyOnly: false,
  skipTests: false,
  testWorkers: 4,
  noPush: false,
  pollSec: 20,
  watchTimeoutMin: 45,
  verifyTimeoutMin: 20,
  maxReruns: 2,
  branch: 'main',
}

/**
 * 解析命令行参数。
 * @author ddj 2026年12月30号
 * @param argv 参数数组
 * @returns 选项对象
 */
export function parseArgs(argv) {
  const opts = { ...DEFAULT_OPTS, include: [] }
  const need = (index, name) => {
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(name + ' 缺少参数值')
    return value
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--version') { opts.version = need(i++, arg) }
    else if (arg === '--summary') { opts.summary = need(i++, arg) }
    else if (arg === '--include') { opts.include.push(need(i++, arg)) }
    else if (arg === '--dry-run') { opts.dryRun = true }
    else if (arg === '--no-watch') { opts.noWatch = true }
    else if (arg === '--verify-only') { opts.verifyOnly = true }
    else if (arg === '--skip-tests') { opts.skipTests = true }
    else if (arg === '--test-workers') { opts.testWorkers = numArg(i++, arg, argv) }
    else if (arg === '--no-push') { opts.noPush = true }
    else if (arg === '--poll-sec') { opts.pollSec = numArg(i++, arg, argv) }
    else if (arg === '--watch-timeout-min') { opts.watchTimeoutMin = numArg(i++, arg, argv) }
    else if (arg === '--verify-timeout-min') { opts.verifyTimeoutMin = numArg(i++, arg, argv) }
    else if (arg === '--max-reruns') { opts.maxReruns = numArg(i++, arg, argv) }
    else if (arg === '--branch') { opts.branch = need(i++, arg) }
    else if (arg === '--help' || arg === '-h') { opts.help = true }
    else if (!arg.startsWith('--') && !opts.version) { opts.version = arg }
    else throw new Error('未知参数：' + arg)
  }
  if (opts.version) assertVersion(opts.version)
  if (opts.include.some((item) => !item || item.startsWith('-'))) throw new Error('--include 路径非法')
  return opts
}

/**
 * 读取正整数参数值。
 * @author ddj 2026年12月30号
 * @param index 当前参数下标
 * @param name 参数名
 * @param argv 参数数组
 * @returns 正整数
 */
function numArg(index, name, argv) {
  const value = Number(argv[index + 1])
  if (!Number.isInteger(value) || value <= 0) throw new Error(name + ' 需要正整数')
  return value
}

/**
 * 校验版本号格式。
 * @author ddj 2026年12月30号
 * @param value 版本文本
 */
function assertVersion(value) {
  if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error('版本号格式非法（需为 x.y.z）：' + value)
}

/**
 * 比较两个版本号（仅按主次修订数字比较）。
 * @author ddj 2026年12月30号
 * @param left 左版本
 * @param right 右版本
 * @returns 负数/0/正数
 */
export function compareVersions(left, right) {
  const a = String(left).match(/^(\d+)\.(\d+)\.(\d+)/)
  const b = String(right).match(/^(\d+)\.(\d+)\.(\d+)/)
  if (!a || !b) return NaN
  for (let i = 1; i <= 3; i++) {
    const diff = Number(a[i]) - Number(b[i])
    if (diff !== 0) return diff
  }
  return 0
}

/**
 * 判断未跟踪文件是否在发布白名单内（避免把本地临时产物带进提交）。
 * @author ddj 2026年12月30号
 * @param file 仓库相对路径
 * @returns 是否允许自动暂存
 */
export function isReleasePath(file) {
  const path = String(file || '').replace(/\\/g, '/')
  if (/^(?:src|tests|skills|scripts|locale|assets|unity)\//.test(path)) return true
  if (/^\.dsh\/skills\//.test(path)) return true
  if (/^docs\/release-\d+\.\d+\.\d+\.md$/.test(path)) return true
  return ['README.md', 'package.json', 'pnpm-lock.yaml', 'tsdown.config.ts', 'cordis.patch.yml', 'THIRD-PARTY-NOTICE.md'].includes(path)
}

/**
 * 选出本次要暂存的路径：已跟踪改动全收，未跟踪文件按白名单或 --include 收紧。
 * @author ddj 2026年12月30号
 * @param tracked 已跟踪改动路径
 * @param untracked 未跟踪路径
 * @param includes --include 显式路径
 * @returns 待暂存路径与跳过的未跟踪路径
 */
export function selectPaths(tracked, untracked, includes = []) {
  const staged = new Set(tracked)
  const skipped = []
  const extra = new Set(includes.map((item) => String(item).replace(/\\/g, '/')))
  for (const file of untracked) {
    const path = String(file).replace(/\\/g, '/')
    if (extra.has(path) || isReleasePath(path)) staged.add(path)
    else skipped.push(path)
  }
  for (const item of extra) staged.add(item)
  return { paths: [...staged].sort(), skipped: skipped.sort() }
}

/**
 * 同步 README 的安装示例版本号与更新日志行。
 * @author ddj 2026年12月30号
 * @param text README 原文
 * @param oldVer 旧版本
 * @param newVer 新版本
 * @param summary 更新日志摘要
 * @returns 更新后的 README
 */
export function syncReadme(text, oldVer, newVer, summary = '') {
  let next = String(text ?? '')
  next = next.split('DSH_VsCodeMode#v' + oldVer).join('DSH_VsCodeMode#v' + newVer)
  next = next.split('dsh-vscode-mode@' + oldVer).join('dsh-vscode-mode@' + newVer)
  next = next.split('releases/download/v' + oldVer + '/' + PKG + '-' + oldVer + '.tgz')
    .join('releases/download/v' + newVer + '/' + PKG + '-' + newVer + '.tgz')
  if (!summary || next.includes('| v' + newVer + ' |')) return next
  const row = '| v' + newVer + ' | ' + String(summary).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ') + ' |'
  const block = next.match(/(## 更新日志[\s\S]*?\| --- \| --- \|[ \t]*\r?\n)/)
  if (!block) return next
  const at = block.index + block[0].length
  return next.slice(0, at) + row + '\n' + next.slice(at)
}

/** @author ddj 2026年12月30号 @param cmd 命令 @param args 参数 @param opts 选项 @returns 管道捕获结果。 */
function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', ...opts })
  if (result.error) throw result.error
  return result
}

/** @author ddj 2026年12月30号 @param args git 参数 @returns 标准输出。 */
function gitOut(args) {
  const result = run('git', args)
  if (result.status !== 0) throw new Error('git ' + args.join(' ') + ' 失败：' + (result.stderr || result.stdout).trim())
  return String(result.stdout || '').trim()
}

/** @author ddj 2026年12月30号 @param args git 参数 @returns 参数输出行。 */
function gitLines(args) {
  const out = gitOut(args)
  return out ? out.split('\0').filter(Boolean) : []
}

/** @author ddj 2026年12月30号 @param args gh 参数 @returns 解析后的 JSON。 */
function ghJson(args) {
  const result = run('gh', args)
  if (result.status !== 0) throw new Error('gh ' + args.join(' ') + ' 失败：' + (result.stderr || result.stdout).trim())
  return JSON.parse(String(result.stdout || 'null'))
}

/**
 * 解析 GitHub 仓库 slug。
 * @author ddj 2026年12月30号
 * @param url origin 地址
 * @returns owner/repo
 */
export function repoSlugOf(url) {
  const match = String(url || '').match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i)
  if (!match) throw new Error('无法从 origin 解析 GitHub 仓库：' + url)
  return match[1] + '/' + match[2]
}

/**
 * 发送请求并返回响应。
 * @author ddj 2026年12月30号
 * @param url 地址
 * @param timeoutMs 超时毫秒
 * @returns fetch 响应
 */
async function httpGet(url, timeoutMs = 20000, extraHeaders = {}) {
  return fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'user-agent': PKG + '-release', ...extraHeaders },
  })
}

/**
 * 查询 npm 是否已占用某个版本（200 占用，404 可用，其它状态报错）。
 * @author ddj 2026年12月30号
 * @param version 版本号
 * @returns 是否已被占用
 */
async function npmOccupied(version) {
  const res = await httpGet(REGISTRY + '/' + version)
  if (res.status === 404) return false
  if (res.status === 200) return true
  throw new Error('查询 npm 版本失败：HTTP ' + res.status)
}

/**
 * 发布前检查：分支、索引、远端基线、tag 与 npm 占用。
 * @author ddj 2026年12月30号
 * @param opts 选项
 * @param version 目标版本
 * @returns origin slug
 */
async function preflight(opts, version) {
  const top = gitOut(['rev-parse', '--show-toplevel']).replace(/\\/g, '/').toLowerCase()
  if (top !== ROOT.replace(/\\/g, '/').toLowerCase()) throw new Error('请在仓库根目录运行发布脚本：' + ROOT)
  const branch = gitOut(['rev-parse', '--abbrev-ref', 'HEAD'])
  if (branch !== opts.branch) throw new Error('当前分支 ' + branch + ' 不是 ' + opts.branch)
  if (gitOut(['diff', '--cached', '--name-only']).length > 0) throw new Error('暂存区已有改动，请先取消暂存再发布')
  const remote = gitOut(['remote', 'get-url', 'origin'])
  const slug = repoSlugOf(remote)
  if (opts.dryRun) {
    console.log('[release] dry-run：跳过 git fetch 与远端基线检查，使用本地缓存引用')
  } else {
    const fetched = run('git', ['fetch', 'origin', '--tags'])
    if (fetched.status !== 0) throw new Error('git fetch 失败：' + (fetched.stderr || fetched.stdout).trim())
    const behind = Number(gitOut(['rev-list', '--count', 'HEAD..origin/' + opts.branch]))
    if (behind > 0) throw new Error('本地落后 origin/' + opts.branch + ' ' + behind + ' 个提交，请先同步')
  }
  const warnOrThrow = (message) => {
    if (opts.dryRun) console.log('[release] dry-run 警告：' + message)
    else throw new Error(message)
  }
  if (gitOut(['tag', '--list', 'v' + version])) warnOrThrow('本地已存在 tag v' + version)
  if (gitOut(['ls-remote', '--tags', 'origin', 'refs/tags/v' + version])) warnOrThrow('远端已存在 tag v' + version)
  if (await npmOccupied(version)) warnOrThrow('npm 已存在版本 ' + version)
  return slug
}

/**
 * 同步 package.json 版本与 README 安装示例、更新日志行。
 * @author ddj 2026年12月30号
 * @param version 目标版本
 * @param summary 更新日志摘要
 * @returns 旧版本
 */
async function syncVersion(version, summary) {
  const pkgPath = join(ROOT, 'package.json')
  const pkg = JSON.parse(await readFile(pkgPath, 'utf8'))
  const oldVer = pkg.version
  let previous = oldVer
  if (oldVer === version) {
    // 已手动升过 package.json：仍从 HEAD 取上一版本来同步 README 的安装示例与更新日志
    try {
      previous = JSON.parse(gitOut(['show', 'HEAD:package.json'])).version
    } catch {
      previous = oldVer
    }
    if (previous === version) return previous
  } else {
    const diff = compareVersions(version, oldVer)
    if (!(diff > 0)) throw new Error('目标版本 ' + version + ' 必须大于当前版本 ' + oldVer)
    pkg.version = version
    await writeFile(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8')
  }
  const readmePath = join(ROOT, 'README.md')
  const readme = await readFile(readmePath, 'utf8')
  const next = syncReadme(readme, previous, version, summary)
  if (next !== readme) await writeFile(readmePath, next, 'utf8')
  console.log('[release] 版本同步：' + previous + ' → ' + version)
  return previous
}

/**
 * 顺序执行本地三门。
 * @author ddj 2026年12月30号
 * @param skipTests 是否跳过测试
 */
function runGates(skipTests, testWorkers) {
  const gates = [['typecheck'], ['test'], ['build']]
  for (const args of gates) {
    if (skipTests && args[0] === 'test') { console.log('[release] --skip-tests：跳过测试门禁'); continue }
    const start = Date.now()
    // 全量测试默认并行拉满时，archiveDb 等计时用例会因 CPU 争抢偶发超时；限制并行进程数稳定门禁。
    const env = args[0] === 'test'
      ? { ...process.env, VITEST_MAX_FORKS: String(testWorkers), VITEST_MAX_THREADS: String(testWorkers) }
      : undefined
    const result = run(WIN ? 'npm.cmd' : 'npm', ['run', ...args], { stdio: 'inherit', shell: WIN, ...(env ? { env } : {}) })
    const seconds = ((Date.now() - start) / 1000).toFixed(1)
    if (result.status !== 0) throw new Error('npm run ' + args[0] + ' 失败（exit=' + result.status + '）')
    console.log('[release] 门禁通过：npm run ' + args[0] + '（' + seconds + 's）')
  }
}

/**
 * 暂存、校验并提交本次发布改动。
 * @author ddj 2026年12月30号
 * @param version 版本号
 * @param summary 提交摘要
 * @param includes 显式追加路径
 * @returns 提交 SHA
 */
function commitRelease(version, summary, includes) {
  const normalized = includes.map((item) => String(item).replace(/\\/g, '/').replace(/^\.\//, ''))
  for (const item of normalized) {
    let stat
    try { stat = statSync(join(ROOT, item)) } catch { throw new Error('--include 路径不存在：' + item) }
    if (!stat.isFile()) throw new Error('--include 只接受单个文件路径：' + item)
  }
  const tracked = gitLines(['diff', '--name-only', '-z'])
  const untracked = gitLines(['ls-files', '--others', '--exclude-standard', '-z'])
  const { paths, skipped } = selectPaths(tracked, untracked, normalized)
  if (skipped.length) console.log('[release] 跳过未跟踪文件（不在白名单）：' + skipped.slice(0, 8).join(', ') + (skipped.length > 8 ? ' …' : ''))
  if (!paths.length) throw new Error('没有可提交的改动')
  const unstage = () => { run('git', ['reset', '-q']) }
  const add = run('git', ['add', '-A', '--', ...paths])
  if (add.status !== 0) {
    unstage()
    throw new Error('git add 失败：' + (add.stderr || add.stdout).trim())
  }
  const staged = gitLines(['diff', '--cached', '--name-only', '-z']).sort()
  if (JSON.stringify(staged) !== JSON.stringify(paths)) {
    unstage()
    throw new Error('暂存清单与预期不一致：' + staged.join(', '))
  }
  const check = run('git', ['diff', '--cached', '--check'])
  if (check.status !== 0) {
    unstage()
    throw new Error('暂存差异格式检查失败：' + (check.stdout || check.stderr).trim())
  }
  const message = 'release: v' + version + (summary ? ' ' + summary : '')
  const commit = run('git', ['commit', '-m', message])
  if (commit.status !== 0) {
    unstage()
    throw new Error('git commit 失败：' + (commit.stderr || commit.stdout).trim())
  }
  const sha = gitOut(['rev-parse', 'HEAD'])
  console.log('[release] 已提交 ' + sha.slice(0, 7) + '（' + paths.length + ' 个文件）')
  return sha
}

/**
 * 推送 main 分支与版本 tag。
 * @author ddj 2026年12月30号
 * @param branch 分支名
 * @param version 版本号
 */
function pushRelease(branch, version) {
  const push = run('git', ['push', 'origin', branch], { stdio: 'inherit' })
  if (push.status !== 0) throw new Error('git push origin ' + branch + ' 失败')
  const tag = run('git', ['tag', 'v' + version])
  if (tag.status !== 0) throw new Error('打 tag 失败：' + (tag.stderr || tag.stdout).trim())
  const pushTag = run('git', ['push', 'origin', 'v' + version], { stdio: 'inherit' })
  if (pushTag.status !== 0) throw new Error('推送 tag v' + version + ' 失败')
  console.log('[release] 已推送 ' + branch + ' 与 tag v' + version)
}

/** @author ddj 2026年12月30号 @param ms 毫秒 @returns Promise。 */
function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
}

/**
 * 监视本次提交触发的 CI 与 Release；测试失败且未进入发布步骤时允许有限次重跑失败步骤。
 * @author ddj 2026年12月30号
 * @param slug owner/repo
 * @param sha 发布提交 SHA
 * @param opts 选项
 * @returns Release 运行信息
 */
async function watchRuns(slug, sha, opts) {
  const deadline = Date.now() + opts.watchTimeoutMin * 60_000
  let reruns = 0
  let lastLine = ''
  while (Date.now() < deadline) {
    const runs = ghJson(['run', 'list', '--repo', slug, '--commit', sha, '--limit', '20', '--json', 'databaseId,workflowName,status,conclusion,url,attempt']) || []
    const release = runs.find((item) => item.workflowName === 'Release')
    const ci = runs.find((item) => item.workflowName === 'CI')
    if (!release) {
      if (lastLine !== 'waiting') { console.log('[release] 等待 Release 工作流创建…'); lastLine = 'waiting' }
      await sleep(opts.pollSec * 1000)
      continue
    }
    const detail = ghJson(['run', 'view', String(release.databaseId), '--repo', slug, '--json', 'status,conclusion,attempt,jobs,url'])
    const steps = (detail.jobs || []).flatMap((job) => job.steps || [])
    const active = steps.filter((step) => step.status === 'in_progress').map((step) => step.name)
    const line = 'Release ' + release.databaseId + ' attempt ' + detail.attempt + '：' + (detail.status === 'completed' ? detail.conclusion : (active.length ? active.join('、') : detail.status))
    if (line !== lastLine) { console.log('[release] ' + line); lastLine = line }
    if (detail.status === 'completed') {
      if (detail.conclusion === 'success') {
        let finalCi = ci
        while (finalCi && finalCi.status !== 'completed' && Date.now() < deadline) {
          await sleep(opts.pollSec * 1000)
          const again = ghJson(['run', 'list', '--repo', slug, '--commit', sha, '--limit', '20', '--json', 'databaseId,workflowName,status,conclusion,url,attempt']) || []
          finalCi = again.find((item) => item.workflowName === 'CI')
        }
        const ciLine = finalCi ? ('CI ' + finalCi.databaseId + ' ' + (finalCi.conclusion || finalCi.status)) : 'CI 未找到'
        console.log('[release] ' + ciLine)
        if (finalCi && finalCi.status === 'completed' && finalCi.conclusion !== 'success') throw new Error('CI 未通过：' + finalCi.url)
        return { releaseId: release.databaseId, attempt: detail.attempt, url: detail.url }
      }
      const testFailed = steps.find((step) => step.name === 'Test' && step.conclusion === 'failure')
      const publish = steps.find((step) => step.name === 'Publish to npm')
      const publishRan = publish !== undefined && ['success', 'failure'].includes(publish.conclusion)
      if (testFailed && !publishRan && reruns < opts.maxReruns) {
        const rerun = run('gh', ['run', 'rerun', String(release.databaseId), '--repo', slug, '--failed'])
        if (rerun.status !== 0) throw new Error('重跑失败：' + (rerun.stderr || rerun.stdout).trim())
        reruns += 1
        lastLine = ''
        console.log('[release] 测试失败且未执行 Publish，已重跑失败步骤（第 ' + reruns + ' 次）')
        await sleep(5000)
        continue
      }
      throw new Error('Release 未通过：' + detail.url + '（重跑 ' + reruns + ' 次）')
    }
    await sleep(opts.pollSec * 1000)
  }
  throw new Error('等待 Release 超时（' + opts.watchTimeoutMin + ' 分钟）')
}

/**
 * 校验摘要字符串。
 * @author ddj 2026年12月30号
 * @param buffer 字节
 * @param algorithm 算法
 * @param encoding 编码
 * @returns 摘要文本
 */
function digestOf(buffer, algorithm, encoding) {
  return createHash(algorithm).update(buffer).digest(encoding)
}

/**
 * 轮询并核对 npm 实包与 GitHub Release 资产。
 * @author ddj 2026年12月30号
 * @param slug owner/repo
 * @param version 版本号
 * @param sha 提交 SHA
 * @param opts 选项
 * @returns 核验结果
 */
async function verifyPublished(slug, version, sha, opts) {
  const deadline = Date.now() + opts.verifyTimeoutMin * 60_000
  let meta
  while (true) {
    const res = await httpGet(REGISTRY + '/' + version)
    if (res.status === 200) { meta = await res.json(); break }
    if (res.status === 404 && Date.now() < deadline) {
      console.log('[release] npm 尚未可见，' + opts.pollSec + 's 后重试…')
      await sleep(opts.pollSec * 1000)
      continue
    }
    throw new Error('npm 版本不可读：HTTP ' + res.status)
  }
  if (meta.version !== version) throw new Error('npm 版本不一致：' + meta.version)
  if (String(meta.gitHead || '').toLowerCase() !== sha.toLowerCase()) throw new Error('npm gitHead 不一致：' + meta.gitHead)
  const latest = await (await httpGet(REGISTRY + '/latest')).json()
  if (latest.version !== version) throw new Error('npm latest 仍为 ' + latest.version)
  const tgz = Buffer.from(await (await httpGet(meta.dist.tarball, 120000)).arrayBuffer())
  const integrity = 'sha512-' + digestOf(tgz, 'sha512', 'base64')
  if (integrity !== meta.dist.integrity) throw new Error('npm SRI 不一致')
  if (digestOf(tgz, 'sha1', 'hex') !== meta.dist.shasum) throw new Error('npm shasum 不一致')
  const dir = await mkdtemp(join(tmpdir(), 'dsh-release-verify-'))
  let entries = []
  try {
    const tgzPath = join(dir, 'pkg.tgz')
    await writeFile(tgzPath, tgz)
    const untar = run('tar', ['-xzf', tgzPath, '-C', dir])
    if (untar.status !== 0) throw new Error('npm 包解包失败：' + (untar.stderr || untar.stdout).trim())
    const pkgText = await readFile(join(dir, 'package', 'package.json'), 'utf8').catch(() => '')
    if (!pkgText) throw new Error('npm 包内缺少 package.json')
    const pkg = JSON.parse(pkgText)
    if (pkg.version !== version) throw new Error('npm 包内版本不一致：' + pkg.version)
    entries = [...new Set([pkg.main, pkg.exports?.['./client'], 'lib/index.js', 'lib/client.js']
      .filter(Boolean)
      .map((entry) => String(entry).replace(/^\.\//, '')))]
    for (const entry of entries) {
      const file = join(dir, 'package', entry)
      const size = await readFile(file).then((buf) => buf.length, () => 0)
      if (size === 0) throw new Error('npm 包内入口缺失或为空：' + entry)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  const release = ghJson(['release', 'view', 'v' + version, '--repo', slug, '--json', 'url,tagName,assets'])
  const asset = (release.assets || []).find((item) => /\.tgz$/i.test(String(item.name || '')))
  if (!asset) throw new Error('GitHub Release 缺少 .tgz 资产')
  const assetRes = await httpGet(asset.url, 120000, { accept: 'application/octet-stream' })
  if (!assetRes.ok) throw new Error('GitHub 资产下载失败：HTTP ' + assetRes.status)
  const assetBuf = Buffer.from(await assetRes.arrayBuffer())
  const assetSha = digestOf(assetBuf, 'sha256', 'hex')
  if (!asset.digest) console.log('[release] 警告：GitHub 资产 API 未返回 digest，仅记录本地计算 sha256')
  else if (asset.digest !== 'sha256:' + assetSha) throw new Error('GitHub 资产 digest 不一致')
  console.log('[release] npm 校验通过：version=' + version + ' gitHead=' + sha.slice(0, 7) + ' latest=' + version
    + ' size=' + tgz.length + ' sha256=' + digestOf(tgz, 'sha256', 'hex').slice(0, 12) + '… 入口=' + entries.join('/'))
  console.log('[release] GitHub 资产校验通过：' + asset.name + ' size=' + assetBuf.length + ' sha256=' + assetSha.slice(0, 12) + '…')
  return { npmSize: tgz.length, assetSize: assetBuf.length, integrity }
}

/**
 * 发布主流程。
 * @author ddj 2026年12月30号
 */
async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    console.log('用法：npm run release -- [--version x.y.z] [--summary 摘要] [--include 路径] [--test-workers N] [--dry-run] [--verify-only] [--no-watch] [--skip-tests]')
    return
  }
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  const version = opts.version || pkg.version
  assertVersion(version)
  if (opts.verifyOnly) {
    const remote = gitOut(['ls-remote', '--tags', 'origin', 'refs/tags/v' + version]).split(/\s+/)[0]
    if (!remote) throw new Error('远端不存在 tag v' + version)
    const slug = repoSlugOf(gitOut(['remote', 'get-url', 'origin']))
    if (!opts.noWatch) await watchRuns(slug, remote, opts)
    await verifyPublished(slug, version, remote, opts)
    return
  }
  const slug = await preflight(opts, version)
  if (opts.dryRun) {
    const tracked = gitLines(['diff', '--name-only', '-z'])
    const untracked = gitLines(['ls-files', '--others', '--exclude-standard', '-z'])
    const { paths, skipped } = selectPaths(tracked, untracked, opts.include)
    console.log('[release] dry-run：目标版本 ' + version + '（当前 ' + pkg.version + '），门禁 ' + (opts.skipTests ? '跳过测试' : 'typecheck/test/build'))
    console.log('[release] dry-run：将暂存 ' + paths.length + ' 个文件：' + paths.slice(0, 12).join(', ') + (paths.length > 12 ? ' …' : ''))
    if (skipped.length) console.log('[release] dry-run：跳过 ' + skipped.length + ' 个未跟踪文件：' + skipped.slice(0, 8).join(', ') + (skipped.length > 8 ? ' …' : ''))
    return
  }
  await syncVersion(version, opts.summary)
  runGates(opts.skipTests, opts.testWorkers)
  const summary = opts.summary || ''
  const sha = commitRelease(version, summary, opts.include)
  if (opts.noPush) { console.log('[release] --no-push：已停在本地提交 ' + sha); return }
  pushRelease(opts.branch, version)
  if (opts.noWatch) { console.log('[release] --no-watch：已推送，可用 npm run release -- --verify-only --version ' + version + ' 继续核验'); return }
  await watchRuns(slug, sha, opts)
  await verifyPublished(slug, version, sha, opts)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error('[release] 失败：' + (error?.message || error))
    process.exitCode = 1
  })
}
