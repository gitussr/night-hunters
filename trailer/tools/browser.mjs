// Headless Chromium with the GPU on (D3D11 via ANGLE on Windows).
import { chromium } from 'playwright';

export async function openPage(url, { width = 1920, height = 1080, log = true } = {}) {
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(0);
  if (log) {
    page.on('pageerror', (e) => console.error('[page error]', e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error(`[page ${m.type()}]`, m.text().slice(0, 300)); });
  }
  await page.goto(url);
  await page.waitForFunction('window.ready === true', null, { timeout: 600000 });
  return { browser, page };
}
