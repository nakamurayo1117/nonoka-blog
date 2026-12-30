// @ts-check

import fs from 'node:fs';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig, fontProviders } from 'astro/config';

// フォントはリポジトリに置いたファイルを使う（ビルド中に Google へ取りに行かない）。
// src/assets/fonts/fonts.json は、Google Fonts と同じ文字の範囲（unicode-range）ごとのファイル一覧。
const fontFiles = JSON.parse(fs.readFileSync(new URL('./src/assets/fonts/fonts.json', import.meta.url), 'utf8'));
/** @param {string} family */
const variantsOf = (family) =>
	fontFiles[family].map((/** @type {{ weight: number; style: 'normal'; unicodeRange: string[]; src: string }} */ v) => ({
		weight: v.weight,
		style: v.style,
		unicodeRange: v.unicodeRange,
		src: [`./src/assets/fonts/${v.src}`],
	}));

export default defineConfig({
	site: 'https://www.oshikatsu-room.com',
	integrations: [mdx(), sitemap()],
	fonts: [
		{
			provider: fontProviders.local(),
			name: 'Noto Sans JP',
			cssVariable: '--font-noto-sans-jp',
			options: { variants: variantsOf('noto-sans-jp') },
			// CLS対策: フォールバックをOSの日本語ゴシックに＋optional（切替を起こさずCLS=0。初回はOS日本語フォント、以降キャッシュでNoto）
			fallbacks: ['Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', 'Noto Sans JP', 'sans-serif'],
			// Arial基準の補正フォールバック(size-adjust)を生成しない＝英数字が拡大される不具合を防ぐ
			optimizedFallbacks: false,
			display: 'optional',
		},
		{
			provider: fontProviders.local(),
			name: 'Shippori Mincho B1',
			cssVariable: '--font-shippori-mincho',
			options: { variants: variantsOf('shippori-mincho-b1') },
			// CLS対策: フォールバックをOSの日本語明朝に＋optional
			fallbacks: ['Hiragino Mincho ProN', 'Yu Mincho', 'serif'],
			// Times基準の補正フォールバックを生成しない＝英数字の拡大表示を防ぐ
			optimizedFallbacks: false,
			display: 'optional',
		},
	],
});
