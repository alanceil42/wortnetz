// ui-check.mjs — the page in a real browser (Playwright's Chromium, or CHROME=/path; or WebKit,
// Safari's engine): its looks, a game, the first run, the notice before the boards run out, offline
// and updates. It serves the repository itself, under /wortnetz/ as on GitHub Pages.
//
//	node tools/ui-check.mjs
//	SHOTS=/tmp/ui         screenshots there
//	ONLY=looks,play,...   some parts only (looks, play, gloss, intro, runout, storage, offline, dates, kopfnuss)
//	BACKUP=/path.json     also import a real backup and compare; BACKUP_DAY=date
//	BROWSER=webkit        Playwright's WebKit instead of Chromium (CHROME is then ignored)
//
// Each check prints ok or FAIL; the exit code is the number of failures.
import { chromium, webkit } from 'playwright';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync, cpSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rec from '../src/core/records.js';
import { dayMap, streak, addDays, shortDay } from '../src/core/days.js';
import { VERSION } from '../src/build.js';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SHOTS = process.env.SHOTS || '/tmp/ui';
mkdirSync(SHOTS, { recursive: true });
let fails = 0, n = 0;
const check = (ok, what, extra = '') => { n++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? `  (${extra})` : ''}`); };
const WEBKIT = process.env.BROWSER === 'webkit';
if (process.env.BROWSER && !WEBKIT && process.env.BROWSER !== 'chromium') throw new Error(`BROWSER=${process.env.BROWSER}: chromium or webkit`);
const browser = WEBKIT ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME || undefined });
console.log(`ui-check in ${WEBKIT ? 'WebKit' : 'Chromium'} ${browser.version()}`);
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const part = name => !ONLY || ONLY.includes(name);

// ---------- a static server: /wortnetz/ from a folder that can change ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
let ROOT = REPO;
// Safari's look for a new release compared its cached copy of sw.js. With STALE, the browser's own
// fetch of a worker script (the header Service-Worker: script) gets what that URL got last time, as
// from a cache that never asks the server; the page's fetch of sw.js, without the header, the real one.
let STALE = false;
const scripts = new Map();
const server = createServer((req, res) => {
	const u = new URL(req.url, 'http://x');
	if (!u.pathname.startsWith('/wortnetz/')) { res.writeHead(404); res.end(); return; }
	let f = decodeURIComponent(u.pathname.slice('/wortnetz/'.length));
	if (f === '' || f.endsWith('/')) f += 'index.html';
	f = normalize(f);
	if (f.startsWith('..') || /(^|\/)\./.test(f) || /^(tests|tools|gen|node_modules)(\/|$)/.test(f)) { res.writeHead(404); res.end(); return; }
	const p = join(ROOT, f);
	const script = req.headers['service-worker'] === 'script';
	if (script && STALE && scripts.has(req.url)) { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); res.end(scripts.get(req.url)); return; }
	if (!existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end(); return; }
	const body = readFileSync(p);
	if (script) scripts.set(req.url, body);
	res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
	res.end(body);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/wortnetz/`;

// ---------- the batches, for states and checks ----------
const index = JSON.parse(readFileSync(join(REPO, 'puzzles/index.json'), 'utf8'));
const DAYS = dayMap(index.batches.map(b => JSON.parse(readFileSync(join(REPO, 'puzzles', b.file), 'utf8'))));
const LAST = [...DAYS.keys()].at(-1);
const TODAY = '2026-11-27';
const at = date => new Date(`${date}T10:00:00+01:00`);
const INTRO = '2026-11-20T08:00:00.000Z';
/** a stored state: the first run done, and solves of these days (found everything) */
function stateWith(dates = [], extra = {}) {
	const st = rec.emptyState();
	st.intro = INTRO;
	for (const d of dates) {
		const p = DAYS.get(d);
		const found = Object.keys(p.targets);
		rec.addSolve(st, { puzzle: p.id, date: d, at: `${d}T09:30:00.000Z`, ms: 200000, active: 210000, hints: 1, tries: 2, found, foundAt: Object.fromEntries(found.map((w, k) => [w, 10000 * (k + 1)])), bonus: p.bonus.slice(0, 2), ratio: 1.1, ratioActive: 1.15, factorBefore: { f: 1, n: 0 }, onTime: true });
	}
	Object.assign(st, extra);
	return JSON.stringify(st);
}
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

// WebKit lets Playwright's screenshot put an inline <style> into the page, which the page's CSP
// refuses: a console error and a "csp" entry in the page's error log, the test's own doing. shot()
// marks the page's time around each screenshot; those refusals are dropped there, and only there.
const SHOT_CSP = /^Refused to apply a stylesheet because/;
async function shot(page, opts) {
	if (!WEBKIT) return page.screenshot(opts);
	const w = { from: await page.evaluate(() => Date.now()), to: Infinity };
	(page.shots ||= []).push(w);
	page.shooting = true;
	try {
		await page.screenshot(opts);
		await page.waitForTimeout(100);
	} finally {
		page.shooting = false;
		w.to = await page.evaluate(() => Date.now());
	}
}
/** the page's error log without the refusals shot() caused */
const ownErrors = (page, log) => log.filter(e => !(e.source === 'csp' && /^style-src(-elem)? blocked inline/.test(e.message) && (page.shots || []).some(w => e.at >= w.from && e.at <= w.to)));

/**
 * A fresh browser on the page.
 * @param {object} o ctx: context options; time; state: stored state (set once, not on reloads);
 *   root: the root font in px (iOS Dynamic Type: 17 L, 23 XXXL, 33 AX2); init: more init script
 */
async function open(o = {}) {
	const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true, ...o.ctx });
	const page = await ctx.newPage();
	const errors = [], missing = [], reqs = [];
	page.on('request', r => reqs.push(r.url()));
	page.on('response', r => { if (r.status() === 404) missing.push(r.url()); });
	page.on('requestfailed', r => missing.push(r.url()));
	page.on('console', m => {
		if (m.type() !== 'error') return;
		if (page.shooting && SHOT_CSP.test(m.text())) return;
		// the site's optional settings (local/config.json) are absent unless a site sets them; the
		// page's look at the server's sw.js fails where a test takes the server away or goes offline
		// (the page goes on without the answer)
		if (/^Failed to load resource/.test(m.text()) && missing.length && missing.every(u => /\/(local\/config\.json|sw\.js)$/.test(u))) return;
		errors.push(m.text());
	});
	page.on('pageerror', e => errors.push(`pageerror ${e.message}`));
	if (process.env.LOGS) page.on('console', m => console.log('  console:', m.text()));
	await page.clock.install({ time: o.time || at(TODAY) });
	// a seeded state comes with this checkout's release, so no "Neue Version geladen." covers the shots
	if (o.state) await page.addInitScript(([s, v]) => { if (!localStorage.getItem('wortnetz.state')) { localStorage.setItem('wortnetz.state', s); localStorage.setItem('wortnetz.release', `${v} dev`); } }, [o.state, VERSION]);
	// the root font as iOS would set it (before the page's script runs: readyState "interactive")
	if (o.root) await page.addInitScript(px => { document.addEventListener('readystatechange', () => { document.documentElement.style.fontSize = `${px}px`; }, { once: true }); }, o.root);
	if (o.init) await page.addInitScript(o.init);
	for (const [url, fn] of o.route || []) await page.route(url, fn);
	await page.goto(o.url || BASE);
	await ready(page);
	return { ctx, page, errors, reqs };
}
const ready = page => page.waitForFunction(() => window.__wortnetz && window.__wortnetz.view && (window.__wortnetz.game() || ['end', 'over', 'intro'].includes(window.__wortnetz.view())), null, { timeout: 8000 }).catch(() => {});
const W = page => page.evaluate(() => {
	const G = window.__wortnetz.game();
	return G && { puzzle: G.puzzle, date: G.date, found: G.found.slice(), bonus: G.bonus.slice(), targets: G.p.targets, bonusList: G.p.bonus, letters: G.p.letters, edges: G.p.edges, hints: G.hints, hintW: G.hintW, hintK: G.hintK, pausedBy: G.pausedBy, solved: G.solved, replay: G.replay, startedAt: G.startedAt, events: G.events };
});
const xy = (page, i, intro) => page.evaluate(([i, intro]) => (intro ? window.__wortnetz.intro() : window.__wortnetz).tileXY(i), [i, intro]);
async function drag(page, path, intro = false) {
	const [x0, y0] = await xy(page, path[0], intro);
	await page.mouse.move(x0, y0);
	await page.mouse.down();
	for (const i of path.slice(1)) { const [x, y] = await xy(page, i, intro); await page.mouse.move(x, y, { steps: 4 }); }
	await page.mouse.up();
	await page.waitForTimeout(520);	// the flash
}
async function tapPath(page, path, intro = false) {
	for (const i of [...path, path.at(-1)]) { const [x, y] = await xy(page, i, intro); await page.mouse.click(x, y); await page.waitForTimeout(30); }
	await page.waitForTimeout(520);
}
const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return !e.closest('[hidden]') && r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);
const txt = (page, sel) => page.evaluate(s => (document.querySelector(s) || {}).textContent || '', sel);
/**
 * Teilen on the end screen, with the share sheet stood in for: 'ok' takes the text, 'fail' throws
 * (the clipboard, also stood in for, gets it), 'abort' is the player closing the sheet.
 * Returns the text that went out, '' for none.
 */
async function shares(page, how) {
	await page.evaluate(h => {
		const t = document.getElementById('toast'); t.hidden = true;
		window.__out = '';
		Object.defineProperty(navigator, 'share', { configurable: true, value: async d => {
			if (h === 'ok') { window.__out = d.text; return; }
			throw new DOMException('no', h === 'abort' ? 'AbortError' : 'NotAllowedError');
		} });
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async s => { window.__out = s; } } });
	}, how);
	await page.click('#bShare');
	await page.waitForTimeout(50);
	return page.evaluate(() => window.__out);
}
const view = page => page.evaluate(() => window.__wortnetz.view());

