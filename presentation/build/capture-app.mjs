/* global process, console, document */
// Captures real SwingSight screenshots for the course presentation.
// Usage: node presentation/build/capture-app.mjs <video> <prefix> <club label> <top seconds> <impact seconds>
// It registers a throwaway local account, uploads one video, waits for the real worker, saves
// screenshots and the analysis result, then deletes the account. Run it only against a local
// development stack (default http://localhost:3001); registration is limited to 5 per 15 minutes.
import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const base = process.env.CAPTURE_BASE_URL ?? 'http://localhost:3001';
const [videoPath, prefix, clubLabel, topTime, impactTime] = process.argv.slice(2);
if (!videoPath || !prefix || !clubLabel || !topTime || !impactTime) {
  throw new Error(
    'Usage: capture-app.mjs <video> <prefix> <club label> <top seconds> <impact seconds>',
  );
}

async function seek(video, time) {
  await video.evaluate(async (element, seconds) => {
    element.pause();
    element.currentTime = seconds;
    await new Promise((resolve) => element.addEventListener('seeked', resolve, { once: true }));
  }, time);
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
});
const password = `presentation-capture-${randomUUID()}`;
let signedIn = false;
try {
  await page.goto(`${base}/`);
  await page.getByRole('button', { name: 'Start Your Practice' }).click();
  await page.getByLabel('Your Name').fill('Demo Golfer');
  await page.getByLabel('Email Address').fill(`demo-${randomUUID()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create Account', exact: true }).click();
  await page.getByRole('heading', { name: 'Welcome Back, Demo' }).waitFor();
  signedIn = true;
  await page.getByRole('main').getByRole('button', { name: 'New Analysis', exact: true }).click();
  await page.getByLabel('Golf Club').selectOption({ label: clubLabel });
  await page.locator('input[type="file"]').setInputFiles({
    name: path.basename(videoPath),
    mimeType: 'video/mp4',
    buffer: await readFile(videoPath),
  });
  await page.getByRole('button', { name: 'Analyze Swing', exact: true }).click();
  await page.waitForFunction(
    () => /Analysis Complete|Analysis Failed/.test(document.querySelector('main')?.innerText ?? ''),
    null,
    { timeout: 240000 },
  );
  const mainText = await page.locator('main').innerText();
  if (!mainText.includes('Analysis Complete')) {
    throw new Error(`Analysis did not complete: ${mainText.slice(0, 600)}`);
  }
  await page.waitForTimeout(3000);
  const video = page.locator('video').first();
  await seek(video, Number(topTime));
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/${prefix}app-analysis.png`, fullPage: true });
  await video.screenshot({ path: `${out}/${prefix}app-playback-top.png` });
  await seek(video, Number(impactTime));
  await page.waitForTimeout(800);
  await video.screenshot({ path: `${out}/${prefix}app-playback-impact.png` });
  const shotId = page.url().split('shot/')[1];
  const body = await (await page.request.get(`${base}/api/shots/${shotId}`)).json();
  const result = body.shot.result;
  const summary = JSON.stringify(
    {
      club: clubLabel,
      coverage: result.pose.coverage,
      phases: result.phases,
      measurements: result.measurements,
      prediction: result.prediction,
      warnings: result.warnings,
    },
    null,
    2,
  );
  writeFileSync(`${out}/${prefix}app-result.json`, summary);
  console.log(summary);
} finally {
  if (signedIn) {
    const removed = await page.request.delete(`${base}/api/account`, {
      headers: { origin: base, 'x-swingsight-request': '1' },
      data: { password },
    });
    console.log('Test account deleted:', removed.status());
  }
  await browser.close();
}
