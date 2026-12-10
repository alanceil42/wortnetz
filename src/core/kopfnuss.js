// Kopfnüsse: hard extra boards, numbered on across the year batches (puzzles/kopfnuss-<start>.json,
// made by gen/gen.py --kopfnuss), the same for everyone. Each holds one rare word whose meaning
// the end screen shows. Pure: the page fetches the files after today's solve and asks here which
// one comes next. One at a time: the lowest number not solved yet, started or not.

import { kopfnussNo } from './game.js';

export const KIND = 'wortnetz-kopfnuss';

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const ID = /^b[0-9a-f]{10}$/;

/**
 * A pool file's boards as puzzles (no date, their number in "kopfnuss") and the words'
 * explanations, as a gloss file has them. Anything not in its shape is left out: a bad file
 * only takes its own boards away.
 * @returns {{boards: object[], gloss: object}}
 */
export function readPool(file) {
	if (!isObj(file) || file.kind !== KIND || !Array.isArray(file.boards)) return { boards: [], gloss: {} };
	const boards = file.boards.filter(b => isObj(b) && kopfnussNo(b.nr) && typeof b.id === 'string' && ID.test(b.id)
		&& Array.isArray(b.letters) && b.letters.length === 16 && Array.isArray(b.edges) && isObj(b.targets)
		&& typeof b.rare === 'string' && Object.hasOwn(b.targets, b.rare))
		.map(b => ({ ...b, date: null, kopfnuss: b.nr }));
	return { boards, gloss: isObj(file.gloss) ? file.gloss : {} };
}

/**
 * The pools of all batches by number, in the index's order (a later file wins a number both
 * have).
 * @returns {Map<number, object>} number -> puzzle, by number
 */
export function poolMap(files) {
	const m = new Map();
	for (const f of files) for (const b of readPool(f).boards) m.set(b.kopfnuss, b);
	return new Map([...m].sort((a, b) => a[0] - b[0]));
}

/**
 * What the card after today's solve offers.
 * @param {Map<number, object>} pool
 * @param {(nr: number) => boolean} solved
 * @param {(nr: number) => boolean} started an unsolved game of it is kept
 * @returns {{state: 'play'|'resume'|'done'|'none', nr: number|null}} none: no pool (not loaded,
 *   or none in the batches); done: every one solved
 */
export function next(pool, solved, started) {
	if (!pool.size) return { state: 'none', nr: null };
	for (const nr of pool.keys()) if (!solved(nr)) return { state: started(nr) ? 'resume' : 'play', nr };
	return { state: 'done', nr: null };
}
