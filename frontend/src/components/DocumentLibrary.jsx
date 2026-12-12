import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FileText, Github, MoreHorizontal, Plus, Search, X } from 'lucide-react';
import { documentTitle, normalizeManualTitle } from '../lib/documentTitle';

const titleCache = new WeakMap();

function savedTitle(doc) {
  if (!titleCache.has(doc)) titleCache.set(doc, documentTitle(doc));
  return titleCache.get(doc);
}

function DocumentActions({ anchor, onDismiss, onChoose }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    const position = () => {
      const { right, top, bottom } = anchor.getBoundingClientRect();
      if (!anchor.isConnected || !anchor.getClientRects().length || bottom < 0 || top > innerHeight) {
        onDismiss(false);
        return;
      }
      menu.style.left = Math.max(8, Math.min(right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + 'px';
      const below = bottom + 4;
      menu.style.top = Math.max(8, below + menu.offsetHeight <= innerHeight - 8 ? below : top - menu.offsetHeight - 4) + 'px';
    };
    position();
    menu.querySelector('button')?.focus({ preventScroll: true });
    const outside = event => {
      if (!anchor.contains(event.target) && !menu.contains(event.target)) onDismiss(false);
    };
    const scroll = event => {
      if (!menu.contains(event.target)) onDismiss(false);
    };
    window.addEventListener('resize', position);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', scroll, true);
    return () => {
      window.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', scroll, true);
    };
  }, [anchor, onDismiss]);

  function handleKeyDown(event) {
    const buttons = [...ref.current.querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    let next;
    if (event.key === 'ArrowDown') next = (index + 1) % buttons.length;
    else if (event.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onDismiss(true);
      return;
    }
    if (next !== undefined) {
      event.preventDefault();
      buttons[next].focus({ preventScroll: true });
    }
  }

  return (
    <div ref={ref} className="document-actions" role="menu" aria-label="Document actions"
      onKeyDown={handleKeyDown} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== anchor) onDismiss(false);
      }}>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => onChoose('rename')}>Rename</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => onChoose('duplicate')}>Duplicate</button>
      <hr role="separator" />
      <button type="button" role="menuitem" tabIndex={-1} className="document-danger" onClick={() => onChoose('delete')}>Delete</button>
    </div>
  );
}

