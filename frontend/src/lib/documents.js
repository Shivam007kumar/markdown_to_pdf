import localforage from 'localforage';
import { documentTitle, duplicateDocumentTitle } from './documentTitle.js';

const libraryKey = 'md2pdf-library-v1';

export const emptyDocument = {
  title: '',
  markdown: '',
  customCss: 'h1 {\n  color: #2c3e50;\n}',
  imageMap: {},
  landscape: false,
  paperSize: 'A4',
  margin: 20,
  preset: 'default',
  font: 'default',
  spacing: 'default',
};

export function newDocument(fields = {}) {
  return { ...emptyDocument, ...fields, id: crypto.randomUUID(), updatedAt: Date.now() };
}

async function readLibrary() {
  const saved = await localforage.getItem(libraryKey);
  if (saved) return saved;

  const [draft, title, landscape] = await Promise.all([
    localforage.getItem('md2pdf_draft'),
    localforage.getItem('md2pdf-title'),
    localforage.getItem('md2pdf-landscape'),
  ]);
  const documents = draft
    ? [{ ...emptyDocument, ...draft, title: title || '', landscape: Boolean(landscape), id: 'legacy-draft', updatedAt: Date.now() }]
    : [];
  const library = { documents, activeId: documents[0]?.id ?? null };
  if (draft) {
    await saveLibrary(library);
    const verified = await localforage.getItem(libraryKey);
    if (verified?.activeId !== library.activeId) throw new Error('Draft migration could not be verified');
  }
  return library;
}

function saveLibrary(library) {
  return localforage.setItem(libraryKey, library);
}

function updateDocument(documents, document) {
  return [document, ...documents.filter(({ id }) => id !== document.id)];
}

let pending = Promise.resolve();

function serialize(operation) {
  const run = () => globalThis.navigator?.locks
    ? navigator.locks.request(libraryKey, operation)
    : operation();
  const result = pending.then(run);
  pending = result.catch(() => {});
  return result;
}

export function loadLibrary() {
  return serialize(readLibrary);
}

export class DocumentActionError extends Error {
  constructor(code, library) {
    super(code);
    this.code = code;
    this.library = library;
  }
}

export function sameDraft(snapshot, saved) {
  return Boolean(saved) && Object.keys(snapshot).every(key => (
    key === 'imageMap' ? snapshot.imageMap === (saved.imageMap ?? emptyDocument.imageMap) : snapshot[key] === (saved[key] ?? emptyDocument[key])
  ));
}

export function applyDocumentCommand(library, command, { activeId = library.activeId, draft } = {}) {
  let { documents } = library;
  if (command.id && !documents.some(doc => doc.id === command.id)) {
    throw new DocumentActionError('missing', library);
  }

  const touch = (doc, fields) => ({
    ...doc, ...fields, revision: (doc.revision ?? 0) + 1, updatedAt: Date.now(),
  });
  if (draft) {
    const saved = documents.find(doc => doc.id === draft.snapshot.id);
    if (!saved || (saved.revision ?? 0) !== draft.revision) {
      throw new DocumentActionError('conflict', library);
    }
    if (command.type !== 'delete' || command.id !== saved.id) {
      documents = updateDocument(documents, touch(saved, draft.snapshot));
    }
  }

  const target = documents.find(doc => doc.id === command.id);
  let copyId;
  switch (command.type) {
    case 'save':
      // Background saves should preserve the most recent selection across tabs.
      activeId = library.activeId;
      break;
    case 'open':
      activeId = target.id;
      break;
    case 'create': {
      const doc = newDocument(command.fields);
      documents = updateDocument(documents, doc);
      activeId = doc.id;
      break;
    }
    case 'rename':
      documents = updateDocument(documents, touch(target, { title: command.title }));
      break;
    case 'duplicate': {
      const title = duplicateDocumentTitle(documentTitle(target), documents.map(documentTitle));
      const copy = newDocument({ ...target, title, imageMap: { ...target.imageMap }, revision: 0 });
      documents = updateDocument(documents, copy);
      copyId = copy.id;
      break;
    }
    case 'delete':
      documents = documents.filter(doc => doc.id !== target.id);
      if (activeId === target.id) {
        activeId = [...documents].sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id ?? null;
      }
      break;
    default:
      throw new Error(`Unknown document command: ${command.type}`);
  }
  if (activeId && !documents.some(doc => doc.id === activeId)) {
    throw new DocumentActionError('conflict', library);
  }
  return { library: { documents, activeId }, copyId };
}

export function commitDocumentCommand(command, options) {
  return serialize(async () => {
    const current = await readLibrary();
    const result = applyDocumentCommand(current, command, options);
    await saveLibrary(result.library);
    return result;
  });
}
