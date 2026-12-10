// Offline and updates, the page's side (the worker is sw.js). The worker keeps one cache per
// release and serves the page from it. A new release installs in the background and waits:
// - while the page is open, a temporary toast offers "Neu laden", never while a game runs;
// - at the next start a waiting release takes over before anything is shown.
// Either way the page reloads once, all from the new release: never a mix of two.

import { buildInfo } from '../build.js';

const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
let reg = null, reloading = false, lastCheck = 0, busy = () => false, log = () => {};

/** what the update code saw since the page started, for the debug report: the last 40 steps */
const trace = [];
function note(what) {
	trace.push(`${new Date().toISOString().slice(11, 19)} ${what}`);
	if (trace.length > 40) trace.shift();
}
const workers = () => {
	const st = w => (w ? w.state : '-');
	return reg ? `installing ${st(reg.installing)}, waiting ${st(reg.waiting)}, active ${st(reg.active)}` : 'not registered';
};

/**
 * The release the server has now: the commit in its sw.js; null without an answer or in a checkout.
 * Fetched anew into the browser's HTTP cache ('reload'), which matters as much as the answer: Safari
 * compares the sw.js there when it looks for a new release, despite no-cache and updateViaCache
 * 'none', and found nothing new while the server had a new release, until its cache was emptied.
 * So every look for a new release fetches it first.
 */
async function serverRelease() {
	try {
		const r = await fetch('sw.js', { cache: 'reload' });
		const m = r.ok && (await r.text()).match(/const COMMIT = '([0-9a-f]{4,40})'/);
		return m ? m[1] : null;
	} catch {
		return null;
	}
}

/** the new release controls the page: reload into it, but not in the middle of a game unless
 * the player asked for it (force: "Neue Version laden") */
function reloadWhenTaken(force = false) {
	sw.addEventListener('controllerchange', function go() {
		if (reloading) return;
		if (busy() && !force) { setTimeout(go, 1000); return; }
		reloading = true;
		location.reload();
	});
}

/**
 * At the start, before anything is drawn: a release that waited takes over now.
 * @returns {Promise<boolean>} true when the page is about to reload
 */
export async function takeWaiting() {
	if (!sw || !sw.controller) return false;
	try {
		const r = await sw.getRegistration();
		if (!r || !r.waiting) return false;
		reloadWhenTaken();
		skip(r.waiting);
		// if the worker doesn't answer, go on with the old release rather than hang
		return await new Promise(res => { setTimeout(() => res(reloading), 3000); sw.addEventListener('controllerchange', () => res(true), { once: true }); });
	} catch {
		return false;
	}
}

/**
 * Register the worker and watch for a new release.
 * @param {{ready: () => void, busy: () => boolean, log: (msg: string) => void,
 *   workerError: (msg: string) => void}} o ready: a new release waits; busy: a game runs (no
 *   reload then); workerError: what went wrong in the worker, which has no error log of its own
 */
export function startUpdates(o) {
	if (!sw) return;
	busy = o.busy;
	log = o.log;
	sw.addEventListener('controllerchange', () => note('a new release took over'));
	sw.addEventListener('message', e => {
		const d = e.data;
		if (d && d.type === 'wortnetz-worker-error' && typeof d.message === 'string') o.workerError(d.message);
	});
	// before the first touch the page is still starting: a release found waiting then takes over
	// at once (Chromium may report it only after takeWaiting looked)
	let starting = true;
	addEventListener('pointerdown', () => { starting = false; }, { capture: true, once: true });
	scriptUrl().then(url => sw.register(url, { updateViaCache: 'none' })).then(r => {
		reg = r;
		note(`registered: ${workers()}`);
		const watch = w => {
			if (!w) return;
			note(`new release: ${w.state}`);
			w.addEventListener('statechange', () => {
				note(`new release: ${w.state}`);
				// an install that failed, seen from here too (the worker's own message may not arrive)
				if (w.state === 'redundant') log(`a new release was dropped before it took over (${workers()})`);
			});
			// still starting: take over now rather than flash the toast and reload under it
			const done = () => {
				if (w.state !== 'installed' || !sw.controller) return;
				if (starting) { reloadWhenTaken(); skip(w); } else o.ready();
			};
			w.addEventListener('statechange', done);
			done();
		};
		// a release that waited: Chromium may fill in r.waiting a moment after the registration
		let looks = 0;
		const look = () => {
			// at the start without the fallback reload of takeNow (no reload loop when held back)
			if (r.waiting && sw.controller) { if (starting) { reloadWhenTaken(); skip(r.waiting); } else o.ready(); }
			else if (starting && ++looks < 15) setTimeout(look, 200);
			else starting = false;	// 3 s on: a release found later waits for the toast
		};
		look();
		watch(r.installing);
		r.addEventListener('updatefound', () => watch(r.installing));
		// at every start: the browser's own look may read a stale sw.js (serverRelease)
		check();
	}).catch(err => o.log(`service worker: ${err && err.message}`));
	// a Home Screen app comes back without a navigation: look for a new release then
	document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}

/**
 * The script URL of the newest worker: register() with any other URL would install the same
 * release anew. sw.js the first time, sw.js?r=<release> after a nudge (below).
 */
async function scriptUrl() {
	try {
		const r = await sw.getRegistration();
		const w = r && (r.installing || r.waiting || r.active);
		if (w) return w.scriptURL;
	} catch { /* none yet */ }
	return 'sw.js';
}

