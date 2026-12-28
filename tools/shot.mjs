#!/usr/bin/env node
// Headless Chrome screenshots with the real GPU. Needs `npm run dev` running on :5173.
// node tools/shot.mjs "<path?query>" out.png [--eval "js"] [--wait ms] [--size 1280x720] [--t seconds]
// --inject file.js runs a helper script in the page first (tools/play.js gives P.go/P.home/P.cam in the game).
// Several shots from one page load: repeat  --then "js" out2.png . Console errors/warnings and [lab] lines are printed.
import puppeteer from 'puppeteer-core';
import { mkdirSync, existsSync, readFileSync } from 'node:fs'; import { dirname } from 'node:path';
const a = process.argv.slice(2); const [url, out] = a; const opt = (n, d) => { const i = a.indexOf('--' + n); return i < 0 ? d : a[i + 1]; };
const [w, h] = opt('size', '1280x720').split('x').map(Number);
const exe = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(f => f && existsSync(f)); if (!exe) throw new Error('Chrome not found. Set the CHROME environment variable to its path.');
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: [...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--window-size=${w},${h}`], defaultViewport: { width: w, height: h } });
let code = 0;
try {
  const p = await b.newPage();
  p.on('console', async m => { const t = m.type(), x = m.text(); if (t === 'error' || t === 'warn' || x.startsWith('[')) console.log(`${t}: ${x.slice(0, 1500)}`); });
  p.on('pageerror', e => { code = 1; console.log('PAGEERROR ' + (e.stack ?? e)); });
  await p.goto(/^(http|file)/.test(url) ? url : 'http://localhost:5173/' + url.replace(/^\//, ''), { waitUntil: 'load' });
  await p.waitForFunction('window.__ready || window.__error', { timeout: Number(opt('t', 60)) * 1000 }).catch(() => { console.log('TIMEOUT waiting for window.__ready'); code = 1; });
  const err = await p.evaluate('window.__error'); if (err) { console.log('ERROR ' + err); code = 1; }
  const shoot = async f => { mkdirSync(dirname(f) || '.', { recursive: true }); await p.screenshot({ path: f }); console.log('saved ' + f); };
  const ev = async js => { const r = await p.evaluate(js); if (r !== undefined) console.log('=> ' + JSON.stringify(r)); };
  if (code) throw new Error('page did not become ready, skipping --eval/--then');
  for (let i = 0; i < a.length; i++) if (a[i] === '--inject') await p.evaluate(readFileSync(a[i + 1], 'utf8'));
  if (opt('eval')) await ev(opt('eval')); await new Promise(r => setTimeout(r, Number(opt('wait', 300)))); await shoot(out);
  for (let i = 0; i < a.length; i++) if (a[i] === '--then') { await ev(a[i + 1]); await new Promise(r => setTimeout(r, 200)); await shoot(a[i + 2]); }
} finally { await b.close(); }
process.exit(code);
