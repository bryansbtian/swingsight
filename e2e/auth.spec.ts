import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

for (const hostname of ['localhost', '127.0.0.1']) {
  test(`registers and signs in through ${hostname}`, async ({ page, baseURL }, testInfo) => {
    const url = new URL(baseURL ?? 'http://localhost:5173');
    test.skip(!['localhost', '127.0.0.1'].includes(url.hostname), 'Local loopback regression.');
    url.hostname = hostname;
    const email = `auth-${randomUUID()}@example.com`;
    const password = 'synthetic-browser-test-only-passphrase';
    let registered = false;
    let signedIn = false;
    try {
      await page.goto(url.href);
      const trigger = page.getByRole('button', { name: 'Start Your Practice' });
      await trigger.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toHaveAccessibleName('Create Your Account');
      await expect(dialog.getByLabel('Your Name')).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(dialog.getByRole('button', { name: 'Close Sign In' })).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(dialog.getByRole('button', { name: 'Sign In', exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(dialog.getByRole('button', { name: 'Close Sign In' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await trigger.click();
      await page.mouse.click(2, 2);
      await expect(dialog).toHaveCount(0);
      await trigger.click();
      await dialog.getByLabel('Your Name').fill('Test Golfer');
      await dialog.getByLabel('Email Address').fill(email);
      const passwordInput = dialog.getByLabel('Password', { exact: true });
      await passwordInput.fill(password);
      await dialog.getByRole('button', { name: 'Show Password' }).click();
      await expect(passwordInput).toHaveAttribute('type', 'text');
      await dialog.getByRole('button', { name: 'Hide Password' }).click();
      await expect(passwordInput).toHaveAttribute('type', 'password');
      await page.screenshot({ path: testInfo.outputPath(`signup-${hostname}.png`) });
      const responsePromise = page.waitForResponse('**/api/auth/register');
      await dialog.getByRole('button', { name: 'Create Account', exact: true }).click();
      const response = await responsePromise;
      registered = response.status() === 201;
      expect(response.status()).toBe(201);
      await expect(page.getByRole('heading', { name: 'Welcome Back, Test' })).toBeVisible();
      signedIn = true;
      await page.getByRole('button', { name: 'Sign Out', exact: true }).click();
      signedIn = false;
      await trigger.click();
      await dialog.getByRole('button', { name: 'Sign In', exact: true }).click();
      await expect(dialog).toHaveAccessibleName('Welcome Back');
      await dialog.getByLabel('Email Address').fill(email);
      await passwordInput.fill('incorrect-test-only-passphrase');
      await dialog.getByRole('button', { name: 'Sign In', exact: true }).click();
      await expect(dialog.getByRole('alert')).toHaveText('Email or password is incorrect.');
      await page.screenshot({ path: testInfo.outputPath(`signin-error-${hostname}.png`) });
      await passwordInput.fill(password);
      await dialog.getByRole('button', { name: 'Sign In', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Welcome Back, Test' })).toBeVisible();
      signedIn = true;
    } finally {
      if (registered) {
        const headers = { origin: url.origin, 'x-swingsight-request': '1' };
        // A failed UI assertion after logout must not leave the synthetic account behind.
        if (!signedIn) {
          await page.request.post(new URL('/api/auth/login', url).href, {
            headers,
            data: { email, password },
          });
        }
        const removed = await page.request.delete(new URL('/api/account', url).href, {
          headers,
          data: { password },
        });
        expect(removed.status()).toBe(200);
      }
    }
  });
}

test('keeps the modal usable on a short screen', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start Your Practice' }).click();
  const dialog = page.getByRole('dialog');
  const bounds = await dialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(480);
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog
    .getByRole('button', { name: 'Create Account', exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    dialog.getByRole('button', { name: 'Create Account', exact: true }),
  ).toBeInViewport();
  await dialog.getByRole('button', { name: 'Close Sign In' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('signup-short-screen.png') });
  await dialog.getByRole('button', { name: 'Close Sign In' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
});
