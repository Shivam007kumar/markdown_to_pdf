# Editor workspace redesign

**Proposed follow-up to the [editor roadmap](editor-roadmap.md).** Build against the local multi-document editor. The first milestone is a working paste → automatic title → export flow. The next is managing document B while continuing to edit A.

## 1. What the user should experience

Paste the [70 KB stress fixture](../../tests/fixtures/11-large-chatgpt-paste-70kb.md). The header reads **Large ChatGPT Output Stress Test 70 KB**. The cursor stays where the user left it. The same title appears in Documents, in the share request and as the suggested PDF name. Open Documents, rename a different draft, then close the panel. The original text selection, scroll position, split ratio and preview survive.

### Layout at a glance

These are placement sketches. Bracketed text identifies controls. The two page symbols represent actual vertical and horizontal sheet outlines.

```text
Wide desktop · Documents open
┌─────────────────────────────┬──────────────────────────────────────────────────────────────────────┐
│ MD2PDF              [Close] │ [Panel]  Quarterly review  ✓ Saved     [▯ ▭] [PDF settings] [Export PDF] [Share]
│ [+ New document]            ├───────────────────────────────────┬──────────────────────────────────┤
│ [Search documents…]         │ Markdown   CSS      [Spellcheck]  │ Live preview             [Sync] │
│ Recent                      │                                   │                                  │
│ ▌Quarterly review       [⋯] │ # Quarterly review                │          White paper             │
│  Interview notes        [⋯] │                                   │                                  │
│  Research outline       [⋯] │                                   │                                  │
│                             │                                   │                                  │
│ Appearance                  │                                   │                                  │
│ [System] [Light] [Dark]     │                                   │                                  │
│ GitHub                      │                                   │                                  │
└─────────────────────────────┴───────────────────────────────────┴──────────────────────────────────┘

Phone · Documents closed
[Panel]  Quarterly rev…  [Settings] [Export] [Share]
[Markdown]              [CSS]             [Preview]
```

- [ ] Make the editor header a single stable row. Reserve width for actions, let the title shrink with ellipsis, and keep the full title available to assistive technology and in the rename field. Show a small save indicator beside it. Surface failed saves as persistent, actionable text.
- [ ] Replace the saved-document select, permanent title inputs, both toolbar delete paths and the second utility row. Move New into Documents, Spellcheck beside Markdown, Sync beside Live Preview, and the GitHub link into the panel footer. Retire the floating GitHub prompt and its timer. Preserve Fix LaTeX when diagnostics warrant it.
- [ ] Keep the landing page focused on pasting, opening Documents, starting blank and trying the example. New from anywhere opens an editable blank document with the caret ready. Preserve the existing paste and example flows. The shared viewer keeps Copy link, Edit a copy, orientation and export. Local document names stay private on shared routes.

## 2. First implementation slice • automatic titles

**Start in** `frontend/src/lib/documentTitle.js` (new), `lib/documents.js` and `App.jsx`. Work relative to `frontend/src/` below unless specified.

### One title contract

Use `title` for an explicit user choice. An empty or whitespace-only value selects automatic mode. Derive `effectiveTitle` from the explicit value or the current Markdown, with **Untitled** as the display fallback. This keeps the existing library schema and makes automatic mode reversible. Derivation is local and deterministic. TF-IDF would make the name depend on unrelated documents and add work on the first paste.

| Situation | Expected behavior |
| --- | --- |
| Existing draft, legacy migration or shared copy with a nonblank title | Preserve its spelling, case and meaningful punctuation. Treat a stored literal “Untitled” as an explicit name because its origin is ambiguous. |
| Blank new document | Show Untitled. Never persist the fallback as a manual override. |
| First text, paste, undo, redo or heading edit | Derive from the latest source while automatic mode is active. Body edits leave the title stable when the candidate line stays the same. |
| Rename | Prefill the resolved name. Save pins the edited text. Offer “Use automatic title” to clear the override. Cancel restores the prior mode. |
| Multiple identical names | Keep stable IDs. Show a secondary edited time for collisions and use a short ID suffix if times also match. Never use display text as a key. |
| Duplicate | Copy the resolved name with “(copy)”, then “(copy 2)” and so on. Reserve space for the suffix. Pin the copy name so later edits do not erase its identity. |

