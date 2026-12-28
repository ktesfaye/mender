import { chromium } from '/Users/kirubel/Documents/dev/mender/node_modules/playwright/index.mjs';
const b = await chromium.launch();
for (const arg of process.argv.slice(2)) {
  const [name, set] = arg.split(':');
  const p = await b.newPage({ viewport: { width: 1800, height: 1048 }, deviceScaleFactor: 2 });
  await p.goto('file://' + process.cwd() + '/' + name + '.html?set=' + set);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(500);
  await p.screenshot({ path: name + '-' + set + '.png' });
}
await b.close();
