// content-ref.mjs — resolve workspace code or prose references for plan pages.
// Shared by pack.mjs (author pages) and the host auto-page renderer.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, isAbsolute, resolve, sep } from 'node:path';

/** Per-reference line ceiling; larger units must be split into functions or sections. */
export const CONTENT_REF_MAX_LINES = 200;

/** Per-reference byte ceiling; content is never silently truncated. */
export const CONTENT_REF_MAX_BYTES = 64 * 1024;

/** Whole-page reference byte ceiling shared by every content block on one plan page. */
export const CONTENT_REF_PAGE_BYTES = 256 * 1024;

const MAX_SOURCE_BYTES = 4 * 1024 * 1024;
const TEXT_EXTS = new Set(['.md', '.markdown', '.mdx', '.txt', '.rst', '.adoc']);
const MD_EXTS = new Set(['.md', '.markdown', '.mdx']);
const SECRET_NAME = /(^|[\\/])\.(git|ssh|aws|azure|gnupg|kube|docker|password-store)([\\/]|$)|(^|[\\/])(\.env(\.[^\\/]*)?|\.netrc|\.npmrc|\.yarnrc(\.yml)?|\.pypirc|\.pgpass|\.my\.cnf|\.git-credentials|\.htpasswd)$|(^|[\\/])(id_(rsa|dsa|ecdsa|ed25519)[^\\/]*|credentials[^\\/]*|secrets?(\.[^\\/]*)?|[^\\/]*_history|[^\\/]*\.local\.json)$|\.(pem|key|p12|pfx|keystore|jks|tfvars|tfstate(\.backup)?|sqlite3?|db|kdbx|ovpn)$/i;
const SECRET_TEXT = /sk-ant-|sk-[A-Za-z0-9]{32,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[abeprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.|(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["'][^"'\s$<{]{12,}["']/i;

/**
 * @author ddj 2026年12月16号
 * @description: Build a failed resolution result.
 * @param {string} error User-readable reason.
 * @returns {{ ok: false, error: string }} Failure result.
 */
function fail(error) {
  return { ok: false, error };
}

/**
 * @author ddj 2026年12月16号
 * @description: Normalize line endings and drop a UTF-8 BOM.
 * @param {string} text Raw file text.
 * @returns {string} Normalized text.
 */
function normalizeText(text) {
  return String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/**
 * @author ddj 2026年12月16号
 * @description: Check that a real path is inside one of the workspace roots.
 * @param {string} target Real path to test.
 * @param {string[]} roots Workspace roots.
 * @returns {boolean} Whether the target is inside a root.
 */
function insideRoots(target, roots) {
  return roots.some((root) => {
    let realRoot;
    try { realRoot = realpathSync(root); } catch { return false; }
    return target === realRoot || target.startsWith(realRoot + sep);
  });
}

/**
 * @author ddj 2026年12月16号
 * @description: Find the first regular file for a relative src under the roots.
 * @param {string[]} roots Workspace roots.
 * @param {string} src Relative workspace path.
 * @returns {{ real?: string, error?: string }} Resolved path or reason.
 */
function locateSource(roots, src) {
  const raw = String(src ?? '').trim();
  if (!raw) return { error: '引用缺少 src="工作区文件路径"' };
  if (raw.includes('\0') || isAbsolute(raw) || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) {
    return { error: '引用路径必须是工作区内的相对路径：' + raw };
  }

  for (const root of roots) {
    let real;
    try {
      const candidate = resolve(root, raw);
      if (!statSync(candidate).isFile()) continue;
      real = realpathSync(candidate);
    } catch {
      continue;
    }
    if (!insideRoots(real, roots)) return { error: '引用路径越出工作区：' + raw };
    if (SECRET_NAME.test(real)) return { error: '这个文件像是密钥或凭据文件，拒绝读取：' + raw };
    return { real };
  }
  return { error: '找不到引用文件：' + raw };
}

/**
 * @author ddj 2026年12月16号
 * @description: Read a UTF-8 text file with size, binary and secret guards.
 * @param {string} real Real file path.
 * @param {string} src Display path used in errors.
 * @returns {{ text?: string, error?: string }} File text or reason.
 */
function readSource(real, src) {
  let info;
  try { info = statSync(real); } catch { return { error: '无法读取引用文件：' + src }; }
  if (info.size > MAX_SOURCE_BYTES) return { error: '引用文件过大（超过 4 MB），请改用更小的文件：' + src };

  let text;
  try { text = normalizeText(readFileSync(real, 'utf8')); } catch { return { error: '无法读取引用文件：' + src }; }
  if (text.includes('\0')) return { error: '引用文件是二进制内容，不能作为文本展示：' + src };
  if (SECRET_TEXT.test(text)) return { error: '文件里疑似包含密钥或凭据，拒绝读取：' + src };
  return { text };
}

/**
 * @author ddj 2026年12月16号
 * @description: Pick the display kind from explicit as, falling back to the extension.
 * @param {string} as Requested kind.
 * @param {string} ext Lowercase extension with dot.
 * @returns {'code' | 'text' | null} Display kind, or null when as is invalid.
 */
function resolveKind(as, ext) {
  const wanted = String(as ?? '').trim().toLowerCase();
  if (wanted && wanted !== 'code' && wanted !== 'text') return null;
  if (wanted) return wanted;
  return TEXT_EXTS.has(ext) ? 'text' : 'code';
}

/**
 * @author ddj 2026年12月16号
 * @description: Normalize a heading for exact section lookup.
 * @param {string} text Heading text.
 * @returns {string} Comparable heading label.
 */
function cleanHeading(text) {
  return String(text ?? '').trim().replace(/^#{1,6}\s*/, '').replace(/\s*#+\s*$/, '').replace(/\s+/g, ' ').trim();
}

/**
 * @author ddj 2026年12月16号
 * @description: List Markdown headings outside fenced code blocks.
 * @param {string[]} lines Source lines.
 * @returns {Array<{ line: number, level: number, title: string }>} Headings.
 */
function listHeadings(lines) {
  const headings = [];
  let fence = '';
  for (let index = 0; index < lines.length; index++) {
    const trimmed = (lines[index] ?? '').trim();
    const marker = /^(`{3,}|~{3,})/.exec(trimmed)?.[1] ?? '';
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = '';
      continue;
    }
    if (fence) continue;
    const match = /^(#{1,6})\s+(.+?)\s*$/.exec(trimmed);
    if (match) headings.push({ line: index, level: (match[1] ?? '').length, title: cleanHeading(match[2]) });
  }
  return headings;
}

/**
 * @author ddj 2026年12月16号
 * @description: Find one heading section, including nested subsections.
 * @param {string[]} lines Source lines.
 * @param {string} section Requested heading text.
 * @returns {{ start?: number, end?: number, title?: string, level?: number, error?: string }} Section span or reason.
 */
function sectionSpan(lines, section) {
  const target = cleanHeading(section);
  if (!target) return { error: 'section 不能为空' };

  const headings = listHeadings(lines);
  const hits = headings.filter((item) => item.title === target);
  if (!hits.length) return { error: '找不到小节标题「' + target + '」' };
  if (hits.length > 1) {
    return { error: '小节标题「' + target + '」出现 ' + hits.length + ' 次（第 ' + hits.map((item) => item.line + 1).join('、') + ' 行），请改用行号或写更具体的标题' };
  }

  const hit = hits[0];
  const next = headings.find((item) => item.line > hit.line && item.level <= hit.level);
  const rawEnd = next ? next.line : lines.length;
  let end = rawEnd;
  while (end > hit.line + 1 && !(lines[end - 1] ?? '').trim()) end--;
  return { start: hit.line + 1, end, title: hit.title, level: hit.level };
}

/**
 * @author ddj 2026年12月16号
 * @description: Resolve one workspace code or prose reference into page-ready text.
 * @param {{ roots: string[], src: string, lines?: string, section?: string, as?: string, maxLines?: number, maxBytes?: number }} options Resolution options.
 * @returns {{ ok: true, kind: 'code'|'text', src: string, content: string, start: number, end: number, totalLines: number, lineCount: number, lang: string, markdown: boolean, section?: string, sectionLevel?: number, bytes: number } | { ok: false, error: string }} Resolved content or reason.
 */
export function resolveContentRef(options) {
  if (!options || !Array.isArray(options.roots) || !options.roots.length) return fail('缺少工作区根目录，无法解析引用');

  const src = String(options.src ?? '').trim().replace(/\\/g, '/');
  const located = locateSource(options.roots, src);
  if (located.error || !located.real) return fail(located.error || '找不到引用文件：' + src);

  const ext = extname(located.real).toLowerCase();
  const kind = resolveKind(options.as, ext);
  if (!kind) return fail('as 只能是 code 或 text');
  if (options.section && kind !== 'text') return fail('section 只能用于文案引用；代码请用 lines 定位');
  if (options.section && options.lines) return fail('lines 和 section 只能写一个');

  const loaded = readSource(located.real, src);
  if (loaded.error || loaded.text === undefined) return fail(loaded.error || '无法读取引用文件：' + src);
  const text = loaded.text;
  const lines = text.split('\n');
  let content = text;
  let start = 1;
  let end = lines.length;
  let sectionTitle;
  let sectionLevel;

  if (options.lines) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(String(options.lines).trim());
    if (!match) return fail('lines 应写成 42-61 或 42：' + String(options.lines));
    start = Number(match[1]);
    end = Number(match[2] ?? match[1]);
    if (start < 1 || end < start || end > lines.length) return fail('行段 ' + String(options.lines) + ' 超出文件范围（共 ' + lines.length + ' 行）');
    content = lines.slice(start - 1, end).join('\n');
  } else if (options.section) {
    const span = sectionSpan(lines, String(options.section));
    if (span.error || span.start === undefined || span.end === undefined) return fail(span.error || '找不到小节');
    start = span.start;
    end = span.end;
    sectionTitle = span.title;
    sectionLevel = span.level;
    content = lines.slice(start - 1, end).join('\n');
  }

  const lineCount = content.split('\n').length;
  const maxLines = Number(options.maxLines ?? CONTENT_REF_MAX_LINES) || CONTENT_REF_MAX_LINES;
  const maxBytes = Number(options.maxBytes ?? CONTENT_REF_MAX_BYTES) || CONTENT_REF_MAX_BYTES;
  if (lineCount > maxLines) return fail('引用范围过大（' + lineCount + ' 行，上限 ' + maxLines + ' 行），请按函数或小节拆小');
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > maxBytes) return fail('引用范围过大（' + Math.ceil(bytes / 1024) + ' KB，上限 ' + Math.max(1, Math.floor(maxBytes / 1024)) + ' KB），请按小节拆小');

  return {
    ok: true,
    kind,
    src,
    content,
    start,
    end,
    totalLines: lines.length,
    lineCount,
    lang: ext ? ext.slice(1) : kind === 'text' ? 'txt' : 'plain',
    markdown: MD_EXTS.has(ext),
    ...(sectionTitle ? { section: sectionTitle, sectionLevel } : {}),
    bytes,
  };
}
