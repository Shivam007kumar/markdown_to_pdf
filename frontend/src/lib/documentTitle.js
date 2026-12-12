const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const fallbackTitle = 'Untitled';
const titleScanBytes = new Uint8Array(8192);

function titlePrefix(markdown) {
  // encodeInto stops at a complete Unicode character when the buffer fills.
  const prefix = markdown.slice(0, titleScanBytes.length);
  const { read } = new TextEncoder().encodeInto(prefix, titleScanBytes);
  return prefix.slice(0, read);
}

function limitText(text, max, preferWords = false) {
  const parts = segmenter
    ? Array.from(segmenter.segment(text), ({ segment }) => segment)
    : Array.from(text);
  if (parts.length <= max) return text;
  const prefix = parts.slice(0, max).join('');
  if (preferWords && parts[max] !== ' ') {
    const boundary = prefix.lastIndexOf(' ');
    if (boundary > prefix.length / 2) return prefix.slice(0, boundary);
  }
  return prefix.trimEnd();
}

export function normalizeManualTitle(title, max = 120) {
  const text = title.trim();
  // Match the share API's character budget while keeping whole graphemes.
  let size = 0;
  let result = '';
  for (const { segment } of segmenter?.segment(text) ?? Array.from(text, segment => ({ segment }))) {
    size += Array.from(segment).length;
    if (size > max) break;
    result += segment;
  }
  return result.trimEnd();
}

export function deriveDocumentTitle(markdown = '') {
  const lines = titlePrefix(markdown).replace(/^\uFEFF/, '').split(/\r\n?|\n/, 80);
  const first = lines.findIndex(line => line.trim());
  const frontMatterEnd = first >= 0 && lines[first].trim() === '---'
    ? lines.findIndex((line, index) => index > first && /^(---|\.\.\.)$/.test(line.trim()))
    : -1;
  let fence = '';
  let mathEnd = '';
  let inComment = false;

  for (let line of lines.slice(frontMatterEnd + 1)) {
    line = line.replace(/^(?:\s*>[ \t]*)+/, '').trim();
    const marker = line.match(/^(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = '';
      continue;
    }
    if (mathEnd) {
      if (line.includes(mathEnd)) mathEnd = '';
      continue;
    }

    // Remove comments while preserving any prose before or after them.
    let visible = '';
    while (line) {
      const delimiter = inComment ? '-->' : '<!--';
      const offset = line.indexOf(delimiter);
      if (offset < 0) {
        if (!inComment) visible += line;
        break;
      }
      if (!inComment) visible += line.slice(0, offset);
      inComment = !inComment;
      line = line.slice(offset + delimiter.length);
    }
    line = visible.trim();
    const openingFence = line.match(/^(`{3,}|~{3,})/);
    if (openingFence) {
      fence = openingFence[1];
      continue;
    }
    if (line.startsWith('$$') || line.startsWith('\\[')) {
      const end = line.startsWith('$$') ? '$$' : '\\]';
      const close = line.indexOf(end, 2);
      if (close < 0) mathEnd = end;
      line = close < 0 ? '' : line.slice(close + end.length).trim();
    }
    line = line
      .replace(/^(?:#{1,6}\s+|(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)+/, '')
      .replace(/!?\[([^\[\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)|!?\[([^\[\]\n]*)\]\[[^\]\n]*\]/g,
        (match, label, reference) => match.startsWith('!') ? '' : (label ?? reference))
      .replace(/!\[[^\]\n]*\]/g, '')
      .replace(/^\[[^\]\n]+\]:.*$/, '')
      .replace(/<\/?[a-z][^>]*>/gi, match => /^<\w+:\/\//.test(match) ? match : '')
      .replace(/(?:\b(?:https?:\/\/|www\.)|<mailto:)\S+/gi, '')
      .replace(/\$[^$\n]+\$|\\\([^\n]*?\\\)/g, '')
      .normalize('NFC')
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
      .trim();
    if (/[\p{L}\p{N}]/u.test(line)) return limitText(line, 60, true);
  }
  return fallbackTitle;
}

export function documentTitle({ title, markdown }) {
  return title?.trim() || deriveDocumentTitle(markdown);
}

export function duplicateDocumentTitle(title, existingTitles) {
  const names = new Set(existingTitles);
  for (let count = 1; ; count++) {
    const suffix = count === 1 ? ' (copy)' : ` (copy ${count})`;
    const candidate = normalizeManualTitle(title, 120 - suffix.length) + suffix;
    if (!names.has(candidate)) return candidate;
  }
}

export function pdfFilenameTitle(title) {
  const safe = (title ?? '').replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, ' ')
    .trim().replace(/[. ]+$/, '').replace(/\.pdf$/i, '').replace(/[. ]+$/, '').trim();
  if (!safe || /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\s*\.|$)/i.test(safe)) return 'MD2PDF-Document';
  return normalizeManualTitle(safe) || 'MD2PDF-Document';
}
