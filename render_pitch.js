const puppeteer = require('puppeteer-core');
const ffmpeg = require('ffmpeg-static');
const { spawn } = require('child_process');
const path = require('path');

// Parse command line arguments
const args = process.argv.slice(2);
function getArg(name, defaultValue) {
  const idx = args.indexOf('--' + name);
  if (idx !== -1 && args[idx + 1]) {
    return args[idx + 1];
  }
  return defaultValue;
}

const FPS = parseInt(getArg('fps', '60'), 10);
const TARGET_DUR = parseFloat(getArg('target-dur', '92.0'));
const TOTAL_DUR = parseFloat(getArg('dur', String(TARGET_DUR)));
const START_TIME = parseFloat(getArg('start', '0'));
const OUTPUT_FILE = getArg('out', `DocGet_Pitch_1920x1080_${FPS}fps.mp4`);

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const htmlPath = path.resolve(__dirname, 'docget_pitch_video_player.html');
const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/');

async function main() {
  console.log('====================================================');
  console.log('     DocGet 16:9 Pitch Video Frame-by-Frame Renderer');
  console.log('====================================================');
  console.log(`Resolution : 1920 x 1080 (16:9 Full HD)`);
  console.log(`Framerate  : ${FPS} FPS (Deterministic)`);
  console.log(`Duration   : ${START_TIME}s to ${TOTAL_DUR}s (${(TOTAL_DUR - START_TIME).toFixed(1)}s)`);
  console.log(`Output     : ${OUTPUT_FILE}`);
  console.log(`Engine     : Headless Chromium + FFmpeg (x264 CRF 18)`);
  console.log('----------------------------------------------------');

  const totalFrames = Math.ceil((TOTAL_DUR - START_TIME) * FPS);
  console.log(`Total Frames to Render: ${totalFrames}`);

  console.log('\n[1/4] Launching headless browser...');
  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-web-security',
      '--font-render-hinting=none',
      '--enable-font-antialiasing',
      '--force-color-profile=srgb',
      '--hide-scrollbars',
      '--mute-audio'
    ]
  });

  const page = await browser.newPage();
  await page.setViewport({
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1
  });

  // Prevent the page's own rAF loop from advancing time on wall-clock
  await page.evaluateOnNewDocument(() => {
    window.requestAnimationFrame = () => 0;
  });

  console.log('[2/4] Loading HTML pitch video document...');
  await page.goto(fileUrl, { waitUntil: 'networkidle0' });

  await page.evaluate(async () => {
    if (document.fonts) {
      await document.fonts.ready;
    }
  });

  console.log('[3/4] Injecting deterministic animation engine...');
  await page.evaluate((targetDur) => {
    // 1. Disable CSS transitions and animations, lock stage to 1920x1080
    const style = document.createElement('style');
    style.innerHTML = `
      #stage {
        position: fixed !important;
        left: 0 !important;
        top: 0 !important;
        width: 1920px !important;
        height: 1080px !important;
        transform: none !important;
      }
      *, *::before, *::after {
        transition: none !important;
        animation: none !important;
      }
    `;
    document.head.appendChild(style);

    // Preserve any inline target opacity (e.g., Beat 17's opacity: 0.82 card)
    document.querySelectorAll('.k-up, .k-left, .k-right, .k-pop').forEach(el => {
      el.dataset.targetOp = el.style.opacity ? el.style.opacity : '1';
    });

    // 2. Exact Cubic Bezier solver
    function cubicBezier(p1x, p1y, p2x, p2y) {
      return function(x) {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        let t = x;
        for (let i = 0; i < 8; i++) {
          const currentX = 3 * (1 - t) * (1 - t) * t * p1x + 3 * (1 - t) * t * t * p2x + t * t * t - x;
          if (Math.abs(currentX) < 1e-5) break;
          const currentSlope = 3 * (1 - t) * (1 - t) * p1x + 6 * (1 - t) * t * (p2x - p1x) + 3 * t * t * (1 - p2x);
          if (Math.abs(currentSlope) < 1e-5) break;
          t -= currentX / currentSlope;
        }
        return 3 * (1 - t) * (1 - t) * t * p1y + 3 * (1 - t) * t * t * p2y + t * t * t;
      };
    }

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const easeOut = cubicBezier(0, 0, 0.58, 1);
    const easeInOut = cubicBezier(0.42, 0, 0.58, 1);
    const easeExpo = cubicBezier(0.16, 1, 0.3, 1);
    const easeBack = cubicBezier(0.34, 1.56, 0.64, 1);
    const easeCursor = cubicBezier(0.22, 1, 0.36, 1);

    const BASE_DURATION = 92.0;
    const TIMELINE_SCALE = targetDur / BASE_DURATION;
    const BEATS = [
      { id: 'beat-1',  start: 0.0,  end: 4.5,  phase: 'CA PRACTICE SCALE',      theme: 'emerald' },
      { id: 'beat-2',  start: 4.5,  end: 9.0,  phase: 'CONTROL LOST',           theme: 'danger'  },
      { id: 'beat-3',  start: 9.0,  end: 14.5, phase: 'SCATTERED WHATSAPP',     theme: 'amber'   },
      { id: 'beat-4',  start: 14.5, end: 20.5, phase: 'ZERO FIRM VISIBILITY',   theme: 'danger'  },
      { id: 'beat-5',  start: 20.5, end: 26.0, phase: 'CLIENT REPORT DELAYED',  theme: 'danger'  },
      { id: 'beat-6',  start: 26.0, end: 32.5, phase: 'MANUAL FOLLOW-UP GRIND', theme: 'amber'   },
      { id: 'beat-7',  start: 32.5, end: 38.0, phase: 'NO CLIENT PORTAL',       theme: 'danger'  },
      { id: 'beat-8',  start: 38.0, end: 45.0, phase: 'FILE NIGHTMARES',        theme: 'danger'  },
      { id: 'beat-9',  start: 45.0, end: 50.5, phase: 'ENTER DOCGET',           theme: 'emerald' },
      { id: 'beat-10', start: 50.5, end: 56.5, phase: 'REAL-TIME VISIBILITY',   theme: 'emerald' },
      { id: 'beat-11', start: 56.5, end: 63.0, phase: '1-CLICK BULK FOLLOW-UP', theme: 'emerald' },
      { id: 'beat-12', start: 63.0, end: 69.5, phase: 'ZERO CLIENT LOGIN',      theme: 'emerald' },
      { id: 'beat-13', start: 69.5, end: 74.5, phase: 'AUTO PASSWORD VAULT',    theme: 'emerald' },
      { id: 'beat-14', start: 74.5, end: 79.5, phase: '1-SECOND LIVE REPORT',   theme: 'emerald' },
      { id: 'beat-15', start: 79.5, end: 84.5, phase: 'AUTO GST & TDS CYCLES',  theme: 'blue'    },
      { id: 'beat-16', start: 84.5, end: 88.5, phase: 'AUTO-RENAME • ZIP • AES',theme: 'emerald' },
      { id: 'beat-17', start: 88.5, end: 90.5, phase: 'FREE YOUR STAFF',        theme: 'emerald' },
      { id: 'beat-18', start: 90.5, end: 92.5, phase: 'START 30-DAY TRIAL',     theme: 'emerald' }
    ].map(b => ({ ...b, start: b.start * TIMELINE_SCALE, end: b.end * TIMELINE_SCALE }));

    const DELAY_MAP = { d1: 0.06, d2: 0.14, d3: 0.22, d4: 0.30, d5: 0.38, d6: 0.46 };

    const gridBg = document.querySelector('.grid-bg');
    const beams = [...document.querySelectorAll('.data-beam')];
    const orbTop = document.getElementById('orbTop');
    const orbBottom = document.getElementById('orbBottom');
    const hudPhase = document.getElementById('hudPhase');
    const hudTop = document.getElementById('hudTop');
    const progressLine = document.getElementById('progressLine');

    function setTheme(theme) {
      if (theme === 'danger') {
        orbTop.style.background = '#ef4444';
        orbBottom.style.background = '#b91c1c';
        hudPhase.style.color = '#f87171';
        hudPhase.style.borderColor = 'rgba(239,68,68,0.45)';
      } else if (theme === 'amber') {
        orbTop.style.background = '#f59e0b';
        orbBottom.style.background = '#d97706';
        hudPhase.style.color = '#fbbf24';
        hudPhase.style.borderColor = 'rgba(245,158,11,0.45)';
      } else if (theme === 'blue') {
        orbTop.style.background = '#3b82f6';
        orbBottom.style.background = '#0284c7';
        hudPhase.style.color = '#60a5fa';
        hudPhase.style.borderColor = 'rgba(59,130,246,0.45)';
      } else {
        orbTop.style.background = '#10b981';
        orbBottom.style.background = '#0284c7';
        hudPhase.style.color = '#34d399';
        hudPhase.style.borderColor = 'rgba(16,185,129,0.38)';
      }
    }

    function getDelay(el) {
      for (const cls of el.classList) {
        if (DELAY_MAP[cls] !== undefined) return DELAY_MAP[cls];
      }
      return 0;
    }

    window.seekDeterministic = function(t) {
      // 1. Persistent background grid & data beams
      if (gridBg) {
        const gp = (t % 18) / 18;
        gridBg.style.transform = `translate3d(${(60 * gp).toFixed(3)}px, ${(60 * gp).toFixed(3)}px, 0)`;
      }

      beams.forEach((beam, bIdx) => {
        const delay = bIdx === 1 ? 2.2 : 0;
        const lt = t - delay;
        if (lt < 0) {
          beam.style.opacity = '0';
          beam.style.transform = 'translateX(-320px)';
        } else {
          const bp = (lt % 4.5) / 4.5;
          const bx = -320 + 2320 * bp;
          const bop = bp < 0.2 ? bp / 0.2 : (bp > 0.8 ? (1 - bp) / 0.2 : 1);
          beam.style.opacity = String(clamp(bop, 0, 1));
          beam.style.transform = `translateX(${bx.toFixed(2)}px)`;
        }
      });

      // 2. Active beat for HUD & progress bar
      let activeIdx = BEATS.length - 1;
      for (let i = 0; i < BEATS.length; i++) {
        if (t >= BEATS[i].start && t < BEATS[i].end) {
          activeIdx = i;
          break;
        }
      }
      const activeBeat = BEATS[activeIdx];
      hudPhase.textContent = activeBeat.phase;
      setTheme(activeBeat.theme);
      hudTop.style.opacity = (activeIdx === 8 || activeIdx === 17) ? '0' : '1';
      progressLine.style.width = clamp((t / targetDur) * 100, 0, 100).toFixed(4) + '%';

      // 3. Render each beat (including overlapping fade-out cross-transition)
      const fadeOutDur = 0.32;
      for (let i = 0; i < BEATS.length; i++) {
        const b = BEATS[i];
        const beatEl = document.getElementById(b.id);
        if (!beatEl) continue;

        if (t < b.start || t >= b.end + fadeOutDur) {
          beatEl.style.visibility = 'hidden';
          beatEl.style.opacity = '0';
          continue;
        }

        beatEl.style.visibility = 'visible';
        const dt = t - b.start;

        if (t < b.end) {
          const op = easeExpo(clamp(dt / 0.28, 0, 1));
          const tr = easeExpo(clamp(dt / 0.32, 0, 1));
          beatEl.style.opacity = String(op);
          beatEl.style.transform = `scale(${(0.97 + 0.03 * tr).toFixed(4)}) translateY(${(12 * (1 - tr)).toFixed(2)}px)`;
        } else {
          const dtOut = t - b.end;
          const opOut = 1 - easeExpo(clamp(dtOut / 0.28, 0, 1));
          const trOut = easeExpo(clamp(dtOut / 0.32, 0, 1));
          beatEl.style.opacity = String(clamp(opOut, 0, 1));
          beatEl.style.transform = `scale(${(1 - 0.03 * trOut).toFixed(4)}) translateY(${(12 * trOut).toFixed(2)}px)`;
        }

        // Kinetic entrances
        beatEl.querySelectorAll('.k-up, .k-left, .k-right, .k-pop').forEach(el => {
          const delay = getDelay(el);
          const dtEl = dt - delay;
          const targetOp = parseFloat(el.dataset.targetOp || '1');
          let baseTransform = '';
          let op = 0;

          if (el.classList.contains('k-up')) {
            op = dtEl <= 0 ? 0 : easeOut(clamp(dtEl / 0.28, 0, 1));
            const tr = dtEl <= 0 ? 0 : easeExpo(clamp(dtEl / 0.34, 0, 1));
            baseTransform = `translateY(${(24 * (1 - tr)).toFixed(2)}px) scale(${(0.96 + 0.04 * tr).toFixed(4)})`;
          } else if (el.classList.contains('k-left')) {
            op = dtEl <= 0 ? 0 : easeOut(clamp(dtEl / 0.28, 0, 1));
            const tr = dtEl <= 0 ? 0 : easeExpo(clamp(dtEl / 0.34, 0, 1));
            baseTransform = `translateX(${(-34 * (1 - tr)).toFixed(2)}px)`;
          } else if (el.classList.contains('k-right')) {
            op = dtEl <= 0 ? 0 : easeOut(clamp(dtEl / 0.28, 0, 1));
            const tr = dtEl <= 0 ? 0 : easeExpo(clamp(dtEl / 0.34, 0, 1));
            baseTransform = `translateX(${(34 * (1 - tr)).toFixed(2)}px)`;
          } else if (el.classList.contains('k-pop')) {
            op = dtEl <= 0 ? 0 : easeOut(clamp(dtEl / 0.26, 0, 1));
            const tr = dtEl <= 0 ? 0 : easeBack(clamp(dtEl / 0.36, 0, 1));
            baseTransform = `scale(${(0.84 + 0.16 * tr).toFixed(4)})`;
          }

          // Combine with .anim-wiggle if present on the same element
          if (el.classList.contains('anim-wiggle')) {
            const wp = (dt % 0.5) / 0.5;
            let deg = 0;
            if (wp < 0.25) deg = -3 * easeInOut(wp / 0.25);
            else if (wp < 0.75) deg = -3 + 6 * easeInOut((wp - 0.25) / 0.5);
            else deg = 3 * (1 - easeInOut((wp - 0.75) / 0.25));
            baseTransform += ` rotate(${deg.toFixed(3)}deg)`;
          }

          el.style.opacity = String(op * targetOp);
          el.style.transform = baseTransform;
        });

        // Standalone ambient loops
        beatEl.querySelectorAll('.anim-ring').forEach(el => {
          const rp = easeOut((dt % 1.5) / 1.5);
          el.style.transform = `scale(${(0.8 + 1.2 * rp).toFixed(4)})`;
          el.style.opacity = String((0.85 * (1 - rp)).toFixed(4));
        });

        beatEl.querySelectorAll('.anim-spin').forEach(el => {
          const sp = (dt % 1.6) / 1.6;
          el.style.transform = `rotate(${(360 * sp).toFixed(2)}deg)`;
        });

        beatEl.querySelectorAll('.anim-scroll-chats').forEach(el => {
          const cp = (dt % 4.8) / 4.8;
          el.style.transform = `translateY(${(-220 * cp).toFixed(2)}px)`;
        });

        beatEl.querySelectorAll('.anim-cursor').forEach(el => {
          const lt = dt - 0.4;
          if (lt <= 0) {
            el.style.opacity = '0';
            el.style.transform = 'translate(-220px, -110px) scale(1)';
          } else {
            const p = easeCursor(clamp(lt / 2.4, 0, 1));
            let x = 0, y = 0, s = 1, op = 1;
            if (p <= 0.20) {
              op = p / 0.20;
              const moveP = p / 0.60;
              x = -220 * (1 - moveP);
              y = -110 * (1 - moveP);
            } else if (p <= 0.60) {
              const moveP = p / 0.60;
              x = -220 * (1 - moveP);
              y = -110 * (1 - moveP);
            } else if (p <= 0.72) {
              s = 1 - 0.18 * ((p - 0.60) / 0.12);
            } else if (p <= 0.85) {
              s = 0.82 + 0.18 * ((p - 0.72) / 0.13);
            } else {
              const driftP = (p - 0.85) / 0.15;
              x = 12 * driftP;
              y = -8 * driftP;
            }
            el.style.opacity = String(clamp(op, 0, 1));
            el.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${s.toFixed(4)})`;
          }
        });

        beatEl.querySelectorAll('.dispatch-card').forEach(el => {
          const lt = dt - 2.1;
          if (lt <= 0) {
            el.style.opacity = '0';
            el.style.transform = 'translateY(16px) scale(0.9)';
          } else {
            const p = easeExpo(clamp(lt / 0.45, 0, 1));
            el.style.opacity = String(p);
            el.style.transform = `translateY(${(16 * (1 - p)).toFixed(2)}px) scale(${(0.9 + 0.1 * p).toFixed(4)})`;
          }
        });
      }
    };
  }, TARGET_DUR);

  console.log('[4/4] Starting FFmpeg process & frame capture...');
  const ffmpegArgs = [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-r', String(FPS),
    '-i', '-',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    '-preset', 'medium',
    '-crf', '18',
    '-movflags', '+faststart',
    OUTPUT_FILE
  ];

  const ffmpegProc = spawn(ffmpeg, ffmpegArgs);

  let ffmpegErr = '';
  ffmpegProc.stderr.on('data', (data) => {
    ffmpegErr += data.toString();
  });

  const client = await page.createCDPSession();
  const startTime = Date.now();

  for (let frameIndex = 0; frameIndex < totalFrames; frameIndex++) {
    const t = START_TIME + frameIndex / FPS;

    await page.evaluate((targetTime) => window.seekDeterministic(targetTime), t);

    const { data } = await client.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 95
    });

    const buffer = Buffer.from(data, 'base64');

    const canWrite = ffmpegProc.stdin.write(buffer);
    if (!canWrite) {
      await new Promise((resolve) => ffmpegProc.stdin.once('drain', resolve));
    }

    if (frameIndex % 30 === 0 || frameIndex === totalFrames - 1) {
      const elapsed = (Date.now() - startTime) / 1000;
      const fpsReal = (frameIndex + 1) / elapsed;
      const remainingFrames = totalFrames - (frameIndex + 1);
      const eta = remainingFrames / fpsReal;
      const pct = (((frameIndex + 1) / totalFrames) * 100).toFixed(1);

      process.stdout.write(
        `\rRendering: ${pct}% | Frame ${frameIndex + 1}/${totalFrames} | Speed: ${fpsReal.toFixed(1)} fps | ETA: ${Math.round(eta)}s `
      );
    }
  }

  console.log('\n\nFinalizing video stream...');
  ffmpegProc.stdin.end();

  await new Promise((resolve, reject) => {
    ffmpegProc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited with code ${code}: ${ffmpegErr.slice(-500)}`));
    });
  });

  await browser.close();

  const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log('====================================================');
  console.log(`✅ Success! Render completed in ${totalTime}s.`);
  console.log(`Output file created: ${path.resolve(OUTPUT_FILE)}`);
  console.log('====================================================\n');
}

main().catch((err) => {
  console.error('\n❌ Render error:', err);
  process.exit(1);
});
