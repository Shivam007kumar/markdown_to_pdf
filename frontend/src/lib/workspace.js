import { useEffect, useLayoutEffect, useState } from 'react';

export function usePreference(key, fallback) {
  const [value, setValue] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { /* Continue with the in-memory preference. */ }
  }, [key, value]);
  return [value, setValue];
}

export function useTheme() {
  const [preference, setTheme] = usePreference('md2pdf-theme', 'system');
  const theme = preference === 'light' || preference === 'dark' ? preference : 'system';
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const dark = theme === 'dark' || (theme === 'system' && systemDark);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  return { theme, setTheme, dark };
}

function scrollProgress(element) {
  const range = element.scrollHeight - element.clientHeight;
  return range > 0 ? element.scrollTop / range : 0;
}


export function mapScroll(source, target, editor, preview) {
  const fallback = scrollProgress(source) * (target.scrollHeight - target.clientHeight);
  if (!editor || !preview || !editor.scrollDOM.isConnected) return fallback;

  const fromEditor = source === editor.scrollDOM;
  const editorRange = editor.scrollDOM.scrollHeight - editor.scrollDOM.clientHeight;
  const previewRange = preview.scrollHeight - preview.clientHeight;
  const previewTop = preview.getBoundingClientRect().top - preview.scrollTop;
  const editorOffset = editor.documentTop - editor.scrollDOM.getBoundingClientRect().top + editor.scrollDOM.scrollTop;
  const anchors = [[0, 0]];
  for (const block of preview.querySelectorAll('.preview-container [data-source-line]')) {
    const line = Number(block.dataset.sourceLine);
    if (!Number.isInteger(line) || line < 1 || line > editor.state.doc.lines) continue;
    const sourceY = editor.lineBlockAt(editor.state.doc.line(line).from).top + editorOffset;
    const previewY = block.getBoundingClientRect().top - previewTop;
    const [previousSource, previousPreview] = anchors.at(-1);
    if (sourceY > previousSource && previewY > previousPreview && sourceY < editorRange && previewY < previewRange) {
      anchors.push([sourceY, previewY]);
    }
  }
  if (anchors.length === 1) return fallback;
  anchors.push([editorRange, previewRange]);
  const axis = fromEditor ? 0 : 1;
  const index = anchors.findIndex((anchor, i) => i > 0 && source.scrollTop <= anchor[axis]);
  if (index < 1) return fallback;
  const from = anchors[index - 1];
  const to = anchors[index];
  const fraction = (source.scrollTop - from[axis]) / (to[axis] - from[axis]);
  return from[1 - axis] + fraction * (to[1 - axis] - from[1 - axis]);
}
