// The two formulas against solve times (tools/formula-check.mjs), on made-up solves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { expected } from '../src/core/timing.js';
import {
	degrees, fresh3, draft2, draft3, loadDays, yearOf, readSolves, score, corr, compare, report, parseArgs,
} from '../tools/formula-check.mjs';

const ROOT = new URL('../', import.meta.url);
const DAY = JSON.parse(readFileSync(new URL('./fixtures/day-2026-11-26.json', import.meta.url), 'utf8'));
const DAYS = loadDays(ROOT);
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('draft 3 prices a fresh word by the lines at its cells', () => {
	near(fresh3(2), Math.exp(2.11) - 1);
	assert.equal(Math.round(fresh3(2)), 7);
	assert.equal(Math.round(fresh3(3)), 15);
	assert.equal(Math.round(fresh3(4)), 31);
	const d = degrees(DAY);
	assert.equal(d.length, 16);
	assert.equal(d.reduce((a, x) => a + x, 0), 2 * DAY.edges.length, 'each line counts at both ends');
});

test('draft 3 on a made-up board: followers as draft 2, cheapest first', () => {
	// a path 0-1-2-3 plus a branch 1-4: degrees 1 2 1 1 1 ... and 2 at cell 1
	const p = {
		letters: [...'ABCDE'],
		edges: [[0, 1], [1, 2], [2, 3], [1, 4]],
		targets: {
			ABCD: { z: 4, paths: [[0, 1, 2, 3]] },
			ABCDE: { z: 4, paths: [[0, 1, 2, 3, 4]] },	// follows ABCD (+1 letter)
			EBCD: { z: 4, paths: [[4, 1, 2, 3]] },
		},
	};
	assert.deepEqual(degrees(p), [1, 3, 2, 1, 1]);
	// ABCDE's path is the least busy (mean 1.6), so it comes first; ABCD then follows it
	const want = fresh3((1 + 3 + 2 + 1 + 1) / 5) + 1.5 + 0.3 * 4 + fresh3((1 + 3 + 2 + 1) / 4);
	near(draft3(p), want, 1e-3);	// the page's times are whole ms
});

test('draft 3 is the page\'s formula, on every day of the batches; draft 2 as it was', () => {
	assert.ok(DAYS.length > 300);
	for (const d of DAYS) assert.equal(draft3(d.p), expected(d.p).total / 1000);
	// draft 2 (the page's up to 0.4) on the fixture, as the page gave it then: 180.9 s
	near(draft2(DAY), 180.9, 1e-6);
	const dates = DAYS.map(d => d.date);
	assert.deepEqual(dates, [...new Set(dates)].sort(), 'one puzzle per day, in order');
});

test('the year: the last batch, its median and ranks', () => {
	const y = yearOf(DAYS);
	const last = DAYS[DAYS.length - 1].batch;
	assert.equal(y.n, DAYS.filter(d => d.batch === last).length);
	assert.equal(y.rank(0), 0);
	assert.equal(y.rank(1e9), 1);
	near(y.rank(y.median), (y.n - 1) / 2 / y.n, 1e-9);
});

test('solves are read from a backup (list or map) and a debug report, the earlier winning', () => {
	const a = { app: 'wortnetz', solves: [{ puzzle: 'b1', at: '2026-12-03T10:00:00.000Z', active: 100000 }] };
	const b = { app: 'wortnetz', solves: {
		b1: { puzzle: 'b1', at: '2026-12-04T10:00:00.000Z', active: 50000 },	// a later solve: loses
		b2: { puzzle: 'b2', at: '2026-12-04T10:00:00.000Z', active: 60000 },
		b3: { puzzle: 'b3', at: '2026-12-04T10:00:00.000Z' },	// no active time: left out
	} };
	const s = readSolves([JSON.stringify(b), JSON.stringify(a)]);
	assert.deepEqual([...s.keys()].sort(), ['b1', 'b2']);
	assert.equal(s.get('b1').active, 100000);
	assert.throws(() => readSolves(['{"app":"other","solves":[]}']), /not a wortnetz/);
});

test('the score: typical miss at a fixed and a fitted factor, r of the logs', () => {
	const raw = [100, 200, 400];
	const s = score(raw, raw.map(x => 2 * x), 2);
	near(s.fitted, 2);
	near(s.missFixed, 1);
	near(s.missFitted, 1);
	near(s.r, 1);
	const t = score(raw, [200, 400, 800], 1);
	near(t.missFixed, 2, 1e-9);
	const u = score([100, 100], [100, 400], 2);	// log errors 0 and log 4, fitted at 2: each off by x2
	near(u.missFitted, 2);
	assert.ok(Number.isNaN(corr([1, 1], [1, 2])));
});

test('the comparison on made-up times: the closer formula wins, the capped days named', () => {
	const y = yearOf(DAYS);
	const span = DAYS.filter(d => d.date >= '2026-12-03' && d.date <= '2026-12-16');
	assert.equal(span.length, 14);
	// times exactly draft 3 x 1.35: draft 3 misses by nothing
	const file = { app: 'wortnetz', solves: span.map(d => ({ puzzle: d.id, at: `${d.date}T12:00:00.000Z`, active: Math.round(draft3(d.p) * 1350), hints: 0 })) };
	const c = compare(DAYS, readSolves([JSON.stringify(file)]), { from: '2026-12-03', to: '2026-12-16' });
	assert.equal(c.n, 14);
	assert.equal(c.winner, 'draft 3');
	near(c.s3.missFixed, 1, 1e-3);
	assert.ok(c.s2.missFixed > 1.1);
	for (const r of c.rows) assert.equal(r.capped, r.d3 > 1.5 * y.median);
	const capped = c.rows.filter(r => r.capped);
	assert.ok(capped.length >= 1, 'the span has a day past the cap');
	for (const r of capped) assert.ok(r.slow <= capped.length, 'with these times the capped days are the slowest');
	const text = report(c);
	assert.match(text, /^14 first solves, 2026-12-03 \.\. 2026-12-16/);
	assert.match(text, /closer: draft 3/);
	assert.match(text, /past the cap .*:\n {2}2026-12-/);
	// the range keeps other days out; a range with no solves says so
	assert.equal(compare(DAYS, readSolves([JSON.stringify(file)]), { from: '2026-12-10', to: '2026-12-11' }).n, 2);
	assert.match(report(compare(DAYS, new Map(), {})), /No solves/);
});

test('times as draft 2 says: draft 2 wins at its factor', () => {
	const span = DAYS.filter(d => d.date >= '2026-12-03' && d.date <= '2026-12-16');
	const file = { app: 'wortnetz', solves: span.map(d => ({ puzzle: d.id, at: `${d.date}T12:00:00.000Z`, active: Math.round(draft2(d.p) * 1940) })) };
	const c = compare(DAYS, readSolves([JSON.stringify(file)]), { f2: 1.94 });
	assert.equal(c.winner, 'draft 2');
	near(c.s2.missFixed, 1, 1e-3);
});

test('the arguments', () => {
	assert.deepEqual(parseArgs(['a.json', '--from', '2026-12-03', '--to', '2026-12-16', 'b.json', '--f3', '1.4']),
		{ files: ['a.json', 'b.json'], from: '2026-12-03', to: '2026-12-16', f3: 1.4 });
	assert.throws(() => parseArgs([]), /usage/);
	assert.throws(() => parseArgs(['a', '--from', '12-03']), /date/);
	assert.throws(() => parseArgs(['a', '--f2', '0']), /factor/);
	assert.throws(() => parseArgs(['a', '--cap']), /unknown/);
});
