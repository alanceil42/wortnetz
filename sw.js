// wortnetz's service worker: the game works offline after one visit, and a new release never
// mixes with the old one.
//
// One cache per release, named after the commit that `git archive` fills in below
// (.gitattributes: export-subst), so every release is a new sw.js and the browser installs it in
// the background. Installing fetches every file of the page and every batch of puzzles anew into
// the new cache; the page is served from the cache of the worker that controls it. A new release
// waits until the page lets it take over (src/ui/update.js: "Neu laden", or the next start); then
// the old caches go. A checkout that wasn't archived (a test server) is "dev": network first,
// the cache only when offline.

const COMMIT = '$Format:%h$';
const RELEASE = COMMIT.startsWith('$') ? 'dev' : COMMIT;
const CACHE = `wortnetz-${RELEASE}`;
const PREFIX = 'wortnetz-';

/** every file the page loads (tests/sw.test.js checks the list against index.html and the imports) */
const FILES = [
	'./',
	'index.html',
	'app.css',
	'icon.svg',
	'manifest.json',
	'config.json',
	'icons/icon-180.png',
	'icons/icon-192.png',
	'icons/icon-512.png',
	'src/build.js',
	'src/core/days.js',
	'src/core/example.js',
	'src/core/filename.js',
	'src/core/game.js',
	'src/core/gloss.js',
	'src/core/kopfnuss.js',
	'src/core/platform.js',
	'src/core/records.js',
	'src/core/share.js',
	'src/core/timing.js',
	'src/ui/app.js',
	'src/ui/intro.js',
	'src/ui/store.js',
	'src/ui/update.js',
	'vendor/xxl-scorer/src/core/backup.js',
	'vendor/xxl-scorer/src/core/debugreport.js',
	'vendor/xxl-scorer/src/core/imprint.js',
	'vendor/xxl-scorer/src/core/read.js',
	'vendor/xxl-scorer/src/core/text.js',
	'vendor/xxl-scorer/src/ui/debug.js',
	'puzzles/index.json',
];
/** the site's own settings (the Impressum link): there on Pages when configured, else not */
const OPTIONAL = ['local/config.json'];

const fresh = url => fetch(new Request(url, { cache: 'reload' }));

async function install() {
	const cache = await caches.open(CACHE);
	// every file or none: a release with a file missing must not take over
	const put = async url => {
		const r = await fresh(url);
		if (!r.ok) throw new Error(`${url}: ${r.status}`);
		await cache.put(url, r);
	};
	await Promise.all(FILES.map(put));
	const idx = await (await cache.match('puzzles/index.json')).json();
	// each batch, its word explanations and its Kopfnüsse (an older index has no gloss or kopfnuss field)
	await Promise.all((idx.batches || []).flatMap(b => [b.file, b.gloss, b.kopfnuss])
		.filter(f => typeof f === 'string' && f).map(f => put(`puzzles/${encodeURIComponent(f)}`)));
	await Promise.all(OPTIONAL.map(async url => {
		try { const r = await fresh(url); if (r.ok) await cache.put(url, r); } catch { /* not there */ }
	}));
}

/**
 * What went wrong here, to every open page of the game: the worker has no error log, the page
 * keeps it in its own (the debug report). A failed install would otherwise go unseen: the old
 * release simply stays.
 */
const told = new WeakSet();	// errors already reported, rethrown to fail the install
async function report(what, err) {
	if (err && typeof err === 'object') told.add(err);
	const message = `${RELEASE}: ${what}${err ? `: ${err && err.message || err}` : ''}`;
	try {
		for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
			c.postMessage({ type: 'wortnetz-worker-error', message });
		}
	} catch { /* nobody to tell */ }
}
self.addEventListener('error', e => { report(`uncaught ${e.message || 'error'}`); });
self.addEventListener('unhandledrejection', e => {
	if (!(e.reason && typeof e.reason === 'object' && told.has(e.reason))) report('rejection', e.reason);
});

self.addEventListener('install', e => {
	e.waitUntil(install().catch(async err => { await report('install failed', err); throw err; }));
});

self.addEventListener('activate', e => {
	e.waitUntil((async () => {
		for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
		await self.clients.claim();
	})().catch(async err => { await report('activate failed', err); throw err; }));
});

// the page says when the waiting release may take over
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });

/** this file's own path: the page fetches it to learn the server's release (src/ui/update.js) */
const SELF = new URL(self.location.href).pathname;

self.addEventListener('fetch', e => {
	const req = e.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
	// straight to the network: it is never in the cache, and offline the page simply gets no answer
	if (url.pathname === SELF) return;
	e.respondWith(answer(req, url, e));
});

async function answer(req, url, e) {
	const cache = await caches.open(CACHE);
	// a navigation within the scope is the page itself
	const key = req.mode === 'navigate' ? 'index.html' : url.href.slice(self.registration.scope.length).split('?')[0] || './';
	if (RELEASE === 'dev') {
		try { return await fetch(req); } catch { return (await cache.match(key)) || Response.error(); }
	}
	if (OPTIONAL.includes(key)) return optional(cache, key, e);
	const hit = await cache.match(key);
	if (hit) return hit;
	try {
		return await fetch(req);
	} catch (err) {
		// not in this release's cache and no network: the page will miss it
		const telling = report(`${key} not cached, fetch failed`, err);
		try { e.waitUntil(telling); } catch { /* the event is over: it runs on as long as it can */ }
		throw err;
	}
}

/**
 * The site's own settings (the Impressum link) can change without a release (the Pages workflow
 * run again): answered from the cache at once, never waiting for the network, and fetched anew
 * behind it for the next start. Gone on the server (404) means gone here too.
 */
async function optional(cache, key, e) {
	const hit = await cache.match(key);
	const update = fresh(key).then(async r => {
		if (r.ok) await cache.put(key, r.clone());
		else if (r.status === 404) await cache.delete(key);
		return r;
	}).catch(() => null);
	if (hit) { e.waitUntil(update); return hit; }
	const r = await update;
	return r && r.ok ? r : new Response('', { status: 404 });
}