/** a word along the board's lines that is no word (for "Nicht in der Wortliste") */
function nonsense(st) {
	const adj = Array.from({ length: 16 }, () => []);
	for (const [a, b] of st.edges) { adj[a].push(b); adj[b].push(a); }
	const words = new Set([...Object.keys(st.targets), ...st.bonusList]);
	for (let s = 0; s < 16; s++) for (const a of adj[s]) for (const b of adj[a]) if (b !== s) for (const c of adj[b]) {
		if (c === s || c === a) continue;
		const p = [s, a, b, c];
		const w = p.map(i => st.letters[i]).join('');
		const usable = Object.values(st.targets).some(t => t.paths.some(q => q.includes(s))) && [s, a, b, c].every((i, k, arr) => !k || Object.values(st.targets).some(t => t.paths.some(q => q.some((x, j) => j && ((q[j - 1] === arr[k - 1] && x === i) || (q[j - 1] === i && x === arr[k - 1]))))));
		if (!words.has(w) && usable) return p;
	}
	return null;
}
function bonusPath(st) {
	const adj = Array.from({ length: 16 }, () => []);
	for (const [a, b] of st.edges) { adj[a].push(b); adj[b].push(a); }
	const lines = new Set(Object.values(st.targets).flatMap(t => t.paths.flatMap(q => q.slice(1).map((x, j) => `${Math.min(x, q[j])}-${Math.max(x, q[j])}`))));
	for (const w of st.bonusList) {
		const dfs = (path) => {
			if (path.length === w.length) return path;
			for (const j of path.length ? adj[path.at(-1)] : [...Array(16).keys()]) {
				if (path.includes(j) || st.letters[j] !== w[path.length]) continue;
				if (path.length && !lines.has(`${Math.min(j, path.at(-1))}-${Math.max(j, path.at(-1))}`)) continue;
				const r = dfs([...path, j]); if (r) return r;
			}
			return null;
		};
		const p = dfs([]); if (p) return { w, p };
	}
	return null;
}
const overlap = (list) => { for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) { const p = list[a], q = list[b]; if (p.x < q.r - 0.5 && q.x < p.r - 0.5 && p.y < q.b - 0.5 && q.y < p.b - 0.5) return `${p.n} / ${q.n}`; } return ''; };
const boxes = (page, sel) => page.evaluate(s => [...document.querySelectorAll(s)].filter(e => !e.closest('[hidden]') && e.getClientRects().length).map(e => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom, n: e.id || (typeof e.className === 'string' ? e.className : '') || e.tagName }; }), sel);
const box = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e || e.closest('[hidden]')) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; }, sel);
const sideways = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// ---------- looks (done means 10): three screens, light and dark, three text sizes ----------
const TOKENS = { light: { bg: 'rgb(244, 241, 234)', accent: '#8a5a2b' }, dark: { bg: 'rgb(24, 22, 19)', accent: '#d7a56e' } };
const SIZES = [[17, 'L'], [23, 'XXXL'], [33, 'AX2']];
if (part('looks')) for (const [w, h] of [[390, 844], [820, 1180], [1180, 820]]) for (const scheme of ['light', 'dark']) for (const [root, sz] of SIZES) {
	const phone = w < 500;
	const tag = `${w}x${h} ${scheme} ${sz}`;
	const ctxo = { viewport: { width: w, height: h }, colorScheme: scheme, isMobile: phone, hasTouch: true };
	const shoot = scheme === 'light' || root === 17;
	// the game
	{
		const { ctx, page, errors } = await open({ ctx: ctxo, root, state: stateWith() });
		const f = await page.evaluate(() => {
			const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
			const cs = getComputedStyle(document.documentElement);
			const t = document.querySelector('.tile text'), c = document.querySelector('.tile circle');
			return {
				board: r('svg.board'), hdr: r('.hdr'), gbar: r('.gbar'), word: r('.wordbar'), left: r('#left'), status: r('.status'),
				innerH: innerHeight, rootPx: parseFloat(cs.fontSize),
				bg: getComputedStyle(document.body).backgroundColor, accent: cs.getPropertyValue('--accent').trim(),
				fs: +t.getAttribute('font-size'), cr: +c.getAttribute('r'), lockMeta: !!document.querySelector('meta[name="darkreader-lock"]'),
			};
		});
		check(!errors.length, `${tag}: no errors in the console`, errors.join(' | '));
		check((await sideways(page)) <= 0, `${tag}: no sideways scrolling`);
		const hk = await boxes(page, '.hdr > .ib, .name > *'), gk = await boxes(page, '.gbar > *');
		const o1 = overlap(hk), o2 = overlap(gk);
		check(!o1 && !o2 && Math.max(...hk.map(b => b.r)) <= w + 0.5, `${tag}: the header fits, header and game bar: nothing overlaps`, o1 || o2);
		check(f.hdr.b <= f.gbar.y + 0.5 && f.gbar.b <= f.word.y + 0.5 && f.word.b <= f.board.y + 0.5 && f.board.b <= f.status.y + 0.5, `${tag}: header, game bar, word bar, board, status stacked without overlap`);
		if (root === 17) check(f.word.y >= 0 && f.board.b <= f.innerH && f.left.b <= f.innerH, `${tag}: word bar, board and "Noch … Wörter" without scrolling`, `board to ${Math.round(f.board.b)}, Noch to ${Math.round(f.left.b)} of ${f.innerH}`);
		check(f.board.w >= Math.min(300, w - 40), `${tag}: the board is big enough to play`, `${Math.round(f.board.w)} px`);
		const s = Math.max(1, root / 17);
		check(Math.abs(f.rootPx - root) < 0.5 && Math.abs(f.fs - 34 * Math.min(1.35, s)) < 0.1 && Math.abs(f.cr - 34 * Math.min(1.15, s)) < 0.1, `${tag}: letters grow to 1.35, circles to 1.15`, `font ${f.fs}, r ${f.cr}`);
		check(f.bg === TOKENS[scheme].bg && f.accent === TOKENS[scheme].accent && f.lockMeta, `${tag}: Bernstein's tokens, darkreader-lock`);
		if (shoot) await shot(page, { path: `${SHOTS}/play-start-${w}-${scheme}-${sz}.png` });
		await page.click('#pausecard');
		check(await vis(page, '#board') && !(await vis(page, '#pausecard')), `${tag}: "Start" uncovers the board`);
		if (shoot) await shot(page, { path: `${SHOTS}/play-${w}-${scheme}-${sz}.png` });
		for (const sh of ['settings', 'archive', 'help']) {
			await page.click(`.hdr [data-open="${sh}"], .gbar [data-open="${sh}"]`);
			await page.waitForTimeout(60);
			const b = await page.evaluate(() => { const e = document.querySelector('.sheet'); const r = e.getBoundingClientRect(); return { r: r.right, sw: e.scrollWidth, cw: e.clientWidth }; });
			const inner = overlap(await boxes(page, '.sheet .top > *, .sheet .two > *'));
			check(b.r <= w + 0.5 && b.sw <= b.cw && !inner, `${tag}: sheet ${sh} fits`, inner);
			if (shoot && root !== 23) await shot(page, { path: `${SHOTS}/sheet-${sh}-${w}-${scheme}-${sz}.png` });
			await page.click('[data-close]');
		}
		await ctx.close();
	}
	// the end screen, Details open
	{
		const { ctx, page, errors } = await open({ ctx: ctxo, root, state: stateWith([TODAY]) });
		check(await view(page) === 'end', `${tag}: a solved day opens on its end screen`);
		const tiles = overlap(await boxes(page, '#eTiles .st, #end > .btns .btn'));
		check(!tiles && (await sideways(page)) <= 0, `${tag}: end screen fits`, tiles);
		if (shoot) await shot(page, { path: `${SHOTS}/end-${w}-${scheme}-${sz}.png`, fullPage: true });
		await page.click('#bDetails');
		check(!(await page.evaluate(() => document.getElementById('eDet').hidden)) && (await sideways(page)) <= 0 && !overlap(await boxes(page, '#eStats .st')), `${tag}: Details open and fit`);
		if (shoot && root !== 23) await shot(page, { path: `${SHOTS}/end-details-${w}-${scheme}-${sz}.png`, fullPage: true });
		check(!errors.length, `${tag}: end screen without errors`, errors.join(' | '));
		await ctx.close();
	}
	// the first run (iPhone: the Home Screen step; else straight to the example)
	{
		const { ctx, page, errors } = await open({ ctx: { ...ctxo, userAgent: phone ? IPHONE : undefined }, root });
		check(await view(page) === 'intro' && (await sideways(page)) <= 0, `${tag}: first run fits`);
		if (shoot && root !== 23) await shot(page, { path: `${SHOTS}/intro1-${w}-${scheme}-${sz}.png`, fullPage: true });
		if (phone) await page.click('[data-intro="play"]');
		const g = await box(page, '.guide'), bd = await box(page, '#tBoard'), lf = await box(page, '#tLeft');
		check(g && bd && lf && g.b <= bd.y + 0.5 && bd.b <= lf.y + 0.5 && (root > 17 || lf.b <= h), `${tag}: example: guide, board, "Noch …" stacked${root === 17 ? ', on one screen' : ''}`);
		const hk = await boxes(page, '.hdr > button, .name > *');
		check(!overlap(hk) && Math.max(...hk.map(b => b.r)) <= w + 0.5, `${tag}: example: header with "Überspringen" fits`, overlap(hk));
		if (shoot && root !== 23) await shot(page, { path: `${SHOTS}/intro2-${w}-${scheme}-${sz}.png`, fullPage: true });
		check(!errors.length, `${tag}: first run without errors`, errors.join(' | '));
		await ctx.close();
	}
}

