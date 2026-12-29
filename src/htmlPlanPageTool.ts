/**
 * dsh-vscode-mode host — `html_plan_page` 工具：用技能模板铺一页作者页骨架。
 *
 * HTML 计划模式里模型只往 `<main>` 写 doc-* 内容，外壳由插件在打包时统一套用。
 * 工具只读技能目录里的模板、只写工作区 `plans/<slug>/plan.html`，不碰别的文件。
 * @author ddj 2026年11月27号
 */
import { mkdir, readFile, stat } from 'node:fs/promises'
import { writeFile } from './hostWrite.js'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { loadHostModule } from './hostImport.js'
import { log } from './log.js'
import { escapeHtml, planSkillFile, writePlanRuntime, PLAN_SKELETON_FILE } from './planPageShell.js'
import { existingPlanFile, samePlanPath, workspacePlanPath } from './htmlPlanPageGuard.js'
import { htmlPlanStateOf, sessionIdOf } from './htmlPlanState.js'
import { generatePlanPage } from './planGenerator.js'
import type { Ctx } from './store.js'

//region 常量与类型

/** 工具名。 */
export const PLAN_PAGE_TOOL = 'html_plan_page'

/** 计划目录名：只允许小写字母、数字与短横线，避免路径穿越。 */
const SLUG_OK = /^[a-z0-9][a-z0-9-]*$/i

/** 骨架里的标题槽位。 */
const TITLE_SLOT = /\{\{title\}\}/g

/** 工具参数。 */
interface PlanPageArgs {
  slug?: unknown
  title?: unknown
  overwrite?: unknown
  /** Structured plan data; when present the generator owns the page HTML. */
  spec?: unknown
}

/** 工具执行上下文里本工具关心的字段。 */
interface PlanPageExec {
  agent?: { session?: { id?: string } }
  signal?: AbortSignal
}

/** 生成选项。 */
export interface PlanPageScaffold {
  /** 会话工作区绝对路径。 */
  cwd: string
  /** 计划目录名（小写 kebab-case）。 */
  slug: string
  /** 标题（可空，空时用「计划」）。 */
  title?: string
  /** 已存在时是否覆盖。 */
  overwrite?: boolean
  /** 本轮已登记的原计划文件（相对工作区）；它还存在时只能原地改，不能换路径新建。 */
  original?: string
}

/** 工具回执。 */
export interface PlanPageToolResult {
  ok: boolean
  /** 相对工作区的页面路径。 */
  pagePath?: string
  /** 绝对路径。 */
  absolutePath?: string
  /** 页面本来就在，没有覆盖。 */
  existing?: boolean
  /** 给模型的下一步提示。 */
  hint?: string
  error?: string
  /** Generated source data path (when spec was provided). */
  specPath?: string
  /** Field-specific validation errors (when spec is invalid). */
  errors?: Array<{ path: string; message: string }>
}

/** 会话 → 工作区（与 edit_note 共用同一解析器）。 */
export type CwdOf = (session: unknown) => string | null

//endregion

//region 骨架生成

/**
 * 判断文件是否存在且是普通文件。
 * @author ddj 2026年11月27号
 * @param path 绝对路径
 * @returns 是否存在
 */
async function existsOf(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => null)
  return info?.isFile() === true
}

/**
 * 把模板里的标题槽位换成给定标题（转义后写入）。
 * @author ddj 2026年11月27号
 * @param template 模板原文
 * @param title 标题（可空）
 * @returns 页面文本
 */
export function skeletonText(template: string, title: string): string {
  const text = String(title ?? '').trim() || '计划'
  return String(template ?? '').replace(TITLE_SLOT, escapeHtml(text))
}

/**
 * 按模板写一页作者页骨架；目标目录不存在时创建，已存在且未要求覆盖时原样保留。
 * @author ddj 2026年11月27号
 * @param options 生成选项
 * @returns 工具回执
 */
