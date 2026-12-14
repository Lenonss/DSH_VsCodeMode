/**
 * dsh-vscode-mode — 自动思考评分用的特征抽取（纯函数，宿主与设置页共用）。
 *
 * 只看两类输入：本轮用户说了什么、本轮工具动了什么。文件种类、语言、目录、技能与
 * MCP 都从工具参数里抽，不读文件内容、不读模型回复。脏输入一律按「没有信息」处理，
 * 不抛错——一条件文本不该把整轮请求带崩。
 * @author ddj 2026年12月14号
 */
import type { ToolSample } from './thinkingLevel.js'

// #region 形态

/** 一次决策的特征向量（打分时再归一，这里保留原始量便于排查）。 */
export interface ThinkFeatures {
  /** 本轮用户 prompt 字符数。 */
  promptChars: number
  /** 命中的意图（fix/build/debug/refactor/review/design/explain/lookup）。 */
  intents: string[]
  /** 并列要求数（列表项 + 「同时/另外」这类连接词）。 */
  demands: number
  /** 工具调用次数。 */
  toolCount: number
  /** 简单工具占比（0–1）。 */
  simpleRatio: number
  /** 写操作类调用次数。 */
  writeCount: number
  /** 命令/构建类调用次数。 */
  cmdCount: number
  /** 触及的扩展名（去重、小写）。 */
  fileKinds: string[]
  /** 触及的源码语言（去重）。 */
  languages: string[]
  /** 触及的目录根（去重，最多两项）。 */
  dirRoots: string[]
  /** 本轮加载的技能名（去重）。 */
  skills: string[]
  /** 本轮用到的 MCP 服务器（去重）。 */
  mcpServers: string[]
  /** MCP 调用里带写操作语义的次数。 */
  mcpWrites: number
  /** 失败的调用次数。 */
  failed: number
  /** 上下文占用（0–1；未知为 0）。 */
  contextRatio: number
  /** 轮次序号（首轮为 1）。 */
  turn: number
  /** 同一文件被重复编辑的次数。 */
  repeated: number
}

/** 特征输入。 */
export interface FeatureInput {
  /** 本轮用户 prompt（已截断）。 */
  prompt?: string
  /** 本轮工具调用（旧 → 新）。 */
  samples?: readonly ToolSample[]
  /** 上下文占用比例。 */
  contextRatio?: number
  /** 轮次序号。 */
  turn?: number
}

/** 一次调用在特征上的归属。 */
interface CallKind {
  simple: boolean
  write: boolean
  cmd: boolean
  failed: boolean
  skill: string
  mcp: string
  mcpWrite: boolean
}

// #endregion

// #region 常量

/** 便宜且确定的工具（与三档时代的白名单一致）。 */
const SIMPLE_TOOL_RE = /^(?:fs|bash|terminal|shell|pwsh|cmd|sh|read|list|search|write|grep|glob|edit|ls|cat|rm|mv|cp|touch|mkdir|pwd|head|tail|todo|job|skill|code|text)(?:_|$)/i

/** 工具命名空间前缀（插件家族包在工具名上的那一层）。 */
const TOOL_NS_RE = /^(?:ops_)+/i

/** 写操作类工具名。 */
const WRITE_TOOL_RE = /(?:^|_)(?:write|edit|apply|patch|create|delete|move|rename|replace)(?:_|$)/i

/** 命令/构建类工具名。 */
const CMD_TOOL_RE = /(?:^|_)(?:bash|pwsh|shell|terminal|cmd|exec|run|test|build|make)(?:_|$)/i

/** MCP 工具名的服务器段（`mcp__<server>__<tool>`）。 */
const MCP_RE = /^mcp__([A-Za-z0-9_-]+)__/i

/** MCP 工具名里的写操作语义。 */
const MCP_WRITE_RE = /(?:^|_)(?:create|write|update|delete|set|apply|manage|run|execute|add|remove)(?:_|$)/i

/** 带扩展名的路径（兼容 JSON 里的反斜杠转义与盘符冒号，先归一成斜杠再匹配）。 */
const PATH_RE = /[A-Za-z0-9_@$.:\-/]+\.(?:tsx|ts|jsx|js|cs|lua|py|go|rs|java|cpp|hpp|cc|hh|c|h|json|mdx|md|yaml|yml|toml|xml|ps1|sh|bat|asset|prefab|csproj|sln|sql|html|css|shader|hlsl|svg)\b/gi

/** 参数超过这个长度就不算「轻调用」。 */
const HEAVY_ARGS = 800