// ---------- play (done means 6, 12): a whole game by finger, 390 px, touch ----------
let backupFile = null, reportFile = null;
// (Chromium forgets the emulated touch points after a reload: they're set here)
const TOUCH = () => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
if (part('play')) {
	const { ctx, page, errors } = await open({ ctx: { colorScheme: 'light', isMobile: true, hasTouch: true }, state: stateWith(), init: TOUCH });
	let st = await W(page);
	check(st && st.date === TODAY, 'play: today\'s puzzle by the Berlin date', st && st.date);
	check((await txt(page, '#ctime')) === '0:00' && !st.startedAt, 'play: the clock waits for the start');
	check(await vis(page, '#pausecard') && (await txt(page, '#pausecard b')) === 'Start' && !(await vis(page, '#board')), 'play: a new board is covered: "Start", the letters hidden');
	await page.clock.runFor(5000);
	check((await txt(page, '#ctime')) === '0:00' && !(await W(page)).startedAt, 'play: covered, the clock stands');
	await page.click('#pausecard');
	st = await W(page);
	check(!!st.startedAt && !(await vis(page, '#pausecard')) && (await txt(page, '#msg')).includes('Zieh den Finger'), 'play: tapping "Start" uncovers the board and starts the clock; the how-to line stays');
	await page.clock.runFor(2000);
	check((await txt(page, '#ctime')) !== '0:00', 'play: the clock runs from the start tap');
	check(!(await page.evaluate(() => !!document.querySelector('#bBackup, #dot, #pop'))), 'play: no Backup in the header');
	const words = Object.entries(st.targets).sort((a, b) => a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1));
	const nn = nonsense(st), nnWord = nn && nn.map(i => st.letters[i]).join('');
	if (nn) {
		await drag(page, nn);
		check((await txt(page, '#msg')).includes('Nicht in der Wortliste'), 'play: a word not in the list says so');
		check(!(await page.evaluate(() => !!document.querySelector('.claim'))) && !(await page.evaluate(() => document.body.textContent.includes('Ist doch ein Wort'))), 'play: no "Ist doch ein Wort"');
	} else check(false, 'play: found a nonsense path to try');
	const [w1, t1] = words[0];
	await drag(page, t1.paths[0]);
	st = await W(page);
	check(st.found.includes(w1), `play: sliding ${w1} finds it`);
	check((await txt(page, '#left')).includes(`Noch ${words.length - 1}`), 'play: "Noch n Wörter" counts down');
	const [w2, t2] = words.find(([w]) => !st.found.includes(w));
	await tapPath(page, t2.paths[0]);
	st = await W(page);
	check(st.found.includes(w2) && st.events.some(e => e.ty === 'word' && e.w === w2 && e.tap), `play: tapping ${w2} letter by letter, the last again, finds it`);
	const bp = bonusPath(st);
	if (bp) {
		await drag(page, bp.p);
		st = await W(page);
		check(st.bonus.includes(bp.w) && (await txt(page, '#msg')).includes('−10 s'), `play: bonus word ${bp.w}, −10 s`);
	} else check(false, 'play: a bonus word to trace');
	await page.click('#bHint');
	st = await W(page);
	check(st.hintW && (await page.evaluate(() => document.querySelectorAll('.tile.h').length)) === 1 && (await txt(page, '#word')).startsWith(st.hintW[0]), `play: the hint shows ${st.hintW}'s first letter`);
	await page.click('#bRotate');
	await page.waitForTimeout(400);
	const [w3, t3] = words.find(([w]) => !st.found.includes(w));
	await drag(page, t3.paths[0]);
	st = await W(page);
	check(st.found.includes(w3) && st.events.some(e => e.ty === 'rotate'), `play: after a quarter turn ${w3} still traces`);
	await page.click('#clock');
	check(await vis(page, '#pausecard'), 'play: tapping the clock pauses and covers the board');
	const t0 = await txt(page, '#ctime');
	await page.clock.runFor(5000);
	check((await txt(page, '#ctime')) === t0, 'play: the clock stands while paused');
	await page.click('#pausecard');
	await page.click('.gbar [data-open="archive"]');
	check((await W(page)).pausedBy === 'menu', 'play: opening a sheet pauses');
	const days = await page.$$eval('.day', b => b.map(x => x.dataset.day));
	check(days[0] === TODAY && days.at(-1) === '2026-11-19' && days.length === 9, 'play: the archive holds the days reached only', days.join(','));
	await page.click('[data-close]');
	check(!(await W(page)).pausedBy, 'play: back from the sheet the game goes on by itself');
	await page.reload();
	await ready(page);
	st = await W(page);
	check(st.found.includes(w1) && st.found.includes(w3) && !!st.pausedBy && await view(page) === 'play', 'play: after a reload the game is there, paused, no first run', st.pausedBy);
	await page.click('#pausecard');
	for (const [w, t] of words) if (!(await W(page)).found.includes(w) && !(await W(page)).solved) await drag(page, t.paths[0]);
	await page.waitForTimeout(1100);
	check(await vis(page, '#end'), 'play: solved, the end screen shows');
	const tiles = await page.$$eval('#eTiles .st', t => t.map(x => `${x.querySelector('.v').textContent} ${x.querySelector('.k').textContent}`));
	check(JSON.stringify(tiles) === JSON.stringify([`${words.length} Wörter`, '1 Tipp', '1 Tag Serie']), 'end: Wörter, Tipp, Tage Serie (variant A)', tiles.join(' | '));
	const chips = await page.$$eval('#eFound .chip', c => c.length);
	check(chips === words.length + 1, 'end: the words found as chips, the Extrawort too', String(chips));
	check((await txt(page, '#eTitle')) === 'Gelöst in' && /^\d+:\d\d$/.test(await txt(page, '#eTime')), 'end: "Gelöst in" and the time');
	check(await page.evaluate(() => document.getElementById('eDet').hidden) && await vis(page, '#bNext') && await vis(page, '#end [data-open="archive"]'), 'end: Details shut; Archiv and Nächstes');
	check(await shares(page, 'ok') === `wortnetz ${shortDay(TODAY)}: ${await txt(page, '#eTime')}, 1 Tipp\n${'\u{1F7E9}'.repeat(words.length)} \u{1F4A1}\n${BASE}`, 'end: Teilen: the share sheet gets the day, the time, the hints and the address');
	check(await shares(page, 'fail') === `wortnetz ${shortDay(TODAY)}: ${await txt(page, '#eTime')}, 1 Tipp\n${'\u{1F7E9}'.repeat(words.length)} \u{1F4A1}\n${BASE}` && (await txt(page, '#toast')) === 'Kopiert.', 'end: Teilen: the sheet fails, the text goes onto the clipboard, "Kopiert."');
	check(await shares(page, 'abort') === '' && !(await vis(page, '#toast')), 'end: Teilen: the sheet closed by the player: nothing else');
	await page.click('#bDetails');
	const rows = await page.$$eval('#eWords tr', r => r.length - 1);
	check(rows === words.length && (await txt(page, '#eCmp')).startsWith('erwartet') && await vis(page, '#bAgain'), `end: Details: expected time, the table of all ${words.length} words, "Von vorn"`);
	const stats = await page.$$eval('#eStats .v', v => v.map(x => x.textContent));
	check(JSON.stringify(stats) === '["1","1","1"]', 'end: Details: Gespielt 1, Gelöst 1, Fehlversuche 1', stats.join(','));
	await page.click('#eView [data-v="time"]');
	check(await page.evaluate(() => document.querySelectorAll('.tlrow').length) === words.length, 'end: the timeline toggle');
	check(!(await page.evaluate(() => !!document.querySelector('tr[data-w], tr.flag'))) && !(await page.evaluate(() => document.body.textContent.includes('kein Ziel'))), 'end: no "kein Ziel"');
	await shot(page, { path: `${SHOTS}/end-played-390.png`, fullPage: true });
	await page.click('#eView [data-v="table"]');
	await page.reload();
	await ready(page);
	check(await view(page) === 'end' && !(await page.evaluate(() => document.getElementById('eDet').hidden)), 'end: reloaded, the end screen remembers Details open');
	const solvedMs = await page.evaluate(() => Object.values(window.__wortnetz.state().solves)[0].ms);
	await page.click('#bAgain');
	st = await W(page);
	check(st && st.replay && !st.solved && st.found.length === 0, 'end: "Von vorn" starts it afresh, as a replay');
	await page.click('#pausecard');
	for (const [, t] of words) await drag(page, t.paths[0]);
	await page.waitForTimeout(1100);
	check((await txt(page, '#eTitle')).startsWith('Wiederholung'), 'end: the replay ends as "Wiederholung"');
	check(!(await vis(page, '#bShare')), 'end: a replay offers no Teilen');
	const after = await page.evaluate(() => { const s = window.__wortnetz.state(); return { n: Object.keys(s.solves).length, ms: Object.values(s.solves)[0].ms }; });
	check(after.n === 1 && after.ms === solvedMs, 'end: the replay counts for neither stats nor the factor');
	await page.click('#end [data-open="archive"]');
	await page.click('[data-day="2026-11-26"]');
	st = await W(page);
	check(st.date === '2026-11-26' && (await txt(page, '#day')).includes('Archiv'), 'play: an archive day opens');
	// help: the version, the inspiration
	await page.click('.hdr [data-open="help"]');
	check((await txt(page, '#sheet .ver')).startsWith(`wortnetz · Version ${VERSION}`) && await vis(page, '[data-act="example"]'), 'help: the version, "Probierrätsel noch einmal"');
	const credit = await page.evaluate(() => { const a = document.querySelector('.sheet a[href^="https://pzlgames.com/"]'); return a && { t: a.closest('p').textContent, rel: a.rel }; });
	check(credit && credit.t.includes('Zanagrams') && credit.rel.includes('noreferrer'), 'help: names Zanagrams by PZL games, linked without a referrer', credit && credit.t);
	await page.click('[data-close]');
	// settings: hide time, backup; no vibration
	await page.click('.hdr [data-open="settings"]');
	check(!(await page.$('#sVib')) && !(await txt(page, '.sheet')).includes('Vibration') && await vis(page, '.sheet [data-act="export"]') && await vis(page, '.sheet [data-act="import"]'), 'settings: no Vibration; Backup Exportieren and Importieren');
	check((await txt(page, '#sLast')).startsWith('Noch nicht gesichert.'), 'settings: "Noch nicht gesichert." before the first export');
	await page.click('#sHide');
	await page.fill('#sFile', 'mein-netz-{date}');
	check((await txt(page, '#sFileOut')) === 'mein-netz-2026-11-27.json', 'settings: the backup file name from the setting');
	await page.click('[data-close]');
	check(!(await vis(page, '#ctime')), 'settings: "Zeit ausblenden": a pause button instead of the clock');
	const [, t4] = Object.entries(st.targets)[0];
	await drag(page, t4.paths[0]);
	for (const [, t] of Object.entries(st.targets)) if (!(await W(page)).solved) await drag(page, t.paths[0]);
	await page.waitForTimeout(1100);
	check(await vis(page, '#end') && (await txt(page, '#eTime')) === 'Gelöst!' && (await txt(page, '#eTitle')) === '', 'settings: hidden time: "Gelöst!" instead of the time');
	check((await page.$$eval('#eWords th', t => t.length)) === 2 && !(await vis(page, '#eCmp')), 'settings: hidden time: Details without times');
	check(await shares(page, 'ok') === `wortnetz ${shortDay('2026-11-26')}: gelöst, ohne Tipp\n${'\u{1F7E9}'.repeat(Object.keys(st.targets).length)}\n${BASE}`, 'settings: hidden time: Teilen says "gelöst", no time');
	await shot(page, { path: `${SHOTS}/end-hidden-390.png`, fullPage: true });
	await page.click('.hdr [data-open="settings"]');
	const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act="export"]')]);
	check(dl.suggestedFilename() === 'mein-netz-2026-11-27.json', 'backup: export from Settings with the set file name', dl.suggestedFilename());
	backupFile = `${SHOTS}/${dl.suggestedFilename()}`;
	await dl.saveAs(backupFile);
	check((await txt(page, '#sLast')).startsWith('Zuletzt gesichert: 27.11.,'), 'backup: Settings says when it was last saved', await txt(page, '#sLast'));
	const [dr] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act="debug"]')]);
	reportFile = `${SHOTS}/${dr.suggestedFilename()}`;
	await dr.saveAs(reportFile);
	const rep = JSON.parse(readFileSync(reportFile, 'utf8'));
	check(rep.app === 'wortnetz' && rep.kind === 'debug-report' && dr.suggestedFilename() === 'wortnetz-debug-2026-11-27.json', 'report: saved as wortnetz-debug-<date>.json');
	check(rep.games.length >= 3 && rep.rejected.length === 1 && rep.rejected[0].w === nnWord && !('claims' in rep) && !('strikes' in rep), 'report: the rejected word, no claims or strikes', JSON.stringify(rep.rejected));
	check(rep.settings.hideTime === true && !('vibration' in rep.settings) && rep.settings.details === true && rep.build.version === VERSION && !('haptics' in rep.env) && rep.intro === INTRO, 'report: settings, version, first run; no vibration');
	// the one error logged is the share sheet that "end: Teilen" made fail on purpose
	const repErrors = ownErrors(page, rep.errors);
	check(repErrors.length === 1 && repErrors[0].source === 'share', 'report: no errors logged but the failed share sheet', JSON.stringify(repErrors));
	await page.click('[data-close]');
	check(!errors.length, 'play: no errors in the console', errors.join(' | '));
	await ctx.close();
}

