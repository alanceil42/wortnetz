// Kopfnüsse (src/core/kopfnuss.js, and their parts in game.js, records.js, share.js): the pool
// files, which one comes next, hints back on each new day, and a solve that counts for Gelöst
// but never for the factor or the streak.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as kn from '../src/core/kopfnuss.js';
import * as g from '../src/core/game.js';
import * as rec from '../src/core/records.js';
import { ratios, FORMULA } from '../src/core/timing.js';
import { streak } from '../src/core/days.js';
import { shareText } from '../src/core/share.js';

const DAY = JSON.parse(readFileSync(new URL('./fixtures/day-2026-11-26.json', import.meta.url), 'utf8'));
const RARE = Object.keys(DAY.targets)[0];
const board = (nr, id = `b${String(nr).padStart(10, '0')}`) => ({ ...DAY, date: undefined, id, nr, rare: RARE });
const pool = (boards, gloss = {}) => ({ v: 1, kind: kn.KIND, first: 1, boards, gloss });

test('a pool file: its boards as puzzles without a date, numbered; junk left out', () => {
	const f = pool([board(1), board(2), { ...board(3), rare: 'NIRGENDS' }, { ...board(4), id: 'x' }, { ...board(5), nr: 0 }, null], { [RARE]: null });
	const r = kn.readPool(f);
	assert.deepEqual(r.boards.map(b => b.kopfnuss), [1, 2]);
	assert.equal(r.boards[0].date, null);
	assert.deepEqual(r.gloss, { [RARE]: null });
	assert.deepEqual(kn.readPool({ kind: 'wortnetz-gloss', boards: [board(1)] }), { boards: [], gloss: {} });
	assert.deepEqual(kn.readPool(null).boards, []);
	const m = kn.poolMap([pool([board(3), board(1)]), pool([board(2)]), pool([board(1, 'b00000000ff')])]);
	assert.deepEqual([...m.keys()], [1, 2, 3], 'by number');
	assert.equal(m.get(1).id, 'b00000000ff', 'a later file wins a number');
});

test('the card: the lowest number not solved, resumed when started; done when all are; none without a pool', () => {
	const m = kn.poolMap([pool([board(1), board(2), board(3)])]);
	assert.deepEqual(kn.next(m, () => false, () => false), { state: 'play', nr: 1 });
	assert.deepEqual(kn.next(m, nr => nr === 1, nr => nr === 2), { state: 'resume', nr: 2 });
	assert.deepEqual(kn.next(m, () => true, () => false), { state: 'done', nr: null });
	assert.deepEqual(kn.next(new Map(), () => false, () => false), { state: 'none', nr: null });
});

test('hints: a Kopfnuss started with 2 used, reopened the next day, has 3 again; the end counts 2 + the new day\'s', () => {
	const p = kn.readPool(pool([board(1)])).boards[0];
	const G = g.newGame(p, { id: 'k1' });
	assert.equal(G.kopfnuss, 1);
	assert.equal(g.newHintDay(G, '2026-12-10'), false, 'the first day: nothing to reset');
	g.start(G, 0, '2026-12-10T20:00:00.000Z');
	g.submit(G, DAY.targets[Object.keys(DAY.targets)[1]].paths[0], 1000);
	g.hint(G, 2000, () => 0); g.hint(G, 3000, () => 0);
	assert.equal(g.hintsUsed(G), 2);
	const snap = JSON.parse(JSON.stringify(g.snapshot(G, 60000)));
	const same = g.restore(snap, p);
	assert.equal(g.newHintDay(same, '2026-12-10'), false, 'the same day: no reset');
	assert.equal(same.hints, 1);
	const back = g.restore(snap, p);
	assert.equal(g.newHintDay(back, '2026-12-11', 0), true);
	assert.equal(back.hints, g.HINTS);
	assert.equal(back.found.length, 1, 'found words stay');
	assert.equal(back.run, 60000, 'the time stays');
	assert.equal(g.hintsUsed(back), 2);
	g.hint(back, 61000, () => 0);
	assert.equal(g.hintsUsed(back), 3);
	assert.equal(back.events.at(-2).ty, 'hints');
	const again = g.restore(JSON.parse(JSON.stringify(g.snapshot(back, 62000))), p);
	assert.deepEqual([again.used, again.hints, again.hintDay], [2, 2, '2026-12-11'], 'kept through a reload');
	assert.equal(g.restore({ ...snap, used: -1, hintDay: '11.12.2026' }, p).used, 0, 'junk in storage: none');
	const day = g.newGame(DAY);
	assert.equal(day.kopfnuss, null);
	assert.equal(g.newHintDay(day, '2026-12-11'), false, 'a day\'s board never');
});

/** a solve as the page records it */
function solve(p, at, extra) {
	const r = ratios(p, 300000, 320000);
	return { puzzle: p.id, at, ms: 300000, active: 320000, hints: 2, tries: 1, found: Object.keys(p.targets), foundAt: {}, bonus: [], ratio: r.ratio, ratioActive: r.ratioActive, formula: FORMULA, factorBefore: { f: 1, n: 0 }, ...extra };
}

