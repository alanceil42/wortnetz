// Word explanations: the meanings of the German Wiktionary for a batch's words, one file per
// batch (puzzles/gloss-<start>.json, made by gen/gloss.py). Pure: the page fetches the files and
// asks here what to show for a word. Nothing of it is kept.

/** the board's spelling: upper case, ß as SS (Ä Ö Ü stay) */
export const key = w => String(w).replace(/[ßẞ]/g, 'SS').toUpperCase();

export const WIKI = 'https://de.wiktionary.org/wiki/';
export const LICENSE = { name: 'CC BY-SA 4.0', href: 'https://creativecommons.org/licenses/by-sa/4.0/' };
export const TEXT = {
	none: 'Für dieses Wort steht nichts im Wörterbuch.',
	loading: 'Die Erklärungen sind noch nicht geladen.',
};

/** an empty store: nothing loaded yet; files expected: how many gloss files are on their way */
export const store = (files = 0) => ({ words: new Map(), files, done: 0, failed: 0 });

const str = x => typeof x === 'string';

/**
 * A gloss file into the store. Anything not in its shape is skipped, so a bad file never breaks
 * the page; a later file wins a word both have.
 * @returns the number of words taken
 */
export function add(st, file) {
	st.done++;
	if (!file || file.kind !== 'wortnetz-gloss' || !file.words || typeof file.words !== 'object') { st.failed++; return 0; }
	let n = 0;
	for (const [w, v] of Object.entries(file.words)) {
		if (v === null) { st.words.set(key(w), null); n++; continue; }
		if (!Array.isArray(v)) continue;
		const entries = v.filter(e => Array.isArray(e) && str(e[0]) && str(e[1]) && Array.isArray(e[2]))
			.map(([lemma, pos, ms]) => ({ lemma, pos, senses: ms.filter(str).map(sense) }))
			.filter(e => e.senses.length);
		st.words.set(key(w), entries.length ? entries : null);
		n++;
	}
	return n;
}
/** a gloss file that didn't come */
export function fail(st) { st.done++; st.failed++; }

/** "[2a] umgangssprachlich: text" -> { n: '2a', text: 'umgangssprachlich: text' } */
export function sense(s) {
	const m = /^\[([0-9]{1,3}[a-z]?)\]\s+/.exec(s);
	return m ? { n: m[1], text: s.slice(m[0].length) } : { n: '', text: s };
}

/**
 * What to show for a word.
 * @returns { state: 'ok', entries: [{ lemma, pos, head, senses }], sources: [lemma] }
 *   | { state: 'none' } (nothing in the dictionary) | { state: 'loading' } (its file not here, yet or at all)
 *   head: the line over an entry's meanings: "Grundform: Haus (Substantiv)" when the lemma isn't
 *   the word, "Bank (Substantiv)" when the word has more than one entry, else ''
 */
export function lookup(st, word) {
	const k = key(word);
	if (!st.words.has(k)) return { state: st.done >= st.files && !st.failed ? 'none' : 'loading' };
	const es = st.words.get(k);
	if (!es) return { state: 'none' };
	const pos = e => (e.pos ? ` (${e.pos})` : '');
	const entries = es.map(e => ({
		...e,
		head: key(e.lemma) !== k ? `Grundform: ${e.lemma}${pos(e)}` : es.length > 1 ? `${e.lemma}${pos(e)}` : '',
	}));
	return { state: 'ok', entries, sources: [...new Set(es.map(e => e.lemma))] };
}

/** the Wiktionary page of a lemma */
export const wikiUrl = lemma => WIKI + encodeURIComponent(lemma.replace(/ /g, '_'));