### Extraction rules and test cases

1. Read raw Markdown before image substitution. Normalize BOM and line endings. Limit work to the first 8 KiB of text or 80 lines, whichever comes first. Avoid importing the full renderer, spellchecker or a new NLP dependency into the landing bundle.
2. Find the first meaningful line in reading order. Skip whitespace, a leading closed YAML front matter block, HTML comments, thematic rules, fenced code or Mermaid blocks, math-only blocks, bare URLs and image-only lines. Track multi-line blocks and matching fence type and length. If a candidate is unavailable within the scan budget, use the fallback.
3. Strip heading, quote, task and list prefixes. Retain link labels, emphasis text and inline code text. Drop link destinations, embedded images, HTML tags and Markdown delimiters. Treat all results as plain text. Never parse into a live DOM or fetch URLs.
4. Normalize to Unicode NFC. Replace punctuation and symbols with spaces, collapse whitespace and trim. Keep letters, combining marks and digits across scripts. Skip results with no letters or digits. Limit automatic names to 60 graphemes, preferring a word boundary, and truncate unbroken text safely. Respect the backend's 120 Unicode character limit for new manual titles. Preserve existing longer local titles.
5. Use the active in-memory source immediately for the header, Share and Export, even before the 300 ms save timer fires. Reuse derived names for unchanged inactive records. Avoid scanning every document per keystroke or moving focus during composition. Keep the source untouched.

| Input | Automatic name |
| --- | --- |
| `# Large ChatGPT Output Stress Test (~70 KB)` | Large ChatGPT Output Stress Test 70 KB |
| `> **Q4:** [Roadmap](https://example.org) & next-steps!` | Q4 Roadmap next steps |
| Empty lines, a fenced diagram, then `## प्रगति रिपोर्ट — २०२६` | प्रगति रिपोर्ट २०२६ |
| `- [x] Review API/v2` | Review API v2 |
| Only an image, fenced code, punctuation or whitespace | Untitled |
| First line “Meeting notes”, later heading “Decisions” | Meeting notes |

- [ ] Pass the resolved name into `ShareButton.jsx`. Keep the existing payload fields and API sanitization. Old shared links retain their saved titles. In `SharedView.jsx`, use the same fallback for a missing title and preserve the source on Edit a copy.
- [ ] In `ExportButton.jsx`, sanitize a filename copy only. Remove path separators, control characters, forbidden filename characters, trailing dots/spaces and a terminal .pdf extension. Guard against empty or reserved device names. Use MD2PDF-Document if necessary. Set the print title temporarily, then restore it after print, cancellation or timeout. The browser controls the final filename.
- [ ] Test automatic names, preserved manual names, reset, duplicate suffixes, emoji-only lines, decomposed accents, CJK, Indic text, long tokens, front matter and malformed fences. Test Share and Export immediately after typing and after reload.

## 3. Document actions and save safety

**Change the command interface before replacing the select.** Today `changeDocument(action, target)` overloads the second argument and mutates the active snapshot. Each row needs its own ID. Keep `activeId`, `menuDocumentId`, `renameDocumentId` and the pending delete ID distinct. An open menu never selects its document.

| Action on B while editing A | Result after a successful write | Focus |
| --- | --- | --- |
| Open B | Flush A and activate B. Selecting A again is a no-op. | Editor or current preview mode |
| Rename B | Only B's override and modified time change. A stays active. | B's menu button |
| Duplicate B | Insert a fresh copy of B with a new ID. Keep A active. Offer “Open copy” in the success message. | Copy row or success action |
| Delete B | Confirm with B's full name. Keep A active. | Next surviving row, then previous, then New |
| Delete A | After confirmation open the next most recent survivor. If none remain, show the landing page. | Surviving document or New |
| New | Flush A and create a clean record with default paper settings. | Markdown editor |

