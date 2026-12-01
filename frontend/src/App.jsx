import React, { useState, useEffect, useMemo, useCallback } from 'react';
import localforage from 'localforage';
import Editor from './components/Editor';
import Preview from './components/Preview';
import CSSEditor from './components/CSSEditor';
import ExportButton from './components/ExportButton';
import ShareButton from './components/ShareButton';
import SharedView from './components/SharedView';
import WebViewBanner from './components/WebViewBanner';
import { Type, Code, Eye, Github, ChevronLeft, Check, Clipboard, Trash2, SpellCheck } from 'lucide-react';

const DEFAULT_MARKDOWN = '# Hello Markdown\n\nEdit me to see live preview!\n\n$$x^2 + y^2 = z^2$$';

function App() {
  const [markdown, setMarkdown] = useState('');
  const [customCss, setCustomCss] = useState('h1 {\n  color: #2c3e50;\n}');
  const [hasUserContent, setHasUserContent] = useState(false);
  const [imageMap, setImageMap] = useState({});
  const [saveStatus, setSaveStatus] = useState('idle'); // idle, saving, saved
  const [isInitialized, setIsInitialized] = useState(false);
  const [title, setTitle] = useState('');
  const [landscape, setLandscape] = useState(false);
  const [isMermaidRendering, setIsMermaidRendering] = useState(false);
  const [hasDoubleEscapedMath, setHasDoubleEscapedMath] = useState(false);
  const [hasUndelimitedLatex, setHasUndelimitedLatex] = useState(false);
  const [spellcheckEnabled, setSpellcheckEnabled] = useState(true);

  const handleFixLatex = useCallback(() => {
    // 1. Replace all \\(...\\) with \(...\) and \\[...\\] with \[...\]
    // 2. Wrap all undelimited LaTeX expressions with $...$
    setMarkdown((prev) => {
      // Step 1: normalize double-escaped delimiters
      let result = prev
        .replace(/\\\\(\([\s\S]*?\\\\[)])/g, (_, inner) => {
          const content = inner.slice(1, inner.lastIndexOf('\\\\'));
          return `\\(${content}\\)`;
        })
        .replace(/\\\\(\[[\s\S]*?\\\\\])/g, (_, inner) => {
          const content = inner.slice(1, inner.lastIndexOf('\\\\'));
          return `\\[${content}\\]`;
        });

      // Step 2: wrap undelimited LaTeX expressions with $...$
      // Uses the same detection logic as markdownLinter.js detectUndelimitedLatex,
      // but operates as a pure string transformation (no CodeMirror view).

      // Unmistakable LaTeX command pattern (same as markdownLinter.js)
      const LATEX_CMD = /\\(?:text|frac|mathbin|Vert|cdot|sqrt|sum|int|left|right|Delta|alpha|beta|gamma|theta|lambda|mu|pi|sigma|omega|Sigma|Omega|nabla|partial|infty|approx|leq|geq|neq|in|cup|cap|subset|forall|exists)\b|[A-Za-z0-9]_\{[^}]{1,20}\}|[A-Za-z0-9]\^\{[^}]{1,20}\}/;

      // Mask regions that must not be touched: fenced code, inline code, existing math, URLs
      // We build a list of [start, end] ranges to skip, then collect replacements outside them.
      const skipRanges = [];

      // Fenced code blocks
      const fencedRe = /^(`{3,}|~{3,})([ \t]*[^\n]*)?\n[\s\S]*?\n\1[ \t]*$/gm;
      let fm;
      fencedRe.lastIndex = 0;
      while ((fm = fencedRe.exec(result)) !== null) {
        skipRanges.push([fm.index, fm.index + fm[0].length]);
      }
      // Inline code (single and multi-backtick)
      const inlineCodeRe = /(`{1,})[\s\S]*?\1/g;
      inlineCodeRe.lastIndex = 0;
      while ((fm = inlineCodeRe.exec(result)) !== null) {
        skipRanges.push([fm.index, fm.index + fm[0].length]);
      }
      // Existing $$ display math
      const ddMathRe = /\$\$[\s\S]*?\$\$/g;
      ddMathRe.lastIndex = 0;
      while ((fm = ddMathRe.exec(result)) !== null) {
        skipRanges.push([fm.index, fm.index + fm[0].length]);
      }
      // Existing \[...\] and \\[...\\]
      const bracketMathRe = /\\{1,2}\[[\s\S]*?\\{1,2}\]/g;
      bracketMathRe.lastIndex = 0;
      while ((fm = bracketMathRe.exec(result)) !== null) {
        skipRanges.push([fm.index, fm.index + fm[0].length]);
      }
      // Existing \(...\) and \\(...\\)
      const parenMathRe = /\\{1,2}\([\s\S]*?\\{1,2}\)/g;
      parenMathRe.lastIndex = 0;
      while ((fm = parenMathRe.exec(result)) !== null) {
        skipRanges.push([fm.index, fm.index + fm[0].length]);
      }
      // Existing inline $...$
      const inlineDollarRe = /\$(?!\s)([^$\n]+?)(?<!\s)\$/g;
      inlineDollarRe.lastIndex = 0;
      while ((fm = inlineDollarRe.exec(result)) !== null) {
        skipRanges.push([fm.index, fm.index + fm[0].length]);
      }
      // URLs
      const urlRe = /https?:\/\/\S+/g;
      urlRe.lastIndex = 0;
      while ((fm = urlRe.exec(result)) !== null) {
        skipRanges.push([fm.index, fm.index + fm[0].length]);
      }

      // Sort and merge skip ranges
      skipRanges.sort((a, b) => a[0] - b[0]);
      const merged = [];
      for (const r of skipRanges) {
        if (merged.length > 0 && r[0] <= merged[merged.length - 1][1]) {
          merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], r[1]);
        } else {
          merged.push([...r]);
        }
      }

      function isInSkipRange(start, end) {
        return merged.some(([s, e]) => start < e && end > s);
      }

      // Collect replacements: { from, to, insert }
      // Work line by line to find undelimited expressions
      const replacements = [];
      const lines = result.split('\n');
      let lineStart = 0;

      for (const line of lines) {
        const lineEnd = lineStart + line.length;

        if (LATEX_CMD.test(line)) {
          const coveredOnLine = []; // [start, end] relative to lineStart

          // 1. Parenthesized spans containing LaTeX (up to 120 chars with one nested level)
          const parenRe2 = /\(([^()]{0,120}(?:\([^()]{0,60}\)[^()]{0,60}){0,3})\)/g;
          let pm2;
          parenRe2.lastIndex = 0;
          while ((pm2 = parenRe2.exec(line)) !== null) {
            const inner = pm2[1];
            if (!LATEX_CMD.test(inner)) continue;
            // False positive: all-uppercase identifiers or no LaTeX command
            if (/^[A-Z][A-Z0-9_]*$/.test(inner.trim()) && !/\\/.test(inner)) continue;

            const absStart = lineStart + pm2.index;
            const absEnd = absStart + pm2[0].length;

            if (isInSkipRange(absStart, absEnd)) continue;

            // Check already covered
            if (coveredOnLine.some(([s, e]) => pm2.index < e && pm2.index + pm2[0].length > s)) continue;
            coveredOnLine.push([pm2.index, pm2.index + pm2[0].length]);

            // inner content in result (not masked, so read from result directly)
            const origInner = result.slice(absStart + 1, absEnd - 1);
            replacements.push({ from: absStart, to: absEnd, insert: `($${origInner}$)` });
          }

          // 2. Bare (non-parenthesized) LaTeX spans
          const markerRe2 = /\\(?:text|frac|mathbin|Vert|cdot|sqrt|sum|int|left|right|Delta|alpha|beta|gamma|theta|lambda|mu|pi|sigma|omega|Sigma|Omega|nabla|partial|infty|approx|leq|geq|neq|in|cup|cap|subset|forall|exists)\b|[A-Za-z0-9]_\{[^}]{1,20}\}|[A-Za-z0-9]\^\{[^}]{1,20}\}/g;
          let mm2;
          markerRe2.lastIndex = 0;
          while ((mm2 = markerRe2.exec(line)) !== null) {
            const markerPos = mm2.index;
            if (coveredOnLine.some(([s, e]) => markerPos >= s && markerPos < e)) continue;

            const mathTokenChars = /[A-Za-z0-9\\{}_^=+\-. ]/;
            let spanStart = mm2.index;
            let spanEnd = mm2.index + mm2[0].length;

            while (spanStart > 0 && mathTokenChars.test(line[spanStart - 1]) && (spanEnd - spanStart) < 120) spanStart--;
            while (spanEnd < line.length && mathTokenChars.test(line[spanEnd]) && (spanEnd - spanStart) < 120) spanEnd++;
            while (spanStart < spanEnd && line[spanStart] === ' ') spanStart++;
            while (spanEnd > spanStart && line[spanEnd - 1] === ' ') spanEnd--;

            const candidate = line.slice(spanStart, spanEnd);
            if (!LATEX_CMD.test(candidate)) continue;
            if (/^[A-Z][A-Z0-9_]*$/.test(candidate.trim()) && !/\\/.test(candidate)) continue;

            if (coveredOnLine.some(([s, e]) => spanStart < e && spanEnd > s)) continue;

            const absStart = lineStart + spanStart;
            const absEnd = lineStart + spanEnd;

            if (isInSkipRange(absStart, absEnd)) continue;

            coveredOnLine.push([spanStart, spanEnd]);
            const origExpr = result.slice(absStart, absEnd);
            replacements.push({ from: absStart, to: absEnd, insert: `$${origExpr}$` });
          }
        }

        lineStart = lineEnd + 1; // +1 for '\n'
      }

      // Apply replacements right-to-left to avoid position drift
      if (replacements.length > 0) {
        replacements.sort((a, b) => b.from - a.from);
        for (const { from, to, insert } of replacements) {
          result = result.slice(0, from) + insert + result.slice(to);
        }
      }

      return result;
    });
  }, []);

  // Mobile states
  const [activeMobileView, setActiveMobileView] = useState('preview'); // 'preview', 'editor', 'css'
  const [showTooltip, setShowTooltip] = useState(false);
  const [hasShownTooltip, setHasShownTooltip] = useState(false);

  // Routing: check for /shared/:id before any localforage reads
  const sharedMatch = window.location.pathname.match(/^\/shared\/([A-Za-z0-9]{12})\/?$/);
  const isSharedPath = window.location.pathname.startsWith('/shared/');
  if (isSharedPath && !sharedMatch) {
    // Invalid /shared/... path — render not-found
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50 p-6">
        <div className="text-center max-w-sm flex flex-col gap-4">
          <p className="text-2xl font-bold text-slate-800">Link not found</p>
          <p className="text-slate-500 text-sm leading-relaxed">
            This shared link has expired or does not exist.
          </p>
          <a
            href="/"
            className="inline-block mt-2 px-6 py-2.5 bg-slate-900 text-white font-semibold rounded-xl shadow hover:bg-slate-700 transition-colors text-sm"
          >
            Open MD2PDF Editor
          </a>
        </div>
      </div>
    );
  }
  if (sharedMatch) {
    return <SharedView id={sharedMatch[1]} />;
  }

  // Load draft on mount
  useEffect(() => {
    localforage.getItem('md2pdf_draft').then((draft) => {
      if (draft) {
        if (draft.markdown !== undefined) setMarkdown(draft.markdown);
        if (draft.customCss !== undefined) setCustomCss(draft.customCss);
        if (draft.imageMap !== undefined) setImageMap(draft.imageMap);
        setHasUserContent(true);
      }
      setIsInitialized(true);
    });
    localforage.getItem('md2pdf-title').then(v => { if (v) setTitle(v); });
    localforage.getItem('md2pdf-landscape').then(v => { if (v !== null) setLandscape(!!v); });
    localforage.getItem('md2pdf-spellcheck').then(v => { if (v !== null && v !== undefined) setSpellcheckEnabled(!!v); });
  }, []);

  // Save to draft whenever content changes
  useEffect(() => {
    if (!isInitialized) return;
    
    // Don't auto-save if everything is completely empty and no user content yet
    if (!hasUserContent && markdown === '' && Object.keys(imageMap).length === 0) return;
    
    setSaveStatus('saving');
    
    const draftData = {
      markdown,
      customCss,
      imageMap
    };
    
    const timer = setTimeout(() => {
      localforage.setItem('md2pdf_draft', draftData).then(() => {
        setSaveStatus('saved');
        setTimeout(() => setSaveStatus('idle'), 2500);
      });
    }, 800); // Debounce saving
    
    return () => clearTimeout(timer);
  }, [markdown, customCss, imageMap, isInitialized, hasUserContent]);

  // Auto-save title
  useEffect(() => {
    const t = setTimeout(() => localforage.setItem('md2pdf-title', title), 300);
    return () => clearTimeout(t);
  }, [title]);

  // Auto-save landscape
  useEffect(() => {
    localforage.setItem('md2pdf-landscape', landscape);
  }, [landscape]);

  // Auto-save spellcheck toggle
  useEffect(() => {
    localforage.setItem('md2pdf-spellcheck', spellcheckEnabled);
  }, [spellcheckEnabled]);

  useEffect(() => {
    if (hasUserContent && !hasShownTooltip) {
      setShowTooltip(true);
      setHasShownTooltip(true);
      const timer = setTimeout(() => setShowTooltip(false), 4500);
      return () => clearTimeout(timer);
    }
  }, [hasUserContent, hasShownTooltip]);

  const [debouncedMarkdown, setDebouncedMarkdown] = useState(markdown);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedMarkdown(markdown), 300);
    return () => clearTimeout(timer);
  }, [markdown]);

  const resolvedMarkdownForExport = useMemo(() => {
    let result = markdown;
    Object.keys(imageMap).forEach((blobUrl) => {
      result = result.split(blobUrl).join(imageMap[blobUrl]);
    });
    return result;
  }, [markdown, imageMap]);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setMarkdown(text);
        setHasUserContent(true);
        setActiveMobileView('preview');
      }
    } catch (err) {
      console.error('Clipboard access denied or failed:', err);
      // Fallback is handled by the textarea below the button, no alert needed.
    }
  };

  const handleManualPaste = (e) => {
    const text = e.target.value;
    setMarkdown(text);
    if (text.trim() !== '') {
      setHasUserContent(true);
      setActiveMobileView('preview');
    }
  };

  const loadExample = () => {
    setMarkdown(DEFAULT_MARKDOWN);
    setHasUserContent(true);
    setActiveMobileView('preview');
  };

  const handleClearDocument = async () => {
    await localforage.removeItem('md2pdf_draft');
    setMarkdown('');
    setCustomCss('h1 {\n  color: #2c3e50;\n}');
    setImageMap({});
    setHasUserContent(false);
    setActiveMobileView('preview');
  };

  // Render Landing State (Zero Content)
  if (!hasUserContent) {
    return (
      <div className="flex flex-col h-screen bg-slate-50 font-sans text-slate-900 items-center justify-center p-6 sm:p-8">
        <WebViewBanner />
        <div className="max-w-md w-full flex flex-col items-center gap-6">
          <div className="w-20 h-20 flex items-center justify-center rounded-2xl bg-white p-3 shadow-md border border-slate-200">
            {/* The white logo looks better on a dark bg, but keeping docs_white with black tint or use docs.png */}
            <img src="/docs.png" alt="MD2PDF Logo" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-4xl md:text-5xl font-bold tracking-tight bg-gradient-to-r from-slate-900 to-slate-700 bg-clip-text text-transparent text-center">MD2PDF</h1>
          <p className="text-slate-500 text-center text-lg leading-relaxed">
            Convert Markdown into beautiful PDFs instantly.
          </p>

          <div className="w-full mt-4 flex flex-col gap-4">
            <button 
              onClick={handlePaste}
              className="flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white p-4 rounded-xl font-semibold shadow-lg transition-transform active:scale-95 text-lg w-full"
            >
              <Clipboard className="w-5 h-5" />
              Paste from Clipboard
            </button>
            
            <div className="relative w-full">
              <textarea 
                placeholder="Or manually paste plain markdown here..."
                onChange={handleManualPaste}
                rows={5}
                className="w-full p-4 rounded-xl border border-slate-200 shadow-inner bg-white text-sm focus:ring-2 focus:ring-slate-900 focus:outline-none resize-none"
              />
            </div>

            <button 
              onClick={loadExample}
              className="text-slate-500 hover:text-slate-800 text-sm font-medium underline underline-offset-4 mt-2 transition-colors"
            >
              Start with an example template
            </button>
            <div className="mt-8 px-6 py-4 bg-white/40 backdrop-blur-xl border border-white/60 rounded-2xl shadow-sm w-full">
              <p className="text-sm text-center text-slate-700 font-medium">
                If you find MD2PDF useful, show some love with a <a href="https://github.com/Shivam007kumar/markdown_to_pdf" target="_blank" rel="noopener noreferrer" className="text-blue-600 font-bold hover:underline">⭐ Star on GitHub</a>!
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell flex flex-col h-screen bg-white font-sans text-slate-900 overflow-hidden relative">
      <WebViewBanner />
      {/* Header */}
      <header className="px-4 md:px-6 py-2 md:py-3 border-b border-slate-200 bg-white z-10 shrink-0">

        {/* Mobile Row 1: Logo + MD2PDF (left) · Share + Export PDF (right) */}
        <div className="flex items-center justify-between gap-2 md:hidden">
          <div className="flex items-center gap-2 min-w-0 shrink">
            <div className="w-8 h-8 flex shrink-0 items-center justify-center rounded-lg bg-white p-1 shadow-sm border border-slate-200/60">
              <img src="/docs.png" alt="MD2PDF Logo" className="w-full h-full object-contain drop-shadow-sm" />
            </div>
            <div className="flex flex-col min-w-0">
              <h1 className="text-xl font-bold tracking-tight bg-gradient-to-r from-slate-900 to-slate-700 bg-clip-text text-transparent leading-none">MD2PDF</h1>
              {saveStatus === 'saving' && <span className="text-[10px] text-slate-400 font-medium mt-0.5 animate-pulse">Saving...</span>}
              {saveStatus === 'saved' && <span className="text-[10px] text-emerald-500 font-medium mt-0.5 truncate">Saved</span>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ExportButton title={title} landscape={landscape} isPrinting={isMermaidRendering} />
            <ShareButton title={title} markdown={resolvedMarkdownForExport} customCss={customCss} />
          </div>
        </div>

        {/* Mobile Row 2: Title input · Orientation · Spellcheck · Clear */}
        <div className="flex items-center gap-2 mt-2 md:hidden">
          <input
            type="text"
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Document title…"
            className="h-8 flex-1 min-w-0 bg-gray-50 focus:bg-white border border-gray-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-md px-3 py-1 text-sm font-medium text-gray-800 placeholder-gray-400 outline-none transition-colors"
          />
          {/* Mobile orientation icon button */}
          <button
            className="md:hidden h-8 w-9 flex shrink-0 items-center justify-center border border-slate-200 rounded-md hover:bg-slate-50 transition-colors text-slate-600"
            onClick={() => setLandscape(prev => !prev)}
            title={landscape ? 'Switch to Portrait' : 'Switch to Landscape'}
            aria-label={landscape ? 'Switch to Portrait' : 'Switch to Landscape'}
          >
            {landscape ? (
              // Landscape icon (horizontal page)
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <rect x="1" y="4" width="16" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.5"/>
              </svg>
            ) : (
              // Portrait icon (vertical page)
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <rect x="4" y="1" width="10" height="16" rx="1.5" stroke="currentColor" strokeWidth="1.5"/>
              </svg>
            )}
          </button>
          {/* Spellcheck toggle */}
          <button
            onClick={() => setSpellcheckEnabled(prev => !prev)}
            title={spellcheckEnabled ? 'Disable spellcheck' : 'Enable spellcheck'}
            className={`flex shrink-0 items-center justify-center h-8 w-8 border rounded-md transition-colors ${spellcheckEnabled ? 'text-blue-700 border-blue-200 bg-blue-50 hover:bg-blue-100' : 'text-slate-600 border-slate-200 hover:bg-slate-50'}`}
          >
            <SpellCheck className="w-4 h-4" />
          </button>
          {/* Clear button */}
          <button
            onClick={handleClearDocument}
            className="h-8 w-8 flex shrink-0 items-center justify-center border border-gray-200 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 hover:border-red-200 transition-colors"
            title="Clear Document"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        {/* Desktop row — hidden on mobile */}
        <div className="hidden md:flex items-center gap-2">
          {/* Logo + MD2PDF */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-10 h-10 flex shrink-0 items-center justify-center rounded-xl bg-white p-1.5 shadow-sm border border-slate-200/60 transition-transform hover:scale-105">
              <img src="/docs.png" alt="MD2PDF Logo" className="w-full h-full object-contain drop-shadow-sm" />
            </div>
            <div className="flex flex-col min-w-0">
              <h1 className="text-2xl font-bold tracking-tight bg-gradient-to-r from-slate-900 to-slate-700 bg-clip-text text-transparent leading-none">MD2PDF</h1>
              {saveStatus === 'saving' && <span className="text-[11px] text-slate-400 font-medium mt-0.5 animate-pulse">Saving...</span>}
              {saveStatus === 'saved' && <span className="text-[11px] text-emerald-500 font-medium mt-0.5 truncate">Saved</span>}
            </div>
          </div>

          {/* Title input */}
          <input
            type="text"
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Document title…"
            className="h-9 flex-none w-52 bg-gray-50 focus:bg-white border border-gray-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-md px-3 py-1 text-sm font-medium text-gray-800 placeholder-gray-400 outline-none transition-colors"
          />

          {/* Desktop sliding pill orientation toggle */}
          <div className={`orientation-toggle${landscape ? ' landscape' : ''}`} role="group" aria-label="Page orientation">
            <button
              className={`orientation-option${!landscape ? ' active' : ''}`}
              onClick={() => setLandscape(false)}
              aria-pressed={!landscape}
            >
              📄 Portrait
            </button>
            <button
              className={`orientation-option${landscape ? ' active' : ''}`}
              onClick={() => setLandscape(true)}
              aria-pressed={landscape}
            >
              🖥 Landscape
            </button>
          </div>

          {/* Spellcheck toggle */}
          <button
            onClick={() => setSpellcheckEnabled(prev => !prev)}
            title={spellcheckEnabled ? 'Disable spellcheck' : 'Enable spellcheck'}
            className={`flex shrink-0 items-center gap-1.5 text-sm font-medium border rounded-lg px-2.5 py-1.5 h-9 transition-colors ${spellcheckEnabled ? 'text-blue-700 border-blue-200 bg-blue-50 hover:bg-blue-100' : 'text-slate-600 border-slate-200 hover:bg-slate-50'}`}
          >
            <SpellCheck className="w-4 h-4" />
            <span>Spellcheck</span>
          </button>

          {/* Clear button */}
          <button
            onClick={handleClearDocument}
            className="h-9 md:px-2.5 flex shrink-0 items-center justify-center border border-gray-200 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 hover:border-red-200 transition-colors px-2.5"
            title="Clear Document"
          >
            <Trash2 className="w-4 h-4" />
            <span className="ml-1.5 hidden lg:inline text-sm font-medium">Clear</span>
          </button>

          {/* GitHub link */}
          <a
            href="https://github.com/Shivam007kumar/markdown_to_pdf"
            target="_blank"
            rel="noopener noreferrer"
            className="flex shrink-0 items-center gap-2 text-sm font-semibold text-slate-700 border border-gray-300 bg-white hover:bg-gray-50 hover:border-gray-400 px-3 py-1.5 h-9 rounded-lg transition-all"
            title="Star us on GitHub!"
          >
            <Github className="w-4 h-4" />
            <span className="hidden lg:inline">Star on GitHub</span>
          </a>

          {/* Share + Export PDF */}
          <div className="flex shrink-0 items-center gap-2 ml-auto">
            <ExportButton title={title} landscape={landscape} isPrinting={isMermaidRendering} />
            <ShareButton title={title} markdown={resolvedMarkdownForExport} customCss={customCss} />
          </div>
        </div>
      </header>

      {/* Main Content: Flex column on mobile, row on tablet/desktop */}
      <main className="split-workspace flex flex-col md:flex-row flex-1 overflow-hidden min-h-0 relative">
        
        {/* Editor Panel 
            Mobile: Show only if activeMobileView is 'editor' or 'css'
            Desktop (md+): Always show taking half width (w-1/2)
        */}
        <div className={`editor-pane
          md:w-1/2 md:flex flex-col border-r border-slate-200 min-h-0 bg-white
          ${(activeMobileView === 'editor' || activeMobileView === 'css') ? 'flex flex-1 absolute inset-0 z-20 md:static' : 'hidden md:flex'}
        `}>
          {/* Editor Header/Tabs */}
          <div className="flex border-b border-slate-200 bg-slate-50 shrink-0 justify-between items-center">
            <div className="flex">
              <button 
                onClick={() => setActiveMobileView('editor')}
                className={`flex items-center gap-2 px-4 md:px-6 py-3 text-sm font-medium transition-colors ${activeMobileView === 'editor' ? 'bg-white border-r border-slate-200 text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Type className="w-4 h-4" />
                <span className="hidden sm:inline">Markdown</span>
              </button>
              <button 
                onClick={() => setActiveMobileView('css')}
                className={`flex items-center gap-2 px-4 md:px-6 py-3 text-sm font-medium transition-colors ${activeMobileView === 'css' ? 'bg-white border-l border-r border-slate-200 text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Code className="w-4 h-4" />
                <span className="hidden sm:inline">CSS</span>
              </button>
            </div>
            
            {/* Mobile "Done" button to close editor overlay */}
            <div className="flex items-center gap-2">
              {(hasDoubleEscapedMath || hasUndelimitedLatex) && (
                <button
                  onClick={handleFixLatex}
                  title='Fix LaTeX: normalize \\(…\\) delimiters and wrap undelimited expressions'
                  className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100 transition-colors"
                >
                  Fix LaTeX
                </button>
              )}
              <button 
                onClick={() => setActiveMobileView('preview')}
                className="md:hidden flex items-center gap-1.5 px-4 text-sm font-semibold text-blue-600 hover:text-blue-800"
              >
                <Check className="w-4 h-4" />
                Done
              </button>
            </div>
          </div>

          {/* Editor Container */}
          <div className="flex-1 overflow-auto bg-white min-h-0">
            {activeMobileView === 'css' ? (
              <CSSEditor value={customCss} onChange={setCustomCss} />
            ) : (
              <Editor 
                value={markdown} 
                onChange={(val) => { setMarkdown(val); }} 
                onImageAdded={(blobUrl, base64) => setImageMap(prev => ({...prev, [blobUrl]: base64}))} 
                onHasDoubleEscapedMath={setHasDoubleEscapedMath}
                onHasUndelimitedLatex={setHasUndelimitedLatex}
                spellcheckEnabled={spellcheckEnabled}
              />
            )}
          </div>
        </div>

        {/* Preview Panel
            Mobile: Show only if activeMobileView is 'preview'
            Desktop (md+): Always show taking half width
        */}
        <div className={`preview-pane
          md:w-1/2 bg-slate-50 min-h-0
          ${activeMobileView === 'preview' ? 'flex flex-col flex-1 relative' : 'hidden md:flex flex-col'}
        `}>
          {/* Top Bar on Mobile for Edit Button */}
          <div className="flex items-center justify-between px-4 py-2 border-b border-slate-200 bg-slate-50 shrink-0" data-print-hide="true">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-500">
              <Eye className="w-4 h-4" />
              Live Preview
            </div>
            <button
              onClick={() => setActiveMobileView('editor')}
              className="md:hidden flex items-center gap-1.5 px-4 py-1.5 bg-white border border-slate-200 shadow-sm rounded-lg text-sm font-semibold text-slate-700 active:bg-slate-100 transition-transform active:scale-95"
            >
              <Type className="w-4 h-4" />
              Edit
            </button>
          </div>
          
          <div className="flex-1 overflow-auto bg-white p-4 md:p-6 min-h-0">
            <Preview markdown={debouncedMarkdown} customCss={customCss} onRenderingChange={setIsMermaidRendering} />
          </div>
        </div>
      </main>

      {/* Floating Star on Desktop Only */}
      <div className={`hidden md:flex fixed bottom-6 left-4 z-40 transition-all duration-300 ${activeMobileView !== 'preview' ? 'opacity-0 pointer-events-none translate-y-4' : 'opacity-100 translate-y-0'}`}>
        <div className="relative flex items-center">
          
          {/* Fading Tooltip */}
          <div className={`absolute left-16 px-4 py-2 bg-slate-800/90 backdrop-blur-md text-white font-semibold text-sm rounded-2xl shadow-xl border border-white/10 whitespace-nowrap transition-all duration-700 origin-left ${showTooltip ? 'opacity-100 scale-100 translate-x-0' : 'opacity-0 scale-95 -translate-x-2 pointer-events-none'}`}>
            Show some love! ⭐
            <div className="absolute top-1/2 -left-2 -translate-y-1/2 w-0 h-0 border-t-8 border-t-transparent border-b-8 border-b-transparent border-r-8 border-r-slate-800/90"></div>
          </div>

          <a
            href="https://github.com/Shivam007kumar/markdown_to_pdf"
            target="_blank"
            rel="noopener noreferrer"
            className="flex shadow-[0_8px_32px_rgba(0,0,0,0.12)] items-center justify-center bg-white/40 backdrop-blur-2xl saturate-[150%] border-t border-l border-white/70 border-b border-r border-white/40 p-3.5 rounded-full text-slate-700 hover:scale-110 hover:bg-white/60 transition-all"
            title="Show some love on GitHub!"
          >
            <Github className="w-6 h-6" />
          </a>
        </div>
      </div>

    </div>
  );
}

export default App;
