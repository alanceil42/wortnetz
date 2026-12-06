// Expected times: a word that opens a word family costs search time by how busy its path is
// (the more lines meet at its letters, the more there is to look past); a word of a family
// already found costs little. The whole times your factor, the geometric mean of your last 10
// ratios of time to formula (first solves only). Measured on one player's solves: neither the
// word's frequency nor its length told the time to find it, the lines at its cells did.
// A word that goes on well past the found one (WALD, then WALDFRIEDHOF) is a new search:
// seeing where the parts join is the hard part, so it costs as a word opening a family.

import { sameFamily } from './game.js';

export const FACTOR_N = 10;

/** number of lines at each cell */
export function degrees(p) {
	const d = new Array(p.letters.length).fill(0);
	for (const [a, b] of p.edges) { d[a]++; d[b]++; }
	return d;
}
/** a word opening a family: e^(0.75 + 0.68 x mean lines at its cells) - 1 s (7 s at 2, 15 s at 3, 31 s at 4) */
export const fresh = lines => Math.exp(0.75 + 0.68 * lines) - 1;
/** a word whose first letters a found target shares: 1.5 s + 0.3 s per letter */
export const follow = w => 1.5 + 0.3 * w.length;
/** letters a follower may add to the found word (-EN, -ERN, -UNG); more is a compound */
export const JOIN = 3;
/** w follows u: the same family, and at most JOIN letters longer */
export const follows = (w, u) => sameFamily(w, u) && w.length - u.length <= JOIN;

/** each target's cost as a word opening a family (its first path), in s */
export function freshCosts(p) {
	const d = degrees(p);
	const c = {};
	for (const [w, t] of Object.entries(p.targets)) {
		const path = t.paths[0];
		c[w] = fresh(path.reduce((a, i) => a + d[i], 0) / path.length);
	}
	return c;
}

/**
 * Expected times of a puzzle's targets: in the order the formula finds them (cheapest first),
 * cumulative, in ms.
 * @param {{letters: string[], edges: number[][], targets: Object<string, {paths: number[][]}>}} p
 * @param {number} [f] the factor (1: the plain formula)
 * @returns {{at: Object<string, number>, total: number}}
 */
export function expected(p, f = 1) {
	const c = freshCosts(p);
	const ws = Object.keys(c).sort((a, b) => c[a] - c[b] || (a < b ? -1 : 1));
	let t = 0;
	const at = {}, seen = [];
	for (const w of ws) {
		t += (seen.some(u => follows(w, u)) ? follow(w) : c[w]) * f;
		at[w] = Math.round(t * 1000);
		seen.push(w);
	}
	return { at, total: Math.round(t * 1000) };
}

/**
 * The factor from ratios, oldest first: geometric mean of the last FACTOR_N.
 * @param {number[]} ratios
 * @returns {{f: number, n: number}}
 */
export function factorOf(ratios) {
	const r = (ratios || []).filter(x => Number.isFinite(x) && x > 0).slice(-FACTOR_N);
	if (!r.length) return { f: 1, n: 0 };
	return { f: Math.exp(r.reduce((a, x) => a + Math.log(x), 0) / r.length), n: r.length };
}

/** the formula the ratios are taken against; a solve kept before it has ratios of an older one */
export const FORMULA = 3;

/** a solve's two ratios: time after bonus words / formula (the factor's), active / formula */
export function ratios(p, final, active) {
	const raw = expected(p).total || 1;
	return { ratio: final / raw, ratioActive: active / raw };
}

/** m:ss */
export function fmt(ms) {
	const s = Math.max(0, Math.round(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