- [ ] Implement typed-by-shape commands such as `{ type: 'rename', id, title }` and `{ type: 'duplicate', id }`. Resolve each target by ID at execution time. If missing, refresh the list and explain that it is unavailable. Do not fall back to the active document.
- [ ] Reuse the `md2pdf-library-v1` record, existing legacy migration and localForage. Queue autosaves and commands through one writer. Cancel the pending debounce, await in-flight work, merge the latest dirty active snapshot, then apply the command to the latest library. Persist documents and activeId together. Update selection and show success only after persistence succeeds.
- [ ] Associate edits with ID and revision. Reject late saves for deleted or switched records. Ignore repeated clicks during a pending mutation. Never call `showDocument` for an inactive-row rename or delete. Preserve CodeMirror history, cursor, mobile view and preview scroll on those actions. Reset editor history when switching IDs so Undo cannot move text between documents.
- [ ] Copy Markdown, CSS, image data, paper size, margins, orientation, font, spacing and preset independently. Check the original still renders after editing or deleting the duplicate. Keep per-browser preferences outside document data.
- [ ] The current store rewrites the whole library. Route Edit a copy through the same writer. For concurrent tabs, serialize read-modify-write with a browser lock where available and detect stale revisions. On conflict preserve the draft and offer a separate copy. Test that an old tab cannot resurrect a deletion or wipe another tab's new document.
- [ ] On quota errors, keep unsaved text in memory, clear busy state, display Retry and allow PDF export. A failed mutation leaves the source and active ID intact. Restore focus to a usable control. Preserve the legacy draft if migration fails.

## 4. On-demand Documents panel

**Owner** — evolve `components/DocumentLibrary.jsx` into the sidebar. Keep stateful editor operations in App or a library hook. Extract `DocumentRow` and `DocumentActions` when wiring the menu. Use the existing Lucide icons, type and MD2PDF mark.

### Panel behavior

- [ ] Put a panel toggle at the leading edge of the header with an accessible name, `aria-expanded` and `aria-controls`. Closed means full editor width. Show a matching close button inside the panel. Default to closed on first visit. Save desktop preference via `usePreference('md2pdf-sidebar-open', false)`. Keep narrow-screen open state transient.
- [ ] Use a 280 px dock on wide screens. Place it beside the workspace, outside the element measured by `workspaceRef`. Preserve the 25–75% split relative to remaining width. If docking would leave either pane narrower than 320 px at the chosen ratio, use the overlay instead. Re-evaluate on zoom, rotation and split changes without overwriting the saved ratio or desktop preference.
- [ ] Keep the header, New document button, title search and footer fixed within the panel. Scroll the list independently. Sort Recent by last successful edit descending with a stable ID tie-break. Opening a file alone should preserve its modified time. Freeze list order during menu actions or inline editing so controls stay under the pointer.
- [ ] Search only resolved titles, locally and case-insensitively. Keep the current document open when filtered out. A clear button restores the list. Distinguish “No documents yet” with New from “No matching documents” with Clear search. Reveal a newly created document even when a filter was active.
- [ ] Show the active row with a subtle tinted surface, a leading accent and `aria-current`. Use single-line ellipsis with the full name accessible. Make the row opener and ellipsis separate sibling buttons. Keep the action target visible on touch devices, on focus and for the active row. Reserve its width to prevent jumps.

### Row menu and dialogs

- [ ] One ellipsis menu at a time. Label its trigger “Actions for {title}”. Show Rename, Duplicate, a divider and Delete. Use a restrained destructive color only on Delete. Prevent row activation on pointer down, click and keyboard activation of the trigger.
- [ ] Position the popup relative to the trigger, flip above the last row when needed, and clamp to viewport edges. Render outside the scrolling list to avoid clipping, within the drawer's focus boundary. Close on outside click, Escape, panel close or trigger removal. Keep focus visible after dismissal.
- [ ] Use a keyboard-operable menu with Enter/Space, arrow navigation, Home/End and Escape. Inline rename selects existing text. Enter saves, Escape cancels, and explicit Save/Cancel controls work on touch. Ignore Enter during IME composition. Empty input shows “Enter a name or use automatic title.” Preserve draft input on a failed save.
- [ ] Replace generic browser prompts with a named confirmation dialog. Show “Delete ‘{title}’ from this browser?” and Cancel / Delete. Focus Cancel first. Dismissal has no side effects. Clarify that previously created share links expire separately. Return focus according to the action table.

## 5. Compact controls and appearance

### Paper orientation

