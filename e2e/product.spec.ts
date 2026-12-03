import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('records an honest end-to-end analysis and deletes the account', async ({
  page,
}, testInfo) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'swingsight-browser-'));
  const filename = path.join(directory, 'blank-test-only.mp4');
  execFileSync('ffmpeg', [
    '-nostdin',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=black:s=320x240:r=30:d=1.5',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    filename,
  ]);
  const password = 'synthetic-browser-test-only-passphrase';
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let signedIn = false;
  try {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Your Swing.');
    await page.getByRole('button', { name: 'Start Your Practice' }).click();
    await page.getByLabel('Your Name').fill('Test Golfer');
    await page.getByLabel('Email Address').fill(`browser-${randomUUID()}@example.com`);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create Account', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Welcome Back, Test' })).toBeVisible();
    signedIn = true;
    await page.screenshot({ path: testInfo.outputPath('overview.png'), fullPage: true });
    await page.getByRole('main').getByRole('button', { name: 'New Analysis', exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'blank-test-only.mp4',
      mimeType: 'video/mp4',
      buffer: await readFile(filename),
    });
    const analyze = page.getByRole('button', { name: 'Analyze Swing', exact: true });
    await expect(analyze).toBeEnabled();
    await analyze.click();
    await expect(page.getByRole('heading', { name: '7 Iron Analysis' })).toBeVisible();
    await expect(page.getByText('Analysis Complete', { exact: true })).toBeVisible({
      timeout: 90000,
    });
    await expect(page.getByText('Not Available Yet', { exact: true })).toBeVisible();
    await expect(page.getByText('No Carry Estimate', { exact: true })).toBeVisible();
    await expect(
      page.getByText('A complete swing sequence could not be identified.', { exact: false }),
    ).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('analysis.png'), fullPage: true });
    const shotId = page.url().split('shot/')[1];
    const resultResponse = await page.request.get(`/api/shots/${shotId}`);
    const body = (await resultResponse.json()) as {
      shot: { result: { prediction: { carryYards: number | null }; pose: { coverage: number } } };
    };
    expect(body.shot.result.prediction.carryYards).toBeNull();
    expect(body.shot.result.pose.coverage).toBe(0);
    const annotatedLink = page.getByRole('link', { name: 'Open Annotated MP4' });
    await expect(annotatedLink).toBeVisible();
    const annotated = await page.request.get((await annotatedLink.getAttribute('href')) ?? '');
    expect(annotated.status()).toBe(200);
    expect(annotated.headers()['content-type']).toContain('video/mp4');
    expect((await annotated.body()).subarray(4, 8).toString()).toBe('ftyp');
    await page.getByRole('button', { name: 'Back To Your Shots' }).click();
    await expect(page.getByRole('heading', { name: 'Shot History' })).toBeVisible();
    await expect(page.getByRole('button', { name: /7 Iron.*Analyzed/ })).toBeVisible();
    expect(errors).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  } finally {
    if (signedIn) {
      const removed = await page.request.delete('/api/account', {
        headers: { origin: new URL(page.url()).origin, 'x-swingsight-request': '1' },
        data: { password },
      });
      expect(removed.status()).toBe(200);
    }
    await rm(directory, { recursive: true, force: true });
  }
});
