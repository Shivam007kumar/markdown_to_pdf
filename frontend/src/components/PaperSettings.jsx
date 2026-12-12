import React, { useRef } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import OrientationControl from './OrientationControl';
import { presets } from '../lib/paper';

export default function PaperSettings({ settings, onChange, guides, onGuidesChange,
  showOrientation, landscape, onLandscapeChange }) {
  const dialogRef = useRef(null);
  const triggerRef = useRef(null);

  function openSettings() {
    const button = triggerRef.current.getBoundingClientRect();
    const dialog = dialogRef.current;
    dialog.style.setProperty('--settings-top', `${button.bottom + 6}px`);
    dialog.style.setProperty('--settings-end', `${Math.max(8, window.innerWidth - button.right)}px`);
    dialog.showModal();
  }

  return (
    <>
      <button ref={triggerRef} type="button" className="workspace-icon-button" aria-label="PDF settings"
        title="PDF settings" aria-haspopup="dialog" onClick={openSettings}>
        <SlidersHorizontal size={18} aria-hidden="true" />
      </button>
      <dialog ref={dialogRef} className="paper-settings" aria-labelledby="paper-settings-heading"
        data-print-hide="true" onClose={() => triggerRef.current?.focus({ preventScroll: true })}
        onClick={event => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right ||
              event.clientY < bounds.top || event.clientY > bounds.bottom) dialogRef.current.close();
        }}>
        <div className="paper-settings-content">
          <div className="paper-settings-heading">
            <h2 id="paper-settings-heading">PDF settings</h2>
            <button type="button" className="workspace-icon-button" aria-label="Close PDF settings"
              onClick={() => dialogRef.current.close()}><X size={18} aria-hidden="true" /></button>
          </div>
          {showOrientation && <OrientationControl landscape={landscape} onChange={onLandscapeChange} showLabels />}
        <label className="flex justify-between gap-2">Paper
          <select aria-label="Paper" value={settings.paperSize} onChange={e => onChange('paperSize', e.target.value)}>
            <option>A4</option><option>Letter</option>
          </select>
        </label>
        <label className="flex justify-between gap-2">Margin
          <select aria-label="Margin" value={settings.margin} onChange={e => onChange('margin', Number(e.target.value))}>
            {[10, 15, 20, 25].map(mm => <option key={mm} value={mm}>{mm} mm</option>)}
          </select>
        </label>
        <label className="flex justify-between gap-2">Style
          <select aria-label="Style" value={settings.preset} onChange={e => onChange('preset', e.target.value)}>
            {Object.keys(presets).map(name => <option key={name} value={name}>{name[0].toUpperCase() + name.slice(1)}</option>)}
          </select>
        </label>
        <label className="flex justify-between gap-2">Font
          <select aria-label="Font" value={settings.font} onChange={e => onChange('font', e.target.value)}>
            <option value="default">From style</option><option value="serif">Serif</option>
            <option value="sans">Sans-serif</option><option value="mono">Monospace</option>
          </select>
        </label>
        <label className="flex justify-between gap-2">Spacing
          <select aria-label="Spacing" value={settings.spacing} onChange={e => onChange('spacing', e.target.value)}>
            <option value="default">From style</option><option value="compact">Compact</option>
            <option value="relaxed">Relaxed</option>
          </select>
        </label>
        <label><input type="checkbox" checked={guides} onChange={e => onGuidesChange(e.target.checked)} /> Estimated page breaks</label>
        <button type="button" className="paper-reset" onClick={() => {
          onChange('preset', 'default');
          onChange('font', 'default');
          onChange('spacing', 'default');
        }}>Reset style</button>
        </div>
      </dialog>
    </>
  );
}