- [ ] Create a controlled `OrientationControl` shared by the editor, PaperSettings and SharedView. Bind directly to the existing `landscape` boolean. Draw two 18 px page outlines, one tall and one wide, with a folded corner. Use a compact segmented group with a quiet track, contrasting selected surface and a clear focus ring.
- [ ] Use native radios with visually hidden Portrait and Landscape labels and a group label of “Page orientation”. Support arrow keys and hover/focus tooltips. Size each desktop segment around 34 × 32 px. Increase touch targets to at least 44 × 44 px. Drop the old emoji, fixed-width labels and sliding pseudo-element rules in `index.css`.
- [ ] Show the pair in the header when it fits. On narrow screens put it first inside PDF settings with visible labels. Render one interactive group at a time. Keep A4/Letter, margin, presets, guides and Reset style together. Preserve choices on document switch and reload.
- [ ] Use `paperGeometry` for preview and export. Check both orientations for A4 and Letter, with guides enabled. Keep shared viewer changes local to that viewing session under the existing API. Browser rotation must never change PDF orientation.

### Theme and visual hierarchy

- [ ] Replace the native Theme dropdown with a **System / Light / Dark** radio group in the panel footer. Pair Monitor, Sun and Moon icons with short labels. Use a softly inset track, distinct selected tile, checkmark or equivalent selected indicator, and keyboard focus ring. System follows OS changes and stays selected when the effective color changes.
- [ ] Reuse `useTheme`, `md2pdf-theme` and the root theme attribute. Validate stored values and fall back to System. Give the shared viewer an appearance control in its settings without loading the document library. Keep the landing page toggle discoverable via Documents. Resolve the preference before first paint to avoid a bright flash on dark startup.
- [ ] Define shell variables for canvas, surface, subtle fill, border, text, muted text, accent, danger and focus. Start with cool gray canvas, white surfaces and navy text in light mode. Use graphite surfaces and off-white text in dark mode. Keep blue for selection, focus and the primary action. Use 8 px spacing increments, 10–12 px control radii and light shadows for overlays. Check text contrast of at least 4.5:1 and control boundaries of 3:1.
- [ ] Replace broad utility overrides with shell-scoped styles. Include inputs, menus, dialogs, tooltips, loading states, diagnostics and both CodeMirror modes. Keep the document canvas white with its own explicit text color. Verify custom document CSS cannot recolor the sidebar or hide its buttons. Inspect the current document-level style injection in `Preview.jsx` and scope user rules to the paper. Test headings, lists, tables, print rules and theme changes together.
- [ ] Hide header, sidebar, backdrops, portals, dialogs, status messages and guides during print. Ensure the added layout wrapper releases width and overflow in print media. Compare the same document in both themes for identical paper content and pagination.

## 6. Responsive behavior and accessibility

| Available viewport | Panel | Controls and layout |
| --- | --- | --- |
| 1200 px and wider | Dock when both panes fit, otherwise overlay | Full title area, save state, orientation pair, PDF settings, Export PDF and Share. |
| 768–1199 px | Overlay | Retain split panes. Shorten action labels first, then move orientation inside PDF settings. |
| 320–767 px | Left drawer, width min(88vw, 340px) | Single header, one mode switcher, one visible pane. Use accessible icons for Settings and Share. Keep Export directly reachable. |

- [ ] On phones use a bottom sheet for PDF settings, with a close button, safe-area padding and scrollable content. Put Spellcheck under editor options. Hide sync and the resize handle in single-pane mode. At 320 px allow the title to truncate before any button shrinks. Expose the full title in Documents.
- [ ] Use a modal drawer with a dim backdrop and inert background. Move focus inside on open, trap Tab and Shift+Tab, lock background scroll, and restore focus on close. Escape dismisses the innermost popup first. Support outside tap and a visible Close button. Dismiss the drawer after a successful open or creation. Keep it open for errors.
- [ ] Handle the virtual keyboard with dynamic viewport height and scroll the rename field and confirmation actions into view. Use 16 px mobile inputs. Check narrow landscape, 200% zoom, long names and right-to-left text. Use logical start/end positioning and direction isolation for user titles.
- [ ] Respect reduced motion. Limit other panel transitions to about 160 ms. Re-measure CodeMirror, guides and scroll anchors after layout settles. Avoid scroll-sync feedback, preview rerenders or resetting the active editor when toggling the panel.
- [ ] Keep new controls outside the editor tab sequence when hidden. Announce successful mutations politely, save failures immediately and save progress sparingly. Give icon-only controls explicit accessible names. Check touch operation without hover.

