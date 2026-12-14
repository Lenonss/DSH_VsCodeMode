/**
 * dsh-vscode-mode host — bundle 预设的用户层覆盖自检（只读，只告警）。
 *
 * 背景：profile 用户层按 entry id 覆盖 bundle 预设时，config 是**整段替换**。
 * 桌面端宿主还只有 @deepseek-ai/dsh-tool-office 时，用户手工把预设复制进用户层
 * 再把 office 行改回旧名；宿主改名 document 之后这份副本就成了过期声明——那一行
 * 导入失败，整条 claude-code 预设被判 invalid，新建会话直接报
 * 「tool-document (@deepseek-ai/dsh-tool-office): never started」。
 * 本插件自己的条目不受影响、照常启动，所以装配期做一次只读自检，把
 * 「你的覆盖过期了 / 怎么删」写成一条中文告警，别让用户只看到那句 never started。
 *
 * 判定口径：覆盖块里 name: 引用的 Office 包名，与本包随宿主声明的那一代不一致即为过期。
 * 不去探测「宿主装了哪个包」：桌面端 profile 的 node_modules 只有插件自身的依赖，
 * 宿主包在 app.asar 里，从插件位置 resolve 必然失败，会把正常环境误报成过期。
 *
 * 只读：任何路径下都不改写用户配置。
 * @author ddj 2026年12月14号
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findProfileDir } from './devForm.js'
import { log } from './log.js'
import type { Ctx } from './store.js'

// --region 常量
/** 预设的 bundle loader 条目 id：用户层做 id 定向覆盖时用的是同一个 id。 */
export const PRESET_ENTRY_ID = 'preset-claude-code'
/**
 * 宿主历代 Office 工具包名（改名前后都认）。
 * 判定只看「与随包声明是否同一代」，不判断宿主实际装了哪个，理由见文件头。
 */
export const OFFICE_NAMES: readonly string[] = ['@deepseek-ai/dsh-tool-document', '@deepseek-ai/dsh-tool-office']
/** patch 文件名（profile 用户层与本包 bundle 同名）。 */
export const PATCH_FILE = 'cordis.patch.yml'
/** 条目起始行：`- id: xxx`（可带引号，允许行尾注释）。 */
const ENTRY_LINE = /^([ \t]*)-[ \t]+id:[ \t]*['"]?([^'"\s#]+)/
/** name 字段行：`name: xxx`（可带引号，允许行尾注释）。 */
const NAME_LINE = /^[ \t]*(?:-[ \t]+)?name:[ \t]*['"]?([^'"\s#]+)/
// --endregion

// --region 纯文本解析
/**
 * 本包随发布的 bundle patch 路径（打包后 lib/ 的上一级，即包根）。
 * @author ddj 2026年12月14号
 * @param moduleUrl 模块 URL（缺省 import.meta.url；测试可注入）
 * @returns bundle patch 绝对路径
 */
export function bundlePatchPath(moduleUrl: string = import.meta.url): string {
  return join(dirname(fileURLToPath(moduleUrl)), '..', PATCH_FILE)
}

/**
 * 取 patch 文本里 id 为 preset-claude-code 的条目块原文。
 * 兼容两种写法：顶层 id 定向覆盖（`- id: preset-claude-code`）与 insert 内嵌写法；
 * 块从该行起，到下一个同级或更外层的内容行为止（空行与注释行不算边界）。
 * 只做文本定位，不解析 YAML——自检只需要「这一块里写了什么名」。
 * @author ddj 2026年12月14号
 * @param text patch 文件全文
 * @returns 命中的条目块（无命中返回空数组）
 */
export function presetBlocksOf(text: string): string[] {
  const lines = text.split(/\r?\n/)
  const blocks: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const match = ENTRY_LINE.exec(lines[i])
    if (!match || match[2] !== PRESET_ENTRY_ID) continue

    const indent = match[1].length
    let end = lines.length
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j]
      const trimmed = line.trimStart()
      if (!trimmed || trimmed.startsWith('#')) continue
      if (line.length - trimmed.length <= indent) {
        end = j
        break
      }
    }

    blocks.push(lines.slice(i, end).join('\n'))
    i = end - 1
  }
  return blocks
}

