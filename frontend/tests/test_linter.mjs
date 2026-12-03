/**
 * test_linter.mjs
 *
 * Tests for markdownLinter.js.
 * Uses JSDOM to provide a minimal DOM environment.
 *
 * Run from repo root or frontend/:
 *   node /Users/shivamkumar/laptop/markdown_to_pdf/frontend/tests/test_linter.mjs
 */

import { readFileSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
import { join, dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const FRONTEND_DIR = join(__dirname, '..');
const FRONTEND_NODE_MODULES = join(FRONTEND_DIR, 'node_modules');
const FIXTURES_DIR = join(FRONTEND_DIR, '..', 'tests', 'fixtures');
const LINTER_MODULE = join(FRONTEND_DIR, 'src', 'lib', 'markdownLinter.js');

// ---------------------------------------------------------------------------
// Set up JSDOM so DOM-dependent modules (katex, mermaid) work in Node
// ---------------------------------------------------------------------------
const require = createRequire(pathToFileURL(join(FRONTEND_NODE_MODULES, '_placeholder.js')).href);
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
  url: 'http://localhost',
  pretendToBeVisual: true,
});

// Inject globals needed by katex / mermaid
global.window = dom.window;
global.document = dom.window.document;
try { global.navigator = dom.window.navigator; } catch (_) {}
global.HTMLElement = dom.window.HTMLElement;
global.SVGElement = dom.window.SVGElement;
global.Element = dom.window.Element;
global.Node = dom.window.Node;
global.requestAnimationFrame = (fn) => setTimeout(fn, 0);
global.cancelAnimationFrame = clearTimeout;

// ---------------------------------------------------------------------------
// Mock CodeMirror EditorView
// ---------------------------------------------------------------------------
function makeView(text) {
  return {
    state: {
      doc: {
        toString() { return text; },
      },
      sliceDoc(from, to) {
        return text.slice(from, to);
      },
    },
    // Minimal dispatch stub so action.apply() doesn't throw
    dispatch(tr) {
      if (tr && tr.changes) {
        // Apply changes to get the resulting text (for action verification)
        this._lastChanges = tr.changes;
      }
    },
    _lastChanges: null,
  };
}

// Apply changes array to text (mirrors CM6 change semantics: sorted, non-overlapping)
function applyChanges(text, changes) {
  // Sort by from ascending
  const sorted = [...changes].sort((a, b) => a.from - b.from);
  let result = '';
  let pos = 0;
  for (const { from, to, insert } of sorted) {
    result += text.slice(pos, from);
    result += (insert || '');
    pos = to;
  }
  result += text.slice(pos);
  return result;
}

// ---------------------------------------------------------------------------
// Import markdownLint
// ---------------------------------------------------------------------------
const { markdownLint } = await import(pathToFileURL(LINTER_MODULE).href);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;

