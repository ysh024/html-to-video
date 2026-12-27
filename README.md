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
