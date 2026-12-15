/**
 * dsh-vscode-mode shared — 语言服务器 RPC 契约（双面，禁 node/react）。
 * LSP 请求/响应的 JSON 载荷形状 + 纯函数辅助（Monaco↔LSP 坐标换算等）。
 * 只描述"过 RPC 的载荷"，宿主与语言服务器之间的帧级交互在 host 侧 src/lsp/ 内。
 * 作者 ddj 2026-08-27
 */

/** LSP Position（0-based：line 行号从 0，character UTF-16 列从 0）。 */
export interface LspPosition {
  line: number
  character: number
}

/** LSP Range（start/end 均 0-based，包含 start、排除 end）。 */
export interface LspRange {
  start: LspPosition
  end: LspPosition
}

/** LSP Location：uri 为 file:// 绝对路径；root 用于还原为工作区相对路径。 */
export interface LspLocation {
  uri: string
  range: LspRange
  root?: string
}

/** 跳转结果（definition 常返回 LocationLink，归一化为 targetUri + targetRange + 可选 originSelectionRange）。 */
export interface LspLocationLink {
  targetUri: string
  targetRange: LspRange
  targetSelectionRange: LspRange
  originSelectionRange?: LspRange
}

/** 归一化后的符号（documentSymbol/workspaceSymbol 统一形状）。kind 为 LSP SymbolKind 数值。 */
export interface LspSymbol {
  name: string
  kind: number
  range: LspRange
  selectionRange: LspRange
  detail?: string
  containerName?: string
  children?: LspSymbol[]
}

/** hover 内容（markdown/纯文本行数组）。 */
export interface LspHover {
  contents: string[]
  range?: LspRange
}

/** LSP semantic token 标准类型（host 归一化后，client 与 Monaco 共用）。 */
export const LSP_SEMANTIC_TOKEN_TYPES = [
  'namespace', 'type', 'class', 'enum', 'interface', 'struct', 'typeParameter',
  'parameter', 'variable', 'property', 'enumMember', 'event', 'function', 'method',
  'macro', 'label', 'comment', 'string', 'keyword', 'number', 'regexp', 'operator',
  'decorator',
] as const

/** LSP semantic token 标准修饰符（host 归一化后，client 与 Monaco 共用）。 */
export const LSP_SEMANTIC_TOKEN_MODIFIERS = [
  'declaration', 'definition', 'readonly', 'static', 'deprecated', 'abstract',
  'async', 'modification', 'documentation', 'defaultLibrary', 'global', 'local', 'mutable',
] as const

/** 归一化后的 LSP semanticTokens/full 结果（data 使用 LSP delta 编码）。 */
export interface LspSemanticTokens {
  data: number[]
  resultId?: string
}

/** 语义 token 解码后的绝对范围（LSP 0-based；type 为插件固定 legend 与 type 名）。 */
export interface LspSemanticTokenRange {
  start: LspPosition
  end: LspPosition
  type: string
  modifiers: number
}

/** 语义 token 中可作为"可导航标识符"的类型（ctrl+hover 下划线判定用）。 */
export const LSP_NAVIGABLE_TOKEN_TYPES: ReadonlySet<string> = new Set([
  'variable', 'parameter', 'property', 'function', 'method', 'class', 'enum',
  'struct', 'interface', 'namespace', 'typeParameter', 'enumMember', 'event', 'type',
])

/**
 * 语义 token 是否属于可导航标识符。
 * @author ddj 2026年09月02号
 * @param type 语义 token 类型名（插件固定 legend）
 * @returns 是否可导航
 */
export function isNavigableTokenType(type: string): boolean {
  return LSP_NAVIGABLE_TOKEN_TYPES.has(type)
}

/**
 * 解码 LSP delta 编码的语义 token 流为绝对范围数组。
 * @author ddj 2026年09月02号
 * @param data 5 元组 delta 流（host normalizeSemanticData 产物，类型索引对应固定 legend）
 * @param types 固定 legend 类型表（缺省 LSP_SEMANTIC_TOKEN_TYPES）
 * @returns 绝对范围列表（保持文档顺序）
 */