// ---------- word explanations: the sheet in play, the card after the solve ----------
const glossOf = page => page.evaluate(() => window.__wortnetz.gloss());
const glossDone = page => page.waitForFunction(() => { const g = window.__wortnetz.gloss(); return g.files && g.done >= g.files; }, null, { timeout: 8000 }).then(() => true, () => false);
// WebKit applies only -webkit-user-select (its userSelect stays "auto"); the page sets both
const userSelect = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return ''; const c = getComputedStyle(e); return c.webkitUserSelect || c.userSelect; }, sel);
/** a game of today with its first (shortest) word found; route: Playwright routes for the gloss files */
async function glossGame(o = {}) {
	// a route doesn't see what the service worker fetches: once it controls the page, the files would
	// come anyway, depending on which is first. So no worker where a route takes files away
	const r = await open({ ctx: { colorScheme: o.scheme || 'light', isMobile: true, hasTouch: true, ...(o.viewport && { viewport: o.viewport }), ...(o.route && { serviceWorkers: 'block' }) }, state: stateWith(), init: TOUCH, route: o.route });
	await r.page.click('#pausecard');
	const st = await W(r.page);
	const words = Object.entries(st.targets).sort((a, b) => a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1));
	await drag(r.page, words[0][1].paths[0]);
	await r.page.clock.runFor(100);
	return { ...r, words, w1: words[0][0] };
}
if (part('gloss')) {
	const { ctx, page, errors, reqs, words, w1 } = await glossGame();
	check(await glossDone(page), 'gloss: the files come', JSON.stringify(await glossOf(page)));
	const order = reqs.map(u => (/\/puzzles\/batch-/.test(u) ? 'b' : /\/puzzles\/gloss-/.test(u) ? 'g' : '')).join('');
	check(/^[^g]*b[^g]*g/.test(order) && order.lastIndexOf('b') < order.indexOf('g'), 'gloss: asked for only after every batch, so the first board never waits for them', order.replace(/(.)\1+/g, '$1…'));
	await page.click(`#chips [data-gloss="${w1}"]`);
	check(await vis(page, '#sheet .gloss') && (await txt(page, '#sheetTitle')) === w1 && (await W(page)).pausedBy === 'menu', `gloss: in play a tap on ${w1} opens the sheet, the clock paused`);
	// the game's clock as it stood when the sheet paused it; the page's time runs on in real time,
	// so a second may tick over between the close and the look: 1 s allowed, the 20 s not
	const t0 = await txt(page, '#ctime');
	const secs = t => t.split(':').reduce((a, x) => a * 60 + Number(x), 0);
	check((await page.$$eval('#sheet .gloss li', l => l.length)) > 0 && (await txt(page, '#sheet .gloss .src')).startsWith('Aus Wiktionary: ') && (await txt(page, '#sheet .src')).includes('CC BY-SA 4.0'), 'gloss: meanings and the source line');
	check(await userSelect(page, '#sheet .gloss li') === 'text', 'gloss: the explanation is selectable');
	await page.clock.runFor(20000);
	await page.click('[data-close]');
	check(!(await W(page)).pausedBy && secs(await txt(page, '#ctime')) - secs(t0) <= 1, 'gloss: closed, the game goes on; the open time didn\'t count', `${t0} -> ${await txt(page, '#ctime')}`);
	check(await userSelect(page, '#chips .chip') === 'none', 'gloss: chips stay not selectable');
	const hit = await page.$eval('#chips .chip', e => { const b = e.getBoundingClientRect(), a = getComputedStyle(e, '::after'); return b.height + parseFloat(a.top) * -1 + parseFloat(a.bottom) * -1; });
	check(hit >= 36, 'gloss: a chip\'s hit area is at least 36 px high', hit.toFixed(1));
	for (const [w, t] of words) if (!(await W(page)).found.includes(w) && !(await W(page)).solved) await drag(page, t.paths[0]);
	await page.waitForTimeout(1100);
	check(await vis(page, '#end'), 'gloss: solved');
	const [a, b] = await page.$$eval('#eFound [data-gloss]', c => c.slice(0, 2).map(x => x.dataset.gloss));
	await page.click(`#eFound [data-gloss="${a}"]`);
	const after = () => page.evaluate(() => { const c = document.querySelector('.gcard'); return c ? `${c.previousElementSibling && c.previousElementSibling.id}:${c.dataset.word}` : ''; });
	check(await after() === `eFound:${a}` && (await page.$$eval('#eFound .sel', x => x.map(e => e.dataset.gloss).join())) === a, `gloss: after the solve a tap on ${a} opens the card under the chips`);
	check(await userSelect(page, '.gcard li') === 'text', 'gloss: the card\'s text is selectable');
	await page.click(`#eFound [data-gloss="${b}"]`);
	check(await after() === `eFound:${b}` && (await page.$$eval('.gcard', x => x.length)) === 1 && (await page.$$eval('#eFound .sel', x => x.map(e => e.dataset.gloss).join())) === b, 'gloss: another chip moves the card');
	await page.click(`#eFound [data-gloss="${b}"]`);
	check(await after() === '' && !(await page.$('#eFound .sel')), 'gloss: a second tap closes it');
	if (await page.evaluate(() => document.getElementById('eDet').hidden)) await page.click('#bDetails');
	const xw = await page.$$eval('#eBonus .xw', x => x.map(e => e.dataset.gloss));
	if (xw.length) {
		await page.click(`#eBonus [data-gloss="${xw.at(-1)}"]`);
		check((await page.evaluate(() => { const c = document.querySelector('.gcard'); return c && c.previousElementSibling.matches('#eBonus .wl'); })), 'gloss: Details\' Extrawörter explain too, the grey ones as well');
		await page.click(`#eBonus [data-gloss="${xw.at(-1)}"]`);
	} else check(false, 'gloss: the day has Extrawörter to tap');
	check(!errors.length && await sideways(page) <= 0, 'gloss: no errors, nothing sideways', errors.join(' | '));
	await ctx.close();
	// looks: the sheet and the card at 402 and 1280, light and dark
	for (const scheme of ['light', 'dark']) for (const width of [402, 1280]) {
		const o = await glossGame({ scheme, viewport: { width, height: width > 800 ? 900 : 874 } });
		await glossDone(o.page);
		await o.page.click(`#chips [data-gloss="${o.w1}"]`);
		const sh = await box(o.page, '#sheet');
		check(sh && sh.b <= (width > 800 ? 900 : 874) + 0.5 && sh.x >= -0.5 && await sideways(o.page) <= 0, `gloss looks: the sheet fits, ${width} ${scheme}`);
		await shot(o.page, { path: `${SHOTS}/gloss-sheet-${width}-${scheme}.png` });
		await o.page.click('[data-close]');
		for (const [w, t] of o.words) if (!(await W(o.page)).found.includes(w) && !(await W(o.page)).solved) await drag(o.page, t.paths[0]);
		await o.page.waitForTimeout(1100);
		await o.page.click(`#eFound [data-gloss="${o.w1}"]`);
		const c = await box(o.page, '.gcard'), f = await box(o.page, '#eFound'), nx = await box(o.page, '#eFound ~ :not(.gcard):not([hidden])');
		check(c && f && c.y >= f.b - 0.5 && (!nx || nx.y >= c.b - 0.5) && await sideways(o.page) <= 0, `gloss looks: the card sits under the chips, overlapping nothing, ${width} ${scheme}`);
		await shot(o.page, { path: `${SHOTS}/gloss-card-${width}-${scheme}.png`, fullPage: true });
		check(!o.errors.length, `gloss looks: no errors, ${width} ${scheme}`, o.errors.join(' | '));
		await o.ctx.close();
	}
	// the files fail: the chips still answer, "not loaded"; a word the dictionary lacks says so
	{
		const o = await glossGame({ route: [['**/puzzles/gloss-*.json', r => r.abort()]] });
		await o.page.clock.runFor(1000);
		await o.page.click(`#chips [data-gloss="${o.w1}"]`);
		check((await txt(o.page, '#sheet .gloss')) === 'Die Erklärungen sind noch nicht geladen.', 'gloss: without the files "noch nicht geladen", the game goes on');
		await o.page.click('[data-close]');
		check(!(await W(o.page)).pausedBy, 'gloss: without the files, closing resumes');
		await o.ctx.close();
	}
	{
		const none = async route => {
			const r = await route.fetch(), j = await r.json();
			for (const k of Object.keys(j.words)) j.words[k] = null;
			await route.fulfill({ response: r, json: j });
		};
		const o = await glossGame({ route: [['**/puzzles/gloss-*.json', none]] });
		await glossDone(o.page);
		await o.page.click(`#chips [data-gloss="${o.w1}"]`);
		check((await txt(o.page, '#sheet .gloss')) === 'Für dieses Wort steht nichts im Wörterbuch.', 'gloss: a word without an explanation says so');
		await o.ctx.close();
	}
}

