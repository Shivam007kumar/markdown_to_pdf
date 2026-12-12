import { documentTitle } from '../lib/documentTitle';
import React, { useState, useEffect } from 'react';
import { commitDocumentCommand } from '../lib/documents';
import Preview from './Preview';
import { AppearanceButton } from './ThemeControl';
import OrientationControl from './OrientationControl';
import ExportButton from './ExportButton';
import WebViewBanner from './WebViewBanner';
import { Copy, Check, Edit3, Loader2 } from 'lucide-react';

function formatExpiry(ttlSeconds) {
  if (typeof ttlSeconds !== 'number' || ttlSeconds <= 0) return 'Expired';
  const days = Math.floor(ttlSeconds / 86400);
  const hours = Math.floor((ttlSeconds % 86400) / 3600);
  if (days > 0 && hours > 0) return `Expires in ${days}d ${hours}h`;
  if (days > 0) return `Expires in ${days}d`;
  if (hours > 0) return `Expires in ${hours}h`;
  const mins = Math.floor(ttlSeconds / 60);
  return mins > 0 ? `Expires in ${mins}m` : 'Expires soon';
}

function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return Promise.resolve(ok);
  } catch (_) {
    return Promise.resolve(false);
  }
}

function SharedView({ id, theme, onThemeChange }) {
  const [state, setState] = useState('loading'); // loading | error | ready
  const [doc, setDoc] = useState(null);
  const [landscape, setLandscape] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/share/${id}`)
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 200) {
          const data = await res.json();
          setState('ready');
          setDoc(data);
        } else {
          setState('error');
        }
      })
      .catch(() => {
        if (!cancelled) setState('error');
      });
    return () => { cancelled = true; };
  }, [id]);

  const handleCopyLink = async () => {
    const ok = await copyToClipboard(window.location.href);
    if (ok) {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  const handleEditCopy = async () => {
    if (!doc) return;
    try {
      await commitDocumentCommand({
        type: 'create',
        fields: { title: doc.title, markdown: doc.markdown, customCss: doc.custom_css },
      });
      window.location.href = '/';
    } catch {
      window.alert('Could not save a local copy. Check available browser storage and try again.');
    }
  };

  if (state === 'loading') {
    return (
      <div className="flex items-center justify-center min-h-screen shell-canvas">
        <div className="flex flex-col items-center gap-3 shell-muted">
          <Loader2 className="w-8 h-8 animate-spin" />
          <span className="text-sm font-medium">Loading shared document…</span>
        </div>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="flex items-center justify-center min-h-screen shell-canvas p-6">
        <div className="text-center max-w-sm flex flex-col gap-4">
          <p className="text-2xl font-bold shell-text">Link not found</p>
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

  // Defense-in-depth CSS sanitizer: mirrors the backend sanitize_css function.
  // Strips @import, expression(), javascript:, external url(), and all < > characters
  // so an attacker-supplied CSS cannot break out of the <style> block.
  const sanitizedCss = (doc.custom_css || '')
    .replace(/@import\b[^;]*/gi, '')
    .replace(/expression\s*\(/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/url\s*\(\s*(https?:)?\/\//gi, 'url(invalid-')
    .replace(/</g, '')
    .replace(/>/g, '');

  return (
    <div className="shared-view-container shell-canvas">
      <WebViewBanner />

      {/* Header bar — hidden on print */}
      <div
        className="shared-toolbar flex flex-wrap items-center gap-2 px-4 md:px-6 py-3"
        data-print-hide="true"
      >
        {/* Title */}
        <span className="font-bold shell-text text-base md:text-lg flex-1 min-w-0 truncate">
          {documentTitle(doc)}
        </span>

        {/* Expiry badge */}
        <span className="shrink-0 text-xs font-medium px-2.5 py-1 bg-amber-50 text-amber-700 border border-amber-200 rounded-full">
          {formatExpiry(doc.ttl_seconds)}
        </span>

        <AppearanceButton theme={theme} onChange={onThemeChange} />
        <OrientationControl landscape={landscape} onChange={setLandscape} />

        {/* Save as PDF */}
        <ExportButton title={documentTitle(doc)} landscape={landscape} isPrinting={isPrinting} />

        {/* Copy Link */}
        <button
          onClick={handleCopyLink}
          className="shrink-0 flex items-center gap-1.5 text-xs font-semibold px-3 py-2 shell-outline rounded-lg transition-colors shell-muted"
        >
          {linkCopied ? (
            <><Check className="w-3.5 h-3.5 text-green-600" /> Copied</>
          ) : (
            <><Copy className="w-3.5 h-3.5" /> Copy Link</>
          )}
        </button>

        {/* Edit a copy */}
        <button
          onClick={handleEditCopy}
          className="shrink-0 flex items-center gap-1.5 text-xs font-semibold px-3 py-2 bg-slate-900 text-white rounded-lg hover:bg-slate-700 transition-colors"
        >
          <Edit3 className="w-3.5 h-3.5" />
          Edit a copy
        </button>
      </div>

      {/* Document content */}
      <div className="paper-boundary p-4 md:p-8">
        <Preview
          markdown={doc.markdown}
          customCss={sanitizedCss}
          onRenderingChange={setIsPrinting}
        />
      </div>
    </div>
  );
}

export default SharedView;
