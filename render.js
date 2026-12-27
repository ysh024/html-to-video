const puppeteer = require('puppeteer-core');
const ffmpeg = require('ffmpeg-static');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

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
const TOTAL_DUR = parseFloat(getArg('dur', '58.6'));
const START_TIME = parseFloat(getArg('start', '0'));
const OUTPUT_FILE = getArg('out', `DocGet_Promo_1080x1920_${FPS}fps.mp4`);

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const htmlPath = path.resolve(__dirname, 'DocGet – 9_16 Promo Video.html');
const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/');

async function main() {
  console.log('====================================================');
  console.log('       DocGet 9:16 Video Frame-by-Frame Renderer    ');
  console.log('====================================================');
  console.log(`Resolution : 1080 x 1920 (9:16 Vertical HD)`);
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
    width: 1080,
    height: 1920,
    deviceScaleFactor: 1
  });

  console.log('[2/4] Loading HTML video document...');
  await page.goto(fileUrl, { waitUntil: 'networkidle0' });

  // Wait for Google Fonts to be fully loaded
  await page.evaluate(async () => {
    if (document.fonts) {
      await document.fonts.ready;
    }
  });

  console.log('[3/4] Injecting deterministic animation engine...');
  await page.evaluate(() => {
    // 1. Hide UI bars & fit stage exactly to 1080x1920
    const style = document.createElement('style');
    style.innerHTML = `
      #bar, #ov { display: none !important; }
      #wrap {
        position: absolute !important;
        inset: 0 !important;
        display: block !important;
        padding: 0 !important;
        overflow: hidden !important;
      }
      #stage {
        width: 1080px !important;
        height: 1920px !important;
        transform: none !important;
        position: absolute !important;
        top: 0 !important;
        left: 0 !important;
      }
      .sc, .in-el {
        transition: none !important;
      }
    `;
    document.head.appendChild(style);

    // 2. Exact Cubic Bezier solver for cubic-bezier(0.2, 0.8, 0.2, 1.0)
    function cubicBezier(p1x, p1y, p2x, p2y) {
      return function (x) {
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
    const easeInEl = cubicBezier(0.2, 0.8, 0.2, 1.0);

    const scs = [...document.querySelectorAll('.sc')];
    const cap = document.querySelector('#cap span');

    // 3. Pure deterministic time seek function
    window.seekDeterministic = function (t) {
      // Subtitle Cues
      const c = CUES.find(c => t >= c[0] && t < c[1] + 0.35);
      if (c) {
        cap.textContent = c[2];
        cap.style.display = '';
      } else {
        cap.textContent = '';
        cap.style.display = 'none';
      }

      // Scenes
      const fadeDuration = 0.45;
      for (const s of scs) {
        const a = +s.dataset.s;
        const b = +s.dataset.e;

        if (t < a || t >= b + fadeDuration) {
          s.style.display = 'none';
          s.style.opacity = '0';
          continue;
        }

        s.style.display = 'flex';
        let sceneOpacity = 1;
        if (t < a + fadeDuration) {
          sceneOpacity = (t - a) / fadeDuration;
        } else if (t > b) {
          sceneOpacity = 1 - (t - b) / fadeDuration;
        }
        s.style.opacity = String(Math.max(0, Math.min(1, sceneOpacity)));

        const p = Math.min(1, Math.max(0, (t - a) / (b - a)));

        // Counter elements
        s.querySelectorAll('[data-count]').forEach(e => {
          e.textContent = Math.round(Math.min(1, p * 3) * (+e.dataset.count));
        });

        // Ken Burns zoom elements
        s.querySelectorAll('.kb').forEach(e => {
          const z0 = +e.dataset.z0;
          const z1 = +e.dataset.z1;
          const z = z0 + (z1 - z0) * p;
          e.style.transform = 'scale(' + z + ')';
        });

        // Entrance elements with smooth cubic-bezier easing
        s.querySelectorAll('[data-at]').forEach(e => {
          const at = +e.dataset.at;
          const tIn = a + at * (b - a);
          if (t < tIn) {
            e.style.opacity = '0';
            e.style.transform = 'translateY(40px) scale(0.96)';
          } else {
            const transDuration = 0.5;
            const progress = Math.min(1, (t - tIn) / transDuration);
            const eased = easeInEl(progress);
            e.style.opacity = String(eased);
            e.style.transform = 'translateY(' + (40 * (1 - eased)) + 'px) scale(' + (0.96 + 0.04 * eased) + ')';
          }
        });
      }
    };
  });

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

  ffmpegProc.stderr.on('data', (data) => {
    // Uncomment for debugging FFmpeg logs:
    // process.stderr.write(data);
  });

  const client = await page.createCDPSession();
  const startTime = Date.now();

  for (let frameIndex = 0; frameIndex < totalFrames; frameIndex++) {
    const t = START_TIME + frameIndex / FPS;

    // Render deterministic frame in DOM
    await page.evaluate((targetTime) => window.seekDeterministic(targetTime), t);

    // Capture screenshot via CDP
    const { data } = await client.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 95
    });

    const buffer = Buffer.from(data, 'base64');

    // Write to FFmpeg stdin with backpressure handling
    const canWrite = ffmpegProc.stdin.write(buffer);
    if (!canWrite) {
      await new Promise((resolve) => ffmpegProc.stdin.once('drain', resolve));
    }

    // Progress display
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
      else reject(new Error(`FFmpeg exited with code ${code}`));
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

