// formula-check.mjs — two formulas for the expected time scored against your own solve times
// from a backup file (or a debug report): the one the page uses (draft 2) and a sketch that prices
// a word opening a family by how busy its path is (draft 3). Also says where the hard days of the
// year fall, those past 1.5 x the year's median by draft 3, which a cap would make again.
//
//	node tools/formula-check.mjs FILE... [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--f2 1.94] [--f3 1.35]
//
// Several files merge, the earlier solve of a puzzle winning, as an import does. The days are the
// puzzles' dates in the batches, not the day played. The factors default to the ones fixed before
// the comparison's play started (by active time); each formula is also scored with the factor
// fitted on the solves themselves. The lower typical miss at the fixed factor wins.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expected, follow, follows } from '../src/core/timing.js';

export const F2 = 1.94, F3 = 1.35, CAP = 1.5;

/** number of lines at each of the 16 cells */
export function degrees(p) {
	const d = new Array(p.letters.length).fill(0);
	for (const [a, b] of p.edges) { d[a]++; d[b]++; }
	return d;
}

/** a word opening a family, draft 3: e^(0.75 + 0.68 x mean lines at its cells) - 1 s (its first path) */
export const fresh3 = lines => Math.exp(0.75 + 0.68 * lines) - 1;

/** draft 3's plain total in s: fresh words by their path, followers as draft 2, cheapest first */
export function draft3(p) {
	const d = degrees(p);
	const cost = {};
	for (const [w, t] of Object.entries(p.targets)) {
		const path = t.paths[0];
		cost[w] = fresh3(path.reduce((a, i) => a + d[i], 0) / path.length);
	}
	const ws = Object.keys(cost).sort((a, b) => cost[a] - cost[b] || (a < b ? -1 : 1));
	let total = 0;
	const seen = [];
	for (const w of ws) {
		total += seen.some(u => follows(w, u)) ? follow(w) : cost[w];
		seen.push(w);
	}
	return total;
}

/** draft 2's plain total in s, as the page computes it */
export const draft2 = p => expected(p).total / 1000;