export function decodeSemanticTokens(
  data: number[],
  types: readonly string[] = LSP_SEMANTIC_TOKEN_TYPES,
): LspSemanticTokenRange[] {
  const out: LspSemanticTokenRange[] = []
  let line = 0
  let character = 0
  for (let i = 0; i + 4 < data.length; i += 5) {
    const deltaLine = data[i] ?? 0
    const deltaCharacter = data[i + 1] ?? 0
    const length = Math.max(0, data[i + 2] ?? 0)
    const typeIndex = data[i + 3] ?? 0
    const modifiers = data[i + 4] ?? 0
    line += deltaLine
    character = deltaLine === 0 ? character + deltaCharacter : deltaCharacter
    out.push({
      start: { line, character },
      end: { line, character: character + length },
      type: types[typeIndex] ?? 'variable',
      modifiers,
    })
  }
  return out
}

/**
 * LSP CompletionItemKind（协议 1-based）→ Monaco CompletionItemKind 枚举名（0-based）。
 *
 * 为什么按**名称**而不是编号直传：两侧枚举编号并不一致 —— LSP 2=Method，而 Monaco
 * 0=Method。若把协议编号当 Monaco 编号塞回去，草稿纸上的「只差一位」会变成全表错位
 * （属性显示成方法图标等）。用名称映射让两侧各自的编号在各自类型系统里解析，杜绝硬编码。
 * 索引 i 对应 LSP kind i（索引 0 占位，协议从 1 起）。
 * @author ddj 2026年09月22号
 */
export const LSP_COMPLETION_KIND_NAMES = [
  '', 'Text', 'Method', 'Function', 'Constructor', 'Field', 'Variable', 'Class',
  'Interface', 'Module', 'Property', 'Unit', 'Value', 'Enum', 'Keyword', 'Snippet',
  'Color', 'File', 'Reference', 'Folder', 'EnumMember', 'Constant', 'Struct',
  'Event', 'Operator', 'TypeParameter',
] as const

/** LSP InsertTextFormat：1=PlainText，2=Snippet。 */
export const LSP_INSERT_TEXT_FORMAT_SNIPPET = 2

/**
 * LSP 补全项文本编辑范围（单 range 或 insert/replace 双 range 形态）。
 * 两种形态由服务器任选，必须都能解析：只认一种会让另一家服务器的补全落点错位。
 */
export interface LspCompletionTextEdit {
  range?: LspRange
  insert?: LspRange
  replace?: LspRange
  newText: string
}

/** 归一化后的补全项（host 归一化；client 映射为 Monaco suggestion）。 */
export interface LspCompletionItem {
  label: string
  kind?: number            // LSP CompletionItemKind 原始编号（client 经名称表转 Monaco）
  detail?: string
  documentation?: string
  insertText?: string
  insertTextFormat?: number
  textEdit?: LspCompletionTextEdit
  additionalTextEdits?: Array<{ range: LspRange; newText: string }>
  sortText?: string
  filterText?: string
  preselect?: boolean
  commitCharacters?: string[]
  deprecated?: boolean
  data?: unknown           // 原样透传，completionItem/resolve 需回传
}

/** 归一化后的补全列表（incomplete：服务器要求按已输入内容重查）。 */
export interface LspCompletionList {
  items: LspCompletionItem[]
  incomplete: boolean
  truncated?: boolean
}

/** 签名帮助中的单个参数（label 可为字符串或 [start, end] 元组，原样透传）。 */
export interface LspParameterInformation {
  label: string | [number, number]
  documentation?: string
}

/** 归一化后的单个签名。 */
export interface LspSignatureInformation {
  label: string
  documentation?: string
  parameters: LspParameterInformation[]
  activeParameter?: number
}

/** 归一化后的签名帮助结果。 */
export interface LspSignatureHelp {
  signatures: LspSignatureInformation[]
  activeSignature: number
  activeParameter: number
}

/** LSP 服务器能力子集：本插件会用到的方法。 */
export interface LspServerCapabilities {
  definition: boolean
  declaration: boolean
  references: boolean
  documentSymbol: boolean
  workspaceSymbol: boolean
  hover: boolean
  semanticTokens: boolean
  completion: boolean
  completionResolve: boolean
  signatureHelp: boolean
  semanticTokenTypes?: string[]
  semanticTokenModifiers?: string[]
}

