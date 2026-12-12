import React, { useId } from 'react';

function PageIcon({ landscape }) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {landscape
        ? <path d="M2 5h11l5 5v5H2z M13 5v5h5" />
        : <path d="M5 2h6l4 4v12H5z M11 2v4h4" />}
    </svg>
  );
}

export default function OrientationControl({ landscape, onChange, showLabels = false }) {
  const group = useId();
  return (
    <fieldset className="page-orientation" aria-label="Page orientation">
      {[false, true].map(value => {
        const label = value ? 'Landscape' : 'Portrait';
        return (
          <label key={label} title={label}>
            <input className="sr-only" type="radio" name={group} checked={landscape === value}
              onChange={() => onChange(value)} />
            <PageIcon landscape={value} />
            <span className={showLabels ? undefined : 'sr-only'}>{label}</span>
          </label>
        );
      })}
    </fieldset>
  );
}
