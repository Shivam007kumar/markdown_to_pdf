import React from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { css } from '@codemirror/lang-css';

function CSSEditor({ dark, value, onChange }) {
  return (
    <CodeMirror
      value={value}
      height="100%"
      extensions={[css()]}
      onChange={(val) => onChange(val)}
      theme={dark ? "dark" : "light"}
      basicSetup={{
        lineNumbers: true,
        highlightActiveLine: true,
      }}
    />
  );
}

export default CSSEditor;