/** 服务器进程/会话状态。 */
export type LspServerPhase =
  | 'idle'        // 未启动（惰性）
  | 'starting'    // 启动中（initialize 握手）
  | 'ready'       // 就绪
  | 'indexing'    // 工作区索引中
  | 'unavailable' // 连续失败，停止自动重启
  | 'stopped'     // 已停止（禁用/卸载/会话结束）

/** 单条缺失环境需求（edrv.lsp.status.missingEnv 元素，仅含未满足项）。 */
export interface LspMissingEnv {
  id: string          // 需求标识（如 dotnet-runtime:10，同时是安装器键）
  label: string       // 显示名（如 '.NET 运行时 10.0'）
  detail?: string     // 说明（哪个服务器需要）
  installable: boolean // 支持一键安装
  manualUrl?: string  // 官网手动下载地址
  manualLabel?: string
}

/** 环境安装进行态（edrv.lsp.envState 载荷元素）。 */
export interface LspEnvInstallState {
  id: string
  phase: 'idle' | 'downloading' | 'extracting' | 'done' | 'failed'
  message?: string
}

/** 同语言检测到的候选服务器（candidates 元素；chosen 标记当前选用者）。 */
export interface LspCandidate {
  name: string      // 显示名（如 EmmyLua / LuaLS / Roslyn）
  version?: string  // 扩展清单版本
  path?: string     // 服务器入口路径（argv 比对用）
  chosen?: boolean  // 是否为当前解析选用的服务器
}

/** 单语言服务器状态（edrv.lsp.status 载荷元素）。 */
export interface LspServerStatus {
  languageId: string
  source: 'bundled' | 'extension' | 'discover' | 'manual' | 'none'
  phase: LspServerPhase
  version?: string
  reason?: string   // unavailable/不可用原因（缺 dotnet、找不到服务器等）
  progress?: number // LSP 工作区解析进度（0–100，未知时省略）
  progressMessage?: string
  root?: string     // 绑定工作区根（相对显示）
  providerName?: string // provider 名称（如 EmmyLua / LuaLS）
  missingEnv?: LspMissingEnv[] // 未满足的环境需求（无则省略）
  candidates?: LspCandidate[] // 同语言检测到的候选服务器（设置页展示用，无则省略）
}

/**
 * Monaco 位置（1-based lineNumber/column）→ LSP Position（0-based）。
 * @author ddj 2026年08月27号
 * @param lineNumber Monaco 行（≥1）
 * @param column Monaco 列（≥1）
 * @returns LSP 0-based position
 */
export function monoToLsp(lineNumber: number, column: number): LspPosition {
  return { line: Math.max(0, lineNumber - 1), character: Math.max(0, column - 1) }
}

/**
 * LSP Position（0-based）→ Monaco 位置（1-based）。
 * @author ddj 2026年08月27号
 * @param pos LSP position
 * @returns { lineNumber, column }（均 ≥1）
 */
export function lspToMono(pos: LspPosition): { lineNumber: number; column: number } {
  return { lineNumber: Math.max(1, pos.line + 1), column: Math.max(1, pos.character + 1) }
}

/** file:// URI → 路径（仅做规范化解码；Windows file:///C:/... 保留）。 */
export function fileUriToPath(uri: string): string {
  if (!uri) return ''
  const rest = uri.replace(/^file:\/\//, '')
  const decoded = decodeURIComponent(rest)
  return decoded.replace(/^\/([A-Za-z]:)/, '$1') // file:///C:/x → C:/x
}

/** 已装扩展信息（edrv.lsp.ext.list 载荷元素）。 */
export interface LspExtInfo {
  id: string        // publisher.name
  namespace: string
  name: string
  version: string
  displayName?: string
  description?: string
}

/** Open VSX 市场搜索结果项（edrv.lsp.ext.market 载荷元素）。 */
export interface LspMarketItem {
  namespace: string
  name: string
  id: string
  version: string
  displayName?: string
  description?: string
  download?: string
}

/** 有更新的已装扩展（edrv.lsp.ext.updates 载荷元素）。 */
export interface LspExtUpdate {
  id: string
  current: string
  latest: string
  displayName?: string
}
