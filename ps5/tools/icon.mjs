// Puts the logo on a game screenshot and writes the launcher icon.
// usage: node ps5/tools/icon.mjs screenshot.png
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const req = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const font = readFileSync(req.resolve('@fontsource/bowlby-one/files/bowlby-one-latin-400-normal.woff2')).toString('base64');
const pic = readFileSync(process.argv[2]).toString('base64');
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 512, height: 512 } });
await p.setContent(`<style>
@font-face{font-family:B;src:url(data:font/woff2;base64,${font})}
body{margin:0;width:512px;height:512px;overflow:hidden;background:url(data:image/png;base64,${pic}) center/cover}
div{position:absolute;left:0;width:512px;text-align:center;font:400 100px/1 B;transform:rotate(-5deg);
paint-order:stroke fill;-webkit-text-stroke:18px #1b1030;text-shadow:0 7px 0 #1b1030}
</style><div style="top:14px;color:#ffd21f">FARE</div><div style="top:102px;color:#fff;font-size:88px">FRENZY</div>`);
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: join(here, '../app/sce_sys/icon0.png') });
await b.close();
