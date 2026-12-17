/**
 * dsh-vscode-mode host — HTML 计划的原计划文件守卫。
 *
 * 规则：一轮 HTML 计划里，只要原计划文件还在，修改计划就必须原地改它并沿用同一路径提交；
 * 只有原文件确实丢失，才允许生成新的计划页。判定放这里，页面骨架工具与退出工具共用。
 * @author ddj 2026年12月17号
 */
import { stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import { planPagePathOf } from './shared/htmlPlanMode.js'
import { htmlPlanStateOf, setHtmlPlanPage } from './htmlPlanState.js'

//region 路径归一

/**
 * 统一成正斜杠。
 * @author ddj 2026年12月17号
 * @param path 原始路径
 * @returns 正斜杠路径
 */
function slashPath(path: string): string {
  return path.replace(/\\/g, '/')
}

/**
 * 比较用的路径键：Windows 盘符与 UNC 路径忽略大小写，去掉尾斜杠。
 * @author ddj 2026年12月17号
 * @param path 路径
 * @returns 归一后的路径键
 */
function pathKeyOf(path: string): string {
  const value = slashPath(path).replace(/\/+$/, '')
  return /^(?:[a-z]:\/|\/\/)/i.test(value) ? value.toLowerCase() : value
}

/**
 * 把声明路径解析成绝对路径（正斜杠）。
 * @author ddj 2026年12月17号
 * @param cwd 工作区绝对路径
 * @param pagePath 相对或绝对路径
 * @returns 绝对路径；空输入返回 null
 */
export function resolvePagePath(cwd: string, pagePath: string): string | null {
  const raw = String(pagePath ?? '').trim()
  if (!raw) return null
  return slashPath(resolve(resolve(cwd), raw))
}

/**
 * 两个绝对路径是否指向同一文件。
 * @author ddj 2026年12月17号
 * @param left 绝对路径
 * @param right 绝对路径
 * @returns 是否同一文件
 */
export function samePlanPath(left: string | null, right: string | null): boolean {
  return left !== null && right !== null && pathKeyOf(left) === pathKeyOf(right)
}

/**
 * 文件确实存在时返回绝对路径。
 * @author ddj 2026年12月17号
 * @param cwd 工作区
 * @param pagePath 页面路径
 * @returns 绝对路径；不存在或不是普通文件时 null
 */
export async function existingPlanFile(cwd: string, pagePath: string): Promise<string | null> {
  const absolute = resolvePagePath(cwd, pagePath)
  if (!absolute) return null
  const info = await stat(absolute).catch(() => null)
  return info?.isFile() === true ? absolute : null
}

/**
 * 绝对路径相对工作区的声明路径。
 * @author ddj 2026年12月17号
 * @param cwd 工作区
 * @param absolute 绝对路径
 * @returns 正斜杠相对路径；在工作区外时 null
 */
export function workspacePlanPath(cwd: string, absolute: string): string | null {
  if (!absolute) return null
  const rel = slashPath(relative(resolve(cwd), resolve(absolute)))
  if (!rel || rel === '..' || rel.startsWith('../') || isAbsolute(rel)) return null
  return rel
}

//endregion

//region 判定与登记

/** 提交校验结果。 */
export interface PlanSubmissionGuard {
  /** 是否允许提交。 */
  ok: boolean
  /** 本次提交后登记为原计划文件的相对路径（没有页面时不带）。 */
  page?: string
  /** 拒绝原因（ok=false 时给模型看）。 */
  error?: string
}

/**
 * 校验一次计划提交声明的页面，并给出要登记的原计划文件。
 * @author ddj 2026年12月17号
 * @param cwd 会话工作区
 * @param original 已登记的原计划文件（相对工作区，可空）
 * @param declared 本次计划正文声明的页面（可空）
 * @returns 判定结果
 */
export async function judgeSubmission(
  cwd: string,
  original: string | undefined,
  declared: string | null,
): Promise<PlanSubmissionGuard> {
  const root = resolve(cwd)
  const originalAlive = original ? await existingPlanFile(root, original) : null
  if (originalAlive) {
    const kept = workspacePlanPath(root, originalAlive) ?? slashPath(String(original))
    const declaredAbs = declared ? resolvePagePath(root, declared) : null
    if (!samePlanPath(originalAlive, declaredAbs)) {
      return {
        ok: false,
        error: '原计划文件仍存在：' + kept + '。修改计划必须直接改这一页，并在计划正文单独一行写'
          + '「HTML 计划页：' + kept + '」；只有原计划文件丢失后才允许生成新的计划页。',
      }
    }
    return { ok: true, page: kept }
  }

  const declaredAlive = declared ? await existingPlanFile(root, declared) : null
  if (!declaredAlive) return { ok: true }
  const page = workspacePlanPath(root, declaredAlive)
  if (!page) return { ok: false, error: 'HTML 计划页必须位于会话工作区内：' + String(declared) }
  return { ok: true, page }
}

/**
 * 退出工具提交前的守卫：原页存在时拒绝换路径，通过后登记本次的原计划文件。
 * @author ddj 2026年12月17号
 * @param cwd 会话工作区
 * @param sessionId 会话 id
 * @param plan 本次提交的计划正文
 * @returns 无；被守卫拒绝时抛错（错误文案直接给模型）
 */
export async function claimPlanPage(cwd: string, sessionId: string, plan: string): Promise<void> {
  const declared = planPagePathOf(plan)
  const original = sessionId ? htmlPlanStateOf(sessionId)?.page : undefined
  const verdict = await judgeSubmission(cwd, original, declared)
  if (!verdict.ok) throw new Error(verdict.error ?? '原计划文件校验失败')
  if (sessionId && verdict.page && verdict.page !== original) setHtmlPlanPage(sessionId, verdict.page)
}

//endregion
