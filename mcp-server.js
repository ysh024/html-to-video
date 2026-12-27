#!/usr/bin/env node
/**
 * HTML -> MP4 Offline Studio — MCP (Model Context Protocol) Stdio Server
 * Zero external dependencies. Implements JSON-RPC 2.0 over stdin/stdout.
 * Compatible with Antigravity, Claude Desktop, Cursor, VS Code, Windsurf, Cline, etc.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const readline = require('readline');

const STUDIO_PORT = Number(process.env.PORT || 4321);
const STUDIO_URL = `http://127.0.0.1:${STUDIO_PORT}`;
const SERVER_SCRIPT = path.join(__dirname, 'server.js');
const OUTPUT_DIR = path.join(__dirname, 'outputs');

let spawnedServer = null;

function logErr(msg) {
  // Never write logs to stdout (stdout is strictly reserved for MCP JSON-RPC)
  process.stderr.write(`[html-to-mp4-mcp] ${msg}\n`);
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function respond(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function respondError(id, code, message, data) {
  send({
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  });
}

async function isStudioUp() {
  try {
    const res = await fetch(`${STUDIO_URL}/api/info`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureStudioRunning() {
  if (await isStudioUp()) return true;

  if (!spawnedServer || spawnedServer.killed) {
    logErr(`Starting local Studio backend (${SERVER_SCRIPT})...`);
    spawnedServer = spawn(process.execPath, [SERVER_SCRIPT], {
      cwd: __dirname,
      stdio: 'ignore',
      detached: false,
      env: { ...process.env, PORT: String(STUDIO_PORT) },
    });
    spawnedServer.on('exit', () => {
      spawnedServer = null;
    });
  }

  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 300));
    if (await isStudioUp()) return true;
  }
  throw new Error(`Could not start HTML -> MP4 Studio server at ${STUDIO_URL}`);
}

async function waitForRenderJob(jobId, timeoutMs = 15 * 60 * 1000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${STUDIO_URL}/api/progress/${jobId}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`Progress stream failed (HTTP ${res.status})`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';

      for (const block of blocks) {
        const lines = block.split('\n');
        let eventName = 'message';
        let dataRaw = '';
        for (const line of lines) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
        }
        if (!dataRaw) continue;
        let payload;
        try { payload = JSON.parse(dataRaw); } catch { continue; }

        if (eventName === 'done') {
          return payload;
        }
        if (eventName === 'error') {
          throw new Error(payload.message || 'Render failed');
        }
      }
    }
    throw new Error('Render progress stream ended unexpectedly before completion.');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

const TOOLS = [
  {
    name: 'get_studio_status',
    description: 'Check if HTML -> MP4 Offline Studio, Chrome/Edge browser, and FFmpeg are ready, and return the output folder path.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'render_html_to_mp4',
    description: 'Render any animated HTML (raw HTML string or local .html file path) into an H.264 MP4 video offline using deterministic virtual clock + headless Chrome + FFmpeg. Optionally merges a local audio track (MP3/WAV/M4A). Waits until rendering finishes and returns the saved MP4 path and size.',
    inputSchema: {
      type: 'object',
      properties: {
        html: {
          type: 'string',
          description: 'Full HTML source code (including CSS/JS animations). Provide either html or html_path.',
        },
        html_path: {
          type: 'string',
          description: 'Absolute local file path to an .html file on this PC. Provide either html or html_path.',
        },
        audio_path: {
          type: 'string',
          description: 'Optional absolute local path to an audio file (MP3/WAV/M4A/AAC/OGG) to merge into the MP4.',
        },
        width: {
          type: 'number',
          description: 'Video width in pixels (default: 1080). Use 1080 for 9:16 Reels, 1920 for 16:9 YouTube.',
          default: 1080,
        },
        height: {
          type: 'number',
          description: 'Video height in pixels (default: 1920). Use 1920 for 9:16 Reels, 1080 for 16:9 YouTube.',
          default: 1920,
        },
        fps: {
          type: 'number',
          enum: [24, 30, 60],
          description: 'Frames per second: 24, 30 (default, fast), or 60 (ultra smooth).',
          default: 30,
        },
        duration: {
          type: 'number',
          description: 'Video duration in seconds (default: 10).',
          default: 10,
        },
        start_time: {
          type: 'number',
          description: 'Start offset in seconds (default: 0).',
          default: 0,
        },
        crf: {
          type: 'number',
          description: 'H.264 quality CRF (lower = higher quality, default: 18). Typical range: 14-24.',
          default: 18,
        },
        preset: {
          type: 'string',
          enum: ['ultrafast', 'veryfast', 'fast', 'medium', 'slow'],
          description: 'FFmpeg encode speed preset (default: medium).',
          default: 'medium',
        },
        image_format: {
          type: 'string',
          enum: ['jpeg', 'png'],
          description: 'Frame capture format: jpeg (faster, default) or png (sharpest).',
          default: 'jpeg',
        },
        mode: {
          type: 'string',
          enum: ['deterministic', 'realtime'],
          description: 'deterministic (virtual clock, default, zero dropped frames) or realtime.',
          default: 'deterministic',
        },
        hide_controls: {
          type: 'boolean',
          description: 'Auto-hide common player control bars (#bar, #ov, #controls, .controls). Default: true.',
          default: true,
        },
        auto_click_play: {
          type: 'boolean',
          description: 'Auto-click common Play buttons on load. Default: false.',
          default: false,
        },
        output_file_name: {
          type: 'string',
          description: 'Desired output filename (saved inside outputs/). Example: promo_reel.mp4',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'mux_audio_to_mp4',
    description: 'Attach or replace an audio track (MP3/WAV/M4A) on an existing MP4 file inside the outputs/ folder.',
    inputSchema: {
      type: 'object',
      properties: {
        video_name: {
          type: 'string',
          description: 'Filename of an existing MP4 inside outputs/ (e.g. promo_reel.mp4).',
        },
        audio_path: {
          type: 'string',
          description: 'Absolute local path to the audio file to merge.',
        },
        output_file_name: {
          type: 'string',
          description: 'Optional output MP4 filename (defaults to <video>_with_audio.mp4).',
        },
      },
      required: ['video_name', 'audio_path'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_rendered_videos',
    description: 'List all rendered MP4 files currently stored in the outputs/ directory with size and local path.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'delete_rendered_video',
    description: 'Delete a rendered MP4 file from the outputs/ directory.',
    inputSchema: {
      type: 'object',
      properties: {
        file_name: {
          type: 'string',
          description: 'Exact filename of the MP4 in outputs/ to delete.',
        },
      },
      required: ['file_name'],
      additionalProperties: false,
    },
  },
];

async function handleToolCall(name, args = {}) {
  await ensureStudioRunning();

  if (name === 'get_studio_status') {
    const res = await fetch(`${STUDIO_URL}/api/info`);
    const info = await res.json();
    return {
      studioUrl: STUDIO_URL,
      ...info,
      outputCount: (info.outputs || []).length,
    };
  }

  if (name === 'list_rendered_videos') {
    const res = await fetch(`${STUDIO_URL}/api/outputs`);
    const data = await res.json();
    return {
      outputDir: OUTPUT_DIR,
      videos: (data.outputs || []).map((v) => ({
        name: v.name,
        localPath: path.join(OUTPUT_DIR, v.name),
        sizeLabel: v.sizeLabel,
        modified: v.modified,
        url: `${STUDIO_URL}${v.url}`,
      })),
    };
  }

  if (name === 'delete_rendered_video') {
    const fileName = path.basename(String(args.file_name || ''));
    if (!fileName) throw new Error('file_name is required');
    const res = await fetch(`${STUDIO_URL}/api/outputs/${encodeURIComponent(fileName)}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Failed to delete ${fileName}`);
    return { deleted: fileName, ok: true };
  }

  if (name === 'mux_audio_to_mp4') {
    const audioPath = String(args.audio_path || '');
    if (!audioPath || !fs.existsSync(audioPath)) {
      throw new Error(`Audio file not found: ${audioPath}`);
    }
    const ext = path.extname(audioPath) || '.mp3';
    const audioB64 = fs.readFileSync(audioPath).toString('base64');
    const res = await fetch(`${STUDIO_URL}/api/mux`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        videoName: path.basename(String(args.video_name || '')),
        audioName: `audio${ext}`,
        audioData: `data:audio/mpeg;base64,${audioB64}`,
        outputFileName: args.output_file_name || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Audio mux failed');
    return {
      ...data,
      localPath: path.join(OUTPUT_DIR, data.fileName),
      url: `${STUDIO_URL}${data.url}`,
    };
  }

  if (name === 'render_html_to_mp4') {
    if (!args.html && !args.html_path) {
      throw new Error('Provide either "html" (raw HTML string) or "html_path" (local .html file path).');
    }
    if (args.html_path && !fs.existsSync(args.html_path)) {
      throw new Error(`HTML file not found: ${args.html_path}`);
    }
    if (args.audio_path && !fs.existsSync(args.audio_path)) {
      throw new Error(`Audio file not found: ${args.audio_path}`);
    }

    const body = {
      htmlText: args.html || undefined,
      htmlPath: args.html_path || undefined,
      audioPath: args.audio_path || undefined,
      width: args.width ?? 1080,
      height: args.height ?? 1920,
      fps: args.fps ?? 30,
      duration: args.duration ?? 10,
      startTime: args.start_time ?? 0,
      crf: args.crf ?? 18,
      preset: args.preset ?? 'medium',
      imageFormat: args.image_format ?? 'jpeg',
      mode: args.mode ?? 'deterministic',
      hideControls: args.hide_controls ?? true,
      autoClickPlay: args.auto_click_play ?? false,
      outputFileName: args.output_file_name || `mcp_render_${Date.now()}.mp4`,
    };

    const startRes = await fetch(`${STUDIO_URL}/api/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const startData = await startRes.json();
    if (!startRes.ok) throw new Error(startData.error || 'Failed to start render');

    const result = await waitForRenderJob(startData.jobId);
    return {
      ...result,
      localPath: path.join(OUTPUT_DIR, result.fileName),
      previewUrl: `${STUDIO_URL}${result.url}`,
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}

async function handleRequest(msg) {
  const { id, method, params } = msg;

  // Notifications have no id
  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === 'initialize') {
      return respond(id, {
        protocolVersion: '2024-11-05',
        capabilities: {
          tools: {},
        },
        serverInfo: {
          name: 'html-to-mp4-studio',
          version: '1.0.0',
        },
      });
    }

    if (method === 'ping') {
      return respond(id, {});
    }

    if (method === 'tools/list') {
      return respond(id, { tools: TOOLS });
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      try {
        const result = await handleToolCall(toolName, toolArgs);
        return respond(id, {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
        });
      } catch (toolErr) {
        return respond(id, {
          isError: true,
          content: [{ type: 'text', text: toolErr.message || String(toolErr) }],
        });
      }
    }

    return respondError(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    return respondError(id, -32603, err.message || 'Internal error');
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch (err) {
    logErr(`Invalid JSON on stdin: ${err.message}`);
    return;
  }
  handleRequest(msg);
});

function cleanup() {
  if (spawnedServer && !spawnedServer.killed) {
    try { spawnedServer.kill(); } catch {}
  }
}
process.on('SIGINT', () => { cleanup(); process.exit(0); });
process.on('SIGTERM', () => { cleanup(); process.exit(0); });
process.on('exit', cleanup);

logErr('MCP stdio server ready.');
