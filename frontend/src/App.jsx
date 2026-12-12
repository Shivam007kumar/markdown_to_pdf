import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import localforage from 'localforage';
import { mapScroll, usePreference, useTheme } from './lib/workspace';
import ThemeControl from './components/ThemeControl';
import OrientationControl from './components/OrientationControl';
import PaperSettings from './components/PaperSettings';
import { documentStyles } from './lib/paper';
import { documentTitle } from './lib/documentTitle';
import DocumentLibrary from './components/DocumentLibrary';
import { commitDocumentCommand, emptyDocument, loadLibrary, sameDraft } from './lib/documents';
import ExportButton from './components/ExportButton';
import ShareButton from './components/ShareButton';
import WebViewBanner from './components/WebViewBanner';
import { Type, Code, Eye, ChevronLeft, Clipboard, PanelLeft, SpellCheck } from 'lucide-react';

const SharedView = React.lazy(() => import('./components/SharedView'));
const Editor = React.lazy(() => import('./components/Editor'));
const CSSEditor = React.lazy(() => import('./components/CSSEditor'));
const Preview = React.lazy(() => import('./components/Preview'));
const DEFAULT_MARKDOWN = '# Hello Markdown\n\nEdit me to see live preview!\n\n$$x^2 + y^2 = z^2$$';

