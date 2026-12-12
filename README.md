<div align="center">

<img src="docs_white.png" alt="MD2PDF logo" width="88" />

# MD2PDF

**Write Markdown, preview it live, and save a PDF in your browser.**

[Open MD2PDF](https://md2pdf-by.shivam007.dev) · [Changelog](CHANGELOG.md) · [Deployment guide](DEPLOYMENT_GUIDE.md)

</div>

## Quick start

1. Paste Markdown or choose **Start with an example template**. Open **Documents → New document** to start with a blank editor.
2. Review **Preview** and open **PDF settings** to choose A4 or Letter, margins, and a style preset. Switch between portrait and landscape using the page icons. On smaller screens, find those icons in **PDF settings**.
3. Choose **Export PDF**, then **Save as PDF** in the browser’s print dialog. For a clean export, turn off browser headers and footers.
4. Use **Documents** to return to a draft, or choose **Share** to create a link that expires after seven days.

## Editor workspace · v2.1.0

- **Local documents.** Drafts autosave in this browser. The first meaningful Markdown line supplies the title and the suggested PDF filename. Use each document’s three-dot menu to rename, duplicate, or delete it. Choose **Use automatic title** to clear a manual name.
- **Responsive editing.** Documents opens as a sidebar on wide screens and a drawer on smaller screens. Desktop has resizable editor and preview panes with optional synchronized scrolling. On mobile, switch between **Markdown**, **CSS**, and **Preview**.
- **Markdown, math, and diagrams.** The live preview supports tables, fenced code, LaTeX through KaTeX, and Mermaid diagrams. Spellchecking runs locally in a WebAssembly worker.
- **Print controls.** Choose a paper size, orientation, margins, font, spacing, and one of five presets. Add custom CSS in the **CSS** editor. Estimated page guides help you plan the layout. The print dialog shows how your browser will paginate the export.
- **Appearance.** Choose **System**, **Light**, or **Dark**. The preview and PDF keep their own paper colors.

## Privacy and sharing

Drafts, pasted images, and document settings are stored on the current browser profile. Clearing site data can remove them. Export important documents or keep a copy of their Markdown. Rendering and PDF export run in your browser. Documents that embed remote images can still make network requests to those image hosts.

**Share** uploads a snapshot of the current Markdown, title, and CSS. Anyone with the link can open it until it expires. Later edits stay local. Deleting a local draft leaves an existing share link available until expiration. **Edit a copy** saves a new local document in the recipient’s browser. Shared views use default paper settings, and their orientation can be changed for export.

## Run locally

Use Node.js 24 to match CI. The editor and PDF export work with the frontend alone.

```bash
cd frontend
npm ci
npm run dev
```

For sharing, start Redis and the Rust API from the repository root in separate terminals. Docker Compose runs Redis, and the API listens on port 8000 by default.

```bash
docker compose up -d redis
cd backend
cargo run
```

Run frontend checks and build from `frontend/`.

```bash
npm test
npm run build
```

Run `cargo test` from `backend/` with Redis running to exercise the backend integration tests. See the [deployment guide](DEPLOYMENT_GUIDE.md) for server setup and health monitoring.

## How it works

| Layer | What runs |
| --- | --- |
| Editor and preview | React, Vite, CodeMirror, markdown-it, DOMPurify, KaTeX, and Mermaid |
| Spellcheck | Harper in a browser worker, with its dictionary loaded on first use and cached by the browser |
| PDF export | Native browser printing with a print stylesheet |
| Sharing | Rust and Axum store compressed snapshots in Redis with a seven-day TTL |
| Deployment | GitHub Actions builds the frontend and API. Caddy serves the site and proxies API calls on the Oracle VPS. |

The browser uses `POST /api/share` and `GET /api/share/:id`. The public viewer is `/shared/:id`. Caddy strips `/api` before forwarding to the backend. The API validates share IDs and sanitizes titles and shared CSS, and Redis supports per-IP rate limiting.

The landing page loads the editor on demand. KaTeX and Mermaid load when the document needs them. In the v2.1.0 release check, the cold landing page used about **73 KB of gzipped JavaScript**. The [v1-to-v2 benchmark notes](docs/v2-benchmarks.md) describe the earlier move from server-generated PDFs to browser rendering.

## Compatibility

- Desktop Chrome was used for release verification. Print layout and suggested filenames can vary by browser. In-app browsers can have limited print support.
- Custom CSS applies to the paper preview. Use **PDF settings** for paper size and margins.
- PlantUML, D2, Graphviz, and other legacy Kroki diagram blocks display as source.
- A shared link can expire before seven days if Redis evicts the snapshot under memory pressure.

See the [changelog](CHANGELOG.md) for release history and the [editor workspace plan](.agents/plans/editor-workspace.md) for implementation and release checks.
