/**
 * dsh-vscode-mode host — 作者页自动打包（调技能自带 `pack.mjs`）。
 *
 * 模型只写 `plans/<slug>/plan.html` 时，计划签打开前在这里跑一次官方打包脚本：
 * 输出到系统临时文件，读回后删除，绝不删改作者页与 `assets/`（与技能里 `plan.mjs`
 * 的一键流程不同——那条会清理中间产物，不能拿来处理用户文件）。
 *
 * 只读工作区：页面必须落在会话工作区内、扩展名是 `.html/.htm`、确实是文件；
 * 打包脚本本身还有自己的 `--root` 围栏与密钥过滤。
 * @author ddj 2026年11月25号
 */
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { childEnv } from './childEnv.js'
import { skillsDirOf } from './paths.js'

//region 常量

/** 打包子进程超时（毫秒）。 */
export const PLAN_PACK_TIMEOUT_MS = 20_000

/** 打包输出上限（读回内存的字节数）。 */
export const PLAN_PACK_MAX_BYTES = 16 * 1024 * 1024

/** 结果缓存条数（按 path + mtime + size）。 */
const CACHE_MAX = 8

//endregion

//region 结构面

/** 打包执行结果。 */
interface PackRun {
  stdout: string
  stderr: string
}

/** 可打包页面定位结果。 */
export interface PackTarget {
  workspace: string
  absolute: string
  mtimeMs: number
  size: number
}

/** 打包失败错误；repairable 表示失败来自打包脚本的校验，而不是路径或文件缺失。 */
export class PlanPackError extends Error {
  readonly repairable: boolean

  constructor(message: string, repairable: boolean) {
    super(message)
    this.name = 'PlanPackError'
    this.repairable = repairable
  }
}

//endregion

//region 缓存

/** 已打包结果：key = 绝对路径 + mtime + size。 */
const cache = new Map<string, string>()

//endregion

//region 执行

/**
 * 取异常的展示文案。
 * @author ddj 2026年11月25号
 * @param error 捕获值
 * @returns 可读文本
 */
function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error ?? '未知错误')
}

/**
 * 判断打包失败是否值得交给模型修复（仅脚本校验失败；路径/缺失不算）。
 * @author ddj 2026年12月29号
 * @param error 捕获值
 * @returns 是否可修复
 */
export function repairableOf(error: unknown): boolean {
  if (error instanceof PlanPackError) return error.repairable
  return (error as { repairable?: unknown } | null)?.repairable === true
}

/**
 * 取打包脚本的路径。
 * @author ddj 2026年12月29号
 * @returns 脚本绝对路径
 */
function packScriptOf(): string {
  return join(skillsDirOf(import.meta.url), 'dsh-vscodemode-html-plan', 'runtime', 'pack.mjs')
}

/**
 * 取打包脚本输出里的错误细节。
 * @author ddj 2026年12月29号
 * @param error 捕获值
 * @param limit 最多保留的尾部字符数
 * @returns 可读细节
 */
function packDetailOf(error: unknown, limit: number): string {
  const stdout = String((error as { packStdout?: unknown } | null)?.packStdout ?? '')
  const stderr = String((error as { packStderr?: unknown } | null)?.packStderr ?? '')
  return (stdout.trim() || stderr.trim() || messageOf(error)).slice(-limit)
}

/**
 * 跑一次打包脚本（child_process.execFile 的 Promise 包装，保留 stdout/stderr）。
 * @author ddj 2026年11月25号
 * @param args 参数列表
 * @param cwd 工作区
 * @returns stdout / stderr
 */
function runPack(args: string[], cwd: string): Promise<PackRun> {
  return new Promise((resolvePromise, reject) => {
    execFile(process.execPath, args, {
      cwd,
      timeout: PLAN_PACK_TIMEOUT_MS,
      windowsHide: true,
      env: childEnv(),
      maxBuffer: PLAN_PACK_MAX_BYTES,
    }, (error, stdout, stderr) => {
      const out = String(stdout ?? '')
      const err = String(stderr ?? '')
      if (error) {
        reject(Object.assign(error, { packStdout: out, packStderr: err }))
        return
      }
      resolvePromise({ stdout: out, stderr: err })
    })
  })
}

/**
 * 校验并定位可打包页面（必须在会话工作区内、扩展名 .html/.htm、确实是文件）。
 * @author ddj 2026年12月29号
 * @param cwd 会话工作区绝对路径
 * @param pagePath 页面路径（绝对或相对工作区）
 * @returns 定位结果
 * @throws 路径越界、扩展名不符或文件不存在时抛 PlanPackError(false)
 */
