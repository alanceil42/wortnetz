// The share line after a solve (src/core/share.js): the day, the time, the hints, a row of a
// square per word and a bulb per hint, the address; never a word of the board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareText, hintsText, pageUrl } from '../src/core/share.js';

const URL_ = 'https://example.github.io/wortnetz/';
const sq = n => '\u{1F7E9}'.repeat(n), bulb = n => '\u{1F4A1}'.repeat(n);

test('the line, the row, the address, each on a line of its own', () => {
	assert.equal(shareText({ date: '2026-12-03', ms: 161_400, hints: 1, words: 12, url: URL_ }), `wortnetz Do 3.12.: 2:41, 1 Tipp\n${sq(12)} ${bulb(1)}\n${URL_}`);
	assert.equal(shareText({ date: '2026-12-24', ms: 59_600, hints: 0, words: 14 }), `wortnetz Do 24.12.: 1:00, ohne Tipp\n${sq(14)}`);
	assert.equal(shareText({ date: '2027-01-01', ms: 754_000, hints: 3, words: 9 }), `wortnetz Fr 1.1.: 12:34, 3 Tipps\n${sq(9)} ${bulb(3)}`);
});

test('with the time hidden the line says "gelöst" instead', () => {
	assert.equal(shareText({ date: '2026-12-03', ms: 161_400, hints: 2, words: 3, hideTime: true }), `wortnetz Do 3.12.: gelöst, 2 Tipps\n${sq(3)} ${bulb(2)}`);
});

test('hints: none, one, more', () => {
	assert.deepEqual([0, 1, 2, 3].map(hintsText), ['ohne Tipp', '1 Tipp', '2 Tipps', '3 Tipps']);
});

test('the address drops query, fragment and index.html', () => {
	assert.equal(pageUrl('https://example.github.io/wortnetz/'), URL_);
	assert.equal(pageUrl('https://example.github.io/wortnetz/index.html?x=1#y'), URL_);
	assert.equal(pageUrl('http://127.0.0.1:8003/wortnetz/'), 'http://127.0.0.1:8003/wortnetz/');
});

test('no word of the board gets in: only the day, digits, fixed words and the row', () => {
	const [line, row] = shareText({ date: '2026-12-03', ms: 161_400, hints: 1, words: 12 }).split('\n');
	assert.match(line, /^wortnetz (Mo|Di|Mi|Do|Fr|Sa|So) \d+\.\d+\.: \d+:\d\d, (ohne Tipp|\d Tipps?)$/u);
	assert.match(row, /^(\u{1F7E9})+( (\u{1F4A1})+)?$/u);
});
