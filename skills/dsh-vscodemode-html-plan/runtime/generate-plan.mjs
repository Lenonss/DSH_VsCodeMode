// generate-plan.mjs — PlanSpec HTML rendering.
// Validation and Markdown derivation live in the browser-safe spec-markdown module.
import { CONTENT_REF_PAGE_BYTES, resolveContentRef } from './content-ref.mjs';
import { callsDsl, flowDsl, machineDsl, specToMarkdown, submissionMarkdown, textOf, validatePlanSpec } from './spec-markdown.mjs';

export { specToMarkdown, submissionMarkdown, validatePlanSpec };

//region 常量与基础值

const TONES = new Set(['info', 'warn', 'risk', 'ok', 'idea']);
const FRAMES = new Set(['none', 'browser', 'phone', 'desktop', 'terminal']);

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/**
 * @author ddj 2026年12月28号
 * @description: Escape text for HTML content or attributes.
 * @param {unknown} text Raw text.
 * @returns {string} Escaped text.
 */
export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"]/g, (char) => ESCAPES[char] ?? char);
}

/**
 * @author ddj 2026年12月28号
 * @description: Render the small inline-markdown subset used by plans.
 * @param {unknown} text Inline text.
 * @returns {string} Safe HTML fragment.
 */
export function renderInline(text) {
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
export function attrOf(name, value) {
  const text = value == null ? '' : String(value);
  return text ? ' ' + name + '="' + escapeHtml(text) + '"' : '';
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
  const widths = (Array.isArray(block.widths) ? block.widths : [])
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 240 && value <= 4000)
    .slice(0, 8);
  const attrs = '<doc-mock proto' + (live ? ' live' : '') + ' frame="' + frame + '" w="' + String(width) + '"'
    + attrOf('widths', widths.join(' ')) + attrOf('fit', block.fit)
    + (block.thumbnail === true ? ' thumbnail' : '')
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
export function renderBlocks(blocks, context) {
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
export function renderDecision(decision, counter) {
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
 * @author ddj 2026年12月30号
 * @description: Render the agent assignment table.
 * @param {unknown} assignments Assignment items.
 * @param {{ cwd?: string, refBytes?: { used: number } }} context Render context.
 * @returns {string} Assignment section HTML.
 */
function renderAssignments(assignments, context) {
  const rows = (Array.isArray(assignments) ? assignments : []).filter((item) => item && typeof item === 'object');
  if (!rows.length) return '';
  const table = {
    type: 'table',
    head: ['角色', '做什么', '交付物', '范围 / 依赖'],
    rows: rows.map((item) => {
      const deps = Array.isArray(item.dependsOn) ? item.dependsOn.filter((dep) => textOf(dep)) : [];
      const extra = [textOf(item.scope), deps.length ? '依赖：' + deps.join('、') : ''].filter(Boolean).join('；');
      return [textOf(item.role), textOf(item.task), textOf(item.deliverable), extra];
    }),
  };
  const inner = renderBlocks([table], context);
  return inner ? '<doc-claim aux="assignments">\n<p>分工</p>\n' + inner + '\n</doc-claim>' : '';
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
  const assignments = renderAssignments(spec.assignments, context);
  const claimHtml = (Array.isArray(spec.claims) ? spec.claims : []).map((claim) => renderClaim(claim, counter, false, context));
  const shared = spec.shared ? renderClaim({ ...spec.shared, aux: spec.shared.aux || 'shared' }, counter, true, context) : '';
  const scope = spec.scope ? renderClaim({ ...spec.scope, aux: spec.scope.aux || 'scope' }, counter, true, context) : '';
  const intro = renderBlocks(spec.intro, context);
  const plan = '<doc-plan' + attrOf('open', spec.open == null ? '1' : spec.open) + '>\n' + (assignments ? assignments + '\n' : '') + claimHtml.join('\n') + '\n' + shared + (shared ? '\n' : '') + scope + '\n</doc-plan>';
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
  const scripts = (Array.isArray(spec.pageScript) ? spec.pageScript : (typeof spec.pageScript === 'string' ? [spec.pageScript] : []))
    .filter((script) => typeof script === 'string' && script.trim());
  const pageScript = scripts.length
    ? '<script>\ndocument.addEventListener(\'DOMContentLoaded\', function () {\n'
      + scripts.join('\n').replace(/<\/script/gi, '<\\/script')
      + '\n});\n</script>'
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
    pageScript,
    '</body>',
    '</html>',
    '',
  ].filter((line) => line !== '').join('\n') + '\n';
}

//endregion
