// Word explanations (src/core/gloss.js): the lookup the page asks, and the gloss files the page
// serves against their batches (made by gen/gloss.py from the Wiktionary dump, not in CI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as gl from '../src/core/gloss.js';

const dir = new URL('../puzzles/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8'));
const file = words => ({ v: 1, kind: 'wortnetz-gloss', words });

test('key: the board\'s spelling', () => {
	assert.equal(gl.key('Straße'), 'STRASSE');
	assert.equal(gl.key('GRÖẞE'), 'GRÖSSE');
	assert.equal(gl.key('Bär'), 'BÄR');
});

test('a sense keeps its number apart from its text', () => {
	assert.deepEqual(gl.sense('[2a] umgangssprachlich: Haus'), { n: '2a', text: 'umgangssprachlich: Haus' });
	assert.deepEqual(gl.sense('ohne Nummer [1]'), { n: '', text: 'ohne Nummer [1]' });
});

test('lookup: own entry, base form, several entries, none, not loaded', () => {
	const st = gl.store(2);
	assert.equal(gl.lookup(st, 'HAUS').state, 'loading');
	gl.add(st, file({
		HAUS: [['Haus', 'Substantiv', ['[1] Gebäude', '[2] Familie']]],
		HÄUSER: [['Haus', 'Substantiv', ['[1] Gebäude']]],
		BANK: [['Bank', 'Substantiv', ['[1] Sitz']], ['Bank', 'Substantiv', ['[1] Geldinstitut']]],
		XYZW: null,
	}));
	const haus = gl.lookup(st, 'haus');
	assert.equal(haus.state, 'ok');
	assert.equal(haus.entries[0].head, '');
	assert.deepEqual(haus.entries[0].senses, [{ n: '1', text: 'Gebäude' }, { n: '2', text: 'Familie' }]);
	assert.deepEqual(haus.sources, ['Haus']);
	assert.equal(gl.lookup(st, 'HÄUSER').entries[0].head, 'Grundform: Haus (Substantiv)');
	const bank = gl.lookup(st, 'BANK');
	assert.deepEqual(bank.entries.map(e => e.head), ['Bank (Substantiv)', 'Bank (Substantiv)']);
	assert.deepEqual(bank.sources, ['Bank']);
	assert.equal(gl.lookup(st, 'XYZW').state, 'none');
	assert.equal(gl.lookup(st, 'ABCD').state, 'loading', 'one file still on its way');
	gl.add(st, file({}));
	assert.equal(gl.lookup(st, 'ABCD').state, 'none', 'every file here');
});

test('a file that failed or is malformed leaves the words it would have had "not loaded"', () => {
	const st = gl.store(2);
	gl.fail(st);
	assert.equal(gl.add(st, { kind: 'other' }), 0);
	assert.equal(gl.lookup(st, 'HAUS').state, 'loading');
	const st2 = gl.store(1);
	gl.add(st2, file({ A: 'x', B: [[1, 2, 3]], C: [['C', '', ['[1] c', 5]]] }));
	assert.equal(gl.lookup(st2, 'A').state, 'none', 'a word not in its shape: nothing to show');
	assert.equal(gl.lookup(st2, 'B').state, 'none');
	assert.deepEqual(gl.lookup(st2, 'C').entries[0].senses, [{ n: '1', text: 'c' }]);
});

test('the Wiktionary link of a lemma', () => {
	assert.equal(gl.wikiUrl('Haus'), 'https://de.wiktionary.org/wiki/Haus');
	assert.equal(gl.wikiUrl('Grüne Welle'), 'https://de.wiktionary.org/wiki/Gr%C3%BCne_Welle');
});

for (const b of index.batches) {
	test(`${b.file}: its gloss file names it and holds every target and bonus word`, () => {
		assert.ok(b.gloss, 'index.json: no gloss field');
		const u = new URL(b.gloss, dir);
		assert.ok(existsSync(u), b.gloss);
		const g = JSON.parse(readFileSync(u, 'utf8'));
		assert.equal(g.kind, 'wortnetz-gloss');
		assert.equal(g.batch, b.file);
		assert.equal(g.license, 'CC BY-SA 4.0');
		const days = JSON.parse(readFileSync(new URL(b.file, dir), 'utf8')).days;
		const words = new Set(days.flatMap(d => [...Object.keys(d.targets), ...d.bonus]));
		for (const w of words) assert.ok(w in g.words, w);
		for (const [w, v] of Object.entries(g.words)) {
			if (v === null) continue;
			assert.ok(v.length >= 1 && v.length <= 3, w);
			for (const [lemma, , ms] of v) {
				assert.ok(lemma && ms.length >= 1 && ms.length <= 4, w);
				for (const m of ms) assert.ok(m.length <= 300 && !/\^\(|\{\{|<|>/.test(m), `${w}: ${m}`);
			}
		}
	});
}
