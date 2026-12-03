import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { renderDocument, renderMermaidDiagrams } from '../lib/renderDocument';

function Preview({ markdown, customCss, onRenderingChange }) {
  const [html, setHtml] = useState('');
  const containerRef = useRef(null);
  const styleRef = useRef(null);
  const renderIdRef = useRef(0);

  // Apply custom CSS via DOM textContent (never innerHTML) to prevent XSS breakout.
  // Strip all < and > characters as a final defense-in-depth layer.
  useEffect(() => {
    if (styleRef.current) {
      const safeCss = (customCss || '')
        .replace(/</g, '')
        .replace(/>/g, '');
      styleRef.current.textContent = safeCss;
    }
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

        setHtml(rendered);

        // After React flushes the HTML into the DOM, run mermaid async rendering
        // We use a microtask (via queueMicrotask or rAF) so the ref is populated
        requestAnimationFrame(() => {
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
        });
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

  return (
    <div className="p-10 max-w-4xl mx-auto shadow-sm bg-white min-h-[120%] mb-10 preview-container">
      <style ref={styleRef} />
      <div
        ref={containerRef}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

export default Preview;