function assert(condition, label, details = '') {
  if (condition) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}${details ? ' — ' + details : ''}`);
    failed++;
  }
}

function readFixture(filename) {
  return readFileSync(join(FIXTURES_DIR, filename), 'utf-8');
}

// ---------------------------------------------------------------------------
// Fixture 02: 0 false-positive math/syntax errors on $HADOOP_HOME, $5, $10
// ---------------------------------------------------------------------------
console.log('\n--- Fixture 02: currency / env-var false positives ---');
{
  const src = readFixture('02-code-env-vars-and-currency.md');
  const view = makeView(src);
  const diags = await markdownLint(view);

  console.log(`  Diagnostic list for fixture 02 (${diags.length} total):`);
  for (const d of diags) {
    const snippet = src.slice(d.from, Math.min(d.to, d.from + 60)).replace(/\n/g, '↵');
    console.log(`    [${d.severity}] from=${d.from} to=${d.to} "${snippet}" → ${d.message}`);
  }

  // No error or warning that mentions $HADOOP_HOME, $5, or $10 specifically
  const falsePositive = diags.find((d) => {
    const snippet = src.slice(d.from, d.to);
    return (
      snippet.includes('HADOOP_HOME') ||
      snippet.includes('$5') ||
      snippet.includes('$10')
    );
  });
  assert(!falsePositive, 'No false-positive diagnostic on $HADOOP_HOME / $5 / $10');

  // The diagnostic offsets must all be within document bounds
  const allInBounds = diags.every((d) => d.from >= 0 && d.to <= src.length && d.from <= d.to);
  assert(allInBounds, 'All fixture 02 diagnostic offsets are within document bounds');
}

// ---------------------------------------------------------------------------
// Fixture 04: at least 1 KaTeX error diagnostic
// ---------------------------------------------------------------------------
console.log('\n--- Fixture 04: broken LaTeX ---');
{
  const src = readFixture('04-broken-latex-graceful-fallback.md');
  const view = makeView(src);
  const diags = await markdownLint(view);

  const katexErrors = diags.filter((d) => d.severity === 'error' && d.message.includes('KaTeX'));
  assert(katexErrors.length >= 1, `At least 1 KaTeX error diagnostic (got ${katexErrors.length})`);

  const allInBounds = katexErrors.every((d) => d.from >= 0 && d.to <= src.length && d.from <= d.to);
  assert(allInBounds, 'KaTeX error diagnostic offsets are within document bounds');

  if (katexErrors.length > 0) {
    const d = katexErrors[0];
    const snippet = src.slice(d.from, Math.min(d.to, d.from + 80)).replace(/\n/g, '↵');
    console.log(`  First KaTeX error: from=${d.from} to=${d.to} "${snippet}" → ${d.message}`);
  }
}

// ---------------------------------------------------------------------------
// Fixture 05: broken Mermaid detected, valid ones produce no Mermaid error
// ---------------------------------------------------------------------------
console.log('\n--- Fixture 05: Mermaid blocks ---');
{
  const src = readFixture('05-complex-mermaid-valid-and-broken.md');
  const view = makeView(src);
  const diags = await markdownLint(view);

  const mermaidErrors = diags.filter((d) => d.severity === 'error' && d.message.includes('Mermaid'));
  assert(mermaidErrors.length >= 1, `At least 1 Mermaid error diagnostic for the broken block (got ${mermaidErrors.length})`);

  // The file has 3 mermaid blocks; at most the broken one should be flagged
  assert(mermaidErrors.length <= 2, `No more than 2 Mermaid errors (valid blocks not flagged, got ${mermaidErrors.length})`);

  const allInBounds = mermaidErrors.every((d) => d.from >= 0 && d.to <= src.length);
  assert(allInBounds, 'Mermaid error diagnostic offsets are within document bounds');

  for (const d of mermaidErrors) {
    const snippet = src.slice(d.from, Math.min(d.to, d.from + 60)).replace(/\n/g, '↵');
    console.log(`  Mermaid error: from=${d.from} to=${d.to} "${snippet}" → ${d.message}`);
  }
}

// ---------------------------------------------------------------------------
// Rule 4 regression: sequenceDiagram with reserved keyword 'Actor' as alias
// ---------------------------------------------------------------------------
console.log('\n--- Rule 4 regression: sequenceDiagram reserved-keyword error ---');
{
  // 'Actor' is a reserved keyword in Mermaid sequenceDiagram.
  // "participant Actor as Test" should fail mermaid.parse() and produce an error diagnostic.
  const src = [
    '```mermaid',
    'sequenceDiagram',
    '  participant Actor as Test',
    '  participant Parser',
    '  Parser->>Actor: Hello',
    '```',
  ].join('\n');

  const view = makeView(src);
  const diags = await markdownLint(view);

  const mermaidErrors = diags.filter(
    (d) => d.severity === 'error' && d.message.includes('Mermaid')
  );
  console.log(`  Diagnostics (${diags.length} total, ${mermaidErrors.length} Mermaid errors):`);
  for (const d of diags) {
    console.log(`    [${d.severity}] from=${d.from} to=${d.to} → ${d.message}`);
  }

  assert(
    mermaidErrors.length >= 1,
    `sequenceDiagram with reserved keyword 'Actor' produces ≥1 Mermaid error diagnostic (got ${mermaidErrors.length})`
  );

  if (mermaidErrors.length >= 1) {
    const d = mermaidErrors[0];
    assert(d.from >= 0 && d.to <= src.length && d.from <= d.to, 'Mermaid error offset is within document bounds');
  }
}