export async function writePlanSkeleton(options: PlanPageScaffold): Promise<PlanPageToolResult> {
  const slug = String(options.slug ?? '').trim()
  if (!SLUG_OK.test(slug)) return { ok: false, error: 'slug 只允许字母、数字与短横线，例如 dream-duel-offline-tip' }

  const cwd = resolve(String(options.cwd ?? ''))
  const absolute = resolve(cwd, 'plans', slug, 'plan.html')
  const inside = relative(cwd, absolute)
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) {
    return { ok: false, error: '计划页必须落在工作区内：plans/' + slug + '/plan.html' }
  }
  const pagePath = 'plans/' + slug + '/plan.html'

  // 原计划文件还在：只允许原地改，工具把任何新 slug 都指回原路径，也不允许 overwrite 清空前文。
  const original = String(options.original ?? '').trim()
  if (original) {
    const alive = await existingPlanFile(cwd, original)
    if (alive) {
      const keptPath = workspacePlanPath(cwd, alive) ?? original
      if (!samePlanPath(alive, absolute)) {
        return {
          ok: true,
          pagePath: keptPath,
          absolutePath: alive,
          existing: true,
          hint: '原计划文件仍存在：' + keptPath + '。修改计划必须直接改这份原文件，不得新建页面：请改 <main> 里的 doc-* 内容，之后用原路径「HTML 计划页：' + keptPath + '」提交；只有原计划文件丢失后才允许生成新的计划文件。',
        }
      }
      return {
        ok: true,
        pagePath: keptPath,
        absolutePath: alive,
        existing: true,
        hint: '原计划文件已存在且受保护，没有覆盖：' + keptPath + '。直接改 <main> 里的 doc-* 内容（不要传 overwrite 重建）；现有代码用 <doc-code src=… lines=…>，文案用 <doc-text src=… section=…>，只写位置不抄正文。',
      }
    }
  }

  if (!options.overwrite && await existsOf(absolute)) {
    return {
      ok: true,
      pagePath,
      absolutePath: absolute,
      existing: true,
      hint: '页面已存在，没有覆盖：' + pagePath + '。直接改 <main> 里的 doc-* 内容；现有代码用 <doc-code src=… lines=…>，文案用 <doc-text src=… section=…>，只写位置不抄正文；要重建骨架传 overwrite=true。',
    }
  }

  const template = await readFile(planSkillFile(PLAN_SKELETON_FILE), 'utf8').catch(() => '')
  if (!template.trim()) return { ok: false, error: '技能模板缺失：' + PLAN_SKELETON_FILE }

  await mkdir(dirname(absolute), { recursive: true })
  await writePlanRuntime(dirname(absolute))
  await writeFile(absolute, skeletonText(template, options.title ?? ''), 'utf8')
  return {
    ok: true,
    pagePath,
    absolutePath: absolute,
    hint: '骨架已生成：' + pagePath + '。只改 <main> 里的 doc-* 内容（外壳由插件统一套用）；'
      + '现有代码用 <doc-code src=… lines=…>，文案用 <doc-text src=… section=…>，只写位置不抄正文。'
      + '写完后由主 Agent 提交：正文单独一行写「HTML 计划页：' + pagePath + '」，再调 exit_html_plan_mode。',
  }
}

//endregion

//region 工具装配

/**
 * 构造工具定义（defineTool 入参）。
 * @author ddj 2026年11月27号
 * @param cwdOf 会话工作区解析
 * @returns 工具定义参数
 */
