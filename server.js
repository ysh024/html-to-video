const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const crypto = require('crypto');
const puppeteer = require('puppeteer-core');
const ffmpegPath = require('ffmpeg-static');

const PORT = Number(process.env.PORT || 4321);
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const OUTPUT_DIR = path.join(ROOT_DIR, 'outputs');
const TEMP_DIR = path.join(ROOT_DIR, '.tmp_jobs');

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
fs.mkdirSync(TEMP_DIR, { recursive: true });

// Auto-detect installed Chromium-based browser
function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const CHROME_PATH = findBrowser();

// Track active render jobs
const jobs = new Map(); // jobId -> { status, progress, clients: Set<res>, cancel: fn, ... }

function sanitizeFilename(name, fallback = 'video.mp4') {
  const cleaned = String(name || fallback)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  return cleaned.toLowerCase().endsWith('.mp4') ? cleaned : `${cleaned}.mp4`;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function broadcast(job, event, payload) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  job.lastEvent = { event, payload };
  for (const client of job.clients) {
    try {
      client.write(msg);
    } catch {
      job.clients.delete(client);
    }
  }
}

function readJsonBody(req, maxBytes = 120 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error('Payload too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(new Error('Invalid JSON body: ' + err.message));
      }
    });
    req.on('error', reject);
  });
}

function saveBase64DataUrl(dataUrl, destPath) {
  const match = /^data:[^;]+;base64,(.+)$/s.exec(dataUrl || '');
  const raw = match ? match[1] : dataUrl;
  fs.writeFileSync(destPath, Buffer.from(raw, 'base64'));
}

function getMediaDuration(filePath) {
  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, ['-i', filePath], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    proc.stderr.on('data', (d) => { err += d.toString(); });
    proc.on('close', () => {
      const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(err);
      if (!m) return resolve(null);
      const sec = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      resolve(Number.isFinite(sec) ? Number(sec.toFixed(2)) : null);
    });
    proc.on('error', () => resolve(null));
  });
}

function safeRm(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

function listOutputs() {
  if (!fs.existsSync(OUTPUT_DIR)) return [];
  return fs
    .readdirSync(OUTPUT_DIR)
    .filter((f) => f.toLowerCase().endsWith('.mp4'))
    .map((name) => {
      const full = path.join(OUTPUT_DIR, name);
      const st = fs.statSync(full);
      return {
        name,
        size: st.size,
        sizeLabel: formatBytes(st.size),
        modified: st.mtime.toISOString(),
        url: `/outputs/${encodeURIComponent(name)}`,
      };
    })
    .sort((a, b) => (a.modified < b.modified ? 1 : -1));
}

function listWorkspacePresets() {
  const entries = fs.readdirSync(ROOT_DIR);
  return entries
    .filter((f) => f.toLowerCase().endsWith('.html'))
    .map((name) => ({ name, full: path.join(ROOT_DIR, name) }));
}

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.js') return 'application/javascript; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.xml') return 'application/xml; charset=utf-8';
  if (ext === '.txt') return 'text/plain; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.mp3') return 'audio/mpeg';
  return 'application/octet-stream';
}

// Serve static file with HTTP Range support (needed for MP4 seeking in browser)
function serveFileWithRange(req, res, filePath) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const st = fs.statSync(filePath);
  const total = st.size;
  const contentType = mimeFor(filePath);
  const range = req.headers.range;

  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      const start = m[1] ? parseInt(m[1], 10) : 0;
      const end = m[2] ? parseInt(m[2], 10) : total - 1;
      if (start >= total || end >= total || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': contentType,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    'Content-Length': total,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
  });
  fs.createReadStream(filePath).pipe(res);
}