/** 扩展名 → 语言。 */
const LANG_OF: Readonly<Record<string, string>> = {
  cs: 'csharp', lua: 'lua', ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
  py: 'python', go: 'go', rs: 'rust', java: 'java', cpp: 'cpp', hpp: 'cpp', cc: 'cpp', hh: 'cpp',
  c: 'cpp', h: 'cpp', sql: 'sql', ps1: 'shell', sh: 'shell', bat: 'shell',
  html: 'web', css: 'web', shader: 'shader', hlsl: 'shader',
  csproj: 'project', sln: 'project', json: 'data', yaml: 'data', yml: 'data', toml: 'data', xml: 'data',
  md: 'doc', mdx: 'doc', asset: 'asset', prefab: 'asset', svg: 'asset',
}

/** 意图识别（顺序即优先级，命中即记）。 */
const INTENT_RULES: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: 'refactor', re: /重构|迁移|拆分|整理|改造|换成/i },
  { name: 'debug', re: /排查|调试|定位|复现|报错|异常|失败|崩溃/i },
  { name: 'fix', re: /修复|修一下|改一下|bug|修正|纠正/i },
  { name: 'build', re: /实现|新增|加一个|写一个|开发|支持|接入|加上/i },
  { name: 'review', re: /审查|复核|review|检查一下|评估|盘点/i },
  { name: 'design', re: /设计|方案|架构|计划|规划|怎么做/i },
  { name: 'explain', re: /解释|说明|为什么|什么是|原理|区别/i },
  { name: 'lookup', re: /查一下|找一下|搜索|看看|哪儿|哪里/i },
]

// #endregion

// #region 解析辅助

/**
 * 取参数文本（非字符串参数序列化后截断）。
 * @author ddj 2026年12月14号
 * @param value 参数原值
 * @returns 参数文本
 */
function argsTextOf(value: unknown): string {
  if (typeof value === 'string') return value.slice(0, 4000)
  if (value === undefined || value === null) return ''
  try {
    const text = JSON.stringify(value)
    return typeof text === 'string' ? text.slice(0, 4000) : ''
  } catch {
    return ''
  }
}

/**
 * 从参数里抽带扩展名的路径（去双反斜杠、去重、限 12 条）。
 * @author ddj 2026年12月14号
 * @param args 参数文本
 * @returns 归一化后的路径
 */
export function pathsOf(args: string): string[] {
  const text = args.replace(/\\\\/g, '/').replace(/\\/g, '/')
  const found = text.match(PATH_RE) ?? []
  const out: string[] = []
  for (const item of found) {
    const path = item.replace(/^["'.]+|["'.]+$/g, '')
    if (path !== '' && !out.includes(path) && out.length < 12) out.push(path)
  }
  return out
}

/**
 * 取扩展名（小写，无扩展名返回空串）。
 * @author ddj 2026年12月14号
 * @param path 路径
 * @returns 扩展名
 */
function kindOf(path: string): string {
  const match = /\.([A-Za-z0-9]+)$/.exec(path)
  return match === null ? '' : match[1].toLowerCase()
}

/**
 * 取目录根（前两段，便于识别跨包/跨目录）。
 * @author ddj 2026年12月14号
 * @param path 路径
 * @returns 目录根
 */
function rootOf(path: string): string {
  const parts = path.split('/').filter((part) => part !== '')
  if (parts.length <= 1) return ''
  const depth = /^[A-Za-z]:$/.test(parts[0]) ? 3 : 2
  return parts.slice(0, depth).join('/')
}

// #endregion

// #region 单次调用归属

/**
 * 判定一次工具调用的形态。
 * @author ddj 2026年12月14号
 * @param sample 工具采样
 * @returns 归属
 */
function kindOfCall(sample: ToolSample): CallKind {
  const name = sample.name.replace(TOOL_NS_RE, '')
  const bare = name.replace(/^mcp__[A-Za-z0-9_-]+__/i, '')
  const mcp = MCP_RE.exec(name)
  const args = argsTextOf(sample.args)
  const skill = /^skill(?:_|$)/i.test(bare) ? skillNameOf(args) : ''
  return {
    simple: SIMPLE_TOOL_RE.test(bare) && sample.argsSize < HEAVY_ARGS,
    write: WRITE_TOOL_RE.test(bare),
    cmd: CMD_TOOL_RE.test(bare),
    failed: sample.failed === true,
    skill,
    mcp: mcp === null ? '' : mcp[1],
    mcpWrite: mcp !== null && MCP_WRITE_RE.test(bare),
  }
}

/**
 * 取技能名（`skill` 工具的参数里 name 字段）。
 * @author ddj 2026年12月14号
 * @param args 参数文本
 * @returns 技能名，取不到为空串
 */
function skillNameOf(args: string): string {
  const match = /"name"\s*:\s*"([^"]{1,60})"/.exec(args)
  return match === null ? '' : match[1]
}

