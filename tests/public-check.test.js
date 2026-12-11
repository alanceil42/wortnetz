// tools/public-check.sh on texts: the generic patterns, a terms file with made-up terms, the
// blanking of SVG path data and timestamps, and dictionary text exempt from terms only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'public-check.sh');
const dir = mkdtempSync(join(tmpdir(), 'wn-public-'));
writeFileSync(join(dir, 'person.txt'), 'Erika Mustermann\nMusterweg 1\n');
writeFileSync(join(dir, 'terms.txt'), '# made up\nfile: person.txt\n\\bZwergpudel\\b\n');
const run = (lines, name = 'text.txt', env = { PUBLIC_TERMS: join(dir, 'terms.txt') }) => {
	const f = join(mkdtempSync(join(dir, 't-')), name);
	mkdirSync(dirname(f), { recursive: true });
	writeFileSync(f, lines.join('\n') + '\n');
	return spawnSync('bash', [script, f], { encoding: 'utf8', env: { ...process.env, ...env } });
};
// the slips are put together at run time, so this file passes the check itself
const j = (...parts) => parts.join('');
const count = r => (r.stdout.match(/^[^ ]+:\d+:/gm) || []).length;

test('clean text, path data and timestamps pass', () => {
	const r = run(['Ein Wort am Tag.', '<path d="M3 12 A12 9 0 0 1 21 12"/>', '<polyline points="1 2 T12 3"/>',
		'"at":"2026-11-19T08:00:00.000Z"', 'Version 10.2 and 2.10.4.1', 'noreply@anthropic.com',
		'1+someone@users.noreply.github.com', "icon(path('M3 12 A12 9 0 0 1 21 12'))", 'erika@example.org',
		'someone@mail.invalid', 'load@days.js:12:3']);
	assert.equal(r.status, 0, r.stdout);
});

test('generic slips are found, without a terms file too', () => {
	const lines = [j('http://192.', '168.1.20/'), j('ssh 10', '.1.2.3'), j('a host box', '.local here'), j('/Us', 'ers/erika/x'),
		j('see https://claude', '.ai/code/abc'), j('mail erika', '@', 'web.de'), j('fd12', ':3456:: is local')];
	for (const env of [{ PUBLIC_TERMS: join(dir, 'terms.txt') }, { PUBLIC_TERMS: join(dir, 'none.txt') }]) {
		const r = run(lines, 'text.txt', env);
		assert.equal(r.status, 1);
		assert.equal(count(r), lines.length, r.stdout);
	}
});

test('terms, names from the file and record numbers, also beside path data', () => {
	const r = run(['<path d="M3 12 A12 9"/> Zwergpudel', '"at":"2026-11-19T08:00:00.000Z", "by":"Erika"',
		j('<path d="M1 2"/><!-- see N', '11 -->'), 'Musterweg 1']);
	assert.equal(r.status, 1);
	assert.equal(count(r), 4, r.stdout);
});

test('dictionary text skips the terms, not the addresses', () => {
	assert.equal(run([j('{"ERIKA":[["Erika","Substantiv",["[1] Heidekraut, A', '12"]]]}')], 'puzzles/gloss-2026-01-01.json').status,
		0);
	const r = run([j('{"X":[["x","",["see 192', '.168.0.1"]]]}')], 'puzzles/gloss-2026-01-01.json');
	assert.equal(r.status, 1, r.stdout);
	// a Kopfnuss pool carries its own explanations: the same
	assert.equal(run([j('{"gloss":{"ERIKA":[["Erika","Substantiv",["[1] Heidekraut, A', '12"]]]}}')], 'puzzles/kopfnuss-2026-01-01.json').status,
		0);
	assert.equal(run([j('{"gloss":{"X":[["x","",["see 192', '.168.0.1"]]]}}')], 'puzzles/kopfnuss-2026-01-01.json').status, 1);
	// a batch is no dictionary: the terms hold
	assert.equal(run([j('{"ERIKA":"A', '12"}')], 'puzzles/batch-2026-01-01.json').status, 1);
});