// ---------- backup into an empty browser (done means 6); Undo ----------
async function importInto(page, file) {
	await page.click('.hdr [data-open="settings"]');
	const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.sheet [data-act="import"]')]);
	await chooser.setFiles(file);
	await page.waitForTimeout(300);
}
if (backupFile) {
	const { ctx, page, errors } = await open({ ctx: { colorScheme: 'dark' }, state: stateWith() });
	const fileJson = JSON.parse(readFileSync(backupFile, 'utf8'));
	await importInto(page, backupFile);
	check(await vis(page, '#toast [data-act="toast"]') && (await txt(page, '#toast')).includes('Rückgängig'), 'backup: the toast offers Undo');
	await page.click('#toast [data-act="toast"]');
	const st0 = await page.evaluate(() => window.__wortnetz.state());
	check(Object.keys(st0.solves).length === 0 && st0.settings.hideTime === false, 'backup: Undo takes the import back');
	await page.waitForTimeout(3100);
	await importInto(page, backupFile);
	const st = await page.evaluate(() => window.__wortnetz.state());
	const solves = Object.values(st.solves).sort((a, b) => (a.at < b.at ? -1 : 1));
	check(JSON.stringify(solves) === JSON.stringify(fileJson.solves), 'backup: import into an empty browser: the same solves');
	check(st.settings.hideTime === true && st.settings.fileName === 'mein-netz-{date}' && !('vibration' in st.settings), 'backup: … and the same settings');
	check(await view(page) === 'end', 'backup: the imported solve of today shows its end screen');
	const tiles = await page.$$eval('#eTiles .v', v => v.map(x => x.textContent));
	check(tiles[2] === '1', 'backup: … with the same streak', tiles.join(','));
	check(!errors.length, 'backup: no errors in the console', errors.join(' | '));
	await ctx.close();
	// storage full: the import is undone at once and says so, so no later save fails unseen
	{
		const { ctx, page } = await open({ ctx: { colorScheme: 'light' }, state: stateWith() });
		const before = await page.evaluate(() => localStorage.getItem('wortnetz.state'));
		const filled = await page.evaluate(() => {
			// as much filler as the browser takes, to the last character
			let lo = 0, hi = 16 << 20;
			while (lo < hi) {
				const mid = (lo + hi + 1) >> 1;
				try { localStorage.setItem('ui-check.filler', 'x'.repeat(mid)); lo = mid; } catch { hi = mid - 1; }
			}
			localStorage.setItem('ui-check.filler', 'x'.repeat(lo));
			return lo;
		});
		await importInto(page, backupFile);
		const toastText = await txt(page, '#toast');
		const st = await page.evaluate(() => window.__wortnetz.state());
		check(toastText.includes('Zu groß für den Speicher dieses Browsers, nicht importiert.'), 'backup: storage full: the import says so', `${filled} filler; ${toastText}`);
		check(Object.keys(st.solves).length === 0 && (await page.evaluate(() => localStorage.getItem('wortnetz.state'))) === before, 'backup: storage full: nothing of the file stays, in the page or in storage');
		await ctx.close();
	}
}
// a real backup (BACKUP=): the same solves, streak and factor after the import as in the file
if (process.env.BACKUP) {
	const text = readFileSync(process.env.BACKUP, 'utf8');
	const b = rec.readBackup(text);
	const want = rec.emptyState(); rec.mergeBackup(want, b);
	const newest = b.solves.map(s => s.date).filter(Boolean).sort().at(-1);
	const day = process.env.BACKUP_DAY || newest;
	const s = rec.stats(want);
	const { ctx, page, errors } = await open({ ctx: { colorScheme: 'light', isMobile: true, hasTouch: true }, state: stateWith(), time: at(day) });
	await importInto(page, process.env.BACKUP);
	const got = await page.evaluate(() => window.__wortnetz.state());
	check(JSON.stringify(Object.keys(got.solves).sort()) === JSON.stringify(Object.keys(want.solves).sort()), `real backup: the same ${Object.keys(want.solves).length} solves`);
	check(JSON.stringify(rec.factorNow(got)) === JSON.stringify(rec.factorNow(want)), 'real backup: the same factor', JSON.stringify(rec.factorNow(want)));
	await page.click('[data-open="archive"]:visible');
	const solvedDays = await page.$$eval('.day', d => d.filter(x => x.querySelector('.ok')).length);
	check(solvedDays === Object.values(want.solves).filter(x => x.date && x.date <= day && DAYS.has(x.date) && DAYS.get(x.date).id === x.puzzle).length, 'real backup: the archive shows them solved', String(solvedDays));
	await page.click('[data-close]');
	if (await view(page) === 'end') {
		const tiles = await page.$$eval('#eTiles .v', v => v.map(x => x.textContent));
		check(tiles[2] === String(streak(s.onTime, day)), `real backup: streak ${streak(s.onTime, day)} on ${day}`, tiles.join(','));
		await shot(page, { path: `${SHOTS}/real-backup-end.png`, fullPage: true });
	} else {
		// a whole real game on a new board, on top of the imported solves: drag, tap, hint,
		// rotate, pause, an Extrawort; the streak goes on; the debug report without errors
		let st = await W(page);
		const words = Object.entries(st.targets);
		const bp = bonusPath(st);
		if (bp) await drag(page, bp.p);
		await page.click('#bHint');
		await tapPath(page, words[0][1].paths[0]);
		await page.click('#bRotate');
		await page.waitForTimeout(400);
		await page.click('#clock');
		await page.click('#pausecard');
		for (const [, t] of words.slice(1)) if (!(await W(page)).solved) await drag(page, t.paths[0]);
		await page.waitForTimeout(1100);
		st = await W(page);
		const tiles = await page.$$eval('#eTiles .v', v => v.map(x => x.textContent));
		const streakNow = streak(new Set([...s.onTime, day]), day);
		check(await view(page) === 'end' && st.solved && (!bp || st.bonus.includes(bp.w)) && tiles[2] === String(streakNow), `real backup: a whole game on ${day} played through, streak ${streakNow}`, tiles.join(','));
		const f = rec.factorNow(await page.evaluate(() => window.__wortnetz.state()));
		check(f.n === Math.min(10, rec.factorNow(want).n + 1), 'real backup: the factor takes the new solve', JSON.stringify(f));
		await shot(page, { path: `${SHOTS}/real-game-end.png`, fullPage: true });
		await page.click('.hdr [data-open="settings"]');
		const [dr] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act="debug"]')]);
		const rf = `${SHOTS}/real-${dr.suggestedFilename()}`;
		await dr.saveAs(rf);
		const rep = JSON.parse(readFileSync(rf, 'utf8'));
		check(rep.errors.length === 0 && rep.solves.length === Object.keys(want.solves).length + 1, 'real backup: the debug report: no errors, every solve', `${rep.errors.length} errors, ${rep.solves.length} solves`);
	}
	check(!errors.length, 'real backup: no errors', errors.join(' | '));
	await ctx.close();
}

// ---------- the first run (done means 7) ----------
if (part('intro')) {
	{
		// iPhone, Safari: the Home Screen step, then the example by drag and by tap
		const { ctx, page, errors } = await open({ ctx: { userAgent: IPHONE, isMobile: true, hasTouch: true } });
		check(await view(page) === 'intro' && (await page.evaluate(() => document.getElementById('intro').textContent.includes('Zuerst auf den Home-Bildschirm'))), 'first run: iPhone Safari: the Home Screen step first');
		check((await txt(page, '#intro ol')).includes('⋯') && (await txt(page, '#intro ol')).includes('unten'), 'first run: iPhone: "⋯" and Teilen, at the bottom');
		check(!(await vis(page, '.hdr [data-open="settings"]')) && !(await vis(page, '#gbar')), 'first run: no gear, no game bar');
		await page.click('[data-intro="play"]');
		check(await vis(page, '#bSkip') && (await txt(page, '.guide')).startsWith('Zieh den Finger von W bis T.'), 'first run: the example: the guide, "Überspringen"');
		const E = { WORT: [0, 1, 2, 3], NETZ: [7, 6, 5, 4], ORTE: [1, 2, 3, 6], ORTEN: [1, 2, 3, 6, 7], WORTNETZ: [0, 1, 2, 3, 7, 6, 5, 4] };
		await drag(page, E.WORT, true);
		check((await page.evaluate(() => window.__wortnetz.intro().game().found)).includes('WORT') && (await txt(page, '.guide')).includes('Das W bleibt'), 'first run: WORT by drag');
		await tapPath(page, E.NETZ, true);
		check((await page.evaluate(() => window.__wortnetz.intro().game().found)).includes('NETZ'), 'first run: NETZ by tap, the Z again to send');
		await drag(page, E.ORTE, true);
		check((await page.evaluate(() => window.__wortnetz.intro().game().bonus)).includes('ORTE') && (await txt(page, '.guide')).includes('Extrawort'), 'first run: ORTE: an Extrawort');
		await drag(page, E.ORTEN, true);
		check((await txt(page, '.guide')).includes('schräge Linie ist weg'), 'first run: ORTEN: the slanted line goes');
		await shot(page, { path: `${SHOTS}/intro-playing-390.png` });
		await drag(page, E.WORTNETZ, true);
		await page.waitForTimeout(1400);
		check((await txt(page, '#intro')).includes('Geschafft!') && await vis(page, '[data-intro="done"]'), 'first run: solved: "Geschafft!" and the tips');
		await shot(page, { path: `${SHOTS}/intro-done-390.png`, fullPage: true });
		await page.click('[data-intro="done"]');
		check(await view(page) === 'play' && (await W(page)).date === TODAY && (await vis(page, '.hdr [data-open="settings"]')), 'first run: "Zum heutigen Rätsel" opens today\'s puzzle');
		check(!!(await page.evaluate(() => window.__wortnetz.state().intro)), 'first run: done, remembered');
		await page.reload();
		await ready(page);
		check(await view(page) === 'play', 'first run: once per fresh storage: not again after a reload');
		// "So geht's" plays it again; the running game waits, paused, and goes on afterwards
		const words = Object.entries((await W(page)).targets);
		await page.click('#pausecard');
		await drag(page, words[0][1].paths[0]);
		await page.click('.hdr [data-open="help"]');
		await page.click('[data-act="example"]');
		check(await view(page) === 'intro' && (await W(page)).pausedBy === 'menu' && (await txt(page, '.guide')).startsWith('Zieh'), '"So geht\'s": the example again, the game paused');
		await page.click('#bSkip');
		check(await view(page) === 'play' && !(await W(page)).pausedBy && (await W(page)).found.length === 1, '"So geht\'s": back, the game goes on where it was');
		check(!errors.length, 'first run: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
	{
		// from the Home Screen: no step, straight to the example
		const { ctx, page } = await open({ ctx: { userAgent: IPHONE, isMobile: true, hasTouch: true }, init: () => Object.defineProperty(navigator, 'standalone', { get: () => true }) });
		check(await view(page) === 'intro' && await vis(page, '.guide') && !(await txt(page, '#intro')).includes('Home-Bildschirm'), 'first run: from the Home Screen: no step, the example');
		await ctx.close();
	}
	{
		// an iPad (iPadOS: a Mac's user agent with a touch screen): the step, Share at the top
		const { ctx, page } = await open({ ctx: { userAgent: IPAD, viewport: { width: 820, height: 1180 }, hasTouch: true }, init: () => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }) });
		check(await view(page) === 'intro' && (await txt(page, '#intro ol')).includes('oben'), 'first run: iPad: the step, Teilen at the top');
		await ctx.close();
	}
	{
		// a desktop: no step; "Überspringen" goes to today's puzzle and counts as done
		const { ctx, page } = await open({ ctx: { viewport: { width: 1280, height: 800 } } });
		check(await view(page) === 'intro' && await vis(page, '.guide'), 'first run: a desktop: no step, the example');
		await page.click('#bSkip');
		check(await view(page) === 'play' && !!(await page.evaluate(() => window.__wortnetz.state().intro)), 'first run: "Überspringen": today\'s puzzle, done');
		await ctx.close();
	}
	{
		// a browser that played 0.1 (solves, no first-run mark): no first run
		const st = JSON.parse(stateWith(['2026-11-19'])); st.intro = null;
		const { ctx, page } = await open({ state: JSON.stringify(st) });
		check(await view(page) === 'play' && (await W(page)).date === TODAY, 'first run: not for a browser that played before');
		await ctx.close();
	}
}

// ---------- the boards run out (done means 8) ----------
if (part('runout')) {
	const soon = addDays(LAST, -30), quiet = addDays(LAST, -31), after = addDays(LAST, 1);
	let o = await open({ time: at(quiet), state: stateWith([quiet]) });
	check(await view(o.page) === 'end' && !(await vis(o.page, '#eSoon')), `run-out: ${quiet}, 31 days before the end: no notice`);
	await o.ctx.close();
	o = await open({ time: at(soon), state: stateWith([soon]) });
	check(await vis(o.page, '#eSoon') && (await txt(o.page, '#eSoon')) === `Neue Rätsel kommen bald. Die jetzigen reichen bis zum ${+LAST.slice(8)}.${+LAST.slice(5, 7)}.${LAST.slice(0, 4)}.`, `run-out: ${soon}, 30 days before: the quiet line on the end screen`, await txt(o.page, '#eSoon'));
	await o.page.click('#end [data-open="archive"]');
	check((await txt(o.page, '.sheet')).includes('Neue Rätsel kommen bald'), 'run-out: … and in the archive');
	await shot(o.page, { path: `${SHOTS}/runout-soon-390.png`, fullPage: true });
	await o.ctx.close();
	o = await open({ time: at(after), state: stateWith() });
	check(await view(o.page) === 'over' && (await txt(o.page, '#over')).includes('Alle Rätsel gespielt'), `run-out: ${after}, after the last day: the message instead of the board`);
	await shot(o.page, { path: `${SHOTS}/runout-over-390.png` });
	await o.page.click('#over [data-open="archive"]');
	const days = await o.page.$$eval('.day', b => b.map(x => x.dataset.day));
	check(days[0] === LAST && days.length === DAYS.size, 'run-out: the archive still opens, every day in it', `${days.length}`);
	await o.page.click(`[data-day="${LAST}"]`);
	check(await view(o.page) === 'play' && (await W(o.page)).date === LAST, 'run-out: an archive day plays');
	check(!o.errors.length, 'run-out: no errors', o.errors.join(' | '));
	await o.ctx.close();
}