// #endregion

// #region 聚合

/**
 * 意图识别（同一条 prompt 命中多种都记）。
 * @author ddj 2026年12月14号
 * @param prompt 用户 prompt
 * @returns 命中的意图名
 */
function intentsOf(prompt: string): string[] {
  return INTENT_RULES.filter((rule) => rule.re.test(prompt)).map((rule) => rule.name)
}

/**
 * 并列要求数：列表项 + 连接词，最多 6。
 * @author ddj 2026年12月14号
 * @param prompt 用户 prompt
 * @returns 数量
 */
function demandsOf(prompt: string): number {
  const markers = prompt.match(/(?:^|\n)\s*(?:[-*·]|\d+[.、)])\s+/g)?.length ?? 0
  const joins = prompt.match(/并且|同时|另外|还要|以及|然后/g)?.length ?? 0
  return Math.min(6, markers + joins)
}

/**
 * 汇总工具样本（一次遍历收齐所有计数与集合）。
 * @author ddj 2026年12月14号
 * @param samples 工具采样
 * @returns 部分特征
 */
function sampleFeatures(samples: readonly ToolSample[]): Partial<ThinkFeatures> & { paths: string[] } {
  const kinds = new Set<string>()
  const langs = new Set<string>()
  const roots = new Set<string>()
  const skills = new Set<string>()
  const servers = new Set<string>()
  const paths: string[] = []
  let simple = 0
  let writes = 0
  let cmds = 0
  let mcpWrites = 0
  let failed = 0

  for (const sample of samples) {
    const kind = kindOfCall(sample)
    if (kind.simple) simple += 1
    if (kind.write) writes += 1
    if (kind.cmd) cmds += 1
    if (kind.failed) failed += 1
    if (kind.skill !== '') skills.add(kind.skill)
    if (kind.mcp !== '') servers.add(kind.mcp)
    if (kind.mcpWrite) mcpWrites += 1
    for (const path of pathsOf(argsTextOf(sample.args))) {
      paths.push(path)
      const kindName = kindOf(path)
      if (kindName !== '') kinds.add(kindName)
      const lang = LANG_OF[kindName]
      if (lang !== undefined) langs.add(lang)
      const root = rootOf(path)
      if (root !== '') roots.add(root)
    }
  }

  return {
    paths,
    toolCount: samples.length,
    simpleRatio: samples.length === 0 ? 1 : simple / samples.length,
    writeCount: writes,
    cmdCount: cmds,
    mcpWrites,
    failed,
    fileKinds: [...kinds],
    languages: [...langs],
    dirRoots: [...roots].slice(0, 4),
    skills: [...skills],
    mcpServers: [...servers],
  }
}

/**
 * 一次决策的完整特征。
 * @author ddj 2026年12月14号
 * @param input 输入（prompt / 工具采样 / 上下文 / 轮次）
 * @returns 特征向量
 */
export function featuresOf(input: FeatureInput): ThinkFeatures {
  const prompt = typeof input.prompt === 'string' ? input.prompt : ''
  const samples = input.samples ?? []
  const stats = sampleFeatures(samples)
  const unique = new Set(stats.paths).size
  return {
    promptChars: prompt.length,
    intents: intentsOf(prompt),
    demands: demandsOf(prompt),
    toolCount: stats.toolCount ?? 0,
    simpleRatio: stats.simpleRatio ?? 1,
    writeCount: stats.writeCount ?? 0,
    cmdCount: stats.cmdCount ?? 0,
    fileKinds: stats.fileKinds ?? [],
    languages: stats.languages ?? [],
    dirRoots: stats.dirRoots ?? [],
    skills: stats.skills ?? [],
    mcpServers: stats.mcpServers ?? [],
    mcpWrites: stats.mcpWrites ?? 0,
    failed: stats.failed ?? 0,
    contextRatio: ratioOf(input.contextRatio),
    turn: Math.max(1, Math.round(Number(input.turn ?? 1))),
    repeated: Math.max(0, stats.paths.length - unique),
  }
}

/**
 * 归一上下文占用比例（越界夹到 0–1）。
 * @author ddj 2026年12月14号
 * @param value 原始比例
 * @returns 0–1
 */
function ratioOf(value: unknown): number {
  const ratio = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(ratio) || ratio <= 0) return 0
  return Math.min(1, ratio)
}

// #endregion
