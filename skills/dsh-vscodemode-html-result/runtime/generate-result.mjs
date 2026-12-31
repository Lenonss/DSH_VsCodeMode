// generate-result.mjs — ResultSpec validation and HTML rendering.
// Validation and block rendering are reused from the html-plan runtime.
import { checkBlocks, checkDecision, textOf } from '../../dsh-vscodemode-html-plan/runtime/spec-markdown.mjs';
import { attrOf, escapeHtml, renderBlocks, renderDecision, renderInline } from '../../dsh-vscodemode-html-plan/runtime/generate-plan.mjs';

//region 校验

/**
 * @author ddj 2026年12月31号
 * @description: 校验 summary 只能是字符串或字符串数组
 * @param {unknown} summary summary 字段
 * @param {Array<{path: string, message: string}>} errors 错误列表
 * @returns {void}
 */
function checkSummary(summary, errors) {
  if (summary == null || typeof summary === 'string') return;
  const valid = Array.isArray(summary) && summary.every((item) => typeof item === 'string');
  if (!valid) errors.push({ path: 'spec.summary', message: 'summary 必须是字符串或字符串数组' });
}

/**
 * @author ddj 2026年12月31号
 * @description: 校验 pageScript 类型与总长度
 * @param {unknown} pageScript pageScript 字段
 * @param {Array<{path: string, message: string}>} errors 错误列表
 * @returns {void}
 */
function checkPageScript(pageScript, errors) {
  if (pageScript == null) return;
  const scripts = Array.isArray(pageScript) ? pageScript : [pageScript];
  if (scripts.some((script) => typeof script !== 'string')) {
    errors.push({ path: 'spec.pageScript', message: 'pageScript 必须是字符串或字符串数组' });
    return;
  }
  const total = scripts.reduce((sum, script) => sum + script.length, 0);
  if (total > 64 * 1024) errors.push({ path: 'spec.pageScript', message: 'pageScript 总长度不能超过 64 KB' });
}

/**
 * @author ddj 2026年12月31号
 * @description: 校验确认问题列表
 * @param {unknown} decisions decisions 字段
 * @param {Array<{path: string, message: string}>} errors 错误列表
 * @returns {void}
 */
function checkDecisions(decisions, errors) {
  if (decisions == null) return;
  if (!Array.isArray(decisions)) {
    errors.push({ path: 'spec.decisions', message: 'decisions 必须是数组' });
    return;
  }
  decisions.forEach((decision, index) => {
    checkDecision(decision, 'spec.decisions[' + String(index) + ']', errors);
  });
}

/**
 * @author ddj 2026年12月31号
 * @description: 校验 ResultSpec 并返回带数据路径的错误列表
 * @param {unknown} input 待校验的 ResultSpec
 * @returns {{ ok: boolean, errors: Array<{path: string, message: string}> }} 校验结果
 */
export function checkResultSpec(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: [{ path: 'spec', message: 'ResultSpec 必须是对象' }] };
  }
  const spec = input;
  const errors = [];
  if (spec.version !== 1) errors.push({ path: 'spec.version', message: '目前只支持 version: 1' });
  if (!textOf(spec.title)) errors.push({ path: 'spec.title', message: '缺少结果标题' });
  if (spec.lang != null && typeof spec.lang !== 'string') errors.push({ path: 'spec.lang', message: 'lang 必须是字符串' });
  checkSummary(spec.summary, errors);

  const blocksInvalid = spec.blocks != null && !Array.isArray(spec.blocks);
  const decisionsInvalid = spec.decisions != null && !Array.isArray(spec.decisions);
  const hasBlocks = Array.isArray(spec.blocks) && spec.blocks.length > 0;
  const hasDecisions = Array.isArray(spec.decisions) && spec.decisions.length > 0;
  if (!blocksInvalid && !decisionsInvalid && !hasBlocks && !hasDecisions) {
    errors.push({ path: 'spec.blocks', message: 'blocks 与 decisions 至少要写一个' });
  }
  checkBlocks(spec.blocks, 'spec.blocks', errors);
  checkDecisions(spec.decisions, errors);
  checkPageScript(spec.pageScript, errors);
  return { ok: errors.length === 0, errors };
}

