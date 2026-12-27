# HTML → MP4 Offline Studio

A **100% offline** local web studio and **zero-dependency MCP server** that converts any animated HTML file into an H.264 `.mp4` video using your installed Chrome/Edge browser and bundled FFmpeg.

**Repository:** https://github.com/ysh024/html-to-video  
**License:** [MIT](LICENSE) · **Changelog:** [CHANGELOG.md](CHANGELOG.md) · **Roadmap:** [ROADMAP.md](ROADMAP.md)

> **⚠️ LOCAL / OFFLINE ONLY — Do NOT deploy to Vercel, Netlify, or Cloudflare Pages.**  
> This tool requires a local **Chrome/Edge browser**, bundled **FFmpeg**, persistent **`outputs/`** disk storage, and a long-running **Node.js server** (plus stdio MCP). Always run it locally via `start.bat` or `npm start` (`http://localhost:4321`).  
> *(For a cloud version, use a VPS or Docker host with Chromium + FFmpeg installed.)*

---

## Features

- **Any HTML input:** Upload `.html`, paste raw HTML code, pass a local file path, or pick a folder preset.
- **Universal Deterministic Virtual Clock:** Overrides `Date.now`, `performance.now`, `requestAnimationFrame`, `setTimeout`, `setInterval`, and scrubs Web/CSS animations (`document.getAnimations()`) frame-by-frame — zero dropped frames even on slower CPUs.
- **Custom seek hook support:** Automatically calls `window.seekDeterministic(t)`, `window.seekTo(t)`, or `window.renderFrame(t)` when defined in your HTML.
- **Real-Time Capture fallback:** Available for pages relying on live timers or embedded media playback.
- **Optional Audio Track:** Upload MP3, WAV, M4A, AAC, or OGG, auto-detect duration, and mux directly to AAC 192k inside the MP4.
- **Resolution & Quality Controls:** Presets for `9:16 Reels` (`1080×1920`), `16:9 YouTube` (`1920×1080`), `1:1 Square` (`1080×1080`), `4:5 Feed` (`1080×1350`), `720p Vertical`, or custom `W × H`; `24` / `30` / `60` FPS; CRF quality; JPEG/PNG capture; live SSE progress bar, ETA, and Stop button.
- **Audio Muxer Tab & Outputs Library:** Merge/replace audio on existing MP4s, preview in-browser (with HTTP Range seeking), download, or delete files saved in `outputs/`.
- **Built-in MCP Server:** Let AI chatbots/IDEs render videos directly over stdio (auto-starts the backend if needed).

---

## Quick Start

Double-click **`start.bat`** on Windows, or run:

```bash
npm start
```

Then open **http://localhost:4321**.

### Requirements
- **Node.js** 18+ (uses built-in `fetch`, `http`, `fs`, `crypto`)
- **Google Chrome** or **Microsoft Edge** installed (auto-detected)
- **No external FFmpeg install needed** — bundled via `ffmpeg-static`

---

## Scripts

| Command | Action |
|---|---|
| `npm start` | Launch local web studio at `http://localhost:4321` |
| `npm run mcp` | Start the MCP stdio server for AI clients |
| `npm test` | Syntax-check `server.js` and `mcp-server.js` |

---

## Environment Variables (Optional)

Copy `.env.example` to `.env` if you want to override defaults:

```env
PORT=4321
# CHROME_PATH=C:\Program Files\Google\Chrome\Application\chrome.exe
```

---

## MCP Server (AI Chatbot Connector)

Use **`mcp-server.js`** with desktop/IDE MCP clients (**Antigravity, Claude Desktop, Cursor, VS Code, Windsurf, Cline**). It automatically spawns `server.js` in the background if it isn't already running.

Copy **`mcp-config.example.json`** into your client's MCP settings:

```json
{
  "mcpServers": {
    "html-to-mp4-studio": {
      "command": "node",
      "args": ["D:/code/tools/html-to-mp4-video/mcp-server.js"]
    }
  }
}
```

### Exposed MCP Tools
| Tool | Description |
|---|---|
| `get_studio_status` | Verify Chrome/Edge, FFmpeg, and output directory |
| `render_html_to_mp4` | Render raw HTML or a local `.html` file (+ optional audio) to MP4 |
| `mux_audio_to_mp4` | Add or replace audio on an existing MP4 in `outputs/` |
| `list_rendered_videos` | List all rendered MP4s in `outputs/` with paths & sizes |
| `delete_rendered_video` | Delete a rendered MP4 from `outputs/` |

> **Note:** Local stdio MCP connects directly to desktop/IDE clients. Cloud-only web chatbots (ChatGPT web, Claude.ai web) require an HTTP/SSE endpoint exposed over a secure HTTPS tunnel.

---

## Project Structure

```text
html-to-mp4-video/
├── server.js                 # Local HTTP + SSE render server (Puppeteer + FFmpeg)
├── mcp-server.js             # Zero-dependency MCP stdio server for AI chatbots
├── mcp-config.example.json   # Sample MCP client configuration
├── start.bat                 # One-click Windows launcher
├── public/
│   ├── index.html            # Zero-CDN offline Studio web UI
│   ├── favicon.svg           # App icon
│   ├── manifest.json         # PWA manifest
│   ├── robots.txt            # Crawler rules
│   └── sitemap.xml           # XML sitemap
├── outputs/                  # Rendered MP4 files (gitignored)
├── .tmp_jobs/                # Temporary job files (gitignored)
├── .env.example              # Optional env overrides
├── CHANGELOG.md              # Version history
├── CONTRIBUTING.md           # Developer guidelines
└── LICENSE                   # MIT License
```

---

## Local API Endpoints

- `GET /api/info` — browser/FFmpeg readiness, presets, outputs
- `GET /api/outputs` — list rendered MP4 files
- `DELETE /api/outputs/:name` — delete an output MP4
- `POST /api/probe-audio` — detect audio duration (seconds)
- `POST /api/render` — start a render job (returns `{ jobId }`)
- `GET /api/progress/:jobId` — SSE live progress stream
- `POST /api/cancel/:jobId` — stop an active render job
- `POST /api/mux` — merge an audio file onto an existing output MP4

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).
