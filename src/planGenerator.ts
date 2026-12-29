/**
 * dsh-vscode-mode host — structured PlanSpec page generator.
 *
 * The runtime module owns validation and rendering; this host wrapper handles
 * workspace paths, generated-page ownership and file side effects.
 * @author ddj 2026年12月28号
 */
import { mkdir, readFile, stat } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { writeFile } from './hostWrite.js'
import { writePlanRuntime } from './planPageShell.js'
import { renderSpecPage } from '../skills/dsh-vscodemode-html-plan/runtime/generate-plan.mjs'
import {
  specToMarkdown,
  submissionMarkdown,
  validatePlanSpec,
  type PlanSpecIssue,
} from '../skills/dsh-vscodemode-html-plan/runtime/spec-markdown.mjs'

//region 类型

/** Generated plan result returned to tools. */
export interface GeneratedPlan {
  ok: boolean
  pagePath?: string
  absolutePath?: string
  specPath?: string
  title?: string
  markdown?: string
  errors?: PlanSpecIssue[]
  error?: string
}

/** Options for generating one plan page. */
export interface GeneratePlanOptions {
  cwd: string
  slug: string
  spec: unknown
  /** Keep an existing hand-authored page untouched. Defaults to true. */
  guardManual?: boolean
}

const SLUG_OK = /^[a-z0-9][a-z0-9-]*$/i
const GENERATED_MARK = /data-plan-generated=["']1["']/i

//endregion

//region 路径与写入

/**
 * @author ddj 2026年12月28号
 * @description: Check whether a path exists as a regular file.
 * @param path Absolute file path.
 * @returns Whether the file exists.
 */
async function existsFile(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => null)
  return info?.isFile() === true
}

/**
 * @author ddj 2026年12月28号
 * @description: Validate slug and resolve the workspace page path.
 * @param cwd Workspace root.
 * @param slug Plan slug.
 * @returns Path parts or an error.
 */
function pagePathsOf(cwd: string, slug: string): { ok: true; pagePath: string; absolute: string; specPath: string } | { ok: false; error: string } {
  const value = String(slug ?? '').trim()
  if (!SLUG_OK.test(value)) return { ok: false, error: 'slug 只允许字母、数字与短横线，例如 html-plan-generator' }

  const root = resolve(String(cwd ?? ''))
  const absolute = resolve(root, 'plans', value, 'plan.html')
  const rel = relative(root, absolute)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return { ok: false, error: '计划页必须落在工作区内：plans/' + value + '/plan.html' }
  }
  return {
    ok: true,
    pagePath: 'plans/' + value + '/plan.html',
    absolute,
    specPath: resolve(root, 'plans', value, 'plan.spec.json'),
  }
}

/**
 * @author ddj 2026年12月28号
 * @description: Check whether an existing page was produced by the generator.
 * @param path Absolute page path.
 * @returns Whether the page has the generated marker.
 */
async function generatedPage(path: string): Promise<boolean> {
  const text = await readFile(path, 'utf8').catch(() => '')
  return GENERATED_MARK.test(text)
}

//endregion

//region 生成入口

/**
 * @author ddj 2026年12月28号
 * @description: Validate a PlanSpec and render page + approval Markdown in memory.
 * @param spec Candidate PlanSpec.
 * @param cwd Workspace root used for source references.
 * @returns Rendered title, page HTML and Markdown, or field errors.
 */
export function buildPlan(spec: unknown, cwd: string): { ok: true; title: string; html: string; markdown: string } | { ok: false; errors: PlanSpecIssue[] } {
  const verdict = validatePlanSpec(spec)
  if (!verdict.ok) return { ok: false, errors: verdict.errors }

  const value = spec as Record<string, unknown>
  const html = renderSpecPage(value, { cwd })
  const markdown = specToMarkdown(value)
  return { ok: true, title: String(value.title ?? '计划'), html, markdown }
}

/**
 * @author ddj 2026年12月28号
 * @description: Generate and persist plan.html plus its plan.spec.json sidecar.
 * @param options Workspace, slug and spec.
 * @returns Paths, Markdown and validation result.
 */
export async function generatePlanPage(options: GeneratePlanOptions): Promise<GeneratedPlan> {
  const paths = pagePathsOf(options.cwd, options.slug)
  if (!paths.ok) return { ok: false, error: paths.error }

  const built = buildPlan(options.spec, options.cwd)
  if (!built.ok) return { ok: false, errors: built.errors, error: formatPlanErrors(built.errors) }

  if (await existsFile(paths.absolute)) {
    const replaceable = await generatedPage(paths.absolute)
    if (!replaceable && options.guardManual !== false) {
      return { ok: false, error: '已有手写计划页：' + paths.pagePath + '。生成器只覆盖带生成标记的页面，请保留手写页或换一个 slug。' }
    }
  }

  const serialized = JSON.stringify(options.spec, null, 2) + '\n'
  await mkdir(resolve(resolve(options.cwd), 'plans', String(options.slug).trim()), { recursive: true })
  await writePlanRuntime(dirname(paths.absolute))
  await writeFile(paths.specPath, serialized, 'utf8')
  await writeFile(paths.absolute, built.html + '\n', 'utf8')
  return {
    ok: true,
    pagePath: paths.pagePath,
    absolutePath: paths.absolute,
    specPath: paths.specPath,
    title: built.title,
    markdown: built.markdown,
  }
}

/**
 * @author ddj 2026年12月28号
 * @description: Format validation errors as one readable model-facing line.
 * @param errors Path-specific issues.
 * @returns Readable error text.
 */
export function formatPlanErrors(errors: readonly PlanSpecIssue[]): string {
  return 'PlanSpec 校验失败：' + errors.map((issue) => issue.path + ': ' + issue.message).join('；')
}

/**
 * @author ddj 2026年12月28号
 * @description: Generate a page for exit_html_plan_mode and append its declaration line.
 * @param options Workspace, slug and spec.
 * @returns Markdown plan containing the page declaration, or an error.
 */
export async function generateSubmission(options: GeneratePlanOptions): Promise<{ ok: true; plan: string; pagePath: string } | { ok: false; error: string; errors?: PlanSpecIssue[] }> {
  const result = await generatePlanPage(options)
  if (!result.ok || !result.pagePath) return { ok: false, error: result.error ?? '计划页生成失败', errors: result.errors }
  const plan = submissionMarkdown(options.spec as Record<string, unknown>, options.slug)
  return { ok: true, plan, pagePath: result.pagePath }
}

//endregion