/** a new release the browser installs, or null after ms */
const found = (ms = NEW_WAIT) => soon(() => reg.installing || reg.waiting, ms);

/**
 * The server has a newer release, and the browser's update() still installs nothing: Safari kept
 * comparing an old copy of sw.js, even right after the page fetched the new one. A script URL it
 * has never seen has no old copy: registering sw.js?r=<release> makes it fetch and install that.
 * @returns {Promise<ServiceWorker|null>} the new release, or null when it doesn't come either
 */
async function nudge(server) {
	try {
		reg = await sw.register(`sw.js?r=${server}`, { updateViaCache: 'none' });
	} catch (err) {
		note(`register sw.js?r=${server} failed: ${err && err.message}`);
		return null;
	}
	note(`registered sw.js?r=${server}: ${workers()}`);
	return found();
}
const newer = (page, server) => !!(page && server && server !== page);

/** ask the server for a new sw.js, at most once a minute */
export function check() {
	if (!reg || Date.now() - lastCheck < 60000) return;
	lastCheck = Date.now();
	(async () => {
		const server = await serverRelease();
		note(`check: server ${server}`);
		await reg.update();
		note(`check: ${workers()}`);
		if (newer(buildInfo().commit, server) && !(await found())) await nudge(server);
	})().catch(err => note(`check failed: ${err && err.message}`));
}

/** "Neu laden": the waiting release takes over, the page reloads; force: also during a game */
export function takeNow(force = false) {
	if (!reg || !reg.waiting) { location.reload(); return; }
	reloadWhenTaken(force);
	skip(reg.waiting);
	// if the browser holds the new release back, reload anyway: the old one, whole (it then takes
	// over at the next start)
	setTimeout(() => { if (!reloading) { reloading = true; location.reload(); } }, 6000);
}
/**
 * "Neue Version laden" in Einstellungen: ask the server now (not at most once a minute), wait while
 * a new release installs, then take it over and reload, during a game too: the player asked, and
 * save() keeps the game first. Without a worker (a checkout that wasn't archived, an old browser)
 * a plain reload.
 * @param {(s: 'look'|'load') => void} step what it does now, for the line under the button
 * @param {() => void} save called right before the reload
 * @returns {Promise<'none'|'offline'|'failed'|'slow'|'reload'>} none: this is the newest release;
 *   offline: the server didn't answer; failed: the new release didn't install; slow: it still
 *   installs after LOAD_WAIT (it waits, and takes over at the next start or by another tap)
 */
export async function loadNew(step, save) {
	if (!sw || !reg) { save(); location.reload(); return 'reload'; }
	step('look');
	lastCheck = Date.now();
	const page = buildInfo().commit, server = await serverRelease();
	note(`Neue Version laden: page ${page}, server ${server}, ${workers()}`);
	try { await reg.update(); } catch (err) { note(`update() failed: ${err && err.message}`); return 'offline'; }
	note(`update() done: ${workers()}`);
	let w = reg.installing || reg.waiting;
	if (!w) {
		// the browser says nothing is new: "the newest" only when the server says so too; a new
		// release the browser reports a moment late is waited for
		if (!newer(page, server)) return 'none';
		w = await found();
		note(`after ${NEW_WAIT / 1000} s: ${workers()}`);
		if (!w) w = await nudge(server);
		if (!w) { log(`Neue Version laden: the server has ${server}, the browser installs nothing (${workers()})`); return 'failed'; }
	}
	if (w.state !== 'installed') {
		step('load');
		const got = await new Promise(res => {
			const t = setTimeout(() => res('slow'), LOAD_WAIT);
			const on = () => {
				if (w.state === 'installed' || w.state === 'activated') { clearTimeout(t); res('ok'); }
				else if (w.state === 'redundant') { clearTimeout(t); res('failed'); }
			};
			w.addEventListener('statechange', on);
			on();
		});
		if (got !== 'ok') { log(`Neue Version laden: ${got} (${workers()})`); return got; }
	}
	save();
	takeNow(true);
	return 'reload';
}
export const LOAD_WAIT = 30000;
export const NEW_WAIT = 5000;

/** get() once it gives something, looked at every 200 ms; null after ms */
const soon = (get, ms) => new Promise(res => {
	const until = Date.now() + ms;
	const look = () => { const v = get(); if (v || Date.now() >= until) res(v || null); else setTimeout(look, 200); };
	look();
});

/** ask a waiting worker to take over; again while it doesn't (Chromium sometimes holds a release
	back that a page asks for right at its start; ui-check saw it about one reload in three) */
function skip(w, tries = 0) {
	w.postMessage('skip');
	setTimeout(() => { if (w.state === 'installed' && tries < 10) skip(w, tries + 1); }, 500);
}

/** for the debug report: the release of the page and the server's, the workers and their script,
 * the releases kept, and what the update code saw */
export async function swReport() {
	let releases = null;
	try { releases = (await caches.keys()).filter(k => k.startsWith('wortnetz-')); } catch { /* no caches */ }
	const w = reg && (reg.active || reg.waiting || reg.installing), u = w && new URL(w.scriptURL);
	return { page: buildInfo().commit, server: await serverRelease(), workers: workers(), script: u ? u.pathname + u.search : null, releases, trace: [...trace] };
}

/** for the debug report and the error log */
export const swState = () => ({
	supported: !!sw,
	controlled: !!(sw && sw.controller),
	waiting: !!(reg && reg.waiting),
});