function App() {
  const { theme, setTheme, dark } = useTheme();
  const [storedSplit, setSplit] = usePreference('md2pdf-panel-width', 50);
  const [sync, setSync] = usePreference('md2pdf-scroll-sync', false);
  const workspaceRef = useRef(null);
  const editorScrollRef = useRef(null);
  const editorViewRef = useRef(null);
  const previewScrollRef = useRef(null);
  const programmaticScroll = useRef(new WeakMap());
  const split = Number.isFinite(storedSplit) ? Math.max(25, Math.min(75, storedSplit)) : 50;

  const [dockOpen, setDockOpen] = usePreference('md2pdf-sidebar-open', false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewport, setViewport] = useState(() => window.innerWidth);
  const toggleRef = useRef(null);
  const focusNewDocument = useRef(null);
  const wideViewport = viewport >= 1200;
  const dockable = wideViewport && (viewport - 288) * Math.min(split, 100 - split) / 100 >= 320;
  const libraryOpen = wideViewport ? dockOpen : drawerOpen;
  const headerOrientation = viewport - (dockable && libraryOpen ? 280 : 0) >= 900;
  const setLibraryOpen = wideViewport ? setDockOpen : setDrawerOpen;

  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (wideViewport) setDrawerOpen(false);
  }, [wideViewport]);

  useEffect(() => {
    editorViewRef.current?.requestMeasure();
  }, [libraryOpen, dockable]);

  function closeLibrary({ focusEditor = false } = {}) {
    setLibraryOpen(false);
    requestAnimationFrame(() => {
      const editor = editorViewRef.current;
      if (focusEditor && editor?.contentDOM.getClientRects().length) editor.focus();
      else toggleRef.current?.focus();
    });
  }

  const documentToggle = <button type="button" className="document-toggle document-icon"
    aria-label={libraryOpen ? 'Close Documents' : 'Open Documents'} title="Documents"
    aria-expanded={libraryOpen} aria-controls={libraryOpen ? 'documents-panel' : undefined}
    ref={toggleRef} onClick={() => libraryOpen ? closeLibrary() : setLibraryOpen(true)}>
    <PanelLeft size={20} aria-hidden="true" />
  </button>;

  function syncScroll(source, target) {
    if (!sync || activeMobileView === 'css' || !matchMedia('(min-width: 768px)').matches || !target) return;
    const expected = programmaticScroll.current.get(source);
    programmaticScroll.current.delete(source);
    if (expected !== undefined && Math.abs(expected - source.scrollTop) < 2) return;
    target.scrollTop = mapScroll(source, target, editorViewRef.current, previewScrollRef.current);
    programmaticScroll.current.set(target, target.scrollTop);
  }

  function dragSeparator(event) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { left, width } = workspaceRef.current.getBoundingClientRect();
    setSplit(Math.max(25, Math.min(75, (event.clientX - left) / width * 100)));
  }

  const [markdown, setMarkdown] = useState('');
  const [customCss, setCustomCss] = useState('h1 {\n  color: #2c3e50;\n}');
  const [hasUserContent, setHasUserContent] = useState(false);
  const [imageMap, setImageMap] = useState({});
  const [saveStatus, setSaveStatus] = useState('idle'); // idle, saving, saved
  const [isInitialized, setIsInitialized] = useState(false);
  const [documents, setDocuments] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [storageError, setStorageError] = useState('');
  const [saveProblem, setSaveProblem] = useState(null);
  const [copyId, setCopyId] = useState(null);
  const savedDraft = useRef(null);
  const [busy, setBusy] = useState(false);
  const pendingWrite = useRef(Promise.resolve());
  const saveTimer = useRef(null);
  const switching = useRef(false);
  const [pageSettings, setPageSettings] = useState({ paperSize: 'A4', margin: 20, preset: 'default', font: 'default', spacing: 'default' });
  const [guides, setGuides] = useState(false);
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

  // Routing: check for /shared/:id before any localforage reads
  const sharedMatch = window.location.pathname.match(/^\/shared\/([A-Za-z0-9]{12})\/?$/);
  const isSharedPath = window.location.pathname.startsWith('/shared/');
  if (isSharedPath && !sharedMatch) {
    // Invalid /shared/... path — render not-found
    return (
      <div className="flex items-center justify-center min-h-screen shell-canvas p-6">
        <div className="text-center max-w-sm flex flex-col gap-4">
          <p className="text-2xl font-bold text-slate-800">Link not found</p>
          <p className="shell-muted text-sm leading-relaxed">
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
    return <SharedView id={sharedMatch[1]} theme={theme} onThemeChange={setTheme} />;
  }

  function showDocument(doc) {
    const value = { ...emptyDocument, ...doc };
    savedDraft.current = doc ?? null;
    setActiveId(doc?.id ?? null);
    setMarkdown(value.markdown);
    setTitle(value.title ?? '');
    setCustomCss(value.customCss);
    setImageMap(value.imageMap);
    setLandscape(value.landscape);
    const { paperSize, margin, preset, font, spacing } = value;
    setPageSettings({ paperSize, margin, preset, font, spacing });
    setHasUserContent(Boolean(doc));
  }

  useEffect(() => {
    let cancelled = false;
    loadLibrary().then(library => {
      if (cancelled) return;
      setDocuments(library.documents);
      showDocument(library.documents.find(doc => doc.id === library.activeId));
      setIsInitialized(true);
    }).catch(() => {
      if (!cancelled) setStorageError('Could not open saved documents. Reload to try again.');
    });
    localforage.getItem('md2pdf-spellcheck').then(value => {
      if (!cancelled && value !== null) setSpellcheckEnabled(Boolean(value));
    }).catch(console.warn);
    return () => { cancelled = true; };
  }, []);

  const effectiveTitle = useMemo(() => documentTitle({ title, markdown }), [title, markdown]);
  const snapshot = { ...pageSettings, id: activeId, title, markdown, customCss, imageMap, landscape };

  function reportSaveProblem(error) {
    if (error.library) setDocuments(error.library.documents);
    setSaveStatus('idle');
    if (error.code === 'missing') {
      setStorageError('That document is no longer available. The document list was refreshed.');
    } else if (error.code === 'conflict') {
      setSaveProblem('conflict');
      setStorageError('This document changed in another tab. Your edits are still in the editor.');
    } else {
      setSaveProblem('storage');
      setStorageError('Could not save to browser storage. Your edits are still in the editor.');
    }
  }

  function pendingDraft(value) {
    const saved = savedDraft.current;
    if (!value.id || sameDraft(value, saved)) return undefined;
    return { snapshot: value, revision: saved?.revision ?? 0 };
  }

  function saveDraft(value) {
    pendingWrite.current = pendingWrite.current.then(async () => {
      if (savedDraft.current?.id !== value.id) return;
      const draft = pendingDraft(value);
      if (!draft) return;
      const { library } = await commitDocumentCommand({ type: 'save' }, { draft });
      const saved = library.documents.find(doc => doc.id === value.id);
      savedDraft.current = { ...value, revision: saved.revision };
      setDocuments(library.documents);
      setStorageError('');
      setSaveProblem(null);
      setSaveStatus('saved');
    }).catch(reportSaveProblem);
    return pendingWrite.current;
  }

  useEffect(() => {
    if (!isInitialized || !activeId || switching.current || saveProblem || sameDraft(snapshot, savedDraft.current)) return;
    setSaveStatus('saving');
    saveTimer.current = setTimeout(() => saveDraft(snapshot), 300);
    return () => clearTimeout(saveTimer.current);
  }, [isInitialized, activeId, title, markdown, customCss, imageMap, landscape, pageSettings, saveProblem, documents]);

  async function changeDocument(command, { recover = false, restoreFocus = true } = {}) {
    if (!isInitialized || switching.current) return false;
    if (command.type === 'open' && command.id === activeId) return true;
    const focused = document.activeElement;
    switching.current = true;
    clearTimeout(saveTimer.current);
    setBusy(true);
    setCopyId(null);
    try {
      await pendingWrite.current;
      const draft = recover ? undefined : pendingDraft(snapshot);
      const { library, copyId } = await commitDocumentCommand(command, { activeId, draft });
      setDocuments(library.documents);
      const active = library.documents.find(doc => doc.id === library.activeId);
      if (library.activeId !== activeId) {
        const newBlank = command.type === 'create' && active && !active.markdown;
        focusNewDocument.current = newBlank ? active.id : null;
        showDocument(active);
        setActiveMobileView(newBlank ? 'editor' : 'preview');
      } else if (active && (draft || (command.type === 'rename' && command.id === activeId))) {
        savedDraft.current = { ...snapshot, title: active.title, revision: active.revision };
        setTitle(active.title ?? '');
      }
      setCopyId(copyId ?? null);
      setStorageError('');
      setSaveProblem(null);
      setSaveStatus('saved');
      return true;
    } catch (error) {
      reportSaveProblem(error);
      if (error.code === 'missing') saveDraft(snapshot);
      return false;
    } finally {
      switching.current = false;
      setBusy(false);
      if (restoreFocus) requestAnimationFrame(() => {
        if (focused?.isConnected) focused.focus({ preventScroll: true });
      });
    }
  }

  const printCss = useMemo(() => documentStyles(pageSettings, customCss), [pageSettings, customCss]);
  const storageNotice = storageError && <p role="alert" className="px-3 py-2 text-sm text-red-700">
    {storageError}
    {saveProblem === 'storage' && activeId && <button type="button" className="ml-2 underline" onClick={() => saveDraft(snapshot)}>Retry save</button>}
    {saveProblem === 'conflict' && activeId && <button type="button" className="ml-2 underline" disabled={busy}
      onClick={() => changeDocument({ type: 'create', fields: snapshot }, { recover: true })}>Save edits as a separate copy</button>}
  </p>;

  const library = libraryOpen && <DocumentLibrary documents={documents} activeId={activeId}
    busy={busy || !isInitialized} effectiveTitle={effectiveTitle} onCommand={changeDocument}
    onClose={closeLibrary} overlay={!dockable} copyId={copyId} storageNotice={storageNotice} appearance={<ThemeControl theme={theme} onChange={setTheme} />} />;

  // Auto-save spellcheck toggle
  useEffect(() => {
    if (isInitialized) localforage.setItem('md2pdf-spellcheck', spellcheckEnabled).catch(console.warn);
  }, [isInitialized, spellcheckEnabled]);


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
      if (text.trim()) await changeDocument({ type: 'create', fields: { markdown: text } });
    } catch (error) {
      console.error('Clipboard access denied or failed:', error);
    }
  };

  const handleManualPaste = event => {
    if (event.target.value.trim()) changeDocument({ type: 'create', fields: { markdown: event.target.value } });
  };

  const loadExample = () => changeDocument({ type: 'create', fields: { markdown: DEFAULT_MARKDOWN } });

  // Render Landing State (Zero Content)
  if (!hasUserContent) {
    return (
      <div className="documents-frame">
      {library}
      <div className="documents-landing relative flex flex-col h-screen font-sans items-center justify-center p-6 sm:p-8">
        <div className="absolute start-3 top-3" data-print-hide="true">{documentToggle}</div>
        <WebViewBanner />
        {!libraryOpen && storageNotice}
        <div className="max-w-md w-full flex flex-col items-center gap-6">
          <div className="w-20 h-20 flex items-center justify-center rounded-2xl bg-white p-3 shadow-md border border-slate-200">
            {/* The white logo looks better on a dark bg, but keeping docs_white with black tint or use docs.png */}
            <img src="/docs.png" alt="MD2PDF Logo" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-center">MD2PDF</h1>
          <p className="shell-muted text-center text-lg leading-relaxed">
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
                disabled={busy || !isInitialized}
                placeholder="Or manually paste plain markdown here..."
                onChange={handleManualPaste}
                rows={5}
                className="landing-input w-full p-4 rounded-xl shadow-inner text-sm resize-none"
              />
            </div>

            <button 
              onClick={loadExample}
              className="shell-muted text-sm font-medium underline underline-offset-4 mt-2 transition-colors"
            >
              Start with an example template
            </button>
            <div className="mt-8 px-6 py-4 landing-card rounded-2xl shadow-sm w-full">
              <p className="text-sm text-center font-medium">
                If you find MD2PDF useful, show some love with a <a href="https://github.com/Shivam007kumar/markdown_to_pdf" target="_blank" rel="noopener noreferrer" className="shell-link font-bold hover:underline">⭐ Star on GitHub</a>!
              </p>
            </div>
          </div>
        </div>
      </div>
      </div>
    );
  }

  return (
    <div className="documents-frame">
    {library}
    <div inert={busy ? "" : undefined} className="app-shell flex flex-col h-screen font-sans overflow-hidden relative">
      <WebViewBanner />
        {!libraryOpen && storageNotice}
      <header className="workspace-toolbar" aria-label="Document toolbar">
        {documentToggle}
        <div className="workspace-document-title">
          <h1 title={effectiveTitle}>{effectiveTitle}</h1>
          <span className="workspace-save-status" role="status">
            {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? 'Saved' : ''}
          </span>
        </div>
        {headerOrientation && <OrientationControl landscape={landscape} onChange={setLandscape} />}
        <PaperSettings settings={pageSettings} onChange={(key, value) => setPageSettings(prev => ({ ...prev, [key]: value }))}
          showOrientation={!headerOrientation} landscape={landscape} onLandscapeChange={setLandscape}
          guides={guides} onGuidesChange={setGuides} />
        <ExportButton title={effectiveTitle} landscape={landscape} isPrinting={isMermaidRendering} paperSettings={pageSettings} />
        <ShareButton title={effectiveTitle} markdown={resolvedMarkdownForExport} customCss={printCss} />
      </header>

      <nav className="workspace-mobile-modes md:hidden" aria-label="Workspace view" data-print-hide="true">
        {[['editor', 'Markdown', Type], ['css', 'CSS', Code], ['preview', 'Preview', Eye]].map(([mode, label, Icon]) => (
          <button key={mode} type="button" aria-pressed={activeMobileView === mode} onClick={() => setActiveMobileView(mode)}>
            <Icon size={15} aria-hidden="true" /> {label}
          </button>
        ))}
      </nav>
      {/* Main Content: Flex column on mobile, row on tablet/desktop */}
      <main ref={workspaceRef} style={{ "--editor-width": `${split}%` }} className="split-workspace flex flex-col md:flex-row flex-1 overflow-hidden min-h-0 relative">
        
        {/* Editor Panel 
            Mobile: Show only if activeMobileView is 'editor' or 'css'
            Desktop (md+): Always show taking half width (w-1/2)
        */}
        <div className={`editor-pane
          md:w-[var(--editor-width)] md:shrink-0 md:grow-0 md:flex flex-col min-h-0
          ${(activeMobileView === 'editor' || activeMobileView === 'css') ? 'flex flex-1 absolute inset-0 z-20 md:static' : 'hidden md:flex'}
        `}>
          {/* Editor Header/Tabs */}
          <div className="pane-toolbar flex justify-end md:justify-between">
            <div className="hidden md:flex">
              <button 
                onClick={() => setActiveMobileView('editor')}
                className={`flex items-center gap-2 px-4 md:px-6 py-3 text-sm font-medium transition-colors ${activeMobileView === 'editor' ? 'pane-tab-selected' : 'pane-tab-idle'}`}
              >
                <Type className="w-4 h-4" />
                <span className="hidden sm:inline">Markdown</span>
              </button>
              <button 
                onClick={() => setActiveMobileView('css')}
                className={`flex items-center gap-2 px-4 md:px-6 py-3 text-sm font-medium transition-colors ${activeMobileView === 'css' ? 'pane-tab-selected' : 'pane-tab-idle'}`}
              >
                <Code className="w-4 h-4" />
                <span className="hidden sm:inline">CSS</span>
              </button>
            </div>
            
            {/* Markdown tools */}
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
              {activeMobileView !== 'css' && <button type="button"
                className="workspace-icon-button" aria-label="Spellcheck" title="Spellcheck"
                aria-pressed={spellcheckEnabled} onClick={() => setSpellcheckEnabled(prev => !prev)}>
                <SpellCheck size={17} aria-hidden="true" />
              </button>}
            </div>
          </div>

          {/* Editor Container */}
          <div className="flex-1 overflow-auto min-h-0" onScrollCapture={event => {
            if (!event.target.classList?.contains('cm-scroller')) return;
            editorScrollRef.current = event.target;
            syncScroll(event.target, previewScrollRef.current);
          }}>
            {activeMobileView === 'css' ? (
              <CSSEditor key={activeId} dark={dark} value={customCss} onChange={setCustomCss} />
            ) : (
              <Editor key={activeId}
                onEditorView={view => {
                  editorViewRef.current = view;
                  editorScrollRef.current = view.scrollDOM;
                  if (focusNewDocument.current === activeId) {
                    focusNewDocument.current = null;
                    requestAnimationFrame(() => { if (view.dom.isConnected) view.focus(); });
                  }
                }}
                dark={dark}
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

        <div role="separator" aria-label="Editor width" aria-orientation="vertical" tabIndex={0}
          aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(split)}
          className="hidden w-2 shrink-0 cursor-col-resize touch-none bg-slate-200 hover:bg-sky-300 focus-visible:bg-sky-400 md:block"
          data-print-hide="true"
          onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
          onPointerMove={dragSeparator}
          onKeyDown={event => {
            const next = { ArrowLeft: split - 2, ArrowRight: split + 2, Home: 25, End: 75 }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            setSplit(Math.max(25, Math.min(75, next)));
          }} />

        {/* Preview Panel
            Mobile: Show only if activeMobileView is 'preview'
            Desktop (md+): Always show taking half width
        */}
        <div className={`preview-pane
          md:flex-1 md:min-w-0 min-h-0
          ${activeMobileView === 'preview' ? 'flex flex-col flex-1 relative' : 'hidden md:flex flex-col'}
        `}>
          <div className="pane-toolbar hidden md:flex justify-between gap-2 px-4 py-2" data-print-hide="true">
            <div className="flex items-center gap-2 text-sm font-medium shell-muted">
              <Eye className="w-4 h-4" aria-hidden="true" /> Live Preview
            </div>
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={sync} onChange={event => setSync(event.target.checked)} /> Sync scrolling
            </label>
          </div>

          <div ref={previewScrollRef} onScroll={event => syncScroll(event.currentTarget, editorScrollRef.current)}
            className="preview-scroll paper-boundary flex-1 overflow-auto p-4 md:p-6 min-h-0">
            <Preview markdown={resolvedMarkdownForExport} customCss={printCss} paperSettings={{ ...pageSettings, landscape }} guides={guides} onRenderingChange={setIsMermaidRendering} />
          </div>
        </div>
      </main>

    </div>
    </div>
  );
}

export default App;
