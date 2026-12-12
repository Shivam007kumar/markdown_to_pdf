import React, { useId, useRef } from 'react';
import { Monitor, Moon, Sun, X } from 'lucide-react';

const choices = [['system', 'System', Monitor], ['light', 'Light', Sun], ['dark', 'Dark', Moon]];

export default function ThemeControl({ theme, onChange }) {
  const group = useId();
  return (
    <fieldset className="theme-control">
      <legend>Appearance</legend>
      <div className="theme-choices">
        {choices.map(([value, label, Icon]) => (
          <label key={value}>
            <input className="sr-only" type="radio" name={group} checked={theme === value}
              onChange={() => onChange(value)} />
            <Icon size={16} aria-hidden="true" />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AppearanceButton({ theme, onChange }) {
  const ref = useRef(null);
  return <>
    <button type="button" className="workspace-icon-button" aria-label="Appearance settings"
      title="Appearance settings" aria-haspopup="dialog" onClick={() => ref.current.showModal()}>
      <Sun size={17} aria-hidden="true" />
    </button>
    <dialog ref={ref} className="appearance-dialog" aria-label="Appearance settings" data-print-hide="true">
      <button type="button" className="workspace-icon-button" aria-label="Close appearance settings"
        onClick={() => ref.current.close()}><X size={17} aria-hidden="true" /></button>
      <ThemeControl theme={theme} onChange={onChange} />
    </dialog>
  </>;
}