/**
 * @author ddj 2026年12月31号
 * @description: 把校验错误拼成一行可读文本
 * @param {Array<{path: string, message: string}>} errors 错误列表
 * @returns {string} 面向模型的错误说明
 */
export function resultErrorText(errors) {
  const list = Array.isArray(errors) ? errors : [];
  return 'ResultSpec 校验失败：' + list.map((issue) => issue.path + ': ' + issue.message).join('；');
}

//endregion

//region 渲染

/**
 * @author ddj 2026年12月31号
 * @description: 渲染标题下的摘要段落
 * @param {unknown} summary 字符串或字符串数组
 * @returns {string} 摘要 HTML
 */
function renderSummary(summary) {
  const items = Array.isArray(summary) ? summary : (typeof summary === 'string' ? [summary] : []);
  return items
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => '<p class="dek">' + renderInline(item) + '</p>')
    .join('\n');
}

/**
 * @author ddj 2026年12月31号
 * @description: 渲染页尾脚本并在 DOMContentLoaded 后执行
 * @param {unknown} pageScript 字符串或字符串数组
 * @returns {string} script 标签或空字符串
 */
function renderPageScript(pageScript) {
  const list = Array.isArray(pageScript) ? pageScript : (typeof pageScript === 'string' ? [pageScript] : []);
  const scripts = list.filter((script) => typeof script === 'string' && script.trim());
  if (!scripts.length) return '';
  return '<script>\ndocument.addEventListener(\'DOMContentLoaded\', function () {\n'
    + scripts.join('\n').replace(/<\/script/gi, '<\\/script')
    + '\n});\n</script>';
}

/**
 * @author ddj 2026年12月31号
 * @description: 渲染正文块与确认问题
 * @param {Record<string, unknown>} spec ResultSpec 数据
 * @param {{ cwd?: string, refBytes?: { used: number } }} options 渲染选项
 * @returns {string} main 内部 HTML
 */
function renderResultMain(spec, options) {
  const context = { ...options, refBytes: options.refBytes ?? { used: 0 } };
  const blocks = renderBlocks(spec.blocks, context);
  const counter = { n: 0 };
  const decisions = (Array.isArray(spec.decisions) ? spec.decisions : [])
    .filter((item) => item && typeof item === 'object')
    .map((item) => renderDecision({ ...item, kind: textOf(item.kind, 'confirm') }, counter));
  return [blocks, ...decisions].filter(Boolean).join('\n');
}

//region 页面回复桥

/** 页面内嵌回复桥标记：结果页在官方 HTML 预览里也能注入「回复」按钮。 */
const RESULT_BRIDGE_MARK = 'data-edrv-html-result-bridge';

/**
 * @author ddj 2026年12月31号
 * @description: 内嵌回复桥脚本：在官方 HTML 预览里给回复条加「回复」按钮，经 postMessage 交给宿主客户端。
 * @returns {string} script 标签
 */
