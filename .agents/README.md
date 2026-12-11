# Project context

Start with the [editor roadmap](plans/editor-roadmap.md). It lists the proposed delivery order, implementation touchpoints and checks for each feature. Update the relevant section with decisions and links to merged changes as work lands.

## What belongs here

- Keep this index and reviewed Markdown plans directly under `plans/` in Git. Check the staged diff for private details before publishing.
- Use `tasks/` for local working notes, raw reviews and generated reports. Summarize lasting decisions in a plan. Keep credentials and user documents out of project notes.

## Current design

The browser renders Markdown and prints the preview. The Rust API and Redis handle shared links. Ordinary editing stays local. Keep the landing page lightweight, load optional rendering modules on demand and preserve compatibility with existing drafts and shared links.

Run `npm test` and `npm run build` from `frontend/`. Use a production build for browser checks. Sample documents live in [tests/fixtures](../tests/fixtures/).
