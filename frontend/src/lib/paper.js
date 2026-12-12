const paperDimensions = {
  A4: [210, 297],
  Letter: [215.9, 279.4],
};

export function paperGeometry({ paperSize = 'A4', margin = 20, landscape = false } = {}) {
  const size = Object.hasOwn(paperDimensions, paperSize) ? paperSize : 'A4';
  const inset = [10, 15, 20, 25].includes(margin) ? margin : 20;
  const [width, height] = paperDimensions[size];
  return {
    size,
    margin: inset,
    width: (landscape ? height : width) - 2 * inset,
    height: (landscape ? width : height) - 2 * inset,
  };
}

export const presets = {
  default: '',
  academic: '.preview-container { font-family: Georgia, serif; line-height: 1.7; }',
  professional: '.preview-container { font-family: Barlow, sans-serif; line-height: 1.5; } .preview-container h1 { border-bottom: 1px solid #94a3b8; padding-bottom: .4em; }',
  minimal: '.preview-container { font-family: system-ui, sans-serif; line-height: 1.5; }',
  technical: '.preview-container { font-family: system-ui, sans-serif; } .preview-container pre { background: #f1f5f9; }',
};

export function documentStyles({ preset, font, spacing }, customCss = '') {
  const fontFamily = { serif: 'Georgia, serif', sans: 'Barlow, sans-serif', mono: '"Fira Code", monospace' }[font];
  const lineHeight = { compact: 1.35, relaxed: 1.8 }[spacing];
  return [
    Object.hasOwn(presets, preset) ? presets[preset] : '',
    fontFamily ? `.preview-container { font-family: ${fontFamily}; }` : '',
    lineHeight ? `.preview-container { line-height: ${lineHeight}; }` : '',
    customCss,
  ].filter(Boolean).join('\n');
}
