import { chromium } from 'playwright';

const url = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1512, height: 900 } });

const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);

const report = {};
report.title = await page.title();
report.sidebarVisible = await page.locator('aside[aria-label="Library navigation"]').isVisible();
report.sidebarRows = await page.locator('aside[aria-label="Library navigation"] button').count();
report.heading = (await page.locator('section[aria-label="Tracks"] h1').textContent())?.trim();
report.trackRows = await page.locator('section[aria-label="Tracks"] ul[role="list"] > li').count();
report.nowPlayingPane = await page.locator('aside[aria-label="Now playing"]').isVisible();
report.audioBefore = await page.locator('audio').count();

const firstPlay = page.locator('section[aria-label="Tracks"] button[aria-label^="Play "]').first();
await firstPlay.click();
await page.waitForTimeout(1500);
report.audioAfter = await page.locator('audio').count();
report.audioSrc = await page.locator('audio').first().getAttribute('src');
report.nowPlayingTitle = await page
  .locator('aside[aria-label="Now playing"] h2')
  .textContent()
  .catch(() => null);

await page.locator('aside[aria-label="Library navigation"] button', { hasText: 'Add Music' }).click();
await page.waitForTimeout(600);
report.addSheetOpen = await page.locator('[role="dialog"][aria-label="Add Music"]').isVisible();
await page.locator('[role="dialog"] button[aria-label="Close"]').click();

await page.selectOption('select[aria-label="Sort tracks"]', 'title');
await page.waitForTimeout(400);
const firstRow = await page.locator('section[aria-label="Tracks"] ul[role="list"] > li').first().innerText();
report.firstRowAfterSort = firstRow.split('\n').filter(Boolean).slice(0, 2).join(' — ');

report.consoleErrors = errors.slice(0, 5);
console.log(JSON.stringify(report, null, 2));
await browser.close();
