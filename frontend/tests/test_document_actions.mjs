import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyDocumentCommand, emptyDocument, sameDraft } from '../src/lib/documents.js';

const a = { ...emptyDocument, id: 'a', markdown: '# A', revision: 2, updatedAt: 100 };
const b = { ...emptyDocument, id: 'b', markdown: '# B', customCss: 'p { color: red; }',
  paperSize: 'Letter', margin: 10, landscape: true, imageMap: { 'blob:example': 'data:image/png;base64,abc' }, updatedAt: 200 };
const original = { documents: [b, a], activeId: 'a' };
const snapshot = { ...a, markdown: '# Unsaved A' };
const edit = { snapshot, revision: 2 };

for (const command of [{ type: 'rename', title: 'Renamed B' }, { type: 'duplicate' }, { type: 'delete' }]) {
  test(`${command.type} B persists A's unsaved text and preserves its selection`, () => {
    const { library, copyId } = applyDocumentCommand(original, { ...command, id: 'b' }, { draft: edit });
    assert.equal(library.activeId, 'a');
    assert.equal(library.documents.find(doc => doc.id === 'a').markdown, snapshot.markdown);
    assert.equal(a.markdown, '# A');
    if (command.type === 'rename') assert.equal(library.documents.find(doc => doc.id === 'b').title, 'Renamed B');
    if (command.type === 'delete') assert.equal(library.documents.some(doc => doc.id === 'b'), false);
    if (command.type === 'duplicate') {
      const copy = library.documents.find(doc => doc.id === copyId);
      assert.notEqual(copy.id, b.id);
      assert.equal(copy.title, 'B (copy)');
      for (const key of ['markdown', 'customCss', 'paperSize', 'landscape', 'margin', 'imageMap']) {
        assert.deepEqual(copy[key], b[key]);
      }
      assert.notEqual(copy.imageMap, b.imageMap);
    }
  });
}

test('missing target cannot fall back to the active document', () => {
  assert.throws(() => applyDocumentCommand(original, { type: 'delete', id: 'gone' }, { draft: edit }), { code: 'missing' });
});

test('stale saves cannot overwrite a newer revision or resurrect a deletion', () => {
  const newer = { ...a, revision: 3, markdown: 'Remote update' };
  for (const documents of [[b, newer], [b]]) {
    assert.throws(() => applyDocumentCommand({ documents, activeId: 'b' }, { type: 'save' }, { draft: edit }), { code: 'conflict' });
  }
});

test('a queued save merges into the latest library and preserves remote selection', () => {
  const { library } = applyDocumentCommand({ documents: [b, a], activeId: 'b' }, { type: 'save' }, { activeId: 'a', draft: edit });
  assert.equal(library.activeId, 'b');
  assert.ok(library.documents.includes(b));
});

test('opening a file leaves its modification time unchanged', () => {
  const { library } = applyDocumentCommand(original, { type: 'open', id: 'b' }, { draft: edit });
  assert.equal(library.activeId, 'b');
  assert.equal(library.documents.find(doc => doc.id === 'b').updatedAt, 200);
});

test('deleting the last active document leaves an empty library', () => {
  const { library } = applyDocumentCommand({ documents: [a], activeId: 'a' }, { type: 'delete', id: 'a' }, { draft: edit });
  assert.deepEqual(library, { documents: [], activeId: null });
});

test('legacy drafts without images compare against the default', () => {
  assert.equal(sameDraft({ id: 'a', imageMap: emptyDocument.imageMap }, { id: 'a' }), true);
});
