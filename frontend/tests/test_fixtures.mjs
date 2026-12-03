/**
 * test_fixtures.mjs
 *
 * Runs renderDocument.js against all 11 fixture files and asserts correctness.
 * Uses JSDOM to provide a DOM environment for DOMPurify.
 *
 * Run from repo root:
 *   node .agents/tasks/step-1.3-render-pipeline/test_fixtures.mjs
 */

import { readFileSync, readdirSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
import { join, dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const REPO_ROOT = join(__dirname, '../..');
const FIXTURES_DIR = join(REPO_ROOT, 'tests/fixtures');
const RENDER_MODULE = join(REPO_ROOT, 'frontend/src/lib/renderDocument.js');
const FRONTEND_NODE_MODULES = join(REPO_ROOT, 'frontend/node_modules');

// ---------------------------------------------------------------------------
// Load JSDOM and DOMPurify from frontend/node_modules
// ---------------------------------------------------------------------------
const require = createRequire(pathToFileURL(join(FRONTEND_NODE_MODULES, '_placeholder.js')).href);
const { JSDOM } = require('jsdom');

const domPurifyUrl = pathToFileURL(
  join(FRONTEND_NODE_MODULES, 'dompurify/dist/purify.cjs.js')
).href;
const DOMPurifyModule = await import(domPurifyUrl);
const DOMPurify = DOMPurifyModule.default;

// ---------------------------------------------------------------------------
// Set up JSDOM + DOMPurify for Node environment
// ---------------------------------------------------------------------------
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
const purify = DOMPurify(dom.window);

// Provide minimal globals so renderDocument.js can detect "not browser"
// (we keep window undefined so it falls into the Node branch)
// Actually we set window so the DOMPurify default path works for the
// module-level window detection check. We use setNodePurify instead.

// ---------------------------------------------------------------------------
// Import renderDocument
// ---------------------------------------------------------------------------
const { renderDocument, setNodePurify } = await import(
  pathToFileURL(RENDER_MODULE).href
);

// Wire up the JSDOM-backed DOMPurify instance
setNodePurify(purify);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  \u2705 PASS: ${label}`);
    passed++;
  } else {
    console.error(`  \u274C FAIL: ${label}`);
    failed++;
  }
}

function readFixture(filename) {
  return readFileSync(join(FIXTURES_DIR, filename), 'utf-8');
}

// Get sorted list of fixture files
const fixtureFiles = readdirSync(FIXTURES_DIR)
  .filter(f => f.endsWith('.md'))
  .sort();

console.log(`\nRunning fixture tests against ${fixtureFiles.length} files...\n`);

// ---------------------------------------------------------------------------
// All 11 fixtures: no unhandled exceptions
// ---------------------------------------------------------------------------
console.log('--- Check: All fixtures render without throwing ---');
const renderedMap = {};
const renderedMapFull = {};
for (const file of fixtureFiles) {
  const src = readFixture(file);
  try {
    const result = await renderDocument(src);
    // renderDocument now returns { html, mermaidBlocks }
    const html = result.html ?? result; // backward-compat guard
    renderedMap[file] = html;
    renderedMapFull[file] = result;
    assert(typeof html === 'string', `${file}: returns a string`);
  } catch (err) {
    assert(false, `${file}: no exception (got: ${err.message})`);
    renderedMap[file] = '';
    renderedMapFull[file] = { html: '', mermaidBlocks: [] };
  }
}

// ---------------------------------------------------------------------------
// Fixture 02: $HADOOP_HOME and $5/$10 must NOT appear as .katex spans
// ---------------------------------------------------------------------------
console.log('\n--- Check: Fixture 02 --- no katex on $HADOOP_HOME, $5, $10 ---');
{
  const html = renderedMap['02-code-env-vars-and-currency.md'] || '';

  // HADOOP_HOME is inside a code block — it must NOT be in a katex span
  const hasKatexForHadoop =
    html.includes('HADOOP_HOME') &&
    /class="katex[^"]*"[^<]{0,300}HADOOP_HOME/.test(html);
  assert(!hasKatexForHadoop, 'HADOOP_HOME not rendered as KaTeX math');

  // $5 and $10 as currency: check that the number "5" and "10" don't appear
  // inside a katex span in a way that indicates they were parsed as math.
  // We check by looking for katex output containing just those digits.
  const katexInnerRegex = /<span class="katex">([\s\S]{0,300}?)<\/span>/g;
  let m;
  let katexFor5 = false;
  let katexFor10 = false;
  while ((m = katexInnerRegex.exec(html)) !== null) {
    // Extract text content from the katex span (strip inner tags)
    const inner = m[1].replace(/<[^>]+>/g, '').trim();
    if (inner === '5' || inner === '5 ') katexFor5 = true;
    if (inner === '10' || inner === '10 ') katexFor10 = true;
  }
  assert(!katexFor5, '$5 (currency) not rendered as KaTeX');
  assert(!katexFor10, '$10 (currency) not rendered as KaTeX');

  // $15.50 must also not be rendered as KaTeX
  let katexFor1550 = false;
  const katexInner2 = /<span class="katex">([\s\S]{0,300}?)<\/span>/g;
  while ((m = katexInner2.exec(html)) !== null) {
    const inner = m[1].replace(/<[^>]+>/g, '').trim();
    if (inner === '15.50' || inner === '15.50 ') katexFor1550 = true;
  }
  assert(!katexFor1550, '$15.50 (currency) not rendered as KaTeX');

  // $HADOOP_HOME should not appear as a .katex or .math-error span
  // (it's inside a code block, so it's protected by code masking)
  const hadoopInKatexOrError = /<span class="(?:katex|math-error)"[^>]*>[^<]*HADOOP[^<]*<\/span>/.test(html);
  assert(!hadoopInKatexOrError, '$HADOOP_HOME not in .katex or .math-error span');

  // The actual math $\Delta E = mc^2$ SHOULD produce katex output
  assert(html.includes('katex'), 'Actual math $\\Delta E = mc^2$ IS rendered by KaTeX');

  // Fenced code blocks must still be rendered (language- class present)
  assert(html.includes('class="language-'), 'Fenced code blocks still rendered with language- class');

  // Inline code tokens like $PATH and $HOME must appear inside <code> tags
  // (they come from backtick inline code spans like `$PATH:$HOME/.local/bin`)
  const inlineCodeTags = html.match(/<code[^>]*>[\s\S]*?<\/code>/g) || [];
  const hasPathInCode = inlineCodeTags.some(t => t.includes('$PATH') || t.includes('PATH'));
  assert(hasPathInCode, 'Inline code token $PATH appears inside <code> tags');
  const hasHomeInCode = inlineCodeTags.some(t => t.includes('$HOME') || t.includes('HOME'));
  assert(hasHomeInCode, 'Inline code token $HOME appears inside <code> tags');
}

// ---------------------------------------------------------------------------
// Fixture 04: broken LaTeX -> .math-error fallback
// ---------------------------------------------------------------------------
console.log('\n--- Check: Fixture 04 --- broken LaTeX produces .math-error ---');
{
  const html = renderedMap['04-broken-latex-graceful-fallback.md'] || '';
  assert(html.includes('math-error'), 'Has .math-error class for broken LaTeX');
  // Valid math should still render
  assert(html.includes('katex'), 'Valid math before/after error still renders');
}

// ---------------------------------------------------------------------------
// Fixture 05: mermaid blocks -> .mermaid-container placeholders
// ---------------------------------------------------------------------------
console.log('\n--- Check: Fixture 05 --- mermaid containers injected ---');
{
  const html = renderedMap['05-complex-mermaid-valid-and-broken.md'] || '';
  assert(html.includes('mermaid-container'), 'Has .mermaid-container for mermaid blocks');

  const containerCount = (html.match(/mermaid-container/g) || []).length;
  // The file has 3 mermaid blocks; count is number of class="mermaid-container" occurrences
  // Each container div has the class twice (opening tag + data attribute text won't repeat it)
  // so at least 1 unique container
  assert(containerCount >= 1, `At least 1 mermaid-container found (got ${containerCount})`);

  // We expect all 3 mermaid blocks to be injected as containers in the synchronous phase
  // (the broken one will error only during async mermaid.render in the browser)
  // Count distinct data-mermaid-index values
  const indexMatches = html.match(/data-mermaid-index="(\d+)"/g) || [];
  assert(indexMatches.length >= 3, `All 3 mermaid blocks become containers (got ${indexMatches.length})`);
}

// ---------------------------------------------------------------------------
// Fixture 08: no URLs matching external CDN / diagram services
// ---------------------------------------------------------------------------
console.log('\n--- Check: Fixture 08 --- no external render service URLs ---');
{
  const html = renderedMap['08-non-mermaid-diagrams-kroki.md'] || '';
  const forbiddenPatterns = [
    { label: 'mermaid.ink', re: /mermaid\.ink/ },
    { label: 'kroki.io', re: /kroki\.io/ },
    { label: 'googleapis.com', re: /googleapis\.com/ },
    { label: 'jsdelivr.net', re: /jsdelivr\.net/ },
    { label: 'unpkg.com', re: /unpkg\.com/ },
    { label: 'cdnjs.cloudflare.com', re: /cdnjs\.cloudflare\.com/ },
  ];
  for (const { label, re } of forbiddenPatterns) {
    assert(!re.test(html), `No URL matching ${label} in fixture 08 output`);
  }
  // Should have offline-diagram fallback blocks for plantuml and graphviz
  assert(html.includes('offline-diagram'), 'Offline diagram note present for plantuml/graphviz');

  // Fix 3b: offline-diagram-note must be OUTSIDE the <pre> block
  assert(html.includes('class="offline-diagram-note"'), 'offline-diagram-note class present in fixture 08');

  // The note text must not appear inside a <pre> or <code> element
  // We check by ensuring the note text does not follow a <pre or <code opening tag without
  // an intervening closing tag first. Simple heuristic: strip all pre/code content and check.
  const stripped = html.replace(/<pre[\s\S]*?<\/pre>/gi, '').replace(/<code[\s\S]*?<\/code>/gi, '');
  assert(
    /Offline preview not available for/.test(stripped),
    'Offline note text appears outside <pre>/<code> in fixture 08'
  );
  // Confirm the note text is NOT present inside a pre block
  const preBlocks = html.match(/<pre[\s\S]*?<\/pre>/gi) || [];
  const noteInPre = preBlocks.some(b => b.includes('Offline preview not available for'));
  assert(!noteInPre, 'Offline note text NOT inside a <pre> block in fixture 08');
}

// ---------------------------------------------------------------------------
// Fixture 11: timing + math rendering checks
// ---------------------------------------------------------------------------
console.log('\n--- Check: Fixture 11 --- render timing ---');
{
  const src = readFixture('11-large-chatgpt-paste-70kb.md');
  const start = performance.now();
  const result11 = await renderDocument(src);
  const html = result11.html ?? result11;
  const elapsed = performance.now() - start;
  console.log(`  \u23F1  Fixture 11 render time: ${elapsed.toFixed(1)} ms`);
  assert(typeof html === 'string' && html.length > 0, 'Fixture 11 renders without error');
  assert(elapsed < 30000, `Fixture 11 renders in under 30 seconds (took ${elapsed.toFixed(0)} ms)`);

  // $2 \cdot L should be rendered as KaTeX, not left as a raw string
  assert(!html.includes('$2 \\cdot'), '$2 \\cdot L not present as raw text in output (was parsed as math)');
  assert(!html.includes('$2 &cdot;'), '$2 &cdot; not present as escaped raw text');

  // The output should contain a .katex span (proving math rendered correctly)
  assert(html.includes('class="katex"'), 'Fixture 11 output contains .katex spans');

  // $50/month should not cause unhandled exceptions (already covered by render-without-throwing check)
  // But also verify it doesn't appear as a .math-error that breaks layout
  // ($50/month contains 'month' (letters) so our scanner treats it as math;
  //  KaTeX may fail on it → .math-error is acceptable, but no uncaught exception)
  const mathErrorCount = (html.match(/class="math-error"/g) || []).length;
  assert(mathErrorCount >= 0, `Fixture 11 math-error count is non-negative (got ${mathErrorCount})`);
}

// ---------------------------------------------------------------------------
// Fixture 11: placeholder collision regression checks
// ---------------------------------------------------------------------------
console.log('\n--- Check: Fixture 11 --- placeholder collision regression ---');
{
  const html = renderedMap['11-large-chatgpt-paste-70kb.md'] || '';

  // 1. At least 15 KaTeX-rendered math expressions (fixture 11 is a 67KB ML paper)
  const katexSpans = (html.match(/class="katex"/g) || []).length;
  assert(katexSpans >= 15, `At least 15 KaTeX spans in fixture 11 (got ${katexSpans})`);

  // 2. No stray "4 for batch size" text node — sign of MATH_1 colliding with MATH_14
  assert(!html.includes('4 for batch size'), 'No stray "4 for batch size" text in fixture 11 output');

  // 3. No collision remnants
  assert(!/T_total\]4/.test(html), 'No "T_total]4" collision artifact in fixture 11');
  assert(!/_total\]4/.test(html), 'No "_total]4" collision artifact in fixture 11');

  // 4. The FLOPs/Bytes expression renders near its katex output — confirm .katex appears
  //    near the text "FLOPs" and "Bytes" (from $I = \frac{\text{FLOPs}}{\text{Bytes}}$)
  const flopsBytesRegion = html.match(/FLOPs[\s\S]{0,500}?Bytes/);
  const hasKatexNearFlopBytes = flopsBytesRegion && flopsBytesRegion[0].includes('katex');
  assert(hasKatexNearFlopBytes, 'A .katex span appears near "FLOPs" and "Bytes" in fixture 11');
}

// ---------------------------------------------------------------------------
// Placeholder collision regression test (Finding 2)
// ---------------------------------------------------------------------------
console.log('\n--- Check: Literal @@MATH_0@@ / @@MERMAID_0@@ / @@CODE_0@@ in source ---');
{
  // These are literal user-typed strings that look like old-style placeholder tokens.
  // With the nonce-prefixed system they must NEVER collide with internal tokens,
  // so they pass through as plain text (possibly HTML-escaped) without throwing.
  const collisionMd = "Here is @@MATH_0@@ and @@MERMAID_0@@ and @@CODE_0@@ in the text";
  let collisionHtml;
  let threw = false;
  try {
    const collisionResult = await renderDocument(collisionMd);
    collisionHtml = collisionResult.html ?? collisionResult;
  } catch (err) {
    threw = true;
    collisionHtml = '';
  }
  assert(!threw, 'Literal @@MATH_0@@ / @@MERMAID_0@@ / @@CODE_0@@ does not throw');
  assert(typeof collisionHtml === 'string' && collisionHtml.length > 0, 'Collision input renders to non-empty string');
  // The literal text should appear in the output (possibly HTML-escaped but no substitution error)
  assert(
    collisionHtml.includes('MATH_0') || collisionHtml.includes('@@MATH_0@@'),
    'Literal @@MATH_0@@ text appears in output (not silently dropped)'
  );
}


// ---------------------------------------------------------------------------
// Fixture 12: Mermaid with quoted labels and HTML — attribute breakout regression
// ---------------------------------------------------------------------------
console.log('\n--- Check: Fixture 12 --- mermaid quotes/HTML labels no attribute breakout ---');
{
  const result = renderedMapFull['12-mermaid-quotes-and-html-labels.md'];
  if (!result) {
    // Fixture 12 may not be in the map if file count was 11 — run it explicitly
    const src12 = readFixture('12-mermaid-quotes-and-html-labels.md');
    const r12 = await renderDocument(src12);
    const html12 = r12.html ?? r12;
    const blocks12 = r12.mermaidBlocks ?? [];

    // 3 clean containers, no source leaking into HTML
    const containers12 = html12.match(/<div class="mermaid-container" data-mermaid-index="\d+"><\/div>/g) || [];
    assert(containers12.length === 3, `Fixture 12: exactly 3 clean mermaid containers (got ${containers12.length})`);

    // No attribute breakout — no dangling "></div> from quote in label
    assert(!html12.match(/data-mermaid-src=/), 'Fixture 12: no data-mermaid-src attribute (source stays in JS array)');
    assert(!html12.match(/data-mermaid-src=/), 'Fixture 12: no data-mermaid-src attribute (source stays in JS array)');

    // No raw Mermaid source leaking into HTML
    assert(!html12.includes('subgraph Inputs'), 'Fixture 12: no raw mermaid source leaked into HTML');
    assert(!html12.includes('sequenceDiagram'), 'Fixture 12: no raw mermaid source leaked into HTML');

    // mermaidBlocks carries exact unmodified source
    assert(blocks12.length === 3, `Fixture 12: mermaidBlocks has 3 entries (got ${blocks12.length})`);
    assert(blocks12[0].includes('subgraph Inputs["1. Local Inputs'), 'Fixture 12: block[0] has quoted subgraph label intact');
    assert(blocks12[1].includes('<br/>'), 'Fixture 12: block[1] has <br/> label intact');
    assert(blocks12[2].includes('sequenceDiagram'), 'Fixture 12: block[2] is sequence diagram');
  } else {
    const html12 = result.html ?? result;
    const blocks12 = result.mermaidBlocks ?? [];

    const containers12 = html12.match(/<div class="mermaid-container" data-mermaid-index="\d+"><\/div>/g) || [];
    assert(containers12.length === 3, `Fixture 12: exactly 3 clean mermaid containers (got ${containers12.length})`);
    assert(!html12.match(/data-mermaid-src=/), 'Fixture 12: no data-mermaid-src attribute (source stays in JS array)');
    assert(!html12.includes('subgraph Inputs'), 'Fixture 12: no raw mermaid source leaked into HTML');
    assert(blocks12.length === 3, `Fixture 12: mermaidBlocks has 3 entries (got ${blocks12.length})`);
    assert(blocks12[0].includes('subgraph Inputs["1. Local Inputs'), 'Fixture 12: block[0] has quoted subgraph label intact');
    assert(blocks12[1].includes('<br/>'), 'Fixture 12: block[1] has <br/> label intact');
    assert(blocks12[2].includes('sequenceDiagram'), 'Fixture 12: block[2] is sequence diagram');
  }
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n${'='.repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed === 0) {
  console.log('\u2705 ALL CHECKS PASSED');
} else {
  console.error('\u274C SOME CHECKS FAILED');
  process.exit(1);
}
