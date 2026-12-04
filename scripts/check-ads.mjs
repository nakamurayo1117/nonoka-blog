// 広告の並びとアフィリエイトの決まりを確かめる（npm run check:ads）
// 先に npm run build をしておくこと（dist を読む項目があるため）。
// A8 のリンクは開かない・リクエストしない。HTML と原稿を読むだけ。
//
// 確かめる内容
//   1. 本文の中のアフィリエイトが2種類まで（上と下の cta-box は数えない）
//   2. ホテル（アゴダ・トラベリスト）のリンクは1記事に1つ
//   3. 広告の箱どうし、広告の箱と内部リンクの行（▶）が隣り合っていない
//      （あいだに ののか コメントがあればOK。まとめの後の末尾の cta-box は、CSS の区切り線があるので対象外）
//   4. アフィリエイトのリンクと A8 の計測用ピクセルがセットになっている
//   5. dist の閉じていない ** が0件
//   ほか：内部リンク切れ、プロモーション表記の有無
// 問題があれば一覧を出して終了コード 1 で終わる。

import fs from 'node:fs';
import path from 'node:path';

const DIST = 'dist';
const SRC = 'src/content/blog';

const PROGRAMS = {
	'4BEPQ2+2OIG96+5M94+5YJRM': { name: 'instabase', host: 'www12' },
	'4BGOWP+12REKQ+4X1W+5YRHE': { name: 'agoda', host: 'www10' },
	'4BGOWP+Z6SY2+4XZI+BWVTE': { name: 'travelist', host: 'www14' },
	'4BGOWP+15QKLM+1OK+NTRMQ': { name: 'ikyu', host: 'www11' },
};
const HOTELS = new Set(['agoda', 'travelist']);

if (!fs.existsSync(path.join(DIST, 'blog'))) {
	console.error('dist/blog がありません。先に npm run build を実行してください。');
	process.exit(2);
}

const problems = [];
const add = (slug, kind, detail) => problems.push({ slug, kind, detail });

// ---- dist 側のチェック ----
function walk(dir) {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
		const p = path.join(dir, e.name);
		return e.isDirectory() ? walk(p) : [p];
	});
}
const distFiles = walk(DIST);
const pages = new Set();
for (const f of distFiles) {
	const r = '/' + path.relative(DIST, f).split(path.sep).join('/');
	pages.add(r);
	if (r.endsWith('/index.html')) pages.add(r.slice(0, -'index.html'.length));
}
const vercelJson = fs.readFileSync('vercel.json', 'utf8');
const redirectSources = new Set((JSON.parse(vercelJson).redirects || []).map((r) => r.source));

const slugs = fs
	.readdirSync(path.join(DIST, 'blog'), { withFileTypes: true })
	.filter((e) => e.isDirectory() && fs.existsSync(path.join(DIST, 'blog', e.name, 'index.html')))
	.map((e) => e.name)
	.sort();