// Inject universal deterministic virtual clock before page scripts execute
function buildVirtualClockInitScript() {
  return `
    (() => {
      if (window.__HTML_TO_MP4_CLOCK_INSTALLED__) return;
      window.__HTML_TO_MP4_CLOCK_INSTALLED__ = true;

      const realDateNow = Date.now.bind(Date);
      const realPerfNow = performance.now.bind(performance);
      const realRAF = window.requestAnimationFrame.bind(window);
      const realCAF = window.cancelAnimationFrame.bind(window);
      const realSetTimeout = window.setTimeout.bind(window);
      const realClearTimeout = window.clearTimeout.bind(window);
      const realSetInterval = window.setInterval.bind(window);
      const realClearInterval = window.clearInterval.bind(window);

      let active = false;
      let baseEpoch = realDateNow();
      let nowMs = 0;
      let nextRafId = 1;
      let nextTimerId = 1;
      let rafQueue = new Map();
      let timers = new Map();

      function runTimersAndRaf(targetMs) {
        // Fire due timers in chronological order
        let guard = 0;
        while (guard++ < 2000) {
          let earliestId = null;
          let earliestAt = Infinity;
          for (const [id, t] of timers.entries()) {
            if (t.at <= targetMs && t.at < earliestAt) {
              earliestAt = t.at;
              earliestId = id;
            }
          }
          if (earliestId === null) break;
          const timer = timers.get(earliestId);
          nowMs = timer.at;
          if (timer.interval != null) {
            timer.at += timer.interval;
          } else {
            timers.delete(earliestId);
          }
          try { timer.fn(...timer.args); } catch (e) {}
        }

        nowMs = targetMs;
        // Flush queued rAF callbacks for this frame
        const batch = Array.from(rafQueue.values());
        rafQueue.clear();
        for (const cb of batch) {
          try { cb(nowMs); } catch (e) {}
        }
      }

      Date.now = () => active ? Math.round(baseEpoch + nowMs) : realDateNow();
      performance.now = () => active ? nowMs : realPerfNow();

      window.requestAnimationFrame = (cb) => {
        if (!active) return realRAF(cb);
        const id = nextRafId++;
        rafQueue.set(id, cb);
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        if (!active) return realCAF(id);
        rafQueue.delete(id);
      };

      window.setTimeout = (fn, delay = 0, ...args) => {
        if (!active || typeof fn !== 'function') return realSetTimeout(fn, delay, ...args);
        const id = nextTimerId++;
        timers.set(id, { fn, args, at: nowMs + Math.max(0, Number(delay) || 0), interval: null });
        return id;
      };
      window.clearTimeout = (id) => {
        if (!active) return realClearTimeout(id);
        timers.delete(id);
      };

      window.setInterval = (fn, delay = 0, ...args) => {
        if (!active || typeof fn !== 'function') return realSetInterval(fn, delay, ...args);
        const id = nextTimerId++;
        const step = Math.max(4, Number(delay) || 4);
        timers.set(id, { fn, args, at: nowMs + step, interval: step });
        return id;
      };
      window.clearInterval = (id) => {
        if (!active) return realClearInterval(id);
        timers.delete(id);
      };

      window.__MP4_CLOCK__ = {
        enable() {
          if (active) return;
          active = true;
          baseEpoch = realDateNow();
          nowMs = 0;
        },
        advanceTo(targetMs) {
          if (!active) this.enable();
          if (targetMs < nowMs) targetMs = nowMs;
          // Step in small increments if jumping far so animations/intervals stay smooth
          const step = 1000 / 60;
          while (nowMs + step < targetMs - 0.5) {
            runTimersAndRaf(nowMs + step);
          }
          runTimersAndRaf(targetMs);

          // Pause & scrub all CSS / Web Animations to exact timestamp
          try {
            const anims = document.getAnimations({ subtree: true });
            for (const anim of anims) {
              try {
                if (anim.playState === 'running') anim.pause();
                anim.currentTime = targetMs;
              } catch {}
            }
          } catch {}

          // Support custom seek functions if the HTML defines one
          const sec = targetMs / 1000;
          if (typeof window.seekDeterministic === 'function') {
            window.seekDeterministic(sec);
          } else if (typeof window.seekTo === 'function') {
            window.seekTo(sec);
          } else if (typeof window.renderFrame === 'function') {
            window.renderFrame(sec);
          }
        },
        syncAnimations(targetMs) {
          try {
            const anims = document.getAnimations({ subtree: true });
            for (const anim of anims) {
              try {
                if (anim.playState === 'running') anim.pause();
                anim.currentTime = targetMs;
              } catch {}
            }
          } catch {}
        },
      };
    })();
  `;
}