// ---------- offline and updates (done means 9): releases as git archive makes them ----------
const BUILDS = join(tmpdir(), 'wortnetz-builds');
function build(commit) {
	const dir = join(BUILDS, commit);
	for (const f of ['index.html', 'app.css', 'icon.svg', 'manifest.json', 'config.json', 'sw.js', 'icons', 'src', 'vendor', 'puzzles']) cpSync(join(REPO, f), join(dir, f), { recursive: true });
	for (const f of ['sw.js', 'src/build.js']) writeFileSync(join(dir, f), readFileSync(join(dir, f), 'utf8').replace('$Format:%h$', commit).replace('$Format:%cs$', '2026-11-20'));
	writeFileSync(join(dir, 'app.css'), `${readFileSync(join(dir, 'app.css'), 'utf8')}\n/* build ${commit} */\n`);
	return dir;
}
const swReady = page => page.waitForFunction(() => navigator.serviceWorker.controller && navigator.serviceWorker.controller.state === 'activated', null, { timeout: 15000 }).then(() => true, () => false);
const css = page => page.evaluate(() => fetch('app.css').then(r => r.text()).then(t => (t.match(/build (\w+)/) || [])[1]));
const cacheNames = page => page.evaluate(() => caches.keys());
const versionLine = async page => { await page.click('.hdr [data-open="help"]'); const v = await txt(page, '#sheet .ver'); await page.click('[data-close]'); return v; };
/** a release waits (polled from here: waitForFunction takes a returned promise for a yes), its
 * script URL ending in end when given */
async function waiting(page, end = '') {
	for (const until = Date.now() + 15000; Date.now() < until; await page.waitForTimeout(200)) {
		if (await page.evaluate(e => navigator.serviceWorker.getRegistration().then(r => !!(r && r.waiting && r.waiting.scriptURL.endsWith(e))), end)) return true;
	}
	return false;
}
const askUpdate = page => page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
// ---------- what storage holds or refuses: a stored game that can't go on, a save refused ----------
if (part('storage')) {
	const day = DAYS.get(TODAY);
	const started = '2026-11-27T08:00:00.000Z';
	const t = Object.keys(day.targets);
	const plant = snap => stateWith([], { current: { [day.id]: snap } });
	const kept = page => page.evaluate(id => (JSON.parse(localStorage.getItem('wortnetz.state')).current || {})[id] || null, day.id);
	const logged = page => page.evaluate(() => localStorage.getItem('wortnetz.errors') || '');
	{
		// junk in the fields: the game resumes with what holds, the rest dropped
		const { ctx, page, errors } = await open({ state: plant({ startedAt: started, run: 30000, found: [t[0], 'NICHTDA'], foundAt: { [t[0]]: 5000 }, bonus: [], hints: 9, events: 5, pausedBy: null }) });
		const st = await W(page);
		check(await view(page) === 'play' && st && st.startedAt === started && JSON.stringify(st.found) === JSON.stringify([t[0]]) && st.hints === 0 && Array.isArray(st.events) && st.pausedBy === 'reload', 'storage: a stored game with junk resumes, paused, with only what holds', st && JSON.stringify({ found: st.found, hints: st.hints }));
		check(!errors.length, 'storage: … without errors', errors.join(' | '));
		await ctx.close();
	}
	for (const [what, snap] of [['solved', { startedAt: started, solved: true }], ['nothing left to find', { startedAt: started, found: t }], ['no start time', { startedAt: '1', events: 5 }]]) {
		const { ctx, page, errors } = await open({ state: plant(snap) });
		const st = await W(page);
		check(await view(page) === 'play' && st && !st.startedAt && st.found.length === 0 && !(await kept(page)) && (await logged(page)).includes('restore'), `storage: a stored game that can't go on (${what}): dropped, logged, the board opens fresh`);
		check(!errors.length, `storage: … (${what}) without errors`, errors.join(' | '));
		await ctx.close();
	}
	{
		// a save the browser refuses: told once, again only after a save worked in between
		const SAY = 'Nicht gespeichert: Der Browser nimmt nichts mehr an. Einstellungen, Backup, Exportieren sichert deine Lösungen.';
		const { ctx, page } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
		const fill = () => page.evaluate(() => {
			let lo = 0, hi = 16 << 20;
			localStorage.removeItem('ui-check.filler');
			while (lo < hi) {
				const mid = (lo + hi + 1) >> 1;
				try { localStorage.setItem('ui-check.filler', 'x'.repeat(mid)); lo = mid; } catch { hi = mid - 1; }
			}
			localStorage.setItem('ui-check.filler', 'x'.repeat(lo));
		});
		const shown = async () => { const v = await vis(page, '#toast'), x = await txt(page, '#toast'); await page.evaluate(() => { document.getElementById('toast').hidden = true; }); return v ? x : ''; };
		const words = Object.values(day.targets);
		await page.evaluate(() => { document.getElementById('toast').hidden = true; });
		await fill();
		await drag(page, words[0].paths[0]);
		const first = await shown();
		check(first === SAY && await page.evaluate(() => document.getElementById('toast').classList.contains('warn')), 'storage: a refused save shows the warning', first);
		await drag(page, words[1].paths[0]);
		check(await shown() === '', 'storage: the next refused save shows nothing');
		await page.evaluate(() => localStorage.removeItem('ui-check.filler'));
		await drag(page, words[2].paths[0]);
		check(await shown() === '' && (await kept(page)), 'storage: room again: the save works, no warning');
		await fill();
		await drag(page, words[3].paths[0]);
		check(await shown() === SAY, 'storage: full again: the warning once more');
		await ctx.close();
	}
}

