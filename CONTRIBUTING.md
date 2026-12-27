# Contributing

Contributions, bug reports, and feature ideas are welcome at https://github.com/ysh024/html-to-video/issues.

## Development Setup

```bash
npm install
npm start       # Launches local studio at http://localhost:4321
npm run mcp     # Starts MCP stdio server
npm test        # Syntax checks server.js and mcp-server.js
```

## Guidelines

- Keep the project **offline-first** (no mandatory CDN links or cloud dependencies).
- Never commit rendered videos (`*.mp4`), audio files (`*.mp3`, `*.wav`, `*.m4a`), `outputs/`, `.tmp_jobs/`, or `node_modules/`.
- Test changes end-to-end by rendering a short sample HTML file before opening a PR.