export function planPageToolOptions(cwdOf: CwdOf) {
  /**
   * 生成骨架；非法输入与写盘失败都返回可读原因，不抛错。
   * @author ddj 2026年11月27号
   * @param args 模型参数
   * @param exec 执行上下文
   * @returns 工具回执
   */
  async function execute(args: PlanPageArgs, exec: PlanPageExec): Promise<PlanPageToolResult> {
    if (exec.signal?.aborted) return { ok: false, error: '骨架生成已取消' }
    const slug = typeof args?.slug === 'string' ? args.slug.trim() : ''
    if (!slug) return { ok: false, error: 'slug 必须是非空的小写标识，例如 dream-duel-offline-tip' }

    const cwd = cwdOf(exec.agent?.session)
    if (!cwd) return { ok: false, error: '计划页需要所属会话的工作区' }

    const title = typeof args.title === 'string' && args.title.trim() ? args.title : undefined
    const original = htmlPlanStateOf(sessionIdOf(exec.agent?.session))?.page
    if (args.spec !== undefined) {
      const target = 'plans/' + slug + '/plan.html'
      if (original) {
        const alive = await existingPlanFile(cwd, original)
        if (alive) {
          const kept = workspacePlanPath(cwd, alive) ?? original
          if (kept.toLowerCase() !== target.toLowerCase()) {
            return { ok: false, error: '原计划文件仍存在：' + kept + '。修改计划必须沿用原 slug 重新生成同一页面，不得新建页面。' }
          }
        }
      }
      const generated = await generatePlanPage({ cwd, slug, spec: args.spec })
      if (!generated.ok) return { ok: false, error: generated.error ?? '计划页生成失败', errors: generated.errors }
      return {
        ok: true,
        pagePath: generated.pagePath,
        absolutePath: generated.absolutePath,
        specPath: generated.specPath,
        hint: '已按 PlanSpec 生成：' + String(generated.pagePath) + '。改计划时修改 spec 后重新调用即可；页面打开时自动打包。',
      }
    }

    return writePlanSkeleton({
      cwd,
      slug,
      ...(title ? { title } : {}),
      overwrite: args.overwrite === true,
      ...(original ? { original } : {}),
    })
  }
  /** @author ddj 2026年11月27号 @param _args 参数 @param result 回执 @returns 模型可见 JSON 文本 */
  function render(_args: PlanPageArgs, result: PlanPageToolResult) {
    return [{ type: 'text', text: JSON.stringify(result) }]
  }

  return {
    name: PLAN_PAGE_TOOL,
    description: 'Generate or scaffold the HTML plan page at plans/<slug>/plan.html. Primary path: pass a PlanSpec object in spec; '
      + 'the generator validates it, writes plan.spec.json and plan.html with the shared plan layout, and a rewritten spec replaces only '
      + 'a generated page. Source references are resolved from the workspace. Without spec it falls back to the legacy blank skeleton. '
      + 'Never overwrites a hand-authored page; an existing original page must keep the same slug.',
    parameters: {
      slug: { type: 'string', required: true, description: 'Lowercase kebab-case plan slug, e.g. dream-duel-offline-tip; decides plans/<slug>/plan.html.' },
      title: { type: 'string', description: 'Optional plan title used in <title> and the h1 when scaffolding without spec; defaults to 计划.' },
      overwrite: { type: 'boolean', description: 'Legacy skeleton mode only: rewrite an existing plan.html from the template. Default false.' },
      spec: { type: 'object', additionalProperties: true, description: 'PlanSpec v1: title, gains, claims (claim/blocks/decisions/children), optional why/summary/changes/shared/scope. Preferred generation input.' },
    },
    output: { schema: { type: 'json' }, render },
    isConcurrencySafe: false,
    execute,
  }
}

/**
 * 注册工具；宿主缺少工具服务时静默跳过，不影响其余功能。
 * @author ddj 2026年11月27号
 * @param ctx Host 插件上下文
 * @param cwdOf 会话工作区解析
 * @returns 无
 */
export async function installPlanPageTool(ctx: Ctx, cwdOf: CwdOf): Promise<void> {
  let module: { defineTool: (options: unknown) => unknown }
  try {
    module = await loadHostModule('@deepseek-ai/dsh-tools') as { defineTool: (options: unknown) => unknown }
  } catch {
    log.warn(PLAN_PAGE_TOOL + ' 未注册：无法从宿主加载 @deepseek-ai/dsh-tools')
    return
  }
  const definition = module.defineTool(planPageToolOptions(cwdOf))
  /** @author ddj 2026年11月27号 @returns 注册释放器 */
  function install(): () => void {
    const tools = ctx.get('tools') as { register?: (item: unknown) => () => void } | undefined
    if (!tools || typeof tools.register !== 'function') {
      log.warn(PLAN_PAGE_TOOL + ' 未注册：宿主没有 tools 服务')
      return () => {}
    }
    return tools.register(definition)
  }
  ctx.effect(install, 'vscode-mode:plan-page-tool')
}

//endregion
