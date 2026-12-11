// The service worker (sw.js): it caches every file the page loads, so the game starts with
// no network; the list is checked here against index.html, the manifest and the module imports,
// since a file missing from it would only show offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = f => readFileSync(join(root, f), 'utf8');
const sw = read('sw.js');
const FILES = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));

/** every module the page imports, from src/ui/app.js down */
function imports(f, seen = new Set()) {
	if (seen.has(f)) return seen;
	seen.add(f);
	for (const m of read(f).matchAll(/^\s*import\s[^;]*?from\s+'([^']+)'/gm)) imports(normalize(join(dirname(f), m[1])), seen);
	return seen;
}

test('the list names every module the page imports, and nothing that isn\'t there', () => {
	const mods = [...imports('src/ui/app.js')].sort();
	for (const m of mods) assert.ok(FILES.includes(m), `missing in sw.js: ${m}`);
	for (const f of FILES) if (f !== './') assert.ok(existsSync(join(root, f)), `not there: ${f}`);
	const js = FILES.filter(f => f.endsWith('.js'));
	assert.deepEqual(js.sort(), mods, 'no module listed that the page doesn\'t load');
});

test('index.html preloads no module: WebKit keeps the preloaded modules of a page the worker served, and the next release\'s page then runs the old ones', () => {
	assert.doesNotMatch(read('index.html'), /modulepreload/);
});

test('the worker leaves sw.js to the network: the page\'s look at the server\'s release, offline, is no worker error', () => {
	const handler = sw.slice(sw.indexOf("self.addEventListener('fetch'"), sw.indexOf('async function answer'));
	assert.match(handler, /url\.pathname === SELF\) return;/);
	assert.match(sw, /const SELF = new URL\(self\.location\.href\)\.pathname;/);
});

test('the list names every file index.html and the manifest point at', () => {
	const html = read('index.html');
	const refs = [...html.matchAll(/\s(?:href|src)="([^"#][^"]*)"/g)].map(m => m[1]).filter(u => !/^[a-z]+:/.test(u));
	const man = JSON.parse(read('manifest.json')).icons.map(i => i.src);
	for (const r of [...refs, ...man, 'puzzles/index.json', 'config.json']) assert.ok(FILES.includes(r), `missing in sw.js: ${r}`);
});

test('install takes every batch, its word explanations and its Kopfnüsse from the index', () => {
	const inst = sw.slice(sw.indexOf('async function install'), sw.indexOf("self.addEventListener('install'"));
	assert.match(inst, /flatMap\(b => \[b\.file, b\.gloss, b\.kopfnuss\]\)/);
	assert.match(inst, /\.filter\(f => typeof f === 'string' && f\)/, 'an index without gloss fields still installs');
	const idx = JSON.parse(read('puzzles/index.json'));
	for (const b of idx.batches) assert.ok(existsSync(join(root, 'puzzles', b.gloss)), `${b.file}: its gloss file ${b.gloss}`);
	for (const b of idx.batches) if (b.kopfnuss) assert.ok(existsSync(join(root, 'puzzles', b.kopfnuss)), `${b.file}: its Kopfnuss file ${b.kopfnuss}`);
});

test('one cache per release: the commit from git archive, our prefix only', () => {
	assert.match(sw, /const COMMIT = '\$Format:%h\$';/);
	assert.match(read('.gitattributes'), /^sw\.js export-subst$/m);
	assert.match(sw, /k\.startsWith\(PREFIX\) && k !== CACHE/, 'old releases go, other apps\' caches on the same site stay');
	assert.match(sw, /const PREFIX = 'wortnetz-';/);
	assert.doesNotMatch(sw.match(/addEventListener\('install'[^\n]*/)[0], /skipWaiting/, 'installing never takes over by itself');
	assert.match(sw, /if \(e\.data === 'skip'\) self\.skipWaiting\(\)/, 'only when the page says so');
});

test('the page registers it with the policy\'s blessing (worker-src falls back to script-src \'self\')', () => {
	const upd = read('src/ui/update.js');
	assert.match(upd, /return 'sw\.js';/, 'sw.js next to the page, scope its folder');
	assert.match(upd, /register\(`sw\.js\?r=\$\{server\}`/, 'the nudge: the same file, a URL the browser has no old copy of');
	const csp = read('index.html').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
	assert.match(csp, /script-src 'self'/);
	assert.doesNotMatch(csp, /worker-src|child-src/);
});
