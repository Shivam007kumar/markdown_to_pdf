import React, { useState, useEffect, useRef } from 'react';
import { scopedDocumentCss } from '../lib/documentCss';
import { paperGeometry } from '../lib/paper';
import { renderDocument, renderMermaidDiagrams } from '../lib/renderDocument';

function Preview({ markdown, customCss, onRenderingChange, paperSettings, guides }) {
  const [pageBreaks, setPageBreaks] = useState([]);
  const { width, height } = paperGeometry(paperSettings);
  const containerRef = useRef(null);
  const [renderVersion, setRenderVersion] = useState(0);
  const styleRef = useRef(null);
  const renderIdRef = useRef(0);

  useEffect(() => {
    if (styleRef.current) styleRef.current.textContent = scopedDocumentCss(customCss);
  }, [customCss]);

  // Render pipeline: debounced, with render-ID cancellation for stale async mermaid.
  // onRenderingChange(true) is signalled IMMEDIATELY (before the debounce fires)
  // so ExportButton shows "Preparing…" right away and does not print stale content.
  useEffect(() => {
    // Signal busy immediately — before the debounce timer fires
    onRenderingChange?.(true);

    // Increment render ID; mermaid callbacks will check this before applying SVGs
    const currentId = ++renderIdRef.current;

    const timer = setTimeout(async () => {
      try {
        const { html: rendered, mermaidBlocks } = await renderDocument(markdown || '');

        // Check the render is still current before setting state
        if (renderIdRef.current !== currentId) return;

        // Set innerHTML imperatively — React won't touch it on parent re-renders,
        // so Mermaid SVGs stay intact when App.jsx updates spellcheck/linter state.
        if (containerRef.current) {
          containerRef.current.innerHTML = rendered;
          setRenderVersion(currentId);
        }

        // Run mermaid async rendering immediately (no need for rAF — innerHTML is synchronous)
        if (renderIdRef.current !== currentId) return;
        if (containerRef.current) {
          (async () => {
            try {
              await renderMermaidDiagrams(
                containerRef.current,
                mermaidBlocks,
                currentId,
                () => renderIdRef.current
              );
            } finally {
              if (renderIdRef.current === currentId) {
                onRenderingChange?.(false);
              }
            }
          })();
        } else {
          if (renderIdRef.current === currentId) {
            onRenderingChange?.(false);
          }
        }
      } catch (err) {
        console.error('[Preview] renderDocument error:', err);
        if (renderIdRef.current === currentId) {
          onRenderingChange?.(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      // Don't set false here — a new effect invocation will set true immediately
    };
  }, [markdown, customCss]);

  useEffect(() => {
    const content = containerRef.current;
    if (!guides || !content) return;
    function measure() {
      const pageHeight = content.clientWidth * height / width;
      if (!pageHeight) return;
      const breaks = [];
      let next = pageHeight;
      for (const block of content.children) {
        const top = block.getBoundingClientRect().top - content.getBoundingClientRect().top;
        const style = getComputedStyle(block);
        while (next <= top && breaks.length < 500) {
          breaks.push(next);
          next += pageHeight;
        }
        if (top > 0 && /^(page|always)$/.test(style.breakBefore) && top < next && breaks.at(-1) !== top) {
          breaks.push(top);
          next = top + pageHeight;
        }
      }
      while (next < content.scrollHeight && breaks.length < 500) {
        breaks.push(next);
        next += pageHeight;
      }
      setPageBreaks(breaks);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    measure();
    return () => observer.disconnect();
  }, [guides, width, height, renderVersion, customCss]);

  return (
    <div className="paper-style-scope">
      <div className="p-10 max-w-4xl mx-auto shadow-sm bg-white min-h-[120%] mb-10 preview-container">
        <style ref={styleRef} />
        <div className="relative">
          <div ref={containerRef} />
          {guides && pageBreaks.map((top, index) => (
            <div key={index} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-sky-600"
              style={{ top }} aria-hidden="true" data-print-hide="true">
              <span className="absolute right-0 bg-white px-1 text-xs text-sky-700">Page {index + 2} (est.)</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default Preview;