if (part('offline')) {
	rmSync(BUILDS, { recursive: true, force: true });
	const A = build('aaaaaaa'), B = build('bbbbbbb'), C = build('ccccccc');
	ROOT = A;
	const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
	check(await swReady(page), 'offline: the worker controls the page after one load');
	const keys = await page.evaluate(() => caches.open('wortnetz-aaaaaaa').then(c => c.keys()).then(k => k.map(r => new URL(r.url).pathname)));
	const want = index.batches.map(b => `/wortnetz/puzzles/${b.file}`);
	check(want.every(k => keys.includes(k)) && keys.includes('/wortnetz/src/ui/app.js') && keys.includes('/wortnetz/index.html'), `offline: every batch and file in the release's cache (${keys.length})`);
	await ctx.setOffline(true);
	await page.reload();
	await ready(page);
	check(await view(page) === 'play' && (await W(page)).date === TODAY, 'offline: with the network off the page opens today\'s puzzle');
	// the page's look at the server's release gets no answer: no error, it goes on without it
	await page.waitForTimeout(500);
	const offLog = await page.evaluate(() => localStorage.getItem('wortnetz.errors') || '');
	check(offLog === '' || offLog === '[]', 'offline: … and the error log stays empty', offLog);
	await page.click('.gbar [data-open="archive"]');
	await page.click('[data-day="2026-11-19"]');
	check((await W(page)).date === '2026-11-19', 'offline: … and a day of the first batch from the archive');
	await page.click('.gbar [data-open="archive"]');
	await page.click(`[data-day="${TODAY}"]`);
	await ctx.setOffline(false);
	// a game runs; a new release comes
	const words = Object.entries((await W(page)).targets);
	await page.click('#pausecard');
	await drag(page, words[0][1].paths[0]);
	ROOT = B;
	await askUpdate(page);
	check(await waiting(page), 'update: the new release installs and waits');
	await page.waitForTimeout(300);
	check(!(await vis(page, '#toast')), 'update: no toast while a game runs');
	check(await css(page) === 'aaaaaaa', 'update: meanwhile every file still comes from the running release');
	for (const [, t] of words.slice(1)) if (!(await W(page)).solved) await drag(page, t.paths[0]);
	await page.waitForTimeout(1200);
	check(await view(page) === 'end' && await vis(page, '#toast [data-act="toast"]') && (await txt(page, '#toast')).includes('Neue Version da.') && (await txt(page, '#toast')).includes('Neu laden'), 'update: the game solved, the toast "Neue Version da." with "Neu laden"');
	await shot(page, { path: `${SHOTS}/update-toast-390.png` });
	await Promise.all([page.waitForEvent('load'), page.click('#toast [data-act="toast"]')]);
	await ready(page);
	check((await txt(page, '#toast')).includes('Neue Version geladen.'), '"Neu laden": then the toast "Neue Version geladen."', await txt(page, '#toast'));
	check((await txt(page, '#foot')).startsWith(`wortnetz · Version ${VERSION} · bbbbbbb · Quellcode (GPLv3)`), 'the foot of the page: version, commit, source, licence (as xxl-scorer)', await txt(page, '#foot'));
	check(await page.getAttribute('#foot a', 'href') === `https://github.com/alanceil42/wortnetz/releases/tag/v${VERSION}`, 'the foot: the version links to its release', await page.getAttribute('#foot a', 'href'));
	check(await css(page) === 'bbbbbbb' && (await versionLine(page)).includes('bbbbbbb'), '"Neu laden": the new release, page and files');
	check(JSON.stringify(await cacheNames(page)) === '["wortnetz-bbbbbbb"]', '"Neu laden": the old release\'s cache is gone', JSON.stringify(await cacheNames(page)));
	check(Object.keys(await page.evaluate(() => window.__wortnetz.state().solves)).length === 1, 'update: the solve is kept');
	// ignored: the next start takes it. A start is the app opened again after it was closed (the
	// page gone); a mere reload may take it too (src/ui/update.js), Chromium doesn't always let it
	ROOT = C;
	await askUpdate(page);
	check(await waiting(page), 'update: another release waits');
	await page.close();
	await new Promise(r => setTimeout(r, 2000));	// closed for a moment, as an app between two days
	const page2 = await ctx.newPage();
	page2.on('pageerror', e => errors.push(`pageerror ${e.message}`));
	await page2.goto(BASE);
	await ready(page2);
	const next = { css: await css(page2), ver: await versionLine(page2), caches: await cacheNames(page2) };
	check(next.css === 'ccccccc' && next.ver.includes('ccccccc') && JSON.stringify(next.caches) === '["wortnetz-ccccccc"]', 'update: ignored, the next start takes it, all of it', JSON.stringify(next));
	check(Object.keys(await page2.evaluate(() => window.__wortnetz.state().solves)).length === 1 && await view(page2) === 'end', 'update: … with the solve, on its end screen');
	check((await txt(page2, '#toast')).includes('Neue Version geladen.'), 'update: … and says "Neue Version geladen."');
	// a release found while the page is still starting (a reload on an iPhone):
	// it takes over without flashing "Neue Version da." first
	await page2.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
		const t = document.getElementById('toast');
		new MutationObserver(() => { if (!t.hidden) sessionStorage.setItem('toasts', `${sessionStorage.getItem('toasts') || ''}|${t.textContent}`); }).observe(t, { attributes: true, childList: true, subtree: true });
	}));
	await page2.waitForTimeout(3500);
	ROOT = build('ddddddd');
	await page2.reload();
	await page2.waitForTimeout(6000);
	await ready(page2);
	const toasts = await page2.evaluate(() => sessionStorage.getItem('toasts') || '');
	check(!toasts.includes('Neue Version da.'), 'update: found at the start, no "Neue Version da." flash', toasts);
	const took = await css(page2);
	check(took === 'ddddddd' ? toasts.includes('Neue Version geladen.') : took === 'ccccccc', `update: found at the start, ${took === 'ddddddd' ? 'it took over and said so' : 'held back by Chromium, the old release whole'}`, `${took} ${toasts}`);
	check(!errors.length, 'offline and updates: no errors in the console', errors.join(' | '));
	await ctx.close();
	// "Neue Version laden" in Einstellungen: the newest already, offline, a new one during a game
	{
		ROOT = build('eeeeeee');
		const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
		check(await swReady(page), 'load new: the worker controls the page');
		const words = Object.entries((await W(page)).targets);
		await page.click('#pausecard');
		await drag(page, words[0][1].paths[0]);
		const before = await W(page);
		await page.click('.hdr [data-open="settings"]');
		check(await txt(page, '#sVer') === `Version ${VERSION} · eeeeeee`, 'load new: Einstellungen, Version: the version and the commit', await txt(page, '#sVer'));
		const said = t => page.waitForFunction(x => document.getElementById('sUpd').textContent === x, t, { timeout: 15000 }).then(() => true, () => false);
		await page.click('[data-act="update"]');
		check(await said('Das ist die neueste Version.'), 'load new: nothing newer: "Das ist die neueste Version."', await txt(page, '#sUpd'));
		await page.evaluate(() => { document.getElementById('toast').hidden = true; });
		await shot(page, { path: `${SHOTS}/update-button-390.png` });
		// the server doesn't answer with a worker (Chromium's offline mode doesn't reach the
		// worker's update fetch; a missing sw.js fails it the same way)
		ROOT = join(BUILDS, 'gone');
		await page.click('[data-act="update"]');
		check(await said('Keine Verbindung. Später noch einmal.'), 'load new: no answer from the server: "Keine Verbindung."', await txt(page, '#sUpd'));
		// the browser compares its old copy of sw.js while the server has a new release (Safari did),
		// and a register() under a new URL brings nothing either: not "the newest" but "lädt nicht"
		ROOT = build('fffffff');
		STALE = true;
		await page.evaluate(() => { const C = ServiceWorkerContainer.prototype; C.realRegister = C.register; C.register = function () { return this.getRegistration(); }; });
		await page.click('[data-act="update"]');
		check(await said('Die neue Version lädt nicht. Später noch einmal.'), 'load new: the server has a new release, the browser installs nothing: "lädt nicht", never "neueste"', await txt(page, '#sUpd'));
		check((await page.evaluate(() => localStorage.getItem('wortnetz.errors') || '')).includes('the server has fffffff, the browser installs nothing'), 'load new: … and the error log says so');
		// a new release reported a moment late: waited for, no nudge
		STALE = false;
		await page.evaluate(() => { ServiceWorkerContainer.prototype.register = ServiceWorkerContainer.prototype.realRegister; });
		await page.evaluate(() => { const P = ServiceWorkerRegistration.prototype; P.realUpdate = P.update; P.update = function () { setTimeout(() => P.realUpdate.call(this), 500); return Promise.resolve(this); }; });
		const loaded = await Promise.all([page.waitForEvent('load', { timeout: 45000 }), page.click('[data-act="update"]')]).then(() => true, () => false);
		check(loaded, 'load new: a new release during a game, reported late by the browser: the page reloads');
		await ready(page);
		const after = await W(page);
		check(await css(page) === 'fffffff' && (await versionLine(page)).includes('fffffff'), 'load new: … into the new release', await css(page));
		check(await view(page) === 'play' && after.startedAt === before.startedAt && JSON.stringify(after.found) === JSON.stringify(before.found) && !after.solved, 'load new: … the game goes on with its words and start', JSON.stringify({ b: before.found, a: after.found }));
		check((await txt(page, '#toast')).includes('Neue Version geladen.'), 'load new: … and says "Neue Version geladen."', await txt(page, '#toast'));
		check(JSON.stringify(await cacheNames(page)) === '["wortnetz-fffffff"]', 'load new: the old release\'s cache is gone', JSON.stringify(await cacheNames(page)));
		const script = () => page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => { const w = r.installing || r.waiting || r.active; return w && w.scriptURL.replace(/^.*\//, ''); }));
		check(await script() === 'sw.js', 'load new: … its worker still sw.js (no nudge when the release comes)', await script());
		// Safari's case: the browser's look never finds the new release; the nudge (sw.js?r=<release>)
		// does
		STALE = true;
		ROOT = build('1111111');
		await page.click('.hdr [data-open="settings"]');
		const nudged = await Promise.all([page.waitForEvent('load', { timeout: 45000 }), page.click('[data-act="update"]')]).then(() => true, () => false);
		check(nudged, 'load new: the browser\'s update() finds nothing, the server has a new release: the page reloads');
		await ready(page);
		check(await css(page) === '1111111' && await script() === 'sw.js?r=1111111', 'load new: … into the new release, its worker registered as sw.js?r=1111111', `${await css(page)} ${await script()}`);
		check(JSON.stringify(await cacheNames(page)) === '["wortnetz-1111111"]', 'load new: … the old release\'s cache gone', JSON.stringify(await cacheNames(page)));
		// the next start registers the URL it has: nothing installs again
		await page.reload();
		await ready(page);
		await page.waitForTimeout(6000);
		check(await css(page) === '1111111' && await script() === 'sw.js?r=1111111' && !(await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!(r.installing || r.waiting)))), 'load new: the next start installs nothing anew', `${await script()}`);
		await page.click('.hdr [data-open="settings"]');
		const [dr] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act="debug"]')]);
		await dr.saveAs(`${SHOTS}/update-report.json`);
		const u = JSON.parse(readFileSync(`${SHOTS}/update-report.json`, 'utf8')).update;
		// WebKit's page sometimes never sees the last step after a takeover reload (the worker itself
		// says activated); the page's code doesn't depend on it, the report shows what the page sees
		check(u && u.page === '1111111' && u.server === '1111111' && u.script.endsWith('/sw.js?r=1111111') && JSON.stringify(u.releases) === '["wortnetz-1111111"]' && (/active activated/.test(u.workers) || (WEBKIT && /active activating/.test(u.workers))) && u.trace.some(t => t.includes('registered')) && u.trace.some(t => t.includes('check: server 1111111')), 'load new: the debug report names the page\'s release, the server\'s, the workers and their script, the caches, what was seen (the look at every start too)', JSON.stringify(u));
		await page.click('[data-close]');
		// at a start, the same: the page's look finds the server newer, the browser's nothing; the
		// nudge's release waits for the toast or the next start (Home Screen apps never press the button)
		ROOT = build('2222222');
		await page.reload();
		await ready(page);
		check(await waiting(page, 'sw.js?r=2222222'), 'start: the browser\'s update() finds nothing, the server is newer: the nudge installs it', await script());
		check(!errors.length, 'load new: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
	ROOT = REPO;
	STALE = false;
}

// ---------- the Berlin date at midnight; before the first day ----------
if (part('dates')) {
	const { ctx, page } = await open({ time: new Date('2026-11-26T23:30:00Z'), state: stateWith() });	// 00:30 in Berlin
	check((await W(page)).date === '2026-11-27', 'play: 00:30 in Berlin is already the next puzzle (UTC still says the 26th)');
	await ctx.close();
	const b = await open({ time: new Date('2026-11-18T12:00:00Z'), state: stateWith() });
	check((await txt(b.page, '#msg')).includes('Das erste Rätsel kommt am 19.11.'), 'play: before the first day the page says when it starts');
	await b.ctx.close();
}

