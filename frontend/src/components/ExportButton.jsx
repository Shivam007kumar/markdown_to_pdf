import { pdfFilenameTitle } from '../lib/documentTitle';
import React from 'react';
import { paperGeometry } from '../lib/paper';
import { Download, Loader2 } from 'lucide-react';

let finishPendingPrint;

function ExportButton({ title, landscape, isPrinting, paperSettings }) {
  const handleExport = () => {
    if (isPrinting) return;
    finishPendingPrint?.();

    // Inject dynamic @page orientation style
    const existingStyle = document.getElementById('page-orientation-style');
    if (existingStyle) existingStyle.remove();
    const styleEl = document.createElement('style');
    styleEl.id = 'page-orientation-style';
    const { size, margin } = paperGeometry({ ...paperSettings, landscape });
    styleEl.textContent = `@page { size: ${size} ${landscape ? 'landscape' : 'portrait'}; margin: ${margin}mm; }`;
    document.head.appendChild(styleEl);

    // Set document title for PDF filename
    const prevTitle = document.title;
    document.title = pdfFilenameTitle(title);

    const restoreTitle = () => {
      finishPendingPrint = undefined;
      clearTimeout(timeout);
      document.title = prevTitle;
      styleEl.remove();
      window.removeEventListener('afterprint', restoreTitle);
    };
    const timeout = setTimeout(restoreTitle, 60000);
    window.addEventListener('afterprint', restoreTitle);
    finishPendingPrint = restoreTitle;
    try {
      window.print();
    } catch (error) {
      restoreTitle();
      throw error;
    }
  };

  return (
    <button
      type="button"
      aria-label={isPrinting ? 'Preparing PDF' : 'Export PDF'}
      onClick={handleExport}
      disabled={isPrinting}
      title="Tip: Turn off 'Headers and footers' in Chrome's print dialog."
      className={`export-button flex items-center gap-2 px-2.5 py-1.5 h-8 md:h-9 rounded-lg font-semibold transition-all shadow-lg active:scale-95 text-xs md:px-3 md:text-sm ${
        isPrinting
          ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
          : 'bg-slate-900 text-white hover:bg-slate-800'
      }`}
    >
      {isPrinting ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin" />
          <span className="export-button-label">Preparing…</span>
        </>
      ) : (
        <>
          <Download className="w-4 h-4" />
          <span className="export-button-label">Export PDF</span>
        </>
      )}
    </button>
  );
}

export default ExportButton;