const A8_LINK = /<a href="https:\/\/px\.a8\.net\/svt\/ejp\?a8mat=([^"]+)"/g;
const A8_PAIR =
	/<a href="https:\/\/px\.a8\.net\/svt\/ejp\?a8mat=([^"]+)" rel="nofollow sponsored noopener" target="_blank">[^<]*<\/a>\s*<img border="0" width="1" height="1" src="https:\/\/(www\d+)\.a8\.net\/0\.gif\?a8mat=([^"]+)" alt="">/g;

for (const slug of slugs) {
	const html = fs.readFileSync(path.join(DIST, 'blog', slug, 'index.html'), 'utf8');
	const m = html.match(/<article[\s\S]*?<\/article>/);
	const body = m ? m[0] : html;

	// 5. 閉じていない **
	const text = body.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '');
	const stars = (text.match(/\*\*/g) || []).length;
	if (stars) add(slug, '閉じていない**', `${stars}個`);

	// 内部リンク切れ
	for (const [, u] of html.matchAll(/href="(?:https:\/\/www\.oshikatsu-room\.com)?(\/[^"#?]*)/g)) {
		if (u.startsWith('/_astro')) continue;
		if (pages.has(u) || pages.has(u.replace(/\/?$/, '/')) || pages.has(u + '/index.html')) continue;
		if (redirectSources.has(u)) continue;
		add(slug, 'リンク切れ', u);
	}

	// 4. リンクとピクセルのセット
	const links = [...body.matchAll(A8_LINK)].map((x) => ({ pos: x.index, code: x[1] }));
	const pairs = [...body.matchAll(A8_PAIR)];
	for (const l of links) if (!PROGRAMS[l.code]) add(slug, '知らないA8コード', l.code);
	for (const p of pairs) {
		const prog = PROGRAMS[p[1]];
		if (p[1] !== p[3]) add(slug, 'ピクセル不一致', `${p[1]} / ${p[3]}`);
		else if (prog && prog.host !== p[2]) add(slug, 'ピクセルのホスト違い', `${prog.name}: ${p[2]}（正：${prog.host}）`);
	}
	if (pairs.length !== links.length) add(slug, 'リンクとピクセルのセット', `リンク${links.length}・セット${pairs.length}`);

	// 1・2. 本文の中の種類とホテルの数（cta-box の中は数えない）
	const cta = [...body.matchAll(/<div class="cta-box">[\s\S]*?<\/div>/g)].map((x) => [x.index, x.index + x[0].length]);
	const inBody = links
		.filter((l) => !cta.some(([a, b]) => a <= l.pos && l.pos < b))
		.map((l) => PROGRAMS[l.code]?.name ?? l.code);
	const types = [...new Set(inBody)].sort();
	if (types.length > 2) add(slug, '本文のアフィリエイトが3種類以上', types.join('・'));
	const hotels = inBody.filter((n) => HOTELS.has(n)).length;
	if (hotels > 1) add(slug, 'ホテルのリンクが2つ以上', `${hotels}個`);

	if (links.length && !html.includes('この記事にはプロモーションを含みます。')) add(slug, 'プロモーション表記なし', '');
}

// ---- 原稿側のチェック：箱とリンクの行の並び（3） ----
function blocks(text) {
	let L = text.split('\n');
	if (L[0] === '---') L = L.slice(L.indexOf('---', 1) + 1);
	const out = [];
	let i = 0;
	const isHr = (s) => /^-{3,}$/.test(s.trim());
	while (i < L.length) {
		const l = L[i];
		if (!l.trim()) { i++; continue; }
		if (l.startsWith('<div')) {
			let depth = 0; const buf = [];
			while (i < L.length) {
				depth += (L[i].match(/<div\b/g) || []).length - (L[i].match(/<\/div>/g) || []).length;
				buf.push(L[i]); i++;
				if (depth <= 0) break;
			}
			out.push(buf.join('\n')); continue;
		}
		for (const ch of ['>', '|']) {
			if (l.startsWith(ch)) {
				const buf = [];
				while (i < L.length && L[i].startsWith(ch)) buf.push(L[i++]);
				out.push(buf.join('\n'));
				break;
			}
		}
		if (l.startsWith('>') || l.startsWith('|')) continue;
		if (/^#{1,6} /.test(l) || isHr(l)) { out.push(l); i++; continue; }
		const buf = [];
		while (i < L.length && L[i].trim() && !/^(<div|>|\||#)/.test(L[i]) && !isHr(L[i])) buf.push(L[i++]);
		out.push(buf.join('\n'));
	}
	return out;
}
function kind(b) {
	if (/^<div class="(cta-box|aff-box)/.test(b)) return b.slice(0, 30).includes('cta-box') ? 'AD:cta-box' : 'AD:aff-box';
	if (b.startsWith('>') && b.includes('px.a8.net')) return 'AD:引用';
	if (/^(\*\*)?▶/.test(b.trim()) && b.includes('](')) return 'LINK';
	if (/^#{1,6} /.test(b)) return 'SEP:見出し';
	if (/^-{3,}$/.test(b.trim())) return 'SEP:区切り線';
	if (b.slice(0, 40).includes('nonoka-comment')) return 'NONOKA';
	return 'TEXT';
}

for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith('.md')).sort()) {
	const slug = f.slice(0, -3);
	const bs = blocks(fs.readFileSync(path.join(SRC, f), 'utf8'));
	const ks = bs.map(kind);
	const matomeIdx = bs.findIndex((b) => /^## まとめ\s*$/.test(b));
	for (let a = 0; a < bs.length; a++) {
		if (ks[a] !== 'LINK' && !ks[a].startsWith('AD')) continue;
		let nonoka = false;
		for (let c = a + 1; c < bs.length; c++) {
			const k = ks[c];
			if (k.startsWith('SEP')) continue;
			if (k === 'NONOKA') { nonoka = true; continue; }
			const isPair = (ks[a] === 'LINK' && k.startsWith('AD')) || (ks[a].startsWith('AD') && (k === 'LINK' || k.startsWith('AD')));
			if (isPair && !nonoka) {
				const closingCta = k === 'AD:cta-box' && matomeIdx >= 0 && c > matomeIdx;
				if (!closingCta) {
					const head = [...bs.slice(0, a + 1)].reverse().find((x) => /^#{2,3} /.test(x))?.replace(/^#+ /, '') ?? '（冒頭）';
					const label = (x) => (x === 'LINK' ? 'リンクの行' : x.slice(3));
					add(slug, '隣り合い', `「${head}」：${label(ks[a])} → ${label(k)}`);
				}
			}
			break;
		}
	}
}

// ---- 結果 ----
console.log(`記事：dist ${slugs.length}本`);
if (!problems.length) {
	console.log('問題なし（種類・ホテル・隣り合い・リンクとピクセル・** ・リンク切れ・プロモーション表記）');
	process.exit(0);
}
console.log(`問題：${problems.length}件`);
for (const p of problems) console.log(`- ${p.slug}｜${p.kind}${p.detail ? '｜' + p.detail : ''}`);
process.exit(1);
