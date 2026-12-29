import { test, expect } from '@playwright/test';

const BASE = 'http://localhost:8799';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try { localStorage.setItem('h_api', 'http://localhost:8799'); } catch (e) {}
  });
});

test('customer app loads', async ({ page }) => {
  await page.goto(BASE + '/customer/');
  await expect(page.locator('body')).toBeVisible();
});

test('registration shows 4 OTP boxes', async ({ page }) => {
  await page.goto(BASE + '/customer/');
  await page.click('button.acc:has-text("Create account"), button.acc:has-text("أنشئ حساباً")');
  const phone = '09' + String(Math.floor(10000000 + Math.random() * 89999999));
  await page.fill('#ph', phone);
  await page.click('button.btn.p');
  await page.waitForSelector('#o0', { timeout: 10000 });
  for (let i = 0; i < 4; i++) await expect(page.locator(`#o${i}`)).toBeVisible();
});

test('OTP paste auto-verifies and advances', async ({ page }) => {
  await page.goto(BASE + '/customer/');
  await page.click('button.acc:has-text("Create account"), button.acc:has-text("أنشئ حساباً")');
  const phone = '09' + String(Math.floor(10000000 + Math.random() * 89999999));
  await page.fill('#ph', phone);
  await page.click('button.btn.p');
  await page.waitForSelector('#o0', { timeout: 10000 });
  // find demo code
  const txt = await page.content();
  const m = txt.match(/Demo code[^0-9]*(\d{4})|رمز تجريبي[^0-9]*(\d{4})/);
  expect(m).not.toBeNull();
  const code = m[1] || m[2];
  await page.locator('#o0').click();
  await page.keyboard.type(code);
  await page.waitForSelector('#nm', { timeout: 10000 });
  await expect(page.locator('#nm')).toBeVisible();
});

test('wrong OTP shows error', async ({ page }) => {
  await page.goto(BASE + '/customer/');
  await page.click('button.acc:has-text("Create account"), button.acc:has-text("أنشئ حساباً")');
  const phone = '09' + String(Math.floor(10000000 + Math.random() * 89999999));
  await page.fill('#ph', phone);
  await page.click('button.btn.p');
  await page.waitForSelector('#o0', { timeout: 10000 });
  for (let i = 0; i < 4; i++) await page.fill(`#o${i}`, '9');
  await page.click('button.btn.p');
  await expect(page.locator('.er')).toBeVisible({ timeout: 10000 });
});

test('login wrong password shows error', async ({ page }) => {
  await page.goto(BASE + '/customer/');
  await page.fill('#lp', '0917000099');
  await page.fill('#lw', 'WrongPass999!');
  await page.click('button.btn.p');
  await expect(page.locator('.er')).toBeVisible({ timeout: 10000 });
});

test('RTL/LTR toggle changes dir', async ({ page }) => {
  await page.goto(BASE + '/customer/');
  const before = await page.locator('html').getAttribute('dir');
  const btn = page.locator('button:has-text("English"), button:has-text("العربية")').first();
  if (await btn.count()) {
    await btn.click();
    await page.waitForTimeout(300);
    const after = await page.locator('html').getAttribute('dir');
    expect(after).not.toBe(before);
  }
});

test('mobile 390px no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + '/customer/');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  expect(overflow).toBe(false);
});

test('admin panel login screen loads', async ({ page }) => {
  await page.goto(BASE + '/');
  await expect(page.locator('body')).toBeVisible();
});
