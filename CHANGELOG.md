# Changelog

## v2.1.0 · 12 December 2026

### Added

- Local document library with legacy draft migration, automatic Markdown titles, and per-document rename, duplicate, and delete actions.
- Collapsible Documents sidebar, mobile drawer, compact toolbar, and System, Light, and Dark appearance settings.
- Resizable split panes, optional synchronized scrolling, and touch-friendly Markdown, CSS, and Preview controls.
- A4 and Letter paper settings, orientation icons, print presets, margin/font/spacing options, and estimated page guides.

### Changed

- The editor loads on demand. KaTeX and Mermaid load when needed, and Harper's dictionary is cached as a separate WebAssembly asset.
- PDF export suggests the document title as the filename. Custom CSS stays within the paper preview, and Light and Dark export the same paper colors.
- Shared documents can be copied into the recipient's local library. Existing links retain their seven-day expiry policy.

### Fixed

- Document actions use stable IDs and preserve pending edits in the open draft when another draft is changed.
- Mermaid diagrams remain intact across preview updates. Broken blocks show an inline error so other diagrams can render.
- The health checker accepts HTTP 201 when creating a share. SMTP diagnostics report the failing stage without printing credentials.
- The landing page’s sidebar toggle moves with its pane and clears the Documents heading when docked.

### Verified

- 146 frontend checks passed. Chrome release checks covered mobile widths, production builds, and A4 and Letter PDFs in both orientations.
- Production CI/CD succeeded. A share created in the deployed editor opened in a fresh browser context, and **Edit a copy** worked. [Deployment run](https://github.com/Shivam007kumar/markdown_to_pdf/actions/runs/48944846517)

## [v2.0.0] — v2 Re-architecture

**Client-side rendering pipeline**

- Markdown, math, and diagrams now render entirely in the browser. `markdown-it` handles Markdown parsing; `KaTeX` renders inline and block LaTeX; `Mermaid.js` renders diagrams; `DOMPurify` sanitizes all output before it enters the DOM.
- PDF export uses the Chrome Print API (`window.print()`) — no server round-trip, no S3 upload, no WeasyPrint.

**Editor improvements**

- CodeMirror 6 editor with a custom Markdown syntax linter.
- `harper.js` WASM spellcheck runs in a Web Worker, entirely in-browser with no data leaving the client.

**Rust (Axum) + Redis share service**

- `POST /api/share` accepts a JSON document snapshot. The backend compresses it with zstd and stores it in Redis for seven days.
- Share IDs are 12-character CSPRNG-generated strings.
- `GET /api/share/:id` retrieves the document as JSON for the public viewer at `/shared/:id`.
- Per-IP rate limiting via Redis. Server-side title/CSS sanitization before storage.

**Zero external render APIs**

- Removed all runtime dependencies on `mermaid.ink`, `kroki.io`, `latex.codecogs.com`, Google Fonts CDN, jsDelivr CDN, and AWS S3.
- Legacy Kroki diagram languages (plantuml, d2, graphviz, etc.) render as fenced source blocks rather than calling external servers.

**Test coverage**

- Frontend renderer and linter checks.
- Rust backend checks run against Redis in CI.

---

## [v1.4.0] — The Formatting & Reliability Update

- **Dynamic Landscape Tables:** Handled WeasyPrint's table-overflow bug by building a custom Python HTML parser that scans rendered HTML and intelligently wraps massively wide tables (>5 columns) in an `@page landscape` print directive, preventing data clipping.
- **Universal Math Delimiters:** Expanded the LaTeX parsing engine to recognize and correctly process standard LaTeX brackets (`\(` and `\[`) alongside the traditional Markdown `$` indicators across both the live preview and backend PDF engine.
- **Emoji & Extended Unicode Support:** Injected `Noto Color Emoji` and `Noto Sans` into the global CSS fallback stack to permanently banish "tofu" empty-rectangle characters from rendered PDFs.
- **SSRF Allowlist Expansion:** Upgraded the security manager to safely permit embedded external images from common trusted CDNs (like OpenAI, GitHub, AWS S3, and Imgur) without triggering false-positive alerts in the nightly health check.
- **Mermaid.ink Migration:** Re-routed all Mermaid diagram traffic away from `kroki.io` (due to heavy timeout issues) to the official `mermaid.ink` API for instant rendering, while retaining Kroki for PlantUML and D2.

## [v1.3.0] — The Bulletproof Server Update

- **Math Edge-Case Protection:** Implemented a pre-processor masking strategy for code blocks. Shell scripts and code variables (like `$HADOOP_HOME`) are now perfectly shielded from the LaTeX regex parser, entirely eliminating the 40-second timeout bug.
- **Comprehensive Health Check System:** Built a zero-maintenance Python cron script that pings the live server daily. On Sundays at midnight, it goes a step further: it dynamically generates a rich Markdown payload (with LaTeX and Mermaid diagrams), hits the E2E `/export` API, downloads the resulting PDF, and emails it to the admin. This conclusively proves the entire pipeline (Parser -> CodeCogs -> Kroki -> WeasyPrint -> S3 -> Email) is 100% operational.
- **Proxy Rate-Limit Fix:** Configured Uvicorn to parse `X-Forwarded-For` headers (`--proxy-headers`), fixing a bug where SlowAPI globally rate-limited the entire application due to Cloudflare/Caddy IP masking.

## [v1.2.0] — The "Never Lose Work" Update

- **IndexedDB Auto-Save:** Implemented seamless, silent background auto-saving using `localforage`. Your drafts (Markdown, CSS, and images) survive tab closures, refreshes, and browser crashes.
- **"Google Docs" Style Indicators:** Added live "Saving..." and "Saved locally" indicators to the top header for complete peace of mind.
- **Responsive A4 Editor:** Configured CodeMirror to automatically wrap lines and intelligently cap the width (`max-w-4xl`) on large monitors to mimic an A4 PDF document, while remaining fluid on mobile devices.
- **Clear Document Workflow:** Added a handy "Clear" button to quickly purge local storage and start fresh.

## [v1.1.0] — The Math Polish Update

- **SVG Math Architecture:** Replaced legacy high-DPI PNG rendering for math formulas with scalable SVGs. This fully resolved all pixel layout sizing bugs and CSS scaling issues natively within WeasyPrint.
- **Robust Regex Parsing:** Implemented sequential UUID placeholders in `app/convert.py` to fix regex overlap bugs, fully supporting nested block and inline math without HTML corruption.
- **Async Fetching:** Built out `asyncio.gather` logic for LaTeX formula fetching, dropping PDF generation time.
- **Automated Deployment Sync:** Fully synced GitHub Actions CI/CD to AWS EC2 so every GitHub push instantly mirrors to production.