/**
 * 块内 name: 引用的 Office 包名（去重保序）。
 * 注释行（被注释掉的旧行、解释性注记）与其它字段一律忽略，避免把说明文字当成声明。
 * @author ddj 2026年12月14号
 * @param block 条目块原文
 * @returns 命中的 Office 包名
 */
export function presetOfficeRefs(block: string): string[] {
  const found: string[] = []
  for (const line of block.split(/\r?\n/)) {
    if (line.trimStart().startsWith('#')) continue

    const match = NAME_LINE.exec(line)
    if (!match || !OFFICE_NAMES.includes(match[1])) continue
    if (!found.includes(match[1])) found.push(match[1])
  }
  return found
}

/**
 * 从 patch 文本取 Office 声明（本包自己的 patch 用它得到「当前宿主那一代」）。
 * @author ddj 2026年12月14号
 * @param text patch 文件全文
 * @returns 该文件为预设声明的 Office 包名
 */
export function declaredOffices(text: string): string[] {
  return presetOfficeRefs(presetBlocksOf(text).join('\n'))
}
// --endregion

// --region 过期判定与告警文案
/**
 * 用户层覆盖过期时给出可执行告警；无需告警返回 null。
 * 「过期」= 覆盖块引用了与随包声明不同代的 Office 包名（旧副本从别的宿主版本抄来）。
 * @author ddj 2026年12月14号
 * @param text profile 用户层 patch 全文
 * @param declared 本包随宿主声明的 Office 包名（读不到时传空，判定直接跳过）
 * @param patchPath 用户层 patch 路径（写进告警，便于用户定位）
 * @returns 中文告警文案，或 null
 */
export function presetStaleNotice(text: string, declared: readonly string[], patchPath: string): string | null {
  if (!declared.length) return null

  const refs = presetOfficeRefs(presetBlocksOf(text).join('\n'))
  const stale = refs.filter((name) => !declared.includes(name))
  if (!stale.length) return null

  return 'profile 用户层覆盖了 bundle 自带预设：' + patchPath + ' 里 id 为 ' + PRESET_ENTRY_ID
    + ' 的条目引用了 ' + stale.join('、') + '，而本包在当前宿主上声明的是 ' + declared.join('、') + '。'
    + '这份覆盖会整段替换预设 config，过期副本会让整条 claude-code 预设被判为 invalid，新建会话报「never started」。'
    + '修复：删掉该文件中 id 为 ' + PRESET_ENTRY_ID + ' 的整段条目后重启 DSH；'
    + '不要去改覆盖里的包名——本包声明已跟随宿主，改副本只会继续腐化。插件不会修改你的配置。'
}
// --endregion

// --region 装配期自检
/**
 * 读文本文件；不存在或不可读一律按「没有这一层」处理（自检不该因读盘失败变噪声）。
 * @author ddj 2026年12月14号
 * @param file 文件绝对路径
 * @returns 文件内容，或 undefined
 */
function readIfExists(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

/**
 * 启动自检：用户层存在过期预设覆盖时告警（只读，绝不修改用户配置）。
 * 定位不到 profile、读不到本包 patch、用户层没有该条目——三种情况都静默跳过。
 * @author ddj 2026年12月14号
 * @param ctx Host context.
 * @returns 无
 */
export function auditPresetUser(ctx: Ctx): void {
  const dir = findProfileDir(ctx)
  if (!dir) {
    log.debug('预设自检跳过：未定位到当前 profile')
    return
  }

  const ownText = readIfExists(bundlePatchPath())
  const declared = ownText === undefined ? [] : declaredOffices(ownText)
  if (!declared.length) {
    log.debug('预设自检跳过：读不到本包 cordis.patch.yml 的 Office 声明')
    return
  }

  const patchPath = join(dir, PATCH_FILE)
  const userText = readIfExists(patchPath)
  if (userText === undefined) return

  const notice = presetStaleNotice(userText, declared, patchPath)
  if (notice) log.warn(notice)
}
// --endregion
