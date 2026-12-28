// generate-plan.mjs — plan spec validation, markdown derivation and HTML rendering.
// One structured source drives both the plan page and the review text.
import { CONTENT_REF_PAGE_BYTES, resolveContentRef } from './content-ref.mjs';

//region 常量与基础值

const TONES = new Set(['info', 'warn', 'risk', 'ok', 'idea']);
const FLOW_TONES = new Set(['accent', 'green', 'amber', 'red', 'blue', 'purple', 'muted', 'ink']);
const FLOW_SHAPES = new Set(['box', 'pill', 'diamond', 'db', 'circle', 'note', 'hex', 'actor']);
const FRAMES = new Set(['none', 'browser', 'phone', 'desktop', 'terminal']);
const MAX_DEPTH = 3;
const MAX_KIDS = 5;

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/**
 * @author ddj 2026年12月28号
 * @description: Escape text for HTML content or attributes.
 * @param {unknown} text Raw text.
 * @returns {string} Escaped text.
 */
function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"]/g, (char) => ESCAPES[char] ?? char);
}

/**
 * @author ddj 2026年12月28号
 * @description: Render the small inline-markdown subset used by plans.
 * @param {unknown} text Inline text.
 * @returns {string} Safe HTML fragment.
 */
function renderInline(text) {
  const parts = String(text ?? '').split(/(`[^`]*`)/);
  return parts.map((part) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return '<code>' + escapeHtml(part.slice(1, -1)) + '</code>';
    }

    let html = escapeHtml(part);
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
    html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noreferrer noopener">$1</a>');
    return html;
  }).join('');
}

/**
 * @author ddj 2026年12月28号
 * @description: Strip inline-markdown markers from a label.
 * @param {unknown} text Inline text.
 * @returns {string} Plain text.
 */
function plainText(text) {
  return String(text ?? '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1$2')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .trim();
}

/**
 * @author ddj 2026年12月28号
 * @description: Build one HTML attribute when its value is present.
 * @param {string} name Attribute name.
 * @param {unknown} value Attribute value.
 * @returns {string} Attribute text or an empty string.
 */
function attrOf(name, value) {
  const text = value == null ? '' : String(value);
  return text ? ' ' + name + '="' + escapeHtml(text) + '"' : '';
}

/**
 * @author ddj 2026年12月28号
 * @description: Read a string value with a fallback.
 * @param {unknown} value Candidate value.
 * @param {string} fallback Default text.
 * @returns {string} Trimmed text.
 */
function textOf(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

//endregion

//region 字段校验

/**
 * @author ddj 2026年12月28号
 * @description: Record one validation error with a data path.
 * @param {Array<{path: string, message: string}>} errors Error list.
 * @param {string} path Data path.
 * @param {string} message Readable reason.
 * @returns {void}
 */
function addError(errors, path, message) {
  errors.push({ path, message });
}

/**
 * @author ddj 2026年12月28号
 * @description: Validate a flow block's node and grid references.
 * @param {Record<string, unknown>} block Flow block.
 * @param {string} path Data path.
 * @param {Array<{path: string, message: string}>} errors Error list.
 * @returns {void}
 */
function checkFlow(block, path, errors) {
  if (typeof block.dsl === 'string' && block.dsl.trim()) return;
  if (!Array.isArray(block.nodes) || !block.nodes.length) {
    addError(errors, path + '.nodes', 'flow 需要 nodes 数组或 dsl 字符串');
    return;
  }

  const ids = new Set();
  block.nodes.forEach((node, index) => {
    const nodePath = path + '.nodes[' + String(index) + ']';
    if (!node || typeof node !== 'object') { addError(errors, nodePath, '节点必须是对象'); return; }
    const id = textOf(node.id);
    if (!/^[\w.-]+$/.test(id)) addError(errors, nodePath + '.id', '节点 id 只允许字母、数字、点、下划线和短横线');
    else if (ids.has(id)) addError(errors, nodePath + '.id', '节点 id 重复：' + id);
    else ids.add(id);
    if (!textOf(node.label)) addError(errors, nodePath + '.label', '缺少节点标签');
    if (node.tone && !FLOW_TONES.has(node.tone)) addError(errors, nodePath + '.tone', '未知节点色调：' + String(node.tone));
    if (node.shape && !FLOW_SHAPES.has(node.shape)) addError(errors, nodePath + '.shape', '未知节点形状：' + String(node.shape));
  });

  if (!Array.isArray(block.edges)) { addError(errors, path + '.edges', 'flow 需要 edges 数组'); return; }
  block.edges.forEach((edge, index) => {
    const edgePath = path + '.edges[' + String(index) + ']';
    if (!edge || typeof edge !== 'object') { addError(errors, edgePath, '边必须是对象'); return; }
    if (!ids.has(edge.from)) addError(errors, edgePath + '.from', '边引用了不存在的节点：' + String(edge.from));
    if (!ids.has(edge.to)) addError(errors, edgePath + '.to', '边引用了不存在的节点：' + String(edge.to));
  });
}

/**
 * @author ddj 2026年12月28号
 * @description: Validate a machine block's states, transitions and initial state.
 * @param {Record<string, unknown>} block Machine block.
 * @param {string} path Data path.
 * @param {Array<{path: string, message: string}>} errors Error list.
 * @returns {void}
 */
function checkMachine(block, path, errors) {
  if (!Array.isArray(block.states) || !block.states.length) {
    addError(errors, path + '.states', 'machine 需要 states 数组');
    return;
  }

  const ids = new Set();
  block.states.forEach((state, index) => {
    const statePath = path + '.states[' + String(index) + ']';
    if (!state || typeof state !== 'object') { addError(errors, statePath, '状态必须是对象'); return; }
    const id = textOf(state.id);
    if (!/^[\w.-]+$/.test(id)) addError(errors, statePath + '.id', '状态 id 只允许字母、数字、点、下划线和短横线');
    else if (ids.has(id)) addError(errors, statePath + '.id', '状态 id 重复：' + id);
    else ids.add(id);
  });

  if (block.initial && !ids.has(block.initial)) addError(errors, path + '.initial', '初始状态不存在：' + String(block.initial));
  const events = Array.isArray(block.transitions) ? block.transitions : block.events;
  if (!Array.isArray(events) || !events.length) { addError(errors, path + '.transitions', 'machine 需要 transitions 数组'); return; }
  events.forEach((event, index) => {
    const eventPath = path + '.transitions[' + String(index) + ']';
    if (!event || typeof event !== 'object') { addError(errors, eventPath, '迁移必须是对象'); return; }
    if (!ids.has(event.from)) addError(errors, eventPath + '.from', '迁移引用了不存在的状态：' + String(event.from));
    if (!ids.has(event.to)) addError(errors, eventPath + '.to', '迁移引用了不存在的状态：' + String(event.to));
    if (!textOf(event.event)) addError(errors, eventPath + '.event', '缺少事件名');
  });
}

/**
 * @author ddj 2026年12月28号
 * @description: Validate one block and its nested fields.
 * @param {Record<string, unknown>} block Block data.
 * @param {string} path Data path.
 * @param {Array<{path: string, message: string}>} errors Error list.
 * @returns {void}
 */
function checkBlock(block, path, errors) {
  if (!block || typeof block !== 'object') { addError(errors, path, '块必须是对象'); return; }
  const type = textOf(block.type);
  if (!type) { addError(errors, path + '.type', '缺少块类型'); return; }

  if (type === 'paragraph' || type === 'quote' || type === 'note') {
    if (!textOf(block.text)) addError(errors, path + '.text', '缺少正文');
    if (type === 'note' && block.tone && !TONES.has(block.tone)) addError(errors, path + '.tone', '未知提示色调：' + String(block.tone));
    return;
  }
  if (type === 'list') {
    if (!Array.isArray(block.items) || !block.items.length) addError(errors, path + '.items', '列表需要 items');
    return;
  }
  if (type === 'code') {
    if (typeof block.code !== 'string' || !block.code.trim()) addError(errors, path + '.code', '代码块缺少 code');
    return;
  }
  if (type === 'source') {
    if (!textOf(block.src)) addError(errors, path + '.src', '引用块缺少 src');
    if (block.as && block.as !== 'code' && block.as !== 'text') addError(errors, path + '.as', 'as 只能是 code 或 text');
    return;
  }
  if (type === 'table') {
    if (!Array.isArray(block.rows)) addError(errors, path + '.rows', '表格需要 rows 数组');
    return;
  }
  if (type === 'rule') return;
  if (type === 'flow') { checkFlow(block, path, errors); return; }
  if (type === 'machine') { checkMachine(block, path, errors); return; }
  if (type === 'schema' || type === 'calls') {
    if (type === 'schema' && typeof block.source !== 'string') addError(errors, path + '.source', 'schema 需要 source 字符串');
    if (type === 'calls' && (!Array.isArray(block.rows) || !block.rows.length) && typeof block.dsl !== 'string') addError(errors, path + '.rows', 'calls 需要 rows 数组或 dsl 字符串');
    return;
  }
  if (type === 'prototype') {
    if (typeof block.html !== 'string' || !block.html.trim()) addError(errors, path + '.html', 'prototype 需要 html 字符串');
    return;
  }
  if (type === 'attachments') {
    if (!Array.isArray(block.files) || !block.files.length) addError(errors, path + '.files', 'attachments 需要 files 数组');
    return;
  }
  addError(errors, path + '.type', '未知块类型：' + type);
}

/**
 * @author ddj 2026年12月28号
 * @description: Validate a block list.
 * @param {unknown} blocks Candidate blocks.
 * @param {string} path Data path.
 * @param {Array<{path: string, message: string}>} errors Error list.
 * @returns {void}
 */
function checkBlocks(blocks, path, errors) {
  if (blocks == null) return;
  if (!Array.isArray(blocks)) { addError(errors, path, 'blocks 必须是数组'); return; }
  blocks.forEach((block, index) => checkBlock(block, path + '[' + String(index) + ']', errors));
}

/**
 * @author ddj 2026年12月28号
 * @description: Validate one decision.
 * @param {Record<string, unknown>} decision Decision data.
 * @param {string} path Data path.
 * @param {Array<{path: string, message: string}>} errors Error list.
 * @returns {void}
 */
function checkDecision(decision, path, errors) {
  if (!decision || typeof decision !== 'object') { addError(errors, path, '决策必须是对象'); return; }
  if (!textOf(decision.question)) addError(errors, path + '.question', '决策缺少 question');
  if (decision.options == null) return;
  if (!Array.isArray(decision.options)) { addError(errors, path + '.options', 'options 必须是数组'); return; }
  if (decision.options.length === 1) addError(errors, path + '.options', '至少两个选项，或留空让读者自由填写');
  decision.options.forEach((option, index) => {
    const label = typeof option === 'string' ? option : textOf(option?.label);
    if (!label) addError(errors, path + '.options[' + String(index) + ']', '选项缺少 label');
  });
}

/**
 * @author ddj 2026年12月28号
 * @description: Validate one claim and its descendants.
 * @param {Record<string, unknown>} claim Claim data.
 * @param {string} path Data path.
 * @param {number} depth Current depth.
 * @param {Array<{path: string, message: string}>} errors Error list.
 * @returns {void}
 */
function checkClaim(claim, path, depth, errors) {
  if (!claim || typeof claim !== 'object') { addError(errors, path, '主张必须是对象'); return; }
  if (depth > MAX_DEPTH) { addError(errors, path, '主张最多嵌套 ' + String(MAX_DEPTH) + ' 层'); return; }
  if (!textOf(claim.claim)) addError(errors, path + '.claim', '缺一句话主张');
  checkBlocks(claim.blocks, path + '.blocks', errors);
  if (claim.decisions != null) {
    if (!Array.isArray(claim.decisions)) addError(errors, path + '.decisions', 'decisions 必须是数组');
    else claim.decisions.forEach((item, index) => checkDecision(item, path + '.decisions[' + String(index) + ']', errors));
  }
  if (claim.children == null) return;
  if (!Array.isArray(claim.children)) { addError(errors, path + '.children', 'children 必须是数组'); return; }
  if (claim.children.length > MAX_KIDS) addError(errors, path + '.children', '每条主张最多 ' + String(MAX_KIDS) + ' 个子主张');
  claim.children.forEach((child, index) => checkClaim(child, path + '.children[' + String(index) + ']', depth + 1, errors));
}

/**
 * @author ddj 2026年12月28号
 * @description: Validate a PlanSpec object and return path-specific errors.
 * @param {unknown} input Candidate plan data.
 * @returns {{ ok: boolean, errors: Array<{path: string, message: string}> }} Validation result.
 */
export function validatePlanSpec(input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: [{ path: 'spec', message: 'PlanSpec 必须是对象' }] };
  const spec = input;
  if (spec.version !== 1) addError(errors, 'spec.version', '目前只支持 version: 1');
  if (!textOf(spec.title)) addError(errors, 'spec.title', '缺少计划标题');
  const gainsOk = Array.isArray(spec.gains) && spec.gains.some((item) => typeof item === 'string' ? textOf(item) : (item && typeof item === 'object'));
  if (!gainsOk) addError(errors, 'spec.gains', 'gains 至少写一条读者能得到的结果');
  if (!Array.isArray(spec.claims) || !spec.claims.length) addError(errors, 'spec.claims', 'claims 至少写一条主张');
  else spec.claims.forEach((claim, index) => checkClaim(claim, 'spec.claims[' + String(index) + ']', 1, errors));
  if (spec.scope != null) checkClaim(spec.scope, 'spec.scope', 1, errors);
  if (spec.shared != null) checkClaim(spec.shared, 'spec.shared', 1, errors);
  if (spec.why != null && !Array.isArray(spec.why)) addError(errors, 'spec.why', 'why 必须是字符串数组');
  if (spec.summary != null && typeof spec.summary !== 'string' && !Array.isArray(spec.summary)) addError(errors, 'spec.summary', 'summary 必须是字符串或字符串数组');
  return { ok: errors.length === 0, errors };
}

//endregion

//region 文本块渲染

/**
 * @author ddj 2026年12月28号
 * @description: Render a list with nested children.
 * @param {Array<string|Record<string, unknown>>} items List items.
 * @param {boolean} ordered Whether the list is ordered.
 * @returns {string} HTML list.
 */
function renderList(items, ordered) {
  if (!Array.isArray(items) || !items.length) return '';
  const tag = ordered ? 'ol' : 'ul';
  const rows = items.map((item) => {
    const text = typeof item === 'string' ? item : textOf(item?.text);
    const kids = typeof item === 'object' && item && !Array.isArray(item.children) ? '' : (item?.children?.length ? renderList(item.children, ordered) : '');
    return '<li>' + renderInline(text) + kids + '</li>';
  });
  return '<' + tag + '>' + rows.join('') + '</' + tag + '>';
}

/**
 * @author ddj 2026年12月28号
 * @description: Render a Markdown table.
 * @param {unknown} head Table header cells.
 * @param {unknown} rows Table rows.
 * @returns {string} HTML table.
 */
function renderTable(head, rows) {
  const heads = Array.isArray(head) ? head : [];
  const bodyRows = Array.isArray(rows) ? rows : [];
  const thead = heads.length ? '<thead><tr>' + heads.map((cell) => '<th>' + renderInline(cell) + '</th>').join('') + '</tr></thead>' : '';
  const tbody = bodyRows.length ? '<tbody>' + bodyRows.map((row) => '<tr>' + (Array.isArray(row) ? row : []).map((cell) => '<td>' + renderInline(cell) + '</td>').join('') + '</tr>').join('') + '</tbody>' : '';
  return '<table>' + thead + tbody + '</table>';
}

/**
 * @author ddj 2026年12月28号
 * @description: Render a visible error card for a source reference.
 * @param {string} src Reference path.
 * @param {string} message Failure reason.
 * @returns {string} HTML error card.
 */
function refErrorHtml(src, message) {
  return '<div class="doc-ref-error"><div class="c-head"><span class="c-file">引用无法读取 · '
    + escapeHtml(src || '未指定文件') + '</span></div><div class="c-error">' + escapeHtml(message) + '</div></div>';
}

/**
 * @author ddj 2026年12月28号
 * @description: Determine whether a reference starts collapsed.
 * @param {number} lines Line count.
 * @param {number} chars Character count.
 * @param {Record<string, unknown>} block Source block.
 * @returns {boolean} Whether collapsed.
 */
function refCollapsed(lines, chars, block) {
  if (block.collapsed === true) return true;
  if (block.open === true) return false;
  return lines > 40 || chars > 1200;
}

/**
 * @author ddj 2026年12月28号
 * @description: Resolve and render a source reference block.
 * @param {Record<string, unknown>} block Source block.
 * @param {{ cwd?: string, refBytes?: { used: number } }} context Render context.
 * @returns {string} HTML block.
 */
function renderSource(block, context) {
  const src = textOf(block.src);
  if (!src) return refErrorHtml('', 'source 缺少 src="工作区文件路径"');
  if (typeof block.text === 'string' && block.text.trim()) return refErrorHtml(src, 'ref 围栏只写属性，正文留空；内容由插件读取');
  if (!context?.cwd) return refErrorHtml(src, '没有会话工作区，无法读取引用');

  const result = resolveContentRef({
    roots: [context.cwd],
    src,
    ...(block.as ? { as: String(block.as) } : {}),
    ...(block.lines ? { lines: String(block.lines) } : {}),
    ...(block.section ? { section: String(block.section) } : {}),
  });
  if (!result.ok) return refErrorHtml(src, result.error);
  if (context.refBytes) {
    if (context.refBytes.used + result.bytes > CONTENT_REF_PAGE_BYTES) {
      return refErrorHtml(src, '整页引用内容超过 256 KB 上限，请删减或拆页');
    }
    context.refBytes.used += result.bytes;
  }

  const collapsed = refCollapsed(result.lineCount, result.content.length, block) ? ' collapsed' : '';
  const content = '<script type="text/plain">' + result.content.replace(/<\/script/gi, '<\\/script') + '</script>';
  if (result.kind === 'code') {
    return '<doc-code' + attrOf('file', src) + attrOf('lang', block.lang || result.lang)
      + attrOf('lines', result.start + '-' + result.end) + attrOf('hl', block.hl)
      + attrOf('caption', block.caption) + collapsed + '>' + content + '</doc-code>';
  }

  return '<doc-text' + attrOf('file', src) + attrOf('lang', (block.section || result.markdown) ? 'md' : result.lang)
    + attrOf('section', result.section) + attrOf('lines', result.start + '-' + result.end)
    + attrOf('start', String(result.start)) + attrOf('end', String(result.end))
    + attrOf('caption', block.caption) + collapsed + '>' + content + '</doc-text>';
}

/**
 * @author ddj 2026年12月28号
 * @description: Render a note block.
 * @param {Record<string, unknown>} block Note block.
 * @returns {string} HTML note.
 */
function renderNote(block) {
  const tone = TONES.has(block.tone) ? block.tone : 'info';
  const title = textOf(block.title);
  return '<doc-note tone="' + tone + '">' + (title ? '<strong>' + renderInline(title) + '</strong> ' : '') + renderInline(block.text) + '</doc-note>';
}

//endregion

//region 图示与界面块

/**
 * @author ddj 2026年12月28号
 * @description: Serialize structured flow data to the runtime DSL.
 * @param {Record<string, unknown>} block Flow block.
 * @returns {string} Flow DSL.
 */
function flowDsl(block) {
  if (typeof block.dsl === 'string' && block.dsl.trim()) return block.dsl.trim();

  const lines = [];
  if (block.dir === 'LR' || block.dir === 'TB') lines.push('dir ' + block.dir);
  for (const node of Array.isArray(block.nodes) ? block.nodes : []) {
    const tags = [node.shape, node.tone].filter(Boolean).join(' ');
    const sub = textOf(node.sub);
    const body = String(node.label ?? '').replace(/\n/g, '\\n') + (sub ? ' / ' + sub : '');
    lines.push(String(node.id) + ' = ' + body + (tags ? ' [' + tags + ']' : ''));
    for (const detail of Array.isArray(node.detail) ? node.detail : (node.detail ? [node.detail] : [])) lines.push('  ' + String(detail));
  }
  for (const edge of Array.isArray(block.edges) ? block.edges : []) {
    const op = edge.both ? '<->' : edge.dash ? '-->' : edge.bold ? '=>' : '->';
    lines.push(String(edge.from) + ' ' + op + ' ' + String(edge.to) + (textOf(edge.label) ? ' : ' + String(edge.label).replace(/\n/g, ' ') : ''));
  }
  for (const row of Array.isArray(block.grid) ? block.grid : []) {
    if (!Array.isArray(row)) continue;
    lines.push('| ' + row.map((cell) => cell ? String(cell) : '.').join(' | ') + ' |');
  }
  return lines.join('\n');
}

/**
 * @author ddj 2026年12月28号
 * @description: Render a flow figure.
 * @param {Record<string, unknown>} block Flow block.
 * @returns {string} doc-flow HTML.
 */
function renderFlow(block) {
  const body = flowDsl(block).replace(/<\/script/gi, '<\\/script');
  return '<doc-flow' + attrOf('caption', block.caption) + attrOf('label', block.label) + '>\n'
    + '<script type="text/plain">\n' + body + '\n</script>\n</doc-flow>';
}

/**
 * @author ddj 2026年12月28号
 * @description: Serialize structured state machine data to DSL.
 * @param {Record<string, unknown>} block Machine block.
 * @returns {string} Machine DSL.
 */
function machineDsl(block) {
  if (typeof block.dsl === 'string' && block.dsl.trim()) return block.dsl.trim();

  const name = /^[\w.-]+$/.test(textOf(block.name)) ? textOf(block.name) : 'machine';
  const head = 'machine ' + name + (textOf(block.initial) ? ' initial ' + textOf(block.initial) : '');
  const lines = [head];
  for (const state of Array.isArray(block.states) ? block.states : []) {
    const label = textOf(state.label);
    const desc = textOf(state.description);
    lines.push('state ' + String(state.id) + (label ? ' "' + label.replace(/"/g, '') + '"' : '') + (state.final ? ' final' : '') + (desc ? '  # ' + desc : ''));
  }
  const events = Array.isArray(block.transitions) ? block.transitions : (Array.isArray(block.events) ? block.events : []);
  for (const event of events) {
    const label = textOf(event.label);
    lines.push(String(event.from) + ' -' + String(event.event) + '-> ' + String(event.to) + (label ? ' : ' + label : ''));
  }
  for (const row of Array.isArray(block.grid) ? block.grid : []) {
    if (!Array.isArray(row)) continue;
    lines.push('| ' + row.map((cell) => cell ? String(cell) : '.').join(' | ') + ' |');
  }
  return lines.join('\n');
}

/**
 * @author ddj 2026年12月28号
 * @description: Render a state machine figure.
 * @param {Record<string, unknown>} block Machine block.
 * @returns {string} doc-machine HTML.
 */
function renderMachine(block) {
  const body = machineDsl(block).replace(/<\/script/gi, '<\\/script');
  return '<doc-machine' + attrOf('caption', block.caption) + attrOf('label', block.label) + '>\n'
    + '<script type="text/plain">\n' + body + '\n</script>\n</doc-machine>';
}

/**
 * @author ddj 2026年12月28号
 * @description: Serialize call-tree rows to the runtime DSL.
 * @param {Record<string, unknown>} block Calls block.
 * @returns {string} Calls DSL.
 */
function callsDsl(block) {
  if (typeof block.dsl === 'string' && block.dsl.trim()) return block.dsl.trim();

  return (Array.isArray(block.rows) ? block.rows : []).map((row) => {
    const mark = row && typeof row.mark === 'string' && row.mark.trim() ? row.mark.trim()[0] : ' ';
    const depth = Math.max(0, Number.parseInt(row?.depth, 10) || 0);
    const loc = textOf(row?.loc);
    const note = textOf(row?.note);
    return mark + '  '.repeat(depth + 1) + textOf(row?.text) + (loc ? ' @ ' + loc : '') + (note ? ' -- ' + note : '');
  }).join('\n');
}

/**
 * @author ddj 2026年12月28号
 * @description: Strip unsafe handlers from a static prototype.
 * @param {string} html Raw prototype HTML.
 * @returns {string} Sanitized HTML for a shadow template.
 */
function sanitizeProto(html) {
  let text = String(html ?? '').replace(/<!--[\s\S]*?-->/g, '');
  text = text.replace(/<\/?(?:script|iframe|object|embed|link|meta|base)\b[^>]*>/gi, '');
  text = text.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  text = text.replace(/\s(?:href|src|xlink:href)\s*=\s*(["'])\s*(?:javascript|data:text\/html)[^"']*\1/gi, '');
  text = text.replace(/<\/?template\b[^>]*>/gi, '');
  return text.trim();
}

/**
 * @author ddj 2026年12月28号
 * @description: Render a prototype or static mock block.
 * @param {Record<string, unknown>} block Prototype block.
 * @returns {string} doc-mock HTML.
 */
function renderPrototype(block) {
  const rawFrame = textOf(block.frame).toLowerCase();
  const frame = FRAMES.has(rawFrame) ? rawFrame : 'none';
  const width = Math.max(240, Math.min(1600, Number.parseInt(block.width, 10) || 480));
  let live = false;
  if (block.live === true) live = true;
  else if (block.live !== false) live = /<script\b/i.test(String(block.html ?? ''));
  const themes = (Array.isArray(block.theme) ? block.theme : String(block.theme ?? '').split(/[,\s]+/))
    .map((name) => String(name).trim())
    .filter((name) => /^[a-z][\w-]*$/i.test(name))
    .slice(0, 4);
  const body = live
    ? String(block.html ?? '').replace(/<\/template/gi, '<\\/template').trim()
    : sanitizeProto(block.html);
  const attrs = '<doc-mock proto' + (live ? ' live' : '') + ' frame="' + frame + '" w="' + String(width) + '"'
    + attrOf('theme', themes.join(' ')) + attrOf('caption', block.caption) + attrOf('label', block.label) + '>';
  return attrs + '\n<template>\n' + body + '\n</template>\n</doc-mock>';
}

/**
 * @author ddj 2026年12月28号
 * @description: Render one spec block.
 * @param {Record<string, unknown>} block Block data.
 * @param {{ cwd?: string, refBytes?: { used: number } }} context Render context.
 * @returns {string} HTML block.
 */
function renderBlock(block, context) {
  if (!block || typeof block !== 'object') return '';
  const type = textOf(block.type);
  if (type === 'paragraph') return '<p>' + renderInline(block.text) + '</p>';
  if (type === 'quote') {
    if (block.via || block.from) {
      const head = '<div class="q-head">' + (block.via ? '<span class="q-via">' + escapeHtml(block.via) + '</span>' : '')
        + (block.from ? '<span class="q-from">' + escapeHtml(block.from) + '</span>' : '') + '</div>';
      return '<doc-quote>' + head + '<div class="q-body">' + renderInline(block.text) + '</div></doc-quote>';
    }
    return '<blockquote>' + renderInline(block.text) + '</blockquote>';
  }
  if (type === 'list') return renderList(block.items, block.ordered === true);
  if (type === 'table') return renderTable(block.head, block.rows);
  if (type === 'rule') return '<hr>';
  if (type === 'note') return renderNote(block);
  if (type === 'source') return renderSource(block, context);
  if (type === 'flow') return renderFlow(block);
  if (type === 'machine') return renderMachine(block);
  if (type === 'schema') {
    const source = String(block.source ?? '').replace(/<\/script/gi, '<\\/script');
    const title = textOf(block.title);
    return '<doc-schema' + attrOf('lang', block.lang) + attrOf('title', title) + attrOf('caption', block.caption) + (block.diff ? ' diff' : '') + '>\n'
      + '<script type="text/plain">\n' + source + '\n</script>\n</doc-schema>';
  }
  if (type === 'calls') {
    const source = callsDsl(block).replace(/<\/script/gi, '<\\/script');
    return '<doc-calls' + attrOf('title', block.title) + attrOf('caption', block.caption) + '>\n'
      + '<script type="text/plain">\n' + source + '\n</script>\n</doc-calls>';
  }
  if (type === 'prototype') return renderPrototype(block);
  if (type === 'attachments') {
    const files = Array.isArray(block.files) ? block.files : [];
    const inner = files.map((file) => '<doc-file' + attrOf('src', file?.src) + '>' + escapeHtml(textOf(file?.name, textOf(file?.src))) + '</doc-file>').join('\n');
    return '<doc-attach' + attrOf('label', block.label) + attrOf('caption', block.caption) + '>\n' + inner + '\n</doc-attach>';
  }
  if (type === 'code') {
    const lang = attrOf('lang', block.lang);
    const caption = attrOf('caption', block.caption);
    return '<doc-code' + lang + caption + '><textarea class="src" hidden>' + escapeHtml(block.code) + '</textarea></doc-code>';
  }
  return '';
}

/**
 * @author ddj 2026年12月28号
 * @description: Render a block list.
 * @param {unknown} blocks Block list.
 * @param {{ cwd?: string, refBytes?: { used: number } }} context Render context.
 * @returns {string} HTML blocks.
 */
function renderBlocks(blocks, context) {
  if (!Array.isArray(blocks)) return '';
  return blocks.map((block) => renderBlock(block, context)).filter(Boolean).join('\n');
}

//endregion

//region 主张、决策与页面

/**
 * @author ddj 2026年12月28号
 * @description: Render one decision card.
 * @param {Record<string, unknown>} decision Decision data.
 * @param {{ n: number }} counter Page decision counter.
 * @returns {string} doc-ask HTML.
 */
function renderDecision(decision, counter) {
  const id = textOf(decision.id) || 'd' + String(counter.n + 1);
  counter.n += 1;
  if (!/^[\w.-]+$/.test(id)) return renderNote({ tone: 'warn', title: '决策 id 不合法', text: String(id) });

  const kind = textOf(decision.kind, 'decision');
  const question = '<p>' + renderInline(decision.question) + '</p>';
  const options = Array.isArray(decision.options) ? decision.options : [];
  if (options.length < 2) {
    return '<doc-ask id="' + escapeHtml(id) + '" kind="' + escapeHtml(kind) + '">' + question
      + '<textarea name="' + escapeHtml(id) + '" placeholder="写下你的选择或补充…"></textarea></doc-ask>';
  }

  const multi = decision.multiple === true;
  const type = multi ? 'checkbox' : 'radio';
  const hasRecommended = options.some((option) => typeof option === 'object' && option?.recommended === true);
  const picks = options.map((option, index) => {
    const label = typeof option === 'string' ? option : String(option?.label ?? '');
    const detail = typeof option === 'object' && option ? textOf(option.detail) : '';
    const chosen = typeof option === 'object' && option ? option.recommended === true : (!hasRecommended && !multi && index === 0);
    const input = '<input type="' + type + '" name="' + escapeHtml(id) + '" value="' + escapeHtml(plainText(label)) + '"'
      + (chosen ? ' checked' : '') + '> ';
    return '<label>' + input + renderInline(label) + (detail ? '<small>' + renderInline(detail) + '</small>' : '') + '</label>';
  }).join('\n');
  const custom = decision.allowCustom === false ? ' custom="off"' : '';
  const neutral = decision.neutral === true ? ' neutral' : '';
  return '<doc-ask id="' + escapeHtml(id) + '" kind="' + escapeHtml(kind) + '"' + custom + neutral + '>' + question
    + '\n<div class="opts-row">\n' + picks + '\n</div>\n</doc-ask>';
}

/**
 * @author ddj 2026年12月28号
 * @description: Render one claim and its nested claims and decisions.
 * @param {Record<string, unknown>} claim Claim data.
 * @param {{ n: number }} counter Decision counter.
 * @param {boolean} aux Whether this is an auxiliary claim.
 * @param {{ cwd?: string, refBytes?: { used: number } }} context Render context.
 * @returns {string} doc-claim HTML.
 */
function renderClaim(claim, counter, aux, context) {
  const tag = aux ? '<doc-claim aux="' + escapeHtml(textOf(claim.aux, 'scope')) + '">' : '<doc-claim>';
  const body = [];
  const blocks = renderBlocks(claim.blocks, context);
  if (blocks) body.push(blocks);

  for (const decision of Array.isArray(claim.decisions) ? claim.decisions : []) {
    body.push(renderDecision(decision, counter));
  }
  for (const child of Array.isArray(claim.children) ? claim.children : []) {
    body.push(renderClaim(child, counter, false, context));
  }
  return [tag, '<p>' + renderInline(claim.claim) + '</p>', ...body, '</doc-claim>'].join('\n');
}

/**
 * @author ddj 2026年12月28号
 * @description: Render the gains module.
 * @param {unknown} gains Gain items.
 * @param {{ cwd?: string, refBytes?: { used: number } }} context Render context.
 * @returns {string} doc-gains HTML.
 */
function renderGains(gains, context) {
  if (!Array.isArray(gains) || !gains.length) return '';
  if (gains.some((item) => item && typeof item === 'object')) {
    const inner = renderBlocks(gains, context);
    return inner ? '<doc-gains>\n' + inner + '\n</doc-gains>' : '';
  }
  const items = gains.map((item) => String(item ?? '').trim()).filter(Boolean).map(renderInline);
  if (!items.length) return '';
  return '<doc-gains>\n<ul>' + items.map((item) => '<li>' + item + '</li>').join('') + '</ul>\n</doc-gains>';
}

/**
 * @author ddj 2026年12月28号
 * @description: Render the why thread.
 * @param {unknown} why Why items.
 * @returns {string} details thread HTML.
 */
function renderThread(why) {
  const list = Array.isArray(why) ? why.filter((item) => textOf(item)) : [];
  if (!list.length) return '';
  const items = list.slice(0, 8).map((item) => '<p>' + renderInline(item) + '</p>').join('');
  return '<details class="thread"><summary>为什么 · ' + String(list.length) + ' 个诉求</summary>' + items + '</details>';
}

/**
 * @author ddj 2026年12月28号
 * @description: Render PlanSpec to the page header and main HTML.
 * @param {Record<string, unknown>} spec PlanSpec data.
 * @param {{ cwd?: string, refBytes?: { used: number } }} options Render options.
 * @returns {{ title: string, header: string, main: string }} Render parts.
 */
export function renderSpecBody(spec, options = {}) {
  const context = { ...options, refBytes: options.refBytes ?? { used: 0 } };
  const counter = { n: 0 };
  const gains = renderGains(spec.gains, context);
  const claimHtml = (Array.isArray(spec.claims) ? spec.claims : []).map((claim) => renderClaim(claim, counter, false, context));
  const shared = spec.shared ? renderClaim({ ...spec.shared, aux: spec.shared.aux || 'shared' }, counter, true, context) : '';
  const scope = spec.scope ? renderClaim({ ...spec.scope, aux: spec.scope.aux || 'scope' }, counter, true, context) : '';
  const intro = renderBlocks(spec.intro, context);
  const plan = '<doc-plan' + attrOf('open', spec.open == null ? '1' : spec.open) + '>\n' + claimHtml.join('\n') + '\n' + shared + (shared ? '\n' : '') + scope + '\n</doc-plan>';
  const main = [intro, gains, plan].filter(Boolean).join('\n');
  const title = textOf(spec.title, '计划');
  return { title, header: '<h1>' + renderInline(title) + '</h1>' + renderThread(spec.why), main };
}

/**
 * @author ddj 2026年12月28号
 * @description: Build a standalone author page that links the shared runtime.
 * @param {Record<string, unknown>} spec Validated PlanSpec.
 * @param {{ cwd?: string }} options Render options.
 * @returns {string} HTML document.
 */
export function renderSpecPage(spec, options = {}) {
  const { title, header, main } = renderSpecBody(spec, options);
  const lang = textOf(spec.lang, 'zh-CN');
  const changes = spec.changes && typeof spec.changes === 'object'
    ? '<doc-changes' + attrOf('new', spec.changes.new) + attrOf('changed', spec.changes.changed) + attrOf('deleted', spec.changes.deleted) + '></doc-changes>'
    : '';
  return [
    '<!doctype html>',
    '<html lang="' + escapeHtml(lang) + '">',
    '<meta charset="utf-8">',
    '<title>' + escapeHtml(title) + '</title>',
    '<link rel="stylesheet" href="runtime/htmlplan.css">',
    '<script src="runtime/htmlplan.js" defer></script>',
    '<body data-plan-generated="1">',
    '<header>',
    '<h1>' + renderInline(title) + '</h1>',
    changes,
    renderThread(spec.why),
    '</header>',
    '<main>',
    main,
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

//endregion

//region Markdown 派生

/**
 * @author ddj 2026年12月28号
 * @description: Convert a simple block to Markdown for the review detail.
 * @param {Record<string, unknown>} block Block data.
 * @returns {string} Markdown text.
 */
function blockToMarkdown(block) {
  if (!block || typeof block !== 'object') return '';
  const type = textOf(block.type);
  if (type === 'paragraph') return String(block.text ?? '');
  if (type === 'note') return '> ' + (textOf(block.title) ? '**' + textOf(block.title) + '** ' : '') + String(block.text ?? '');
  if (type === 'quote') return String(block.text ?? '').split('\n').map((line) => '> ' + line).join('\n');
  if (type === 'list') {
    const rows = [];
    const walk = (items, depth) => {
      for (const item of Array.isArray(items) ? items : []) {
        const text = typeof item === 'string' ? item : textOf(item?.text);
        rows.push('  '.repeat(depth) + '- ' + text);
        if (typeof item === 'object' && item) walk(item.children, depth + 1);
      }
    };
    walk(block.items, 0);
    return rows.join('\n');
  }
  if (type === 'code') return '```' + textOf(block.lang) + '\n' + String(block.code ?? '') + '\n```';
  if (type === 'source') {
    const attrs = ['src="' + textOf(block.src) + '"'];
    if (block.lines) attrs.push('lines="' + block.lines + '"');
    if (block.section) attrs.push('section="' + block.section + '"');
    return '```ref ' + attrs.join(' ') + '\n```';
  }
  if (type === 'table') {
    const head = Array.isArray(block.head) ? block.head : [];
    const rows = Array.isArray(block.rows) ? block.rows : [];
    return [head, new Array(head.length).fill('---'), ...rows].map((row) => '| ' + row.map((cell) => String(cell)).join(' | ') + ' |').join('\n');
  }
  if (type === 'flow' || type === 'machine') return '```' + type + '\n' + (type === 'flow' ? flowDsl(block) : machineDsl(block)) + '\n```';
  if (type === 'calls') return '```calls\n' + callsDsl(block) + '\n```';
  if (type === 'schema') return '```' + textOf(block.lang, 'text') + '\n' + String(block.source ?? '') + '\n```';
  if (type === 'prototype') return '[界面原型：' + textOf(block.caption, textOf(block.label, '交互界面')) + ']';
  if (type === 'attachments') return (Array.isArray(block.files) ? block.files : []).map((file) => '- ' + textOf(file?.name, textOf(file?.src))).join('\n');
  return '';
}

/**
 * @author ddj 2026年12月28号
 * @description: Convert blocks to Markdown.
 * @param {unknown} blocks Block data.
 * @returns {string} Markdown blocks separated by blank lines.
 */
function blocksToMarkdown(blocks) {
  if (!Array.isArray(blocks)) return '';
  return blocks.map(blockToMarkdown).filter(Boolean).join('\n\n');
}

/**
 * @author ddj 2026年12月28号
 * @description: Convert claims to Markdown headings and decision lines.
 * @param {Record<string, unknown>} claim Claim data.
 * @param {number} level Heading level (2 or 3).
 * @param {string[]} out Output lines.
 * @returns {void}
 */
function claimToMarkdown(claim, level, out) {
  const marks = '#'.repeat(level);
  out.push('', marks + ' ' + String(claim.claim ?? ''), '');
  const body = blocksToMarkdown(claim.blocks);
  if (body) out.push(body, '');
  for (const decision of Array.isArray(claim.decisions) ? claim.decisions : []) {
    out.push('#'.repeat(Math.min(6, level + 1)) + ' 决策：' + String(decision.question ?? ''), '');
    const options = (Array.isArray(decision.options) ? decision.options : []).map((option) => typeof option === 'string' ? option : textOf(option?.label));
    out.push(options.length >= 2 ? options.join(' | ') : '（自由填写）', '');
  }
  for (const child of Array.isArray(claim.children) ? claim.children : []) claimToMarkdown(child, Math.min(6, level + 1), out);
}

/**
 * @author ddj 2026年12月28号
 * @description: Derive approval Markdown from PlanSpec.
 * @param {Record<string, unknown>} spec PlanSpec data.
 * @returns {string} Markdown plan beginning with a # heading.
 */
export function specToMarkdown(spec) {
  const title = textOf(spec.title, '计划');
  const out = ['# 计划：' + title, ''];
  const summary = Array.isArray(spec.summary) ? spec.summary.filter(Boolean).join(' ') : textOf(spec.summary);
  if (summary) out.push(summary, '');
  out.push('## 做完你能得到什么', '');
  for (const gain of Array.isArray(spec.gains) ? spec.gains : []) {
    if (typeof gain === 'string') out.push('- ' + gain);
  }
  for (const claim of Array.isArray(spec.claims) ? spec.claims : []) claimToMarkdown(claim, 2, out);
  if (spec.shared) claimToMarkdown({ ...spec.shared, claim: '共用记录' }, 2, out);
  if (spec.scope) {
    out.push('', '## 不改什么', '');
    out.push('- ' + String(spec.scope.claim ?? ''));
    const scopeBody = blocksToMarkdown(spec.scope.blocks);
    if (scopeBody) out.push('', scopeBody);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

//endregion
