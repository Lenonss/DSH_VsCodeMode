/**
 * dsh-vscode-mode host — structured ResultSpec page generator.
 *
 * The runtime module owns validation and rendering; this host wrapper handles
 * workspace paths, generated-page ownership and file side effects.
 * @author ddj 2026年12月31号
 */
import { mkdir, readFile, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { writeFile } from './hostWrite.js'
import { writePlanRuntime } from './planPageShell.js'
import { renderResultPage, checkResultSpec, resultErrorText } from '../skills/dsh-vscodemode-html-result/runtime/generate-result.mjs'
import { HTML_RESULT_DIR, HTML_RESULT_MARK, HTML_RESULT_PAGE, HTML_RESULT_SPEC } from './shared/htmlResult.js'

//region 类型

/** Generated result returned to tools. */
export interface GeneratedResult {
  ok: boolean
  pagePath?: string
  absolutePath?: string
  specPath?: string
  title?: string
  errors?: Array<{ path: string; message: string }>
  error?: string
}

/** Options for generating one result page. */
export interface GenerateResultOptions {
  cwd: string
  slug: string
  spec: unknown
  /** Keep an existing hand-authored page untouched. Defaults to true. */
  guardManual?: boolean
}

const SLUG_OK = /^[a-z0-9][a-z0-9-]*$/i

//endregion

//region 路径与写入

/**
 * @author ddj 2026年12月31号
 * @description: Check whether a path exists as a regular file.
 * @param path Absolute file path.
 * @returns Whether the file exists.
 */
async function existsFile(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => null)
  return info?.isFile() === true
}

/**
 * @author ddj 2026年12月31号
 * @description: Validate slug and resolve the workspace page path.
 * @param cwd Workspace root.
 * @param slug Result slug.
 * @returns Path parts or an error.
 */
function pagePathsOf(cwd: string, slug: string): { ok: true; pagePath: string; absolute: string; specPath: string } | { ok: false; error: string } {
  const value = String(slug ?? '').trim()
  if (!SLUG_OK.test(value)) return { ok: false, error: 'slug 只允许字母、数字与短横线，例如 html-result-report' }

  const root = resolve(String(cwd ?? ''))
  const absolute = resolve(root, HTML_RESULT_DIR, value, HTML_RESULT_PAGE)
  const rel = relative(root, absolute)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return { ok: false, error: '结果页必须落在工作区内：results/' + value + '/result.html' }
  }
  return {
    ok: true,
    pagePath: HTML_RESULT_DIR + '/' + value + '/' + HTML_RESULT_PAGE,
    absolute,
    specPath: resolve(root, HTML_RESULT_DIR, value, HTML_RESULT_SPEC),
  }
}

/**
 * @author ddj 2026年12月31号
 * @description: Check whether an existing page was produced by the generator.
 * @param path Absolute page path.
 * @returns Whether the page has the generated marker.
 */
async function generatedPage(path: string): Promise<boolean> {
  const text = await readFile(path, 'utf8').catch(() => '')
  return text.includes(HTML_RESULT_MARK)
}

//endregion

//region 生成入口

/**
 * @author ddj 2026年12月31号
 * @description: Validate a ResultSpec and render page HTML in memory.
 * @param spec Candidate ResultSpec.
 * @param cwd Workspace root used for source references.
 * @returns Rendered title and page HTML, or field errors.
 */
export function buildResult(spec: unknown, cwd: string, renderOptions: { nonce?: string; pagePath?: string } = {}): { ok: true; title: string; html: string } | { ok: false; errors: Array<{ path: string; message: string }> } {
  const verdict = checkResultSpec(spec)
  if (!verdict.ok) return { ok: false, errors: verdict.errors }

  const value = spec as Record<string, unknown>
  const html = renderResultPage(value, { cwd, ...renderOptions })
  return { ok: true, title: String(value.title ?? '结果'), html }
}

/**
 * @author ddj 2026年12月31号
 * @description: Generate and persist result.html plus its result.spec.json sidecar.
 * @param options Workspace, slug and spec.
 * @returns Paths, title and validation result.
 */
export async function writeResultPage(options: GenerateResultOptions): Promise<GeneratedResult> {
  const paths = pagePathsOf(options.cwd, options.slug)
  if (!paths.ok) return { ok: false, error: paths.error }

  const built = buildResult(options.spec, options.cwd, { nonce: randomUUID(), pagePath: paths.pagePath })
  if (!built.ok) return { ok: false, errors: built.errors, error: resultErrorText(built.errors) }

  if (await existsFile(paths.absolute)) {
    const replaceable = await generatedPage(paths.absolute)
    if (!replaceable && options.guardManual !== false) {
      return { ok: false, error: '已有手写结果页：' + paths.pagePath + '。生成器只覆盖带生成标记的页面，请保留手写页或换一个 slug。' }
    }
  }

  const serialized = JSON.stringify(options.spec, null, 2) + '\n'
  await mkdir(dirname(paths.absolute), { recursive: true })
  await writePlanRuntime(dirname(paths.absolute))
  await writeFile(paths.specPath, serialized, 'utf8')
  await writeFile(paths.absolute, built.html + '\n', 'utf8')
  return {
    ok: true,
    pagePath: paths.pagePath,
    absolutePath: paths.absolute,
    specPath: paths.specPath,
    title: built.title,
  }
}

//endregion