/** every day of the batches: {id, date, p, batch}, a later batch replacing an earlier one's days */
export function loadDays(root) {
	const index = JSON.parse(readFileSync(new URL('puzzles/index.json', root), 'utf8'));
	const byDate = new Map();
	for (const b of index.batches) {
		const batch = JSON.parse(readFileSync(new URL(`puzzles/${b.file}`, root), 'utf8'));
		for (const p of batch.days) byDate.set(p.date, { id: p.id, date: p.date, p, batch: b.file });
	}
	return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/**
 * The year: the last batch's days by draft 3, its median and a rank (share of its days below a
 * value). Earlier days are ranked against it too, so every day is placed in the same year.
 */
export function yearOf(days) {
	const last = days[days.length - 1].batch;
	const s = days.filter(d => d.batch === last).map(d => draft3(d.p)).sort((x, y) => x - y);
	const n = s.length;
	const median = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
	return { median, n, rank: x => s.filter(y => y < x).length / n };
}

/** the solves of one or more files (backup: solves list or map; debug report: solves list), the earlier winning */
export function readSolves(texts) {
	const by = new Map();
	for (const t of texts) {
		const j = JSON.parse(t);
		if (!j || j.app !== 'wortnetz' || !j.solves) throw new Error('not a wortnetz backup or debug report');
		const list = Array.isArray(j.solves) ? j.solves : Object.values(j.solves);
		for (const s of list) {
			if (!s || typeof s.puzzle !== 'string' || !(s.active > 0)) continue;
			const o = by.get(s.puzzle);
			if (!o || Date.parse(s.at) < Date.parse(o.at)) by.set(s.puzzle, s);
		}
	}
	return by;
}

const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

/** Pearson's r */
export function corr(x, y) {
	const mx = mean(x), my = mean(y);
	let s = 0, a = 0, b = 0;
	for (let i = 0; i < x.length; i++) {
		s += (x[i] - mx) * (y[i] - my);
		a += (x[i] - mx) ** 2;
		b += (y[i] - my) ** 2;
	}
	return a && b ? s / Math.sqrt(a * b) : NaN;
}

/**
 * One formula against the active times (s): the typical miss as a factor, e^(root mean square of
 * log(time / expected)), at the fixed factor and at the fitted one (the geometric mean, which
 * leaves the spread only), and r of the logs.
 */
export function score(raw, active, f) {
	const e = active.map((t, i) => Math.log(t / raw[i]));
	const m = mean(e);
	return {
		fitted: Math.exp(m),
		missFixed: Math.exp(Math.sqrt(mean(e.map(v => (v - Math.log(f)) ** 2)))),
		missFitted: Math.exp(Math.sqrt(mean(e.map(v => (v - m) ** 2)))),
		r: corr(raw.map(Math.log), active.map(Math.log)),
	};
}

/** the comparison: rows per day, both scores, the capped days with your times */
export function compare(days, solves, { from = '', to = '9999', f2 = F2, f3 = F3 } = {}) {
	const y = yearOf(days);
	const rows = [];
	for (const d of days) {
		const s = solves.get(d.id);
		if (!s || d.date < from || d.date > to) continue;
		const d3 = draft3(d.p);
		rows.push({
			date: d.date, id: d.id, active: s.active / 1000, hints: s.hints ?? 0,
			d2: draft2(d.p), d3, rank: y.rank(d3), capped: d3 > CAP * y.median,
		});
	}
	if (!rows.length) return { rows, n: 0 };
	const act = rows.map(r => r.active);
	const s2 = score(rows.map(r => r.d2), act, f2);
	const s3 = score(rows.map(r => r.d3), act, f3);
	const sorted = [...act].sort((a, b) => b - a);
	const med = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
	for (const r of rows) {
		r.slow = sorted.indexOf(r.active) + 1;	// 1: your slowest of these days
		r.ofMedian = r.active / med;
	}
	return { rows, n: rows.length, f2, f3, s2, s3, winner: s3.missFixed < s2.missFixed ? 'draft 3' : 'draft 2', yourMedian: med };
}

const mmss = s => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const pad = (v, n) => String(v).padStart(n);

/** the report as text */
export function report(c) {
	if (!c.n) return 'No solves of those days in the file(s).\n';
	const L = [];
	L.push(`${c.n} first solves, ${c.rows[0].date} .. ${c.rows[c.n - 1].date}; active time against draft 2 x ${c.f2} and draft 3 x ${c.f3}`);
	L.push('');
	L.push('date        puzzle       active  hints  draft 2  draft 3  d3 rank  your rank');
	for (const r of c.rows) {
		L.push(`${r.date}  ${r.id}  ${pad(mmss(r.active), 6)}  ${pad(r.hints, 5)}  ${pad(mmss(r.d2 * c.f2), 7)}  ${pad(mmss(r.d3 * c.f3), 7)}  ${pad(Math.round(r.rank * 100) + ' %', 7)}  ${pad(r.slow + ' of ' + c.n, 9)}${r.capped ? '  past the cap' : ''}`);
	}
	L.push('');
	const line = (n, s, f) => `${n}  typical miss x${s.missFixed.toFixed(2)} at x${f}; fitted factor ${s.fitted.toFixed(2)}, then x${s.missFitted.toFixed(2)}; r = ${s.r.toFixed(2)}`;
	L.push(line('draft 2', c.s2, c.f2));
	L.push(line('draft 3', c.s3, c.f3));
	L.push(`closer: ${c.winner} (the lower typical miss at the fixed factor)`);
	L.push('');
	const capped = c.rows.filter(r => r.capped);
	if (!capped.length) L.push(`past the cap (draft 3 over ${CAP} x the year's median): none of these days`);
	else {
		L.push(`past the cap (draft 3 over ${CAP} x the year's median), your time against your median ${mmss(c.yourMedian)}:`);
		for (const r of capped) L.push(`  ${r.date}  ${mmss(r.active)}  x${r.ofMedian.toFixed(2)}, your ${r.slow === 1 ? 'slowest' : `${r.slow}. slowest`} of ${c.n}`);
	}
	return L.join('\n') + '\n';
}

/** arguments: files and --from/--to/--f2/--f3 */
export function parseArgs(argv) {
	const o = { files: [] };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--from' || a === '--to') {
			const v = argv[++i];
			if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) throw new Error(`${a} needs a date YYYY-MM-DD`);
			o[a.slice(2)] = v;
		} else if (a === '--f2' || a === '--f3') {
			const v = Number(argv[++i]);
			if (!(v > 0)) throw new Error(`${a} needs a factor above 0`);
			o[a.slice(2)] = v;
		} else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
		else o.files.push(a);
	}
	if (!o.files.length) throw new Error('usage: node tools/formula-check.mjs FILE... [--from DATE] [--to DATE] [--f2 F] [--f3 F]');
	return o;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	try {
		const o = parseArgs(process.argv.slice(2));
		const days = loadDays(new URL('../', import.meta.url));
		const solves = readSolves(o.files.map(f => readFileSync(f, 'utf8')));
		process.stdout.write(report(compare(days, solves, o)));
	} catch (e) {
		process.stderr.write(`formula-check: ${e.message}\n`);
		process.exit(1);
	}
}
