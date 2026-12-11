// Load Harper on demand. Vite hashes the standalone WASM by content so
// unrelated UI updates can reuse the browser's cached dictionary.
let _linter = null;
let _latestId = 0;

/**
 * Lint `text` with Harper using the cached WASM binary.
 *
 * Returns an array of plain objects:
 *   { span: { start, end }, message, suggestions: string[] }
 *
 * Returns [] immediately if text is > 150 KB.
 * Drops the result if a newer request arrives while this one was in flight.
 *
 * @param {string} text  - Prose-masked markdown text (same length as the doc)
 * @returns {Promise<Array<{span:{start:number,end:number}, message:string, suggestions:string[]}>>}
 */
export async function runSpellcheck(text) {
  const myId = ++_latestId;
  if (!text || text.length > 150000 || !text.trim()) return [];

  let lints;
  try {
    if (!_linter) {
      const [{ WorkerLinter }, { binary }] = await Promise.all([
        import('harper.js'),
        import('harper.js/binary'),
      ]);
      if (myId !== _latestId) return [];
      _linter = new WorkerLinter({ binary });
    }
    lints = await _linter.lint(text, { language: 'markdown' });
  } catch (_err) {
    return [];
  }

  // Stale cancellation
  if (myId !== _latestId) return [];

  return lints.map((lint) => {
    const span = lint.span();
    const suggestions = [];
    const count = lint.suggestion_count();
    for (let i = 0; i < count; i++) {
      const s = lint.suggestions()[i];
      suggestions.push(s.get_replacement_text());
    }
    return {
      span: { start: span.start, end: span.end },
      message: lint.message(),
      suggestions,
    };
  });
}

/**
 * Dispose the WorkerLinter instance and terminate its underlying worker.
 * Safe to call even if the linter was never initialized.
 */
export async function disposeSpellcheckLinter() {
  ++_latestId;
  const previous = _linter;
  _linter = null;
  if (previous) {
    try {
      await previous.dispose();
    } catch (_) {
      // Ignore errors during disposal
    }
  }
}