function renderBridgeScript() {
  const lines = [
    '<script ' + RESULT_BRIDGE_MARK + '>',
    '(() => {',
    '  try {',
    '    if (window.parent === window) return;',
    '    const host = () => {',
    '      if (document.querySelector("script[data-edrv-htmlplan-bridge]")) return;',
    '      const nonce = document.body.getAttribute("data-result-nonce") || "";',
    '      const pagePath = document.body.getAttribute("data-result-page") || "";',
    '      const post = (payload) => { try { parent.postMessage(Object.assign({ source: "edrv-html-result", nonce, pagePath }, payload), "*") } catch (error) { /* 父级不可达 */ } };',
    '      const clipboard = navigator.clipboard;',
    '      const original = clipboard && clipboard.writeText;',
    '      if (clipboard && typeof original === "function") {',
    '        clipboard.writeText = function writeText(text) { post({ type: "copy", text: String(text ?? "") }); return original.apply(this, arguments) };',
    '      }',
    '      const send = (sheet, button) => {',
    '        if (sheet.dataset.edrvBusy) return;',
    '        const body = sheet.querySelector("pre");',
    '        const text = String((body && body.textContent) || "");',
    '        if (!text.trim()) return;',
    '        sheet.dataset.edrvBusy = "reply";',
    '        for (const btn of sheet.querySelectorAll("footer [data-edrv-action]")) btn.disabled = true;',
    '        button.textContent = "发送中…";',
    '        post({ type: "respond", text });',
    '      };',
    '      const hook = () => {',
    '        for (const sheet of document.querySelectorAll(".nw-sheet")) {',
    '          if (sheet.dataset.edrvResult) continue;',
    '          const footer = sheet.querySelector("footer");',
    '          if (!footer) continue;',
    '          sheet.dataset.edrvResult = "1";',
    '          const copy = Array.from(footer.querySelectorAll("button")).find((btn) => /copy|复制|答复/i.test(btn.textContent || ""));',
    '          const reply = document.createElement("button");',
    '          reply.type = "button";',
    '          reply.className = "nw-btn primary";',
    '          reply.dataset.edrvAction = "reply";',
    '          reply.textContent = "回复";',
    '          reply.title = "把这份答复发回当前会话";',
    '          reply.addEventListener("click", (event) => { event.preventDefault(); send(sheet, reply) }, true);',
    '          if (copy) footer.insertBefore(reply, copy); else footer.append(reply);',
    '          const hint = sheet.querySelector("p.hint");',
    '          if (hint) hint.textContent = "点「回复」直接发送给 agent；也可以复制后手动粘贴。";',
    '        }',
    '      };',
    '      try { new MutationObserver(hook).observe(document.body || document.documentElement, { childList: true, subtree: true }) } catch (error) { /* 无 MutationObserver */ }',
    '      try { hook() } catch (error) { /* 忽略 */ }',
    '      window.addEventListener("message", (event) => {',
    '        const data = event.data;',
    '        if (!data || data.source !== "edrv-html-result-host") return;',
    '        for (const sheet of document.querySelectorAll(".nw-sheet")) {',
    '          if (!sheet.dataset.edrvBusy) continue;',
    '          delete sheet.dataset.edrvBusy;',
    '          const buttons = Array.from(sheet.querySelectorAll("footer [data-edrv-action]"));',
    '          for (const btn of buttons) btn.disabled = false;',
    '          const reply = buttons.find((btn) => btn.dataset.edrvAction === "reply");',
    '          if (data.ok === true) {',
    '            if (reply) reply.textContent = "已发送";',
    '            setTimeout(() => { try { sheet.querySelector("header button")?.click() } catch (error) { /* 忽略 */ } }, 500);',
    '          } else {',
    '            if (reply) reply.textContent = "回复";',
    '            const hint = sheet.querySelector("p.hint");',
    '            if (hint) hint.textContent = "发送失败：" + String(data.message || "未知原因") + "。可复制后手动粘贴。";',
    '          }',
    '        }',
    '      });',
    '    };',
    '    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", host); else host();',
    '  } catch (error) { /* 桥接失败不影响页面 */ }',
    '})();',
    '</script>',
  ];
  return lines.join('\n');
}

//endregion
/**
 * @author ddj 2026年12月31号
 * @description: 把 ResultSpec 渲染成完整结果页 HTML
 * @param {Record<string, unknown>} spec 已校验的 ResultSpec
 * @param {{ cwd?: string, refBytes?: { used: number }, nonce?: string, pagePath?: string }} options 渲染选项
 * @returns {string} 完整 HTML 文档
 */
export function renderResultPage(spec, options = {}) {
  const data = spec && typeof spec === 'object' ? spec : {};
  const title = textOf(data.title, '结果');
  const lang = textOf(data.lang, 'zh-CN');
  const summary = renderSummary(data.summary);
  const main = renderResultMain(data, options);
  const pageScript = renderPageScript(data.pageScript);
  return [
    '<!doctype html>',
    '<html lang="' + escapeHtml(lang) + '">',
    '<meta charset="utf-8">',
    '<title>' + escapeHtml(title) + '</title>',
    '<link rel="stylesheet" href="runtime/htmlplan.css">',
    '<script src="runtime/htmlplan.js" defer></script>',
    '<body data-result-generated="1"' + attrOf('data-result-nonce', options.nonce) + attrOf('data-result-page', options.pagePath) + '>',
    '<header>',
    '<h1>' + renderInline(title) + '</h1>',
    summary,
    '</header>',
    '<main>',
    main,
    '</main>',
    pageScript,
    renderBridgeScript(),
    '</body>',
    '</html>',
    '',
  ].filter((line) => line !== '').join('\n') + '\n';
}

//endregion