export async function resolvePackTarget(cwd: string, pagePath: string): Promise<PackTarget> {
  const workspace = resolve(String(cwd ?? ''))
  const raw = String(pagePath ?? '').trim()
  if (!raw) throw new PlanPackError('缺少页面路径', false)

  const absolute = isAbsolute(raw) ? resolve(raw) : resolve(workspace, raw)
  const inside = relative(workspace, absolute)
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) {
    throw new PlanPackError('计划页必须位于会话工作区内：' + raw, false)
  }
  if (!/\.html?$/i.test(absolute)) throw new PlanPackError('只打包 .html / .htm 页面：' + raw, false)

  const info = await stat(absolute).catch(() => null)
  if (!info || !info.isFile()) throw new PlanPackError('计划页文件不存在：' + raw, false)
  return { workspace, absolute, mtimeMs: info.mtimeMs, size: info.size }
}

/**
 * 把作者页打包成单文件 HTML（结果进内存，不落工作区）。
 * @author ddj 2026年11月25号
 * @param cwd 会话工作区绝对路径
 * @param pagePath 页面路径（绝对或相对工作区）
 * @returns 打包后的 HTML 文本
 * @throws 路径越界、文件不存在、打包失败时抛出可读错误
 */
export async function packPlanPage(cwd: string, pagePath: string): Promise<string> {
  const target = await resolvePackTarget(cwd, pagePath)
  const { workspace, absolute } = target

  // 带内容引用的页面会随被引用文件变化，不能只按 plan.html 的 mtime 命中缓存。
  const pageText = await readFile(absolute, 'utf8').catch(() => '')
  const hasRefs = /<doc-(?:code|text|schema)\b[^>]*\bsrc\s*=/i.test(pageText)
  const key = absolute + '|' + String(target.mtimeMs) + '|' + String(target.size)
  const hit = hasRefs ? undefined : cache.get(key)
  if (hit !== undefined) return hit

  const output = join(tmpdir(), 'dsh-htmlplan-' + String(process.pid) + '-' + String(Date.now())
    + '-' + Math.random().toString(36).slice(2, 8) + '.packed.html')

  try {
    // --legacy-plan：本次功能之前生成的作者页没有收益模块，打开时仍要能正常打包显示。
    await runPack([packScriptOf(), absolute, '-o', output, '--root', workspace, '--quiet', '--legacy-plan'], workspace)
    const html = await readFile(output, 'utf8')
    if (!hasRefs) {
      cache.set(key, html)
      if (cache.size > CACHE_MAX) {
        const oldest = cache.keys().next().value
        if (oldest !== undefined) cache.delete(oldest)
      }
    }
    return html
  } catch (error) {
    throw new PlanPackError('打包计划页失败：' + packDetailOf(error, 400), true)
  } finally {
    await rm(output, { force: true }).catch(() => {})
  }
}

/**
 * 试打包一段候选页面 HTML（只写系统临时目录，验证通过才由调用方写回工作区）。
 * 页面目录作为第二个 --root，保证候选页里的相对附件/引用与原文位置一致。
 * @author ddj 2026年12月29号
 * @param workspace 会话工作区绝对路径
 * @param pageDir 原页面所在目录
 * @param html 候选页面 HTML
 * @returns 打包后的 HTML 文本
 * @throws 校验失败时抛 PlanPackError(true)，带较长报告供模型修复
 */
export async function packHtmlText(workspace: string, pageDir: string, html: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-htmlplan-repair-'))
  const input = join(dir, 'plan.html')
  const output = join(dir, 'plan.packed.html')
  try {
    await writeFile(input, html, 'utf8')
    const roots = pageDir && resolve(pageDir) !== resolve(workspace) ? ['--root', workspace, '--root', pageDir] : ['--root', workspace]
    await runPack([packScriptOf(), input, '-o', output, ...roots, '--quiet', '--legacy-plan'], workspace)
    return await readFile(output, 'utf8')
  } catch (error) {
    throw new PlanPackError('打包计划页失败：' + packDetailOf(error, 4000), true)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * 清空打包结果缓存（测试与工作区切换用）。
 * @author ddj 2026年11月25号
 * @returns 无
 */
export function clearPlanPagePackCache(): void {
  cache.clear()
}

//endregion
