/**
 * Pictures of the planner's catalogue: public/catalog/<kind>.webp. After a new kind or a changed model:
 *   npm run dev -- --port 5199
 *   NODE_PATH=$(npm root -g) node scripts/catalog-thumbs/run.cjs [kind...]
 * Needs Playwright with Chromium. Without kinds it makes the missing ones.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '../../public/catalog');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 500, height: 300 } });
  page.on('pageerror', (e) => console.log('ERROR', e.message));
  await page.goto('http://localhost:5199/scripts/catalog-thumbs/index.html');
  await page.waitForFunction(() => window.shoot, null, { timeout: 60000 });
  const asked = process.argv.slice(2);
  const all = await page.evaluate(() => window.kinds);
  for (const kind of asked.length ? asked : all.filter((k) => !fs.existsSync(path.join(OUT, `${k}.webp`)))) {
    await page.evaluate((k) => { window.shoot = null; window.show(k); }, kind);
    await page.waitForFunction(() => window.shoot, null, { timeout: 60000 });
    await page.waitForTimeout(500);
    await page.waitForFunction(() => !window.loading, null, { timeout: 60000 });
    await page.waitForTimeout(300);
    const url = await page.evaluate(() => window.shoot());
    fs.writeFileSync(path.join(OUT, `${kind}.webp`), Buffer.from(url.split(',')[1], 'base64'));
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