## 7. Tomorrow's implementation order

| Change | Files to start with | Completion check |
| --- | --- | --- |
| 1. Automatic names | New title utility, documents, App, ShareButton, ExportButton, SharedView | Paste fixture 11 and immediately export. Rename, reload and reset. All surfaces agree. |
| 2. ID-based actions | documents, App, SharedView, library tests | With unsaved edits in A, rename, copy and delete B. Reload and verify A, its images and settings. |
| 3. Panel and menus | DocumentLibrary, row/menu components, App, workspace, index.css | Manage every document by mouse, keyboard and touch. Closing restores the editor and split. |
| 4. Header and orientation | App, PaperSettings, SharedView, ExportButton, new orientation control | One header fits at 320 px and 1440 px. Both paper sizes print in both orientations. |
| 5. Appearance and polish | workspace, theme component, index.css, Editor, CSSEditor, Preview | System follows OS changes. Explicit choices persist. Paper and print comparisons pass. |
| 6. Release review | Frontend tests, production build and browser checks | Record results, remaining limitations and review screenshots before release. |

**First session.** Run `git status --short` and confirm the prior roadmap's local files are present, including untracked components and utilities. Capture the baseline with fixture 11. Write failing title examples first, implement the utility and connect it to the existing controls. Verify this small change before replacing the document picker. Keep the previous work intact throughout.

### Verification checklist

- [ ] Add title and library regression tests to the existing Node test command. Run `npm test` and `npm run build` from `frontend/`. Check a fresh browser profile, a migrated single draft and a populated v1 library. Verify failed writes, missing IDs, repeated taps, edits during autosave, two tabs, last-document deletion and copy independence.
- [ ] Exercise the production build at 320, 390, 768, 1024 and 1440 px. Capture closed/open states, active/inactive menus, last-row placement, dark mode, empty results, long titles and the mobile keyboard. Check keyboard-only navigation and a screen reader on the drawer, menu, radio groups and destructive confirmation.
- [ ] With [fixtures](../../tests/fixtures/) 05, 06, 10 and 11, compare PDF output for diagrams, wide tables, explicit breaks and long documents. Open settings, close them and immediately edit on mobile. Cancel a print and repeat. Verify visible title, suggested filename, tab title restoration, and absence of controls on paper.
- [ ] Test an existing shared link, a missing link, Edit a copy and a mocked share failure. Confirm that local titles never appear on a shared route. Keep title generation offline. Compare cold-load requests with the current build. CodeMirror, Harper, Mermaid and KaTeX stay deferred until needed.
- [ ] Review the final diff for accidental local data or screenshots. Record confirmed checks and any outstanding work in this plan. Treat implementation, commit and deployment as separate decisions.

## Release review

The local release build passed all 146 frontend checks. Chrome covered the editor at 320, 390, 768, 1024 and 1440 px, including the drawer, row menus, document switching with pending edits, theme persistence and the paper settings. Shared-link success, expiry, Edit a copy and share error paths were exercised with a local API mock.

The cold landing page requested one JavaScript bundle, about 73 KB gzip compared with 65 KB in the earlier deferred build. The editor, spellchecker, diagram and math modules still load on demand.

Exported and visually reviewed fixtures 05, 06, 10 and 11. Valid diagrams printed, the intentionally broken diagram showed an inline error, the wide table fit in landscape, and the explicit print break started the callout on page two. The 70 KB document printed 44 pages with its automatic filename suggestion. The first Mermaid page contains only headings before the tall flowchart starts on page two. The earlier build showed the same pagination. Additional checks covered A4 and Letter in both orientations and matching Light and Dark print rasters.

### Manual checks before release

- [ ] In desktop Chrome, open the native Export PDF dialog, cancel once, then save. Check the suggested filename, orientation, page preview and final file. Reopen export to verify the tab title and settings survive cancellation.
- [ ] On a real phone or in Safari, open Documents and rename a temporary draft with the virtual keyboard open. Confirm Save and Cancel remain reachable. Close the drawer, switch Markdown and Preview, and check the PDF settings sheet. Use VoiceOver through the drawer, row actions and orientation radios if available.
- [ ] After deployment, create and open a share link for a disposable document and choose Edit a copy. The local release suite exercised this with a mocked API.
