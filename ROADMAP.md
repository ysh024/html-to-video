# Roadmap & Future Ideas — HTML → MP4 Offline Studio

> **Current decision:** Keep this project **local/offline only** via **`start.bat`** (`npm start`) and **`mcp-server.js`**.  
> The plans below are parked for future reference if we ever decide to package a `.exe` installer or build a cloud/web version.

---

## Current Status (v1.2.0 — Production Local Tool)
- One-click Windows launcher (`start.bat`) with automatic Node.js check & first-run `npm install`.
- Zero-CDN offline Studio UI (`http://localhost:4321`) with deterministic Virtual Clock, live SSE progress, audio duration auto-detect, Audio Muxer tab, and Outputs Library.
- Zero-dependency stdio MCP server (`mcp-server.js`) for Antigravity, Claude Desktop, Cursor, VS Code, Windsurf, and Cline.

---

## Future Option A — Single `.exe` Desktop App (No Installs for Users)

### Electron *(easiest from this Node.js codebase)*
- **Bundle size:** ~180–250 MB *(includes Chromium + Node.js + `ffmpeg-static`)*
- **Build requirements:** JavaScript only (`electron` + `electron-builder`) — no Rust toolchain required.
- **User experience:** Double-click `HTML-to-MP4-Studio-Setup.exe` — works with zero pre-installed tools.
- **Rough steps:**
  1. Add `electron-main.js` that starts `server.js` on an open localhost port and opens a `BrowserWindow` pointing to it.
  2. Package `public/`, `server.js`, `mcp-server.js`, and `ffmpeg-static` (`asarUnpack`) with `electron-builder`.
  3. Shut down the local server cleanly when the window closes.

### Tauri *(smaller installer)*
- **Bundle size:** ~85–110 MB *(mostly `ffmpeg-static`; app shell is ~5–10 MB)*
- **Build requirements:** Rust toolchain + WebView2.
- **Trade-off:** Still needs system Chrome/Edge for headless frame capture unless bundling Chromium separately.

---

## Future Option B — Hosted Web App (SaaS / Team Access)

> **Reminder:** Do **not** deploy `server.js` directly to Vercel serverless functions (no Chrome/Edge binary, 250 MB function limit, read-only disk, request timeouts).

### Recommended Architecture
1. **Frontend:** Static UI (`public/` or Next.js wrapper) hosted on **Vercel** / **Netlify**.
2. **Render Worker:** Containerized **`Dockerfile`** running Node.js + **Chromium** + **FFmpeg** on **Railway, Render, Fly.io, or a VPS** (1–2 GB RAM minimum).
3. **Job Queue:** Redis / BullMQ (or Postgres queue) to limit concurrent renders and prevent OOM crashes.
4. **Object Storage:** **Cloudflare R2**, **S3**, or **Supabase Storage** for temporary MP4 downloads (auto-expire after 24 hrs).
5. **Security Hardening:**
   - Block `file://` URLs and external local network requests (SSRF protection).
   - Remove `--disable-web-security`.
   - Enforce auth, rate limits, max duration/FPS/resolution caps, and strict sandboxing.
6. **Remote MCP Support:** Add an authenticated **Streamable HTTP / SSE MCP** endpoint alongside stdio so cloud-only web chatbots (ChatGPT web, Claude.ai web) can call it.

---

## Future Option C — 100% In-Browser Variant (Zero Backend)
- Host purely as static files on **Vercel** ($0 server cost).
- Capture frames from a sandboxed `<canvas>` / `<iframe>` and encode via **`ffmpeg.wasm`**.
- **Trade-off:** Slower than native FFmpeg, less faithful on complex CSS/DOM animations than headless Chrome, and constrained by client device memory.
