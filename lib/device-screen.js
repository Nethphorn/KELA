// Remote screen for small devices (ESP32 + 320x240 display).
// Runs the real KELA web app in a hidden Chromium, returns JPEG screenshots, and turns device touches into clicks/scrolls.
// Enabled only when DEVICE_SCREEN=1 (see server.js). Needs `playwright-core` and a Chromium/Chrome/Edge executable.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEVICE_W = 320;
export const DEVICE_H = 240;

export function findBrowser() {
  const envPath = process.env.CHROME_PATH;
  if (envPath && fs.existsSync(envPath)) return envPath;
  const found = [];
  const caches = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
  ].filter(Boolean);
  for (const dir of caches) {
    if (!fs.existsSync(dir)) continue;
    for (const d of fs.readdirSync(dir).filter((n) => n.startsWith('chromium-')).sort().reverse()) {
      for (const sub of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        found.push(path.join(dir, d, sub));
      }
    }
  }
  found.push(
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  );
  return found.find((p) => fs.existsSync(p)) || null;
}

export function createDeviceScreen({ port, root }) {
  // The page is laid out at VIEW_W CSS px wide and shrunk to DEVICE_W px by deviceScaleFactor,
  // so the device gets a ready-made 320x240 picture and no image library is needed.
  const viewW = Number(process.env.DEVICE_VIEW_W || 480);
  const scale = DEVICE_W / viewW;
  const viewH = Math.round(DEVICE_H / scale);
  const quality = Number(process.env.DEVICE_JPEG_QUALITY || 60);

  let ready = null;
  let queue = Promise.resolve();

  async function start() {
    const exe = findBrowser();
    if (!exe) throw new Error('No Chromium/Chrome/Edge found. Set CHROME_PATH to a browser executable.');
    const { chromium } = await import('playwright-core');
    const context = await chromium.launchPersistentContext(path.join(root, 'var', 'device-profile'), {
      executablePath: exe,
      headless: true,
      viewport: { width: viewW, height: viewH },
      deviceScaleFactor: scale,
    });
    const page = context.pages()[0] || (await context.newPage());
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
    await page.waitForTimeout(600);
    return { context, page };
  }

  // One browser, one operation at a time.
  function run(fn) {
    const job = queue.then(async () => {
      if (!ready) ready = start().catch((e) => { ready = null; throw e; });
      return fn((await ready).page);
    });
    queue = job.catch(() => {});
    return job;
  }

  return {
    viewW, viewH,
    screenshot: () => run((page) => page.screenshot({ type: 'jpeg', quality })),
    tap: (x, y) => run(async (page) => {
      await page.mouse.click(x / scale, y / scale);
      await page.waitForTimeout(250);
    }),
    scroll: (dy) => run(async (page) => {
      await page.mouse.move(viewW / 2, viewH / 2);
      await page.mouse.wheel(0, dy / scale);
      await page.waitForTimeout(150);
    }),
    async close() {
      if (ready) (await ready).context.close().catch(() => {});
    },
  };
}
