# HTML → MP4 Offline Studio

A 100% offline local web tool that converts **any animated HTML file** into an H.264 `.mp4` video using your installed Chrome/Edge browser and bundled FFmpeg.

## Start

Double-click **`start.bat`**, or run:

```bash
npm start
```

Then open **http://localhost:4321**.

## Features

- **Any HTML input:** upload `.html`, paste raw HTML code, enter a local file path, or pick a folder preset.
- **Universal Deterministic Virtual Clock:** overrides `Date.now`, `performance.now`, `requestAnimationFrame`, `setTimeout`, `setInterval`, and scrubs Web/CSS animations (`document.getAnimations()`) frame-by-frame — zero dropped frames.
- **Custom seek hook support:** automatically calls `window.seekDeterministic(t)`, `window.seekTo(t)`, or `window.renderFrame(t)` if defined in your HTML.
- **Optional Audio Track:** upload MP3/WAV/M4A/AAC, auto-detect duration, and mux directly into AAC 192k inside the MP4.
- **Presets & Controls:** 9:16 Reels, 16:9 YouTube, 1:1 Square, 4:5 Feed, 720p, or custom W×H; 24/30/60 FPS; CRF quality; JPEG/PNG capture; live progress bar, ETA, Stop button.
- **Add Audio Tab & Outputs Library:** merge audio onto existing MP4s, preview in-browser, download, or delete files saved in `outputs/`.

## No Extra Setup Required

Uses the already-installed `puppeteer-core`, `ffmpeg-static`, and your PC's Google Chrome (or Microsoft Edge fallback).

## MCP Server (AI Chatbot Connector)

Use **`mcp-server.js`** so AI tools (Antigravity, Claude Desktop, Cursor, VS Code, Windsurf, Cline) can render MP4 videos directly — it auto-starts `server.js` in the background if it isn't already running.

Add this entry from **`mcp-config.example.json`** to your client's MCP config:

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
- `get_studio_status` — verify Chrome/Edge, FFmpeg, and output directory
- `render_html_to_mp4` — render raw HTML or a local `.html` file (+ optional audio) to MP4
- `mux_audio_to_mp4` — add/replace audio on an existing MP4 in `outputs/`
- `list_rendered_videos` — list all MP4s in `outputs/`
- `delete_rendered_video` — delete an MP4 from `outputs/`

> *Note:* Local stdio MCP works directly with desktop/IDE chatbots. Cloud-only web chatbots (ChatGPT web, Claude.ai web) require hosting a remote HTTPS MCP endpoint or exposing this machine through a secure tunnel.