test('a Kopfnuss solve raises Gelöst and Kopfnüsse, leaves the factor and the streak as they were', () => {
	const st = rec.emptyState();
	const d = { ...DAY, id: 'b00000000aa', date: '2026-12-10' };
	rec.addSolve(st, solve(d, '2026-12-10T19:00:00.000Z', { date: d.date, onTime: true }));
	const before = { f: rec.factorNow(st), s: rec.stats(st) };
	const k = kn.readPool(pool([board(1)])).boards[0];
	assert.ok(rec.addSolve(st, solve(k, '2026-12-10T20:00:00.000Z', { kopfnuss: 1, ratio: 9, ratioActive: 9 })));
	const s = rec.stats(st);
	assert.equal(s.solved, before.s.solved + 1);
	assert.equal(s.kopfnuss, 1);
	assert.deepEqual(rec.factorNow(st), before.f, 'the factor leaves it out');
	assert.equal(st.solves[k.id].ratio, 9, 'its ratio is kept');
	assert.equal(streak(s.onTime, '2026-12-10'), streak(before.s.onTime, '2026-12-10'));
	assert.deepEqual([...rec.kopfnussSolves(st).keys()], [1]);
	// even a file that gives it a date and onTime: never the streak
	const odd = rec.emptyState();
	rec.addSolve(odd, solve(k, '2026-12-10T20:00:00.000Z', { kopfnuss: 1, date: '2026-12-10', onTime: true }));
	assert.equal(rec.stats(odd).onTime.size, 0);
});

test('backup: a Kopfnuss solve reads back with its number; a bad number is dropped, the solve kept', () => {
	const st = rec.emptyState();
	const k = kn.readPool(pool([board(5)])).boards[0];
	rec.addSolve(st, solve(k, '2026-12-10T20:00:00.000Z', { kopfnuss: 5 }));
	const b = rec.readBackup(JSON.stringify(rec.backupJson(st)));
	assert.ok(b.ok);
	assert.equal(b.solves[0].kopfnuss, 5);
	const fresh = rec.emptyState();
	rec.mergeBackup(fresh, b);
	assert.equal(rec.stats(fresh).kopfnuss, 1);
	for (const v of [0, 1.5, 10000, '5', null]) assert.equal(rec.cleanSolve({ ...solve(k, '2026-12-10T20:00:00.000Z'), kopfnuss: v }).kopfnuss, undefined);
});

test('Teilen after a Kopfnuss: its number instead of the day', () => {
	assert.equal(shareText({ kopfnuss: 5, ms: 527_000, hints: 2, words: 15, url: 'https://example.github.io/wortnetz/' }),
		`wortnetz Kopfnuss 5: 8:47, 2 Tipps\n${'\u{1F7E9}'.repeat(15)} ${'\u{1F4A1}'.repeat(2)}\nhttps://example.github.io/wortnetz/`);
});

test('skipping: the card goes past a skipped one; rest when only skipped ones are left', () => {
	const pool = new Map([[1, {}], [2, {}], [3, {}]]);
	const solved = nr => nr === 1, none = () => false;
	assert.deepEqual(kn.next(pool, solved, none, nr => nr === 2), { state: 'play', nr: 3 });
	assert.deepEqual(kn.next(pool, solved, nr => nr === 3, nr => nr === 2), { state: 'resume', nr: 3 });
	assert.deepEqual(kn.next(pool, solved, none, nr => nr >= 2), { state: 'rest', nr: null });
	assert.deepEqual(kn.next(pool, () => true, none, () => true), { state: 'done', nr: null });	// solved wins over skipped
	assert.deepEqual(kn.next(pool, solved, none), { state: 'play', nr: 2 });	// no skips given
});

test('one skip a day, in Berlin: a skip at 23:30 Berlin is the day before 00:30', () => {
	const dayOf = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d);
	assert.equal(kn.canSkip([], '2026-12-11', dayOf), true);
	assert.equal(kn.canSkip(['2026-12-11T19:00:00.000Z'], '2026-12-11', dayOf), false);
	assert.equal(kn.canSkip(['2026-12-10T22:30:00.000Z'], '2026-12-10', dayOf), false);	// 23:30 in Berlin
	assert.equal(kn.canSkip(['2026-12-10T22:30:00.000Z'], '2026-12-11', dayOf), true);
	assert.equal(kn.canSkip(['2026-12-10T23:30:00.000Z'], '2026-12-11', dayOf), false);	// 00:30 the next day
});

test('a skip is kept and undone; it reads back from storage and the backup file, older files have none', () => {
	const st = rec.emptyState();
	const undo = rec.skipKopfnuss(st, 2, new Date('2026-12-11T19:00:00.000Z'));
	assert.deepEqual({ ...st.skipped }, { 2: '2026-12-11T19:00:00.000Z' });
	assert.deepEqual({ ...rec.cleanState(JSON.parse(JSON.stringify(st))).skipped }, { 2: '2026-12-11T19:00:00.000Z' });
	const b = rec.readBackup(JSON.stringify(rec.backupJson(st)));
	assert.deepEqual({ ...b.skipped }, { 2: '2026-12-11T19:00:00.000Z' });
	undo();
	assert.deepEqual({ ...st.skipped }, {});
	// a merge keeps the earlier skip; junk keys and times are dropped; a file without skips has none
	rec.skipKopfnuss(st, 2, new Date('2026-12-12T19:00:00.000Z'));
	rec.mergeBackup(st, b);
	assert.equal(st.skipped[2], '2026-12-11T19:00:00.000Z');
	const junk = rec.readBackup(JSON.stringify({ kind: rec.BACKUP_KIND, v: 1, solves: [], skipped: { 0: '2026-12-11T19:00:00.000Z', x: '2026-12-11T19:00:00.000Z', 3: 'gestern', __proto__: 1, 10000: '2026-12-11T19:00:00.000Z', 4: '2026-12-11T19:00:00.000Z' } }));
	assert.deepEqual({ ...junk.skipped }, { 4: '2026-12-11T19:00:00.000Z' });
	assert.deepEqual({ ...rec.readBackup(JSON.stringify({ kind: rec.BACKUP_KIND, v: 1, solves: [] })).skipped }, {});
	// a skip changes nothing of Gelöst, Gespielt or the streak
	assert.deepEqual(rec.stats(st), rec.stats(rec.emptyState()));
});