// ---------- Kopfnüsse: the card after today's solve, one solved, its end screen, the Archiv list ----------
if (part('kopfnuss')) {
	// an archive day's end screen before today's solve: no card
	{
		const { ctx, page } = await open({ state: stateWith(['2026-11-26']) });
		await page.click('[data-open="archive"]');
		await page.click('[data-day="2026-11-26"]');
		await page.waitForTimeout(300);
		check(await W(page) === null && !(await vis(page, '#eKn')), 'kopfnuss: before today\'s solve no card, not even on a solved day\'s end');
		await ctx.close();
	}
	for (const [w, h] of [[402, 874], [1280, 900]]) for (const scheme of ['light', 'dark']) {
		const tag = `${w}-${scheme}`;
		const { ctx, page, errors } = await open({ ctx: { viewport: { width: w, height: h }, colorScheme: scheme }, state: stateWith(['2026-11-26', TODAY]) });
		await page.waitForFunction(() => !document.getElementById('eKn').hidden, null, { timeout: 5000 }).catch(() => {});
		check(await vis(page, '#eKn') && await txt(page, '#eKnNr') === 'Nr. 1' && await txt(page, '#bKn') === 'Kopfnuss spielen', `kopfnuss ${tag}: after today's solve the card offers Nr. 1`, await txt(page, '#eKn'));
		const streakTile = await txt(page, '#eTiles .st:nth-child(3)');
		await shot(page, { path: `${SHOTS}/kopfnuss-card-${tag}.png`, fullPage: true });
		await page.click('#bKn');
		await page.waitForFunction(() => window.__wortnetz.game() && window.__wortnetz.game().kopfnuss === 1, null, { timeout: 5000 }).catch(() => {});
		check(await txt(page, '#day') === 'Kopfnuss 1', `kopfnuss ${tag}: the card opens Nr. 1`, await txt(page, '#day'));
		await page.click('#pausecard');
		const G0 = await W(page);
		for (const t of Object.keys(G0.targets)) { await drag(page, G0.targets[t].paths[0]); if ((await W(page)).solved) break; }
		await page.waitForFunction(() => window.__wortnetz.view() === 'end', null, { timeout: 5000 }).catch(() => {});
		const st = await page.evaluate(() => window.__wortnetz.state());
		const s = Object.values(st.solves).find(x => x.kopfnuss === 1);
		check(!!s && !s.date && !s.onTime, `kopfnuss ${tag}: solved, kept with its number and no date`, JSON.stringify(s && { kopfnuss: s.kopfnuss, date: s.date }));
		check(await txt(page, '#day') === 'Kopfnuss 1' && await txt(page, '#eTiles .st:nth-child(3) .k') === 'Kopfnuss' && await txt(page, '#eTiles .st:nth-child(3) .v') === '1', `kopfnuss ${tag}: the end screen's header and the tile "Kopfnuss" 1`, await txt(page, '#eTiles'));
		check(await vis(page, '#eFound .chip.rare') && await vis(page, '#eRare') && (await txt(page, '#eRare')).startsWith('Seltenes Wort') && (await txt(page, '#eRare')).includes('Aus Wiktionary'), `kopfnuss ${tag}: the rare word outlined, its meaning open under the chips`, (await txt(page, '#eRare')).slice(0, 80));
		check(!(await vis(page, '#eKn')) && await page.evaluate(() => document.getElementById('bNext').dataset.kn) === '2', `kopfnuss ${tag}: Nächstes is Nr. 2, no card`);
		await shot(page, { path: `${SHOTS}/kopfnuss-end-${tag}.png`, fullPage: true });
		await page.click('#bNext');
		await page.waitForTimeout(300);
		check(await txt(page, '#day') === 'Kopfnuss 2', `kopfnuss ${tag}: solving it offers Nr. 2`);
		await page.click('#pausecard');	// started: kept unsolved, the card resumes it
		await page.click('[data-open="archive"]');
		check(await txt(page, '#sheet [data-kn="1"]') !== '' && (await txt(page, '#sheet h3.arch')) === 'Kopfnüsse', `kopfnuss ${tag}: the Archiv lists it under "Kopfnüsse"`);
		await page.evaluate(() => document.querySelector('#sheet [data-kn="1"]').scrollIntoView());
		await shot(page, { path: `${SHOTS}/kopfnuss-archiv-${tag}.png` });
		await page.click('#sheet [data-kn="1"]');
		await page.waitForTimeout(300);
		check(await txt(page, '#day') === 'Kopfnuss 1' && await page.evaluate(() => window.__wortnetz.view()) === 'end', `kopfnuss ${tag}: a tap in the list opens its end screen`);
		await page.click('#end [data-open="archive"]');
		await page.click(`[data-day="${TODAY}"]`);
		await page.waitForTimeout(300);
		check(await txt(page, '#eTiles .st:nth-child(3)') === streakTile, `kopfnuss ${tag}: the streak tile as before`, `${streakTile} / ${await txt(page, '#eTiles .st:nth-child(3)')}`);
		check(await vis(page, '#eKn') && await txt(page, '#bKn') === 'Weiterspielen' && await txt(page, '#eKnNr') === 'Nr. 2', `kopfnuss ${tag}: Nr. 2 started: the card says Weiterspielen`, await txt(page, '#eKn'));
		const over = await page.evaluate(() => { const els = [...document.querySelectorAll('#end > *:not([hidden])')].map(e => e.getBoundingClientRect()); return els.some((a, i) => els.some((b, j) => j > i && a.bottom > b.top + 1 && b.bottom > a.top + 1)); });
		check(!over, `kopfnuss ${tag}: nothing on the end screen overlaps`);
		check(!errors.length, `kopfnuss ${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}

	// one skip a day, in the header during play: at once, the next Kopfnuss opens, Rückgängig brings the
	// skipped one back as it was; then hidden until tomorrow; the skipped one in the Archiv
	const skipped = page => page.evaluate(() => ({ ...window.__wortnetz.state().skipped }));
	const knOpen = (page, nr) => page.waitForFunction(n => window.__wortnetz.game() && window.__wortnetz.game().kopfnuss === n, nr, { timeout: 5000 }).catch(() => {});
	for (const [w, h] of [[402, 874], [1280, 900]]) for (const scheme of ['light', 'dark']) {
		const tag = `${w}-${scheme}`;
		const { ctx, page, errors } = await open({ ctx: { viewport: { width: w, height: h }, colorScheme: scheme }, state: stateWith(['2026-11-26', TODAY]) });
		await page.waitForFunction(() => !document.getElementById('eKn').hidden, null, { timeout: 5000 }).catch(() => {});
		const streakTile = await txt(page, '#eTiles .st:nth-child(3)'), nSolves = () => page.evaluate(() => Object.keys(window.__wortnetz.state().solves).length), solved0 = await nSolves();
		check(!(await vis(page, '#bKnSkip')) && (await txt(page, '#eKn')).indexOf('Überspringen') < 0, `skip ${tag}: not on the card, not on the end screen`, await txt(page, '#eKn'));
		await page.click('#bKn');
		await knOpen(page, 1);
		await page.click('#pausecard');
		const G1 = await W(page), first = Object.keys(G1.targets)[0];
		await drag(page, G1.targets[first].paths[0]);
		check(await vis(page, '#bKnSkip') && await txt(page, '#bKnSkip') === 'Überspringen', `skip ${tag}: during play "Überspringen" in the header`);
		const hk = await boxes(page, '.hdr > button:not([hidden]), .name > *');
		const cut = await page.evaluate(() => { const d = document.getElementById('day'); return d.scrollWidth > d.clientWidth + 0.5; });
		check(!overlap(hk) && Math.max(...hk.map(b => b.r)) <= w + 0.5 && !cut, `skip ${tag}: the header with "Kopfnuss 1" (whole) and "Überspringen" fits`, overlap(hk));
		await shot(page, { path: `${SHOTS}/kopfnuss-skip-${tag}.png` });
		await page.click('#bKnSkip');
		await knOpen(page, 2);
		check(await vis(page, '#toast [data-act="toast"]') && (await txt(page, '#toast')) === 'Kopfnuss 1 übersprungen.Rückgängig', `skip ${tag}: at once, the toast "Kopfnuss 1 übersprungen." with Rückgängig`, await txt(page, '#toast'));
		check(await txt(page, '#day') === 'Kopfnuss 2' && !(await vis(page, '#bKnSkip')) && Object.keys(await skipped(page)).join() === '1', `skip ${tag}: Nr. 2 opens, no "Überspringen" (today's is used)`, await txt(page, '#day'));
		check(await nSolves() === solved0, `skip ${tag}: counts for nothing (Gelöst as before)`);
		await page.click('#toast [data-act="toast"]');
		await knOpen(page, 1);
		check(await txt(page, '#day') === 'Kopfnuss 1' && (await W(page)).found.includes(first) && await vis(page, '#bKnSkip') && !Object.keys(await skipped(page)).length, `skip ${tag}: Rückgängig: Nr. 1 back with its word, the skip back`);
		await page.click('#bKnSkip');
		await knOpen(page, 2);
		await page.evaluate(() => { document.getElementById('toast').hidden = true; });
		await page.click('#gbar [data-open="archive"]');
		await page.click(`[data-day="${TODAY}"]`);
		await page.waitForTimeout(300);
		check(await txt(page, '#eTiles .st:nth-child(3)') === streakTile && await txt(page, '#eKnNr') === 'Nr. 2', `skip ${tag}: today's end: the streak as before, the card offers Nr. 2`, await txt(page, '#eKn'));
		await page.reload();
		await ready(page);
		await page.waitForFunction(() => !document.getElementById('eKn').hidden, null, { timeout: 5000 }).catch(() => {});
		await page.click('#bKn');
		await knOpen(page, 2);
		check(await txt(page, '#day') === 'Kopfnuss 2' && !(await vis(page, '#bKnSkip')), `skip ${tag}: kept after a reload: Nr. 2, no "Überspringen" today`, await txt(page, '#day'));
		await page.click('#gbar [data-open="archive"]');
		check(await txt(page, '#sheet [data-kn="1"] small') === 'übersprungen', `skip ${tag}: the Archiv lists Nr. 1 as "übersprungen"`, await txt(page, '#sheet [data-kn="1"]'));
		await page.evaluate(() => document.querySelector('#sheet [data-kn="1"]').scrollIntoView());
		await shot(page, { path: `${SHOTS}/kopfnuss-skip-archiv-${tag}.png` });
		await page.click('#sheet [data-kn="1"]');
		await page.waitForFunction(() => window.__wortnetz.game() && window.__wortnetz.game().kopfnuss === 1, null, { timeout: 5000 }).catch(() => {});
		check(await txt(page, '#day') === 'Kopfnuss 1' && await page.evaluate(() => window.__wortnetz.view()) !== 'end' && !(await vis(page, '#bKnSkip')), `skip ${tag}: a tap plays it (no "Überspringen": skipped already)`, await txt(page, '#day'));
		await page.click('#pausecard');
		const G0 = await W(page);
		for (const t of Object.keys(G0.targets)) { await drag(page, G0.targets[t].paths[0]); if ((await W(page)).solved) break; }
		await page.waitForFunction(() => window.__wortnetz.view() === 'end', null, { timeout: 5000 }).catch(() => {});
		check(await page.evaluate(() => document.getElementById('bNext').dataset.kn) === '2', `skip ${tag}: solved from the Archiv, Nächstes is Nr. 2`);
		await page.click('#end [data-open="archive"]');
		check((await txt(page, '#sheet [data-kn="1"] small')).startsWith('gelöst'), `skip ${tag}: then the Archiv says gelöst`, await txt(page, '#sheet [data-kn="1"]'));
		check(!errors.length, `skip ${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}
	// larger text on a phone: "Kopfnuss 1" stays whole beside "Überspringen"
	for (const root of [23, 33]) {
		const { ctx, page, errors } = await open({ ctx: { viewport: { width: 390, height: 844 } }, root, state: stateWith(['2026-11-26', TODAY]) });
		await page.waitForFunction(() => !document.getElementById('eKn').hidden, null, { timeout: 5000 }).catch(() => {});
		await page.click('#bKn');
		await knOpen(page, 1);
		const hk = await boxes(page, '.hdr > button:not([hidden]), .name > *');
		const cut = await page.evaluate(() => { const d = document.getElementById('day'); return d.scrollWidth > d.clientWidth + 0.5; });
		check(await vis(page, '#bKnSkip') && !overlap(hk) && Math.max(...hk.map(b => b.r)) <= 390.5 && !cut, `skip text ${root}px: the header with "Kopfnuss 1" (whole) and "Überspringen" fits`, overlap(hk));
		if (root === 33) await shot(page, { path: `${SHOTS}/kopfnuss-skip-390-${root}.png` });
		check(!errors.length, `skip text ${root}px: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}
	// the next day in Berlin: the skip is back; one made at 00:30 Berlin (23:30 UTC) counts for that day
	{
		const next = '2026-11-28';
		const st = stateWith(['2026-11-26', TODAY, next], { skipped: { 1: `${TODAY}T20:00:00.000Z` } });
		const a = await open({ time: at(next), state: st });
		await a.page.waitForFunction(() => !document.getElementById('eKn').hidden, null, { timeout: 5000 }).catch(() => {});
		await a.page.click('#bKn');
		await knOpen(a.page, 2);
		check(await txt(a.page, '#day') === 'Kopfnuss 2' && await vis(a.page, '#bKnSkip'), 'skip: the next day "Überspringen" is back', await txt(a.page, '#day'));
		await a.ctx.close();
		const b = await open({ time: at(next), state: stateWith(['2026-11-26', TODAY, next], { skipped: { 1: `${TODAY}T23:30:00.000Z` } }) });
		await b.page.waitForFunction(() => !document.getElementById('eKn').hidden, null, { timeout: 5000 }).catch(() => {});
		await b.page.click('#bKn');
		await knOpen(b.page, 2);
		check(!(await vis(b.page, '#bKnSkip')), 'skip: one at 00:30 in Berlin is that day\'s');
		await b.ctx.close();
	}
	// only skipped ones left: the card says where they are, no buttons
	{
		const pool = JSON.parse(readFileSync(join(REPO, 'puzzles', index.batches.find(b => b.kopfnuss).kopfnuss), 'utf8'));
		const all = Object.fromEntries(pool.boards.map(b => [b.nr, '2026-11-20T10:00:00.000Z']));
		const { ctx, page, errors } = await open({ ctx: { viewport: { width: 402, height: 874 } }, state: stateWith(['2026-11-26', TODAY], { skipped: all }) });
		await page.waitForFunction(() => !document.getElementById('eKn').hidden, null, { timeout: 5000 }).catch(() => {});
		check(await txt(page, '#eKnText') === 'Die übrigen Kopfnüsse sind übersprungen. Im Archiv kannst du sie lösen.' && !(await vis(page, '#eKnBtns')) && await txt(page, '#eKnNr') === '', `skip: only skipped ones left (${pool.boards.length}): the card points to the Archiv, no buttons`, await txt(page, '#eKn'));
		await shot(page, { path: `${SHOTS}/kopfnuss-skip-rest-402.png`, fullPage: true });
		check(!errors.length, 'skip rest: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
}

await browser.close();
server.close();
writeFileSync(`${SHOTS}/result.txt`, `${n - fails} of ${n}\n`);
console.log(`\nui-check: ${n - fails} of ${n} ok`);
process.exit(fails);
