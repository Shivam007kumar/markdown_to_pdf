# Editor roadmap

The first implementation of all five features is in the local workspace. The checklist below records the original scope and the remaining acceptance checks.

The preview shows estimated page breaks. Native print preview remains the final pagination check. Shared links carry the preset as document CSS and retain their existing default paper settings. Scroll sync uses source anchors when Markdown preprocessing preserves line positions and falls back to proportional scrolling in other documents.

## 1. Multiple local documents

- [ ] Extract draft storage from App.jsx into a localForage module. Give each document a stable ID and store title, Markdown, CSS, images, page settings and last edit time together. Derive the recent list from saved records.
- [ ] On first open, copy the existing md2pdf_draft, title and orientation into a fixed migration ID. Verify the write before marking migration complete. Preserve the original on failure and make retries safe.
- [ ] Add New, Open, Rename, Duplicate and Delete with confirmation. Flush pending edits before switching, bind saves to the source ID and handle quota errors visibly. Restore images from saved data after reload. SharedView’s Edit a copy creates a fresh ID.

**Verify** rapid switching during autosave, reload with pasted images, a failed migration followed by retry, and opening a shared link while a local draft exists. Confirm each document keeps its own edits.

## 2. PDF page boundaries

- [ ] Add A4 and Letter controls alongside orientation. Feed Preview.jsx and ExportButton.jsx the same physical dimensions and margins. Preserve existing defaults for older documents.
- [ ] Offer a paged preview with screen-only guides. Recalculate after fonts, images, math and diagrams settle. Respect explicit page breaks and handle blocks taller than a page. Keep guides out of print output.
- [ ] Label boundaries as estimates where browser print settings can change pagination.

**Verify** both sizes in both orientations against browser print preview at 100% scale with headers disabled. Check wide tables, long code, diagrams, manual breaks and blank trailing pages using fixtures 05, 06, 10 and 11.

## 3. PDF styling presets

- [ ] Provide Default, Academic, Professional, Minimal and Technical presets with bundled fonts, spacing and margin controls. Reuse the page settings from step 2.
- [ ] Apply styles inside the document preview. Preserve custom CSS as a separate override and offer reset with a preview. Keep application controls isolated from document styles.
- [ ] Save the preset and overrides per document. Check share serialization and CSS sanitization before promising identical shared output. Preserve legacy links.

**Verify** switching presets and resetting preserves hand-written CSS. Compare editor, print and shared views for headings, tables, code, equations and page breaks.

## 4. Resizable panels and synchronized scrolling

- [ ] Add a keyboard-accessible separator to the desktop split in App.jsx. Clamp widths, persist the split locally and retain mobile tabs.
- [ ] Map CodeMirror source lines to rendered block anchors in renderDocument.js. Interpolate between anchors and suppress feedback from programmatic scrolling. Rebuild positions after reflow, late assets or layout changes.
- [ ] Add a sync toggle and suspend syncing in the CSS editor.

**Verify** drag and keyboard resizing, mobile rotation, manual scrolling in either pane and a long document with diagrams. Check that disabling sync keeps each pane independent.

## 5. Dark mode with white paper

- [ ] Add System, Light and Dark preferences. Persist the preference locally and follow OS changes in System mode.
- [ ] Theme the shell, CodeMirror, dialogs, tooltips, focus indicators and diagnostics. Keep paper colors independent of the shell. Apply the same rules to shared views.

**Verify** keyboard focus and contrast in both themes, reload and OS theme changes. Print the same document in each mode and compare page colors and layout.

## Release checks

Run the frontend tests and production build for each change. Exercise desktop, mobile and a legacy shared link. On a cold landing page check that CodeMirror, Harper, KaTeX and Mermaid stay deferred. Confirm a plain document skips math and diagrams and a mixed document renders both before export.
