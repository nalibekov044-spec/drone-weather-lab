// 0.9.7.5 (bug 20): the interface in a real browser, not on a stub page. Opens the standalone HTML in Russian, English
// and Spanish at a phone, a small laptop and a desktop width, visits every tab and fails on page errors, on Russian
// text left in the English or Spanish page, and on a settings list too narrow to read.
// Run: npx playwright install chromium && node scripts/verify-browser.mjs   (CI does this; it is not in verify-all,
// which needs only Node).
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.log('Playwright is not installed: npm i -D playwright && npx playwright install chromium');
  process.exit(process.env.CI ? 1 : 0);
}
const root = path.resolve(import.meta.dirname, '..');
const file = fs.readdirSync(root).find(name => /^Drone-Weather-Lab-.*-Beta\.html$/.test(name));
if (!file) throw Error('Build the standalone HTML first: node scripts/build-standalone.mjs');
const url = pathToFileURL(path.join(root, file)).href;
const widths = [390, 1024, 1440];
const failures = [];
const browser = await chromium.launch();
for (const language of ['ru', 'en', 'es'])
  for (const width of widths) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // No network in this check: the forecast and the heights are not needed to draw the interface.
    await page.route(/^https?:/, route => route.abort());
    await page.addInitScript(lang => {
      localStorage.setItem('drone-lab-language', lang);
      localStorage.setItem('dwl-essentials', '0');
    }, language);
    await page.goto(url);
    await page.waitForTimeout(1500);
    const tabs = await page.$$eval('.mode-tab', list => list.map(tab => tab.dataset.view));
    for (const view of tabs) {
      await page.click(`.mode-tab[data-view="${view}"]`).catch(() => {});
      await page.waitForTimeout(250);
      if (language !== 'ru') {
        const russian = await page.evaluate(() => {
          const panel = document.querySelector('.view-panel.active') || document.body;
          const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
          const found = [];
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const element = node.parentElement;
            if (!element || element.closest('[hidden], script, style, option') || !element.offsetParent) continue;
            if (/[А-Яа-яЁё]{3,}/.test(node.textContent)) found.push(node.textContent.trim().slice(0, 60));
          }
          return found.slice(0, 5);
        });
        if (russian.length) failures.push(`${language} ${width}px ${view}: Russian text ${JSON.stringify(russian)}`);
      }
    }
    // Broken numbers on screen and a page wider than the window.
    const screen = await page.evaluate(() => ({
      bad: (document.body.innerText.match(/\bNaN\b|\bundefined\b|\bInfinity\b|\[object Object\]/g) || []).slice(0, 3),
      wide: document.documentElement.scrollWidth - window.innerWidth
    }));
    if (screen.bad.length) failures.push(`${language} ${width}px: ${JSON.stringify(screen.bad)} on screen`);
    if (screen.wide > 1) failures.push(`${language} ${width}px: the page is ${screen.wide} px wider than the window`);
    const select = await page.$eval('#dronePreset', el => el.getBoundingClientRect().width).catch(() => 0);
    if (select && select < 120) failures.push(`${language} ${width}px: drone type list only ${Math.round(select)} px wide`);
    if (errors.length) failures.push(`${language} ${width}px: page errors ${JSON.stringify(errors.slice(0, 3))}`);
    await page.close();
  }
await browser.close();
if (failures.length) {
  console.log(failures.join('\n'));
  process.exit(1);
}
console.log(`Browser check passed: 3 languages × ${widths.length} widths, every tab.`);
