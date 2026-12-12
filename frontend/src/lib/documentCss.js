// Parse in a detached sheet before adding the scope. Serializing only style
// rules and conditional groups keeps document-wide rules out of the app.
export function scopedDocumentCss(css) {
  if (!css || typeof CSSStyleSheet !== 'function' || !CSSStyleSheet.prototype.replaceSync) return '';
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css.replace(/[<>]/g, ''));
  const rules = Array.from(sheet.cssRules, scopedRule).filter(Boolean);
  return rules.length ? `@scope (.paper-style-scope) { ${rules.join('\n')} }` : '';
}

function scopedRule(rule) {
  if (rule.type === CSSRule.STYLE_RULE) return rule.cssText;
  if (rule.type === CSSRule.MEDIA_RULE || rule.type === CSSRule.SUPPORTS_RULE) {
    const atRule = rule.type === CSSRule.MEDIA_RULE ? '@media' : '@supports';
    return `${atRule} ${rule.conditionText} { ${Array.from(rule.cssRules, scopedRule).join('\n')} }`;
  }
  return '';
}
