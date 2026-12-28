import { chromium } from '/Users/kirubel/Documents/dev/mender/node_modules/playwright/index.mjs';
import { mkdirSync, rmSync } from 'fs';
import { execSync } from 'child_process';
const [,, name, set, dur, poster] = process.argv;
const fps = 30, out = `${name}-${set}`, dir = `/tmp/frames-${out}`;
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1800, height: 1048 }, deviceScaleFactor: 1 });
await p.goto(`file://${process.cwd()}/${name}.html?film&set=${set}`);
await p.evaluate(() => document.fonts.ready);
await p.evaluate(() => Promise.all([...document.images].map(i => i.decode().catch(()=>{}))));
await p.waitForTimeout(300);
const n = Math.round(+dur * fps);
for (let f = 0; f < n; f++) {
  await p.evaluate(t => window.render(t), f / fps);
  await p.screenshot({ path: `${dir}/${String(f).padStart(4,'0')}.png` });
}
await p.setViewportSize({ width: 1800, height: 1048 });
const hp = await b.newPage({ viewport: { width: 1800, height: 1048 }, deviceScaleFactor: 2 });
await hp.goto(`file://${process.cwd()}/${name}.html?film&set=${set}`);
await hp.evaluate(() => document.fonts.ready);
await hp.evaluate(() => Promise.all([...document.images].map(i => i.decode().catch(()=>{}))));
await hp.evaluate(t => window.render(t), +poster);
await hp.waitForTimeout(100);
await hp.screenshot({ path: `${out}.png` });
await b.close();
execSync(`ffmpeg -y -loglevel error -framerate ${fps} -i ${dir}/%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart ${out}.mp4`);
console.log('ok', out);
