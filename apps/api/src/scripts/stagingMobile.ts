import assert from 'node:assert/strict';
import { webkit } from 'playwright-core';
import sharp from 'sharp';

// Only the loopback fixture may receive the synthetic account and image.
export async function runMobileChecks(base: string) {
  assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base));
  const browser = await webkit.launch({ headless: true });
  try {
    const context = await browser.newContext({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
      locale: 'en-IN',
      serviceWorkers: 'block',
      colorScheme: 'light',
    });
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
    );
    context.setDefaultTimeout(15000);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.name));
    await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
    await page.locator('#login-email').fill('demo.citizen@civicconnect.example.in');
    await page.locator('#login-password').fill('DemoUser1234!');
    await page.locator('form button[type=submit]').tap();
    await page.waitForURL(base + '/account');
    await page.getByText('Email verified', { exact: true }).waitFor();
    await page.getByText('Staging socket connected', { exact: true }).waitFor();
    await page.goto(base + '/report', { waitUntil: 'domcontentloaded' });
    await page.locator('#issue-photos').setInputFiles({
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: await sharp({
        create: { width: 1600, height: 900, channels: 3, background: '#0f766e' },
      })
        .png({ compressionLevel: 0 })
        .toBuffer(),
    });
    const thumbnail = page.getByAltText('Uploaded civic evidence thumbnail');
    await thumbnail.waitFor();
    await thumbnail.evaluate(async (img: HTMLImageElement) => img.decode());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await thumbnail.waitFor();
    await page.getByRole('button', { name: 'Remove', exact: true }).tap();
    await thumbnail.waitFor({ state: 'hidden' });
    // Exercise the permission-denied path without prompting for real GPS.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition(_success: unknown, reject: (error: { code: number }) => void) {
            reject({ code: 1 });
          },
        },
      });
    });
    const next = page.getByRole('button', { name: 'Continue', exact: true });
    await next.tap();
    await page.getByRole('button', { name: 'Use my current GPS' }).tap();
    await page
      .getByText(/GPS unavailable or permission denied/)
      .first()
      .waitFor();
    await page.getByRole('button', { name: /Mumbai/ }).tap();
    await next.tap();
    const title = page.locator('#issue-title');
    const draft = 'Staging pavement repair';
    await title.fill(draft);
    const other = await context.newPage();
    await other.goto(base + '/privacy', { waitUntil: 'domcontentloaded' });
    await other.getByText(/encrypted database backups/i).waitFor();
    await other.close();
    await page.bringToFront();
    await page.reload({ waitUntil: 'domcontentloaded' });
    assert.equal(await title.inputValue(), draft);
    await page
      .getByRole('button', { name: /Category & Photos/i })
      .first()
      .tap();
    await page.locator('#issue-photos').waitFor();
    await thumbnail.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Switch to dark mode' }).tap();
    await page.getByRole('button', { name: 'Switch language to Hindi' }).tap();
    await page.locator('html.dark[lang="hi"]').waitFor();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('html.dark[lang="hi"] #issue-photos').waitFor();
    await page.locator('[aria-controls="main-navigation"]').tap();
    await page.locator('#main-navigation').waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      'Mobile WebKit login, notification, photo, GPS fallback, draft recovery, removal, Hindi and dark mode passed.',
    );
  } finally {
    await browser.close();
  }
}
