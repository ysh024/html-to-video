# Changelog

All notable changes to **HTML → MP4 Offline Studio** are documented in this file.

## [v1.3.0] — 2026-12-27
### Cleanup & 1-Click Frame Preview
- Added `POST /api/preview-frame` in `server.js` and **👁 Preview Frame** UI control in `public/index.html` to capture a single PNG frame at any timestamp before full rendering.
- Removed 5 superseded client-specific legacy files from the repo (`render.js`, `render_pitch.js`, `add_audio.js`, and 2 `DocGet` sample HTMLs — safely archived in `D:\My PC\04_Business_Files\Brands\DocGet\Videos\`).
- Moved rendered `DocGet` MP4 outputs into `outputs/` and voiceover MP3 to `DocGet\Videos\`.

## [v1.2.0] — 2026-12-27
### Metadata, PWA & Documentation Polish
- Added `public/favicon.svg`, `public/manifest.json`, `public/robots.txt`, and `public/sitemap.xml`.
- Added `LICENSE` (MIT), `CONTRIBUTING.md`, `CHANGELOG.md`, and `.env.example`.
- Updated `package.json` with repository, homepage, bugs, author, license, and keyword metadata.
- Updated `server.js` to serve static files from `public/` (with `.xml` / `.json` MIME types) and linked favicon/manifest/meta tags in `public/index.html`.

## [v1.1.0] — 2026-12-27
### Zero-Dependency MCP Server for AI Chatbots
- Added `mcp-server.js` implementing JSON-RPC 2.0 MCP over stdio (`protocolVersion: 2024-11-05`).
- Exposed 5 tools: `get_studio_status`, `render_html_to_mp4`, `mux_audio_to_mp4`, `list_rendered_videos`, `delete_rendered_video`.
- Auto-starts `server.js` when needed.
- Added `mcp-config.example.json` and MCP setup docs in `README.md`.

## [v1.0.0] — 2026-12-27
### Universal Offline HTML → MP4 Studio
- Added `server.js` with deterministic Virtual Clock (`Date.now`, `performance.now`, `requestAnimationFrame`, timers, Web/CSS animations) + custom seek hook support (`seekDeterministic`, `seekTo`, `renderFrame`).
- Added dark zero-CDN Studio UI (`public/index.html`) with live SSE progress, audio duration auto-detect, Audio Muxer tab, and Outputs Library.
- Added `start.bat` one-click Windows launcher.
