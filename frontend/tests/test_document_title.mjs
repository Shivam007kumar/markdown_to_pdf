import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { deriveDocumentTitle, documentTitle, duplicateDocumentTitle, normalizeManualTitle, pdfFilenameTitle } from '../src/lib/documentTitle.js';

const fixture = readFileSync(new URL('../../tests/fixtures/11-large-chatgpt-paste-70kb.md', import.meta.url), 'utf8');

for (const [label, markdown, title] of [
  ['large paste', fixture, 'Large ChatGPT Output Stress Test 70 KB'],
  ['heading, punctuation and links', '> **Q4:** [Roadmap](https://example.org) & next-steps!', 'Q4 Roadmap next steps'],
  ['fenced diagram and Indic title', '~~~mermaid\ngraph TD\n~~~\n## प्रगति रिपोर्ट — २०२६', 'प्रगति रिपोर्ट २०२६'],
  ['task list', '- [x] Review API/v2', 'Review API v2'],
  ['front matter and HTML comments', '\uFEFF---\r\ntitle: Metadata\r\n---\r\n<!-- hidden\r\n--> # Cafe\u0301', 'Café'],
  ['fence markers must match', '````\n```\nSecret code\n````\n# 下一步', '下一步'],
  ['unclosed fence', '```md\nDo not use fenced text', 'Untitled'],
  ['math and image blocks', '$$\nx^2\n$$\n![diagram](a.png)\n# Summary', 'Summary'],
  ['only symbols', '🎉 -- !?', 'Untitled'],
  ['bare URL', 'https://example.org/about\n# A real title', 'A real title'],
  ['shortcuts to inline code', 'Use `git status` to check.', 'Use git status to check'],
  ['reading order', 'Meeting notes\n\n# Decisions', 'Meeting notes'],
  ['scan budget', '\n'.repeat(80) + 'Outside budget', 'Untitled'],
  ['long unbroken text', '甲'.repeat(90), '甲'.repeat(60)],
]) {
  test(label, () => assert.equal(deriveDocumentTitle(markdown), title));
}

test('manual names are preserved and can be cleared', () => {
  assert.equal(documentTitle({ title: 'Manual: name!', markdown: '# Auto' }), 'Manual: name!');
  assert.equal(documentTitle({ title: 'Untitled', markdown: '# Auto' }), 'Untitled');
  assert.equal(documentTitle({ title: '   ', markdown: '# Auto' }), 'Auto');
  assert.equal(normalizeManualTitle('a'.repeat(119) + '👩‍💻'), 'a'.repeat(119));
});

test('copies have independent names and reserve space for suffixes', () => {
  assert.equal(duplicateDocumentTitle('Draft', ['Draft (copy)', 'Draft (copy 2)']), 'Draft (copy 3)');
  assert.equal(duplicateDocumentTitle('é'.repeat(140), []), 'é'.repeat(113) + ' (copy)');
});

test('PDF filename is portable and separate from the displayed name', () => {
  assert.equal(pdfFilenameTitle(' Results: A/B.pdf '), 'Results  A B');
  assert.equal(pdfFilenameTitle('COM1.txt'), 'MD2PDF-Document');
  assert.equal(pdfFilenameTitle('..'), 'MD2PDF-Document');
});
