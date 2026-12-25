import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import type { MemoryMailer } from '../lib/mailer.js';

async function widget(page: Page) {
  await page.locator('input[name="cf-turnstile-response"]').first().waitFor({ state: 'attached' });
  await page.waitForFunction(() =>
    Array.from(
      document.querySelectorAll<HTMLInputElement>('input[name="cf-turnstile-response"]'),
    ).some((input) => input.value.length > 0),
  );
}

export async function runBrowserChecks(base: string, mailer: MemoryMailer) {
  assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const width of [1366, 375]) {
      const context = await browser.newContext({
        viewport: { width, height: 812 },
        locale: 'en-IN',
        permissions: [],
        hasTouch: width < 600,
        isMobile: width < 600,
        serviceWorkers: 'allow',
      });
      context.setDefaultTimeout(20000);
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.name));
      const email = 'citizen' + width + '@example.invalid';
      let step = 'signup';
      try {
        await page.goto(base + '/register', { waitUntil: 'domcontentloaded' });
        await page.locator('#reg-name').fill('Staging Citizen');
        await page.locator('#reg-email').fill(email);
        await page.locator('#reg-password').fill(randomBytes(15).toString('hex') + 'Z4');
        for (const check of await page.locator('form input[type=checkbox]').all())
          await check.check();
        step = 'signup widget';
        await widget(page);
        step = 'signup POST';
        await page.locator('form button[type=submit]').click();
        await page.waitForURL(base + '/account');
        await page.getByText('Email unverified', { exact: true }).waitFor();
        step = 'separate verification tab';
        const link = mailer.sent.find((m) => m.to === email)?.text.match(/https?:\/\/\S+/)?.[0];
        assert(link && new URL(link).origin === base && new URL(link).pathname === '/verify-email');
        const verify = await context.newPage();
        await verify.goto(link);
        await verify.locator('form button[type=submit]').click();
        await verify.waitForURL(base + '/account');
        await verify.close();
        await page.bringToFront();
        await page.getByText('Email verified', { exact: true }).waitFor();
        assert.equal(await page.getByText('Resend verification email').count(), 0);
        step = 'report location';
        await page.goto(base + '/report', { waitUntil: 'domcontentloaded' });
        const next = page.getByRole('button', { name: 'Continue', exact: true });
        await next.click();
        step = 'GPS denied and manual fallback';
        await page.getByRole('button', { name: 'Use my current GPS' }).click();
        await page
          .getByText(/GPS unavailable or permission denied/)
          .first()
          .waitFor();
        await page.getByRole('button', { name: /Mumbai/ }).click();
        await next.click();
        const title = 'Test street repair ' + width;
        await page.locator('#issue-title').fill(title);
        await page
          .locator('#issue-description')
          .fill('A broken section of road near the local park.');
        step = 'service worker installation';
        await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
        step = 'offline queue';
        let reportPosts = 0;
        page.on('request', (request) => {
          if (request.method() === 'POST' && request.url() === base + '/api/v1/issues')
            reportPosts++;
        });
        await context.setOffline(true);
        await page.waitForFunction(() => !navigator.onLine);
        await page.getByRole('button', { name: 'Submit Civic Report' }).click();
        const queued = page.getByText(/Offline Reports Ready to Sync/);
        await queued.waitFor();
        assert.equal(reportPosts, 0);
        step = 'offline reopening';
        const reopened = await context.newPage();
        await reopened.goto(base + '/report', { waitUntil: 'domcontentloaded' });
        await reopened.getByText(/You appear to be offline/).waitFor();
        await reopened.close();
        await page.bringToFront();
        step = 'reconnect';
        await context.setOffline(false);
        const sync = page.getByRole('button', { name: 'Submit next report' });
        await sync.waitFor();
        await widget(page);
        step = 'submit queued report';
        const response = page.waitForResponse(
          (r) => r.url() === base + '/api/v1/issues' && r.request().method() === 'POST',
        );
        await sync.click();
        assert.equal((await response).status(), 201);
        await queued.waitFor({ state: 'hidden' });
        const receipt = page.getByRole('link', { name: /^CC-\d{4}-\d+$/ }).first();
        await receipt.click();
        step = 'timeline';
        await page.getByText(title, { exact: true }).first().waitFor();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.getByText(title, { exact: true }).first().waitFor();
        assert.equal(reportPosts, 1);
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
          false,
        );
        assert.equal(errors.length, 0);
        step = 'cross-tab sign out';
        const account = await context.newPage();
        await account.goto(base + '/account', { waitUntil: 'domcontentloaded' });
        await account.getByText('Email verified', { exact: true }).waitFor();
        if (width < 600) await page.locator('[aria-controls="main-navigation"]').click();
        await page.getByRole('button', { name: 'Sign Out', exact: true }).click();
        await account.waitForURL(base + '/login**');
        await account.getByRole('heading', { name: 'Sign in to CivicConnect' }).waitFor();
        await account.close();
        console.log('Browser journey passed at width', width);
      } catch {
        // Do not log URLs containing verification tokens or the contents of the mailbox.
        throw new Error(
          'Browser check failed at ' + width + ' / ' + step + ' / ' + errors.join(','),
        );
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  // A second process must boot from disk without a warm tab or network.
  const profile = await mkdtempDisposable(join(tmpdir(), 'cc-staging-'));
  try {
    for (const offline of [false, true]) {
      const context = await chromium.launchPersistentContext(profile.path, {
        channel: 'chrome',
        headless: true,
        offline,
      });
      try {
        const page = await context.newPage();
        await page.goto(base + '/report', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
        if (offline) {
          assert.equal(await page.evaluate(() => navigator.onLine), false);
          await page.getByText(/You appear to be offline/).waitFor();
          console.log('Offline app shell loaded after Chrome restart.');
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await profile.remove();
  }
}