export default function DocumentLibrary({ documents, activeId, busy, effectiveTitle,
  onCommand, onClose, overlay, storageNotice, copyId, appearance }) {
  const [query, setQuery] = useState('');
  const [action, setAction] = useState(null);
  const [name, setName] = useState('');
  const [invalidName, setInvalidName] = useState(false);
  const closeRef = useRef(null);
  const drawerRef = useRef(null);
  const confirmRef = useRef(null);
  const renameRef = useRef(null);
  const newRef = useRef(null);
  const sorted = useMemo(() => [...documents].sort((a, b) =>
    (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.id.localeCompare(b.id)), [documents]);
  const rows = action?.rows ?? sorted;
  const titleOf = doc => doc.id === activeId ? effectiveTitle : savedTitle(doc);
  const visible = rows.filter(doc => titleOf(doc).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const counts = new Map();
  for (const doc of rows) counts.set(titleOf(doc), (counts.get(titleOf(doc)) ?? 0) + 1);

  useLayoutEffect(() => {
    if (overlay) drawerRef.current.showModal();
    closeRef.current?.focus({ preventScroll: true });
  }, [overlay]);

  useLayoutEffect(() => {
    if (action?.type === 'delete' && !confirmRef.current.open) confirmRef.current.showModal();
    if (action?.type === 'rename') {
      renameRef.current?.focus();
      renameRef.current?.select();
      renameRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [action?.type]);

  const restoreFocus = useCallback(anchor => {
    requestAnimationFrame(() => {
      (anchor?.isConnected ? anchor : newRef.current)?.focus({ preventScroll: true });
    });
  }, []);

  const dismiss = useCallback((restore = true) => {
    const anchor = action?.anchor;
    if (confirmRef.current?.open) confirmRef.current.close();
    setAction(null);
    if (restore) restoreFocus(anchor);
  }, [action?.anchor, restoreFocus]);

  async function openDocument(command) {
    if (await onCommand(command, { restoreFocus: false })) {
      setQuery('');
      if (overlay) onClose({ focusEditor: true });
      else restoreFocus(command.type === 'open'
        ? document.getElementById(`document-open-${command.id}`) : newRef.current);
    }
  }

  async function submitAction(command) {
    const success = await onCommand(command, { restoreFocus: false });
    if (!success) {
      restoreFocus(command.type === 'rename' ? renameRef.current :
        command.type === 'delete' ? confirmRef.current?.querySelector('button') : action.anchor);
      return;
    }
    const nextRow = visible[visible.findIndex(doc => doc.id === action.id) + 1]
      ?? visible[visible.findIndex(doc => doc.id === action.id) - 1];
    dismiss(command.type !== 'delete');
    if (command.type === 'delete') restoreFocus(nextRow && document.getElementById(`document-open-${nextRow.id}`));
  }

  function choose(type) {
    if (type === 'duplicate') {
      setAction({ ...action, type: 'duplicate' });
      submitAction({ type, id: action.id }).finally(() => setAction(null));
      return;
    }
    setName(action.title);
    setInvalidName(false);
    setAction({ ...action, type });
  }

  function renderRename(doc) {
    return (
      <form className="document-rename" onSubmit={event => {
        event.preventDefault();
        const title = normalizeManualTitle(name);
        if (!title) { setInvalidName(true); return; }
        submitAction({ type: 'rename', id: doc.id, title });
      }} onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) {
          if (event.key === 'Enter') event.preventDefault();
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          if (!busy) dismiss();
        }
      }}>
        <label>
          <span className="sr-only">Document title</span>
          <input ref={renameRef} value={name} onChange={event => { setName(event.target.value); setInvalidName(false); }}
            aria-invalid={invalidName || undefined} aria-describedby={invalidName ? 'document-title-error' : undefined}
            readOnly={busy} />
        </label>
        {invalidName && <p id="document-title-error" role="alert">Enter a name or use automatic title.</p>}
        <div className="document-form-actions">
          <button type="submit" disabled={busy}>Save</button>
          <button type="button" disabled={busy} onClick={() => dismiss()}>Cancel</button>
          <button type="button" disabled={busy}
            onClick={() => submitAction({ type: 'rename', id: doc.id, title: '' })}>Use automatic title</button>
        </div>
      </form>
    );
  }

  const panel = <>
    <div className="document-panel-header">
      <div className="document-panel-heading">
        <h2 id="documents-heading">Documents</h2>
        <button type="button" ref={closeRef} className="document-icon" aria-label="Close Documents"
          disabled={busy} onClick={() => onClose()}><X size={18} aria-hidden="true" /></button>
      </div>
      <button type="button" className="document-new" ref={newRef} disabled={busy}
        onClick={() => openDocument({ type: 'create' })}><Plus size={18} aria-hidden="true" /> New document</button>
      <label className="document-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label="Search documents" placeholder="Search titles" value={query}
          onChange={event => setQuery(event.target.value)} disabled={busy || Boolean(action)} />
      </label>
    </div>

    <div className="document-list">
      {visible.length > 0 ? <h3>Recent</h3> : <p>{query.trim() ? 'No matching documents.' : 'No documents yet.'}</p>}
      {query.trim() && visible.length === 0 &&
        <button type="button" className="underline" onClick={() => setQuery('')}>Clear search</button>}
      <ul>
        {visible.map(doc => {
          const title = titleOf(doc);
          const current = doc.id === activeId;
          return (
            <li key={doc.id}>
              <div className="document-row" data-current={current || undefined}>
                <button type="button" id={`document-open-${doc.id}`} className="document-open" title={title}
                  aria-current={current ? 'true' : undefined} disabled={busy || (action && action.type !== 'menu')}
                  onClick={() => openDocument({ type: 'open', id: doc.id })}>
                  <FileText size={16} aria-hidden="true" />
                  <span><span className="document-row-title">{title}</span>
                    {counts.get(title) > 1 && <small>{doc.updatedAt ? new Date(doc.updatedAt).toLocaleString() : 'Unknown edit time'} · {doc.id.slice(0, 8)}</small>}
                  </span>
                </button>
                <button type="button" className="document-icon" aria-label={`Actions for ${title}`} aria-haspopup="menu"
                  aria-expanded={action?.type === 'menu' && action.id === doc.id} disabled={busy || (action && action.type !== 'menu')}
                  onClick={event => {
                    if (action?.id === doc.id) dismiss();
                    else setAction({ type: 'menu', id: doc.id, anchor: event.currentTarget, title, rows });
                  }}>
                  <MoreHorizontal size={19} aria-hidden="true" />
                </button>
              </div>
              {action?.type === 'rename' && action.id === doc.id && renderRename(doc)}
            </li>
          );
        })}
      </ul>
    </div>

    {action?.type === 'menu' && <DocumentActions anchor={action.anchor} onChoose={choose} onDismiss={dismiss} />}
    {action?.type === 'delete' && (
      <dialog ref={confirmRef} className="document-confirm" aria-labelledby="document-delete-title"
        data-print-hide="true" onCancel={event => {
          event.preventDefault();
          event.stopPropagation();
          if (!busy) dismiss();
        }}>
        <h3 id="document-delete-title">Delete “{action.title}” from this browser?</h3>
        <p>Existing share links expire separately.</p>
        {storageNotice}
        <div className="document-form-actions">
          <button type="button" autoFocus disabled={busy} onClick={() => dismiss()}>Cancel</button>
          <button type="button" disabled={busy} className="document-danger"
            onClick={() => submitAction({ type: 'delete', id: action.id })}>Delete</button>
        </div>
      </dialog>
    )}

    <div className="document-panel-footer">
      {action?.type !== 'delete' && storageNotice}
      {copyId && <div role="status">Copy saved{' '}
        <button type="button" className="underline" disabled={busy}
          onClick={() => openDocument({ type: 'open', id: copyId })}>Open copy</button>
      </div>}
      {appearance && <div className="document-appearance">{appearance}</div>}
      <a href="https://github.com/Shivam007kumar/markdown_to_pdf" target="_blank" rel="noopener noreferrer">
        <Github size={16} aria-hidden="true" /> GitHub
      </a>
    </div>
  </>;

  return overlay ? (
    <dialog ref={drawerRef} className="document-drawer" id="documents-panel" aria-labelledby="documents-heading"
      data-print-hide="true" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={event => {
        if (event.target !== event.currentTarget || busy) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      }}>
      {panel}
    </dialog>
  ) : <aside className="document-dock" id="documents-panel" aria-labelledby="documents-heading" data-print-hide="true"
    onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !action && !busy) onClose();
    }}>{panel}</aside>;
}