// ---------------------------------------------------------------------------
// Double-escaped math: \\( x^2 \\) → warning + action produces \( x^2 \)
// ---------------------------------------------------------------------------
console.log('\n--- Double-escaped math fix ---');
{
  // In the JS source, \\\\( is the string \\( (two backslashes + paren)
  const inputText = 'Here is \\\\( x^2 \\\\) math';
  const view = makeView(inputText);
  const diags = await markdownLint(view);

  const doubleEscDiags = diags.filter(
    (d) => d.severity === 'warning' && d.message.includes('Double-escaped')
  );
  assert(doubleEscDiags.length === 1, `Exactly 1 double-escaped math diagnostic (got ${doubleEscDiags.length})`);

  if (doubleEscDiags.length >= 1) {
    const d = doubleEscDiags[0];
    assert(d.actions && d.actions.length >= 1, 'Diagnostic has at least 1 action');

    if (d.actions && d.actions.length >= 1) {
      assert(d.actions[0].name === 'Normalize delimiters', `Action name is "Normalize delimiters" (got "${d.actions[0].name}")`);

      // Apply the action and collect the resulting changes
      const viewForAction = makeView(inputText);
      d.actions[0].apply(viewForAction, d.from, d.to);

      // The view should have dispatched changes
      if (viewForAction._lastChanges) {
        const changesArr = Array.isArray(viewForAction._lastChanges)
          ? viewForAction._lastChanges
          : [viewForAction._lastChanges];
        const resultText = applyChanges(inputText, changesArr);
        const expected = 'Here is \\( x^2 \\) math';
        assert(
          resultText === expected,
          `Action produces correct normalized text`,
          `expected "${expected}", got "${resultText}"`
        );
      } else {
        assert(false, 'Action dispatched changes to view');
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Fixture 11: performance (67 KB document)
// ---------------------------------------------------------------------------
console.log('\n--- Fixture 11: lint performance ---');
{
  const src = readFixture('11-large-chatgpt-paste-70kb.md');
  const view = makeView(src);
  const start = performance.now();
  const diags = await markdownLint(view);
  const elapsed = performance.now() - start;
  console.log(`  ⏱  Fixture 11 lint time: ${elapsed.toFixed(1)} ms (${diags.length} diagnostics)`);
  assert(typeof diags === 'object' && Array.isArray(diags), 'Fixture 11 lint returns an array');
  // No hard time assertion — just report
}

// ---------------------------------------------------------------------------
// Rule 6: Undelimited LaTeX — should produce warnings
// ---------------------------------------------------------------------------
console.log('\n--- Undelimited LaTeX detection ---');
{
  // Test 1: parenthesized expression with \text{ inside
  const t1 = 'The root hash is (H_0 = H(\\text{Tx}_0)) where';
  const v1 = makeView(t1);
  const d1 = await markdownLint(v1);
  const undelim1 = d1.filter(d => d.severity === 'warning' && d.message.includes('Undelimited LaTeX'));
  console.log(`  Test 1 undelimited warnings: ${undelim1.length}`);
  assert(undelim1.length >= 1, `Test 1: at least 1 undelimited LaTeX warning for "(H_0 = H(\\text{Tx}_0))" (got ${undelim1.length})`);
  if (undelim1.length >= 1) {
    const action = undelim1[0].actions && undelim1[0].actions[0];
    assert(action && action.name === 'Wrap with $…$', `Test 1: action name is "Wrap with $…$" (got "${action?.name}")`);
    if (action) {
      const viewForAction = makeView(t1);
      action.apply(viewForAction, undelim1[0].from, undelim1[0].to);
      if (viewForAction._lastChanges) {
        const changesArr = Array.isArray(viewForAction._lastChanges)
          ? viewForAction._lastChanges
          : [viewForAction._lastChanges];
        const resultText = applyChanges(t1, changesArr);
        const expected = 'The root hash is ($H_0 = H(\\text{Tx}_0)$) where';
        assert(
          resultText === expected,
          `Test 1: action produces correct wrapped text`,
          `expected "${expected}", got "${resultText}"`
        );
      }
    }
  }
}

{
  // Test 2: braced subscript H_{01} with \mathbin
  const t2 = 'Let (H_{01} = H(H_0 \\mathbin{\\Vert} H_1)) be';
  const v2 = makeView(t2);
  const d2 = await markdownLint(v2);
  const undelim2 = d2.filter(d => d.severity === 'warning' && d.message.includes('Undelimited LaTeX'));
  console.log(`  Test 2 undelimited warnings: ${undelim2.length}`);
  assert(undelim2.length >= 1, `Test 2: at least 1 undelimited LaTeX warning for "(H_{01} = H(H_0 \\mathbin{\\Vert} H_1))" (got ${undelim2.length})`);
}

{
  // Test 3: braced subscript with \text inside
  const t3 = 'The root (H_{\\text{root}}) is derived';
  const v3 = makeView(t3);
  const d3 = await markdownLint(v3);
  const undelim3 = d3.filter(d => d.severity === 'warning' && d.message.includes('Undelimited LaTeX'));
  console.log(`  Test 3 undelimited warnings: ${undelim3.length}`);
  assert(undelim3.length >= 1, `Test 3: at least 1 undelimited LaTeX warning for "(H_{\\text{root}})" (got ${undelim3.length})`);
}

{
  // Test 4: bare (no outer parens), wrap whole expression
  const t4 = 'The formula H_01 = H(H_0 \\mathbin{\\Vert} H_1) is';
  const v4 = makeView(t4);
  const d4 = await markdownLint(v4);
  const undelim4 = d4.filter(d => d.severity === 'warning' && d.message.includes('Undelimited LaTeX'));
  console.log(`  Test 4 undelimited warnings: ${undelim4.length}`);
  assert(undelim4.length >= 1, `Test 4: at least 1 undelimited LaTeX warning for bare expression (got ${undelim4.length})`);
}

// ---------------------------------------------------------------------------
// Rule 6: False positives — must produce 0 undelimited-LaTeX warnings
// ---------------------------------------------------------------------------
console.log('\n--- Undelimited LaTeX false positive prevention ---');
{
  // Test 5: snake_case
  const t5 = 'Update snake_case_variable in config';
  const d5 = await markdownLint(makeView(t5));
  const fp5 = d5.filter(d => d.severity === 'warning' && d.message.includes('Undelimited LaTeX'));
  console.log(`  Test 5 (snake_case) warnings: ${fp5.length}`);
  assert(fp5.length === 0, `Test 5: snake_case_variable produces 0 undelimited-LaTeX warnings (got ${fp5.length})`);
}

{
  // Test 6: HTTP_2
  const t6 = 'Use HTTP_2 protocol';
  const d6 = await markdownLint(makeView(t6));
  const fp6 = d6.filter(d => d.severity === 'warning' && d.message.includes('Undelimited LaTeX'));
  console.log(`  Test 6 (HTTP_2) warnings: ${fp6.length}`);
  assert(fp6.length === 0, `Test 6: HTTP_2 produces 0 undelimited-LaTeX warnings (got ${fp6.length})`);
}

{
  // Test 7: (see Section 2 for details)
  const t7 = '(see Section 2 for details)';
  const d7 = await markdownLint(makeView(t7));
  const fp7 = d7.filter(d => d.severity === 'warning' && d.message.includes('Undelimited LaTeX'));
  console.log(`  Test 7 (see Section 2) warnings: ${fp7.length}`);
  assert(fp7.length === 0, `Test 7: "(see Section 2 for details)" produces 0 undelimited-LaTeX warnings (got ${fp7.length})`);
}

{
  // Test 8: (optional parameter)
  const t8 = '(optional parameter)';
  const d8 = await markdownLint(makeView(t8));
  const fp8 = d8.filter(d => d.severity === 'warning' && d.message.includes('Undelimited LaTeX'));
  console.log(`  Test 8 (optional parameter) warnings: ${fp8.length}`);
  assert(fp8.length === 0, `Test 8: "(optional parameter)" produces 0 undelimited-LaTeX warnings (got ${fp8.length})`);
}

// ---------------------------------------------------------------------------
// Test 9: Run all 11 fixtures and count undelimited-LaTeX warnings per fixture
// ---------------------------------------------------------------------------
console.log('\n--- Fixture false-positive check (all 11 fixtures) ---');
{
  const fixtureFiles = [
    '01-chatgpt-math-delimiters.md',
    '02-code-env-vars-and-currency.md',
    '03-nested-formatting-with-math.md',
    '04-broken-latex-graceful-fallback.md',
    '05-complex-mermaid-valid-and-broken.md',
    '06-wide-table-overflow.md',
    '07-emoji-unicode-and-digits.md',
    '08-non-mermaid-diagrams-kroki.md',
    '09-gfm-kitchen-sink-and-links.md',
    '10-custom-css-and-page-breaks.md',
    '11-large-chatgpt-paste-70kb.md',
  ];
  let totalUndelimited = 0;
  for (const filename of fixtureFiles) {
    const src = readFixture(filename);
    const view = makeView(src);
    const diags = await markdownLint(view);
    const undelimitedCount = diags.filter(d => d.severity === 'warning' && d.message.includes('Undelimited LaTeX')).length;
    totalUndelimited += undelimitedCount;
    console.log(`  ${filename}: ${undelimitedCount} undelimited-LaTeX warnings`);
  }
  console.log(`  Total undelimited-LaTeX warnings across all 11 fixtures: ${totalUndelimited}`);
  assert(totalUndelimited <= 5, `Total undelimited-LaTeX warnings across all 11 fixtures does not exceed 5 (got ${totalUndelimited})`);
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n${'='.repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed === 0) {
  console.log('✅ ALL LINTER CHECKS PASSED');
} else {
  console.error('❌ SOME LINTER CHECKS FAILED');
  process.exit(1);
}
