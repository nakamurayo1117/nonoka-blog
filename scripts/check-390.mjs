// 表のセルが、幅390pxで2行以内かを確かめる。
// 使い方：npm run build のあとに node scripts/check-390.mjs <slug>
// dist を astro preview で出し、ヘッドレスの Chromium で開く。3行以上のセルがあれば終了コード 1。
// Playwright が見つからないときは終了コード 2（確かめられなかった＝通っていない扱い）。
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const slug = process.argv[2];
if (!slug) { console.error('usage: node scripts/check-390.mjs <slug>'); process.exit(2); }
const PORT = 4391; // ほかのプロジェクトの preview（4329 など）とぶつからない番号

function findPlaywright() {
  const base = join(homedir(), '.npm/_npx');
  if (!existsSync(base)) return null;
  for (const d of readdirSync(base)) {
    const p = join(base, d, 'node_modules/playwright-core');
    if (existsSync(p)) return p;
  }
  return null;
}
function findChrome() {
  const base = join(homedir(), 'Library/Caches/ms-playwright');
  if (!existsSync(base)) return null;
  for (const d of readdirSync(base).filter((n) => n.startsWith('chromium_headless_shell-')).sort().reverse()) {
    for (const sub of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64']) {
      const p = join(base, d, sub, 'chrome-headless-shell');
      if (existsSync(p)) return p;
    }
  }
  return null;
}

const pw = findPlaywright();
const chrome = findChrome();
if (!pw || !chrome) { console.error('NG：Playwright か Chromium が見つからない'); process.exit(2); }
const { chromium } = createRequire(import.meta.url)(pw);

try { await fetch(`http://127.0.0.1:${PORT}/`); console.error(`NG：ポート ${PORT} がほかで使われている`); process.exit(2); } catch {}
const server = spawn('npx', ['astro', 'preview', '--host', '127.0.0.1', '--port', String(PORT)], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-server.pid); } catch {} };
let code = 0;
try {
  let up = false;
  for (let i = 0; i < 30 && !up; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try { up = (await fetch(`http://127.0.0.1:${PORT}/blog/${slug}/`)).ok; } catch {}
  }
  if (!up) throw new Error(`preview で /blog/${slug}/ が開けない`);
  const b = await chromium.launch({ executablePath: chrome });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  await p.goto(`http://127.0.0.1:${PORT}/blog/${slug}/`, { waitUntil: 'networkidle' });
  const r = await p.evaluate(() => {
    const out = [];
    document.querySelectorAll('table').forEach((t, ti) => {
      t.querySelectorAll('th,td').forEach((c) => {
        const cs = getComputedStyle(c);
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.7;
        const h = c.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        out.push({ ti, lines: Math.round(h / lh), text: c.innerText.trim() });
      });
    });
    return { tables: new Set(out.map((o) => o.ti)).size, cells: out.length, over: out.filter((o) => o.lines > 2), scrollWidth: document.documentElement.scrollWidth };
  });
  await b.close();
  console.log(`表 ${r.tables} / セル ${r.cells} / 3行以上 ${r.over.length} / 横幅 ${r.scrollWidth}px`);
  for (const o of r.over) console.log(`  表${o.ti + 1}：${o.lines}行：${o.text}`);
  code = r.over.length ? 1 : 0;
  console.log(code ? 'NG' : 'OK');
} catch (e) {
  console.error('NG：' + e.message);
  code = 2;
} finally {
  stop();
}
process.exit(code);