async function runRenderJob(jobId, opts) {
  const job = jobs.get(jobId);
  if (!job) return;

  const {
    htmlFilePath,
    cleanupHtml,
    audioFilePath,
    cleanupAudio,
    width,
    height,
    fps,
    duration,
    startTime,
    crf,
    preset,
    imageFormat,
    mode, // 'deterministic' | 'realtime'
    hideControls,
    autoClickPlay,
    outputFileName,
  } = opts;

  let browser = null;
  let ffmpegProc = null;
  const tempVideoPath = audioFilePath ? path.join(TEMP_DIR, `${jobId}_video.mp4`) : null;
  const finalOutputPath = path.join(OUTPUT_DIR, sanitizeFilename(outputFileName));
  const ffmpegTargetPath = tempVideoPath || finalOutputPath;

  job.cancelRequested = false;
  job.cancel = () => {
    job.cancelRequested = true;
    try { if (ffmpegProc) ffmpegProc.kill('SIGKILL'); } catch {}
    try { if (browser) browser.close().catch(() => {}); } catch {}
  };

  try {
    if (!CHROME_PATH) {
      throw new Error('Google Chrome or Microsoft Edge not found on this PC.');
    }

    const totalDur = Math.max(0.5, Number(duration) || 10);
    const startSec = Math.max(0, Number(startTime) || 0);
    const endSec = startSec + totalDur;
    const totalFrames = Math.ceil(totalDur * fps);

    broadcast(job, 'status', { stage: 'launching', message: 'Launching headless browser...', totalFrames });

    browser = await puppeteer.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-web-security',
        '--font-render-hinting=none',
        '--enable-font-antialiasing',
        '--force-color-profile=srgb',
        '--hide-scrollbars',
        '--mute-audio',
        '--disable-gpu-vsync',
      ],
    });

    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: 1 });

    if (mode === 'deterministic') {
      await page.evaluateOnNewDocument(buildVirtualClockInitScript());
    }

    broadcast(job, 'status', { stage: 'loading', message: 'Loading HTML document...', totalFrames });
    const fileUrl = 'file:///' + htmlFilePath.replace(/\\/g, '/');
    await page.goto(fileUrl, { waitUntil: 'load', timeout: 30000 });
    // Brief settle for fonts/images (don't fail offline if Google Fonts aren't reachable)
    await Promise.race([
      page.evaluate(() => document.fonts ? document.fonts.ready : Promise.resolve()),
      new Promise((r) => setTimeout(r, 2000)),
    ]);

    if (hideControls) {
      await page.addStyleTag({
        content: `
          #bar, #ov, #controls, .controls, .player-bar, .player-controls, [data-hide-on-render] {
            display: none !important;
          }
          html, body {
            overflow: hidden !important;
            margin: 0 !important;
          }
        `,
      });
    }

    if (autoClickPlay) {
      await page.evaluate(() => {
        const selectors = [
          '#play-btn', '#playBtn', '#btnPlay', '#startBtn', '#start-btn',
          'button[data-action="play"]', '.play-btn', '#ov button', '#ov',
        ];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (el && typeof el.click === 'function') {
            el.click();
            break;
          }
        }
      });
    }

    // Start FFmpeg encoder pipeline
    const vcodec = imageFormat === 'png' ? 'png' : 'mjpeg';
    const ffmpegArgs = [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', vcodec,
      '-r', String(fps),
      '-i', '-',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-preset', preset || 'medium',
      '-crf', String(crf || 18),
      '-movflags', '+faststart',
      ffmpegTargetPath,
    ];

    ffmpegProc = spawn(ffmpegPath, ffmpegArgs);
    let ffmpegErr = '';
    ffmpegProc.stderr.on('data', (d) => { ffmpegErr += d.toString(); });

    const client = await page.createCDPSession();
    const renderStart = Date.now();

    broadcast(job, 'status', { stage: 'rendering', message: `Rendering ${totalFrames} frames...`, totalFrames });

    if (mode === 'deterministic') {
      await page.evaluate(() => window.__MP4_CLOCK__ && window.__MP4_CLOCK__.enable());
    }

    for (let i = 0; i < totalFrames; i++) {
      if (job.cancelRequested) throw new Error('Render cancelled by user.');

      const targetSec = startSec + i / fps;
      const targetMs = targetSec * 1000;

      if (mode === 'deterministic') {
        await page.evaluate((ms) => {
          if (window.__MP4_CLOCK__) {
            window.__MP4_CLOCK__.advanceTo(ms);
          }
        }, targetMs);
      } else {
        // Real-time pacing
        const desiredElapsed = (i / fps) * 1000;
        const actualElapsed = Date.now() - renderStart;
        if (desiredElapsed > actualElapsed) {
          await new Promise((r) => setTimeout(r, desiredElapsed - actualElapsed));
        }
      }

      const shot = await client.send('Page.captureScreenshot', {
        format: imageFormat === 'png' ? 'png' : 'jpeg',
        ...(imageFormat === 'png' ? {} : { quality: 92 }),
      });

      const buf = Buffer.from(shot.data, 'base64');
      const canWrite = ffmpegProc.stdin.write(buf);
      if (!canWrite) {
        await new Promise((resolve) => ffmpegProc.stdin.once('drain', resolve));
      }

      if (i % Math.max(1, Math.floor(fps / 4)) === 0 || i === totalFrames - 1) {
        const elapsed = (Date.now() - renderStart) / 1000;
        const speed = (i + 1) / Math.max(0.05, elapsed);
        const eta = Math.max(0, (totalFrames - (i + 1)) / Math.max(0.05, speed));
        const percent = Number((((i + 1) / totalFrames) * 100).toFixed(1));
        broadcast(job, 'progress', {
          frame: i + 1,
          totalFrames,
          percent,
          speed: Number(speed.toFixed(1)),
          etaSec: Math.round(eta),
          elapsedSec: Math.round(elapsed),
          videoTime: Number(targetSec.toFixed(2)),
          endTime: Number(endSec.toFixed(2)),
        });
      }
    }

    broadcast(job, 'status', { stage: 'encoding', message: 'Finalizing MP4 stream...', totalFrames });
    ffmpegProc.stdin.end();
    await new Promise((resolve, reject) => {
      ffmpegProc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg failed (code ${code}): ${ffmpegErr.slice(-400)}`));
      });
    });

    await browser.close();
    browser = null;

    // Optional audio mux
    if (audioFilePath && fs.existsSync(audioFilePath)) {
      broadcast(job, 'status', { stage: 'muxing', message: 'Merging audio track (AAC 192k)...', totalFrames });
      await new Promise((resolve, reject) => {
        const mux = spawn(ffmpegPath, [
          '-y',
          '-i', tempVideoPath,
          '-i', audioFilePath,
          '-c:v', 'copy',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-shortest',
          '-movflags', '+faststart',
          finalOutputPath,
        ]);
        let muxErr = '';
        mux.stderr.on('data', (d) => { muxErr += d.toString(); });
        mux.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`Audio mux failed (code ${code}): ${muxErr.slice(-400)}`));
        });
      });
      safeRm(tempVideoPath);
    }

    const st = fs.statSync(finalOutputPath);
    const totalElapsed = Number(((Date.now() - renderStart) / 1000).toFixed(1));
    job.status = 'done';
    broadcast(job, 'done', {
      fileName: path.basename(finalOutputPath),
      url: `/outputs/${encodeURIComponent(path.basename(finalOutputPath))}`,
      size: st.size,
      sizeLabel: formatBytes(st.size),
      elapsedSec: totalElapsed,
    });
  } catch (err) {
    job.status = job.cancelRequested ? 'cancelled' : 'error';
    broadcast(job, 'error', { message: err.message || String(err) });
  } finally {
    if (browser) { try { await browser.close(); } catch {} }
    if (cleanupHtml) safeRm(htmlFilePath);
    if (cleanupAudio) safeRm(audioFilePath);
    if (tempVideoPath) safeRm(tempVideoPath);
    // Keep job record for 10 min so reconnecting SSE clients see final state
    setTimeout(() => jobs.delete(jobId), 10 * 60 * 1000);
  }
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = urlObj.pathname;

  try {
    // 1. Studio UI & static public files (favicon.svg, manifest.json, robots.txt, sitemap.xml)
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      return serveFileWithRange(req, res, path.join(PUBLIC_DIR, 'index.html'));
    }
    if (req.method === 'GET' && ['/favicon.svg', '/manifest.json', '/robots.txt', '/sitemap.xml'].includes(pathname)) {
      return serveFileWithRange(req, res, path.join(PUBLIC_DIR, path.basename(pathname)));
    }

    // 2. Serve rendered MP4s
    if (req.method === 'GET' && pathname.startsWith('/outputs/')) {
      const name = decodeURIComponent(pathname.replace('/outputs/', ''));
      const safeName = path.basename(name);
      return serveFileWithRange(req, res, path.join(OUTPUT_DIR, safeName));
    }

    // 3. System health & presets
    if (req.method === 'GET' && pathname === '/api/info') {
      return sendJson(res, 200, {
        browserFound: Boolean(CHROME_PATH),
        browserPath: CHROME_PATH,
        ffmpegPath: Boolean(ffmpegPath),
        outputDir: OUTPUT_DIR,
        presets: listWorkspacePresets().map((p) => p.name),
        outputs: listOutputs(),
      });
    }

    // 4. List outputs
    if (req.method === 'GET' && pathname === '/api/outputs') {
      return sendJson(res, 200, { outputs: listOutputs() });
    }

    // 5. Delete output MP4
    if (req.method === 'DELETE' && pathname.startsWith('/api/outputs/')) {
      const name = path.basename(decodeURIComponent(pathname.replace('/api/outputs/', '')));
      const target = path.join(OUTPUT_DIR, name);
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 404, { error: 'File not found' });
    }

    // 6. Probe audio duration
    if (req.method === 'POST' && pathname === '/api/probe-audio') {
      const body = await readJsonBody(req);
      const tmpAudio = path.join(TEMP_DIR, `probe_${crypto.randomUUID()}.bin`);
      try {
        saveBase64DataUrl(body.audioData, tmpAudio);
        const duration = await getMediaDuration(tmpAudio);
        return sendJson(res, 200, { duration });
      } finally {
        safeRm(tmpAudio);
      }
    }

    // 6.5. Single-frame PNG snapshot preview at timestamp t (fast sanity check before full render)
    if (req.method === 'POST' && pathname === '/api/preview-frame') {
      if (!CHROME_PATH) return sendJson(res, 400, { error: 'Chrome or Edge not found on this PC.' });
      const body = await readJsonBody(req);
      let htmlFilePath = null;
      let cleanupHtml = false;
      if (body.presetName) {
        const candidate = path.join(ROOT_DIR, path.basename(body.presetName));
        if (!fs.existsSync(candidate)) return sendJson(res, 400, { error: 'Preset file not found.' });
        htmlFilePath = candidate;
      } else if (body.htmlPath && fs.existsSync(body.htmlPath)) {
        htmlFilePath = body.htmlPath;
      } else if (body.htmlData) {
        htmlFilePath = path.join(TEMP_DIR, `preview_${crypto.randomUUID()}.html`);
        saveBase64DataUrl(body.htmlData, htmlFilePath);
        cleanupHtml = true;
      } else if (body.htmlText) {
        htmlFilePath = path.join(TEMP_DIR, `preview_${crypto.randomUUID()}.html`);
        fs.writeFileSync(htmlFilePath, body.htmlText, 'utf8');
        cleanupHtml = true;
      } else {
        return sendJson(res, 400, { error: 'Provide an HTML file, pasted HTML code, or a local path.' });
      }

      const width = Math.max(128, Math.min(3840, Number(body.width) || 1080));
      const height = Math.max(128, Math.min(3840, Number(body.height) || 1920));
      const previewTime = Math.max(0, Number(body.time) || 0);
      const hideControls = body.hideControls !== false;
      const autoClickPlay = Boolean(body.autoClickPlay);
      let browser = null;
      try {
        browser = await puppeteer.launch({
          executablePath: CHROME_PATH,
          headless: true,
          args: [
            '--no-sandbox', '--disable-setuid-sandbox', '--disable-web-security',
            '--font-render-hinting=none', '--enable-font-antialiasing',
            '--force-color-profile=srgb', '--hide-scrollbars', '--mute-audio',
          ],
        });
        const page = await browser.newPage();
        await page.setViewport({ width, height, deviceScaleFactor: 1 });
        await page.evaluateOnNewDocument(buildVirtualClockInitScript());
        await page.goto('file:///' + htmlFilePath.replace(/\\/g, '/'), { waitUntil: 'load', timeout: 30000 });
        await Promise.race([
          page.evaluate(() => (document.fonts ? document.fonts.ready : Promise.resolve())),
          new Promise((r) => setTimeout(r, 1500)),
        ]);
        if (hideControls) {
          await page.addStyleTag({
            content: '#bar,#ov,#controls,.controls,.player-bar,.player-controls,[data-hide-on-render]{display:none!important;}html,body{overflow:hidden!important;margin:0!important;}',
          });
        }
        if (autoClickPlay) {
          await page.evaluate(() => {
            for (const sel of ['#play-btn', '#playBtn', '#btnPlay', '#startBtn', '#start-btn', 'button[data-action="play"]', '.play-btn', '#ov button', '#ov']) {
              const el = document.querySelector(sel);
              if (el && typeof el.click === 'function') { el.click(); break; }
            }
          });
        }
        await page.evaluate((ms) => {
          if (window.__MP4_CLOCK__) {
            window.__MP4_CLOCK__.enable();
            window.__MP4_CLOCK__.advanceTo(ms);
          }
        }, previewTime * 1000);
        const client = await page.createCDPSession();
        const shot = await client.send('Page.captureScreenshot', { format: 'png' });
        return sendJson(res, 200, {
          image: `data:image/png;base64,${shot.data}`,
          time: previewTime,
          width,
          height,
        });
      } finally {
        if (browser) { try { await browser.close(); } catch {} }
        if (cleanupHtml) safeRm(htmlFilePath);
      }
    }

    // 7. Start render job
    if (req.method === 'POST' && pathname === '/api/render') {
      const body = await readJsonBody(req);
      const jobId = crypto.randomUUID();

      let htmlFilePath = null;
      let cleanupHtml = false;
      if (body.presetName) {
        const candidate = path.join(ROOT_DIR, path.basename(body.presetName));
        if (!fs.existsSync(candidate)) return sendJson(res, 400, { error: 'Preset file not found.' });
        htmlFilePath = candidate;
      } else if (body.htmlPath && fs.existsSync(body.htmlPath)) {
        htmlFilePath = body.htmlPath;
      } else if (body.htmlData) {
        htmlFilePath = path.join(TEMP_DIR, `${jobId}.html`);
        saveBase64DataUrl(body.htmlData, htmlFilePath);
        cleanupHtml = true;
      } else if (body.htmlText) {
        htmlFilePath = path.join(TEMP_DIR, `${jobId}.html`);
        fs.writeFileSync(htmlFilePath, body.htmlText, 'utf8');
        cleanupHtml = true;
      } else {
        return sendJson(res, 400, { error: 'Provide an HTML file, pasted HTML code, or a local path.' });
      }

      let audioFilePath = null;
      let cleanupAudio = false;
      if (body.audioData) {
        const ext = path.extname(body.audioName || '.mp3') || '.mp3';
        audioFilePath = path.join(TEMP_DIR, `${jobId}${ext}`);
        saveBase64DataUrl(body.audioData, audioFilePath);
        cleanupAudio = true;
      } else if (body.audioPath && fs.existsSync(body.audioPath)) {
        audioFilePath = body.audioPath;
      }

      const job = { id: jobId, status: 'running', clients: new Set(), cancel: null, cancelRequested: false };
      jobs.set(jobId, job);

      const opts = {
        htmlFilePath,
        cleanupHtml,
        audioFilePath,
        cleanupAudio,
        width: Math.max(128, Math.min(3840, Number(body.width) || 1080)),
        height: Math.max(128, Math.min(3840, Number(body.height) || 1920)),
        fps: [24, 30, 60].includes(Number(body.fps)) ? Number(body.fps) : 30,
        duration: Number(body.duration) || 10,
        startTime: Number(body.startTime) || 0,
        crf: Math.max(10, Math.min(35, Number(body.crf) || 18)),
        preset: ['ultrafast', 'veryfast', 'fast', 'medium', 'slow'].includes(body.preset) ? body.preset : 'medium',
        imageFormat: body.imageFormat === 'png' ? 'png' : 'jpeg',
        mode: body.mode === 'realtime' ? 'realtime' : 'deterministic',
        hideControls: body.hideControls !== false,
        autoClickPlay: Boolean(body.autoClickPlay),
        outputFileName: body.outputFileName || `render_${Date.now()}.mp4`,
      };

      // Run asynchronously so SSE can connect immediately
      setImmediate(() => runRenderJob(jobId, opts));
      return sendJson(res, 200, { jobId });
    }

    // 8. SSE progress stream
    if (req.method === 'GET' && pathname.startsWith('/api/progress/')) {
      const jobId = pathname.replace('/api/progress/', '');
      const job = jobs.get(jobId);
      if (!job) return sendJson(res, 404, { error: 'Job not found' });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(': connected\n\n');
      job.clients.add(res);
      if (job.lastEvent) {
        res.write(`event: ${job.lastEvent.event}\ndata: ${JSON.stringify(job.lastEvent.payload)}\n\n`);
      }
      req.on('close', () => job.clients.delete(res));
      return;
    }

    // 9. Cancel render job
    if (req.method === 'POST' && pathname.startsWith('/api/cancel/')) {
      const jobId = pathname.replace('/api/cancel/', '');
      const job = jobs.get(jobId);
      if (job && job.cancel) job.cancel();
      return sendJson(res, 200, { ok: true });
    }

    // 10. Quick MP4 + Audio Muxer
    if (req.method === 'POST' && pathname === '/api/mux') {
      const body = await readJsonBody(req);
      const videoName = path.basename(body.videoName || '');
      const videoPath = path.join(OUTPUT_DIR, videoName);
      if (!videoName || !fs.existsSync(videoPath)) {
        return sendJson(res, 400, { error: 'Selected output MP4 not found.' });
      }
      if (!body.audioData) return sendJson(res, 400, { error: 'Please choose an audio file.' });

      const ext = path.extname(body.audioName || '.mp3') || '.mp3';
      const tmpAudio = path.join(TEMP_DIR, `mux_${crypto.randomUUID()}${ext}`);
      saveBase64DataUrl(body.audioData, tmpAudio);
      const outName = sanitizeFilename(
        body.outputFileName || `${path.basename(videoName, '.mp4')}_with_audio.mp4`
      );
      const outPath = path.join(OUTPUT_DIR, outName);

      try {
        await new Promise((resolve, reject) => {
          const proc = spawn(ffmpegPath, [
            '-y',
            '-i', videoPath,
            '-i', tmpAudio,
            '-c:v', 'copy',
            '-c:a', 'aac',
            '-b:a', '192k',
            '-shortest',
            '-movflags', '+faststart',
            outPath,
          ]);
          let err = '';
          proc.stderr.on('data', (d) => { err += d.toString(); });
          proc.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`Mux failed: ${err.slice(-400)}`));
          });
        });
        const st = fs.statSync(outPath);
        return sendJson(res, 200, {
          fileName: outName,
          url: `/outputs/${encodeURIComponent(outName)}`,
          sizeLabel: formatBytes(st.size),
        });
      } finally {
        safeRm(tmpAudio);
      }
    }

    res.writeHead(404);
    res.end('Not found');
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('======================================================');
  console.log('   HTML -> MP4 Offline Studio');
  console.log(`   URL     : http://localhost:${PORT}`);
  console.log(`   Browser : ${CHROME_PATH || 'NOT FOUND'}`);
  console.log(`   FFmpeg  : ${ffmpegPath}`);
  console.log(`   Outputs : ${OUTPUT_DIR}`);
  console.log('======================================================');
});
