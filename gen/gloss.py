#!/usr/bin/env python3
# gloss.py — word explanations for a batch: the meanings of the German Wiktionary, as extracted by
# wiktextract and published by kaikki.org (CC BY-SA 4.0), shortened for the page.
#
#	python3 -I gen/gloss.py [puzzles/batch-2026-11-30.json ...] [--data ../wortnetz-private/gen]
#	                        [--out puzzles] [--stats]
#
# For every batch in index.json (or the ones named) writes puzzles/gloss-<start>.json and names it
# in the batch's index entry ("gloss"); a batch's Kopfnuss pool (index "kopfnuss", gen.py
# --kopfnuss) gets the explanations of its boards' words in its own "gloss" field. Every target and bonus word of the batch has a key: a list
# of [Grundform, Wortart, [meaning, ...]] or null (nothing in the dictionary). A second run gives
# the same bytes. The dump is not in this repository; never run in CI.
#
# Rules:
# - key: upper case, ß and ẞ as SS (the board's letters); Ä Ö Ü stay
# - a word's own German entries first (senses that are no "form-of" line); the base forms its
#   form-of senses point to (HÄUSER -> Haus) only when it has no own entry with a meaning
# - left out: names (pos "name"), meanings tagged vulgar or impolite (vulgär, derb; or marked so in
#   their raw labels), meanings without text; derogatory meanings (tagged abwertend, or a text
#   that starts so) only when the word has no other, then labelled "abwertend" unless the text
#   says it (MIES, NERD, GETUE have only such meanings)
# - at most MAX_ENTRIES entries, MAX_SENSES meanings each, MAX_CHARS characters a meaning (cut
#   at a word, "…"); a meaning keeps its Wiktionary number ("[2a] ...") and the common usage
#   labels in front ("umgangssprachlich: ..."), the other tags are dropped
# - gen/gloss-fix.txt: WORT<TAB>text replaces the word's meanings by the text (under its first
#   entry's Grundform), WORT<TAB>- removes the word's explanation (null)
#
# The dump is untrusted data: this script only reads it as JSON lines and never runs from its folder.
import argparse, gzip, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DUMP = 'dewiktionary-2026-11-01.jsonl.gz'   # kaikki.org/dewiktionary/raw-wiktextract-data.jsonl.gz
SOURCE = 'de.wiktionary.org, dump 2026-11-01, wiktextract via kaikki.org'
LICENSE = 'CC BY-SA 4.0'
MAX_ENTRIES = 3
MAX_SENSES = 4
MAX_CHARS = 200
NAMES = {'name', 'proper noun'}
DROP_TAGS = {'vulgar', 'impolite'}               # vulgär, derb: always out
LAST_TAGS = {'derogatory', 'pejorative'}          # abwertend: only when a word has nothing else
DROP_RAW = re.compile(r'vulgär|beleidigend|derb|Schimpfwort|obszön|Vulgärsprache', re.I)
LAST_RAW = re.compile(r'abwertend|pejorativ', re.I)
LAST_TEXT = re.compile(r'\(?(abwertend|pejorativ)', re.I)   # at a meaning's start
# the common usage tags (the top ones by count among the dump's German meanings), as Wiktionary
# writes them; in this order before the meaning. Grammar and subject tags are dropped.
LABELS = [
	('archaic', 'veraltet'), ('outdated', 'veraltet'), ('historical', 'historisch'),
	('colloquial', 'umgangssprachlich'), ('casual', 'salopp'), ('literary', 'gehoben'),
	('gehoben', 'gehoben'), ('poetic', 'dichterisch'), ('humorous', 'scherzhaft'),
	('jocular', 'scherzhaft'), ('jargon', 'fachsprachlich'), ('figurative', 'übertragen'),
	('rare', 'selten'), ('regional', 'regional'), ('Austrian German', 'österreichisch'),
	('Swiss Standard German', 'schweizerisch'), ('Germany', 'Deutschland'),
	('North German', 'norddeutsch'), ('South German', 'süddeutsch'), ('South-German', 'süddeutsch'),
	('Bavarian', 'bayrisch'), ('Swabian', 'schwäbisch'),
]
WORD = re.compile(r'^\{"word": "((?:[^"\\]|\\.)*)"')


def key(w):
	return w.replace('ß', 'SS').replace('ẞ', 'SS').upper()


def lines(path):
	"""(word, line) of the dump, the word read from the line's start without parsing the rest"""
	with gzip.open(path, 'rt', encoding='utf-8') as f:
		for line in f:
			m = WORD.match(line)
			if m: yield json.loads(f'"{m.group(1)}"'), line


def german(line):
	e = json.loads(line)
	return e if e.get('lang_code') == 'de' and e.get('pos') not in NAMES else None


def form_of(s):
	return 'form-of' in (s.get('tags') or []) or bool(s.get('form_of'))


def clean(s):
	"""wiktextract's superscripts: '^([1])' after a word points at that word's meaning (dropped),
	'unter ^([1])' at one of this word's (kept as [1]); other marks (^☆) dropped"""
	s = re.sub(r'(^|\s)\^\((\[[^\]]+\])\)', r'\1\2', s)
	s = re.sub(r'\^\([^)]*\)', '', s)
	s = re.sub(r'\^\S', '', s)
	return ' '.join(s.split()).rstrip(' ;,')


def cut(s, n=MAX_CHARS):
	if len(s) <= n: return s
	s = s[:n - 1]
	if ' ' in s: s = s.rsplit(' ', 1)[0]
	return s.rstrip(' ,;:(') + '…'


def meaning(s, last=False):
	"""a sense as the page shows it, or None when it is left out; last: the derogatory ones too"""
	tags = s.get('tags') or []
	raw = s.get('raw_tags') or []
	if DROP_TAGS & set(tags) or 'no-gloss' in tags: return None
	if any(DROP_RAW.search(r) for r in raw): return None
	gl = [g for g in s.get('glosses') or [] if g and g.strip()]
	if not gl: return None
	# a sub-sense (2a) carries its parent's gloss first: its own is the last
	text = cut(clean(gl[-1]))
	if not text: return None
	# derogatory by its tags, or by its text alone ("abwertend für ...", "abwertende Bezeichnung
	# ..."): the dump has no tag for those; such a text needs no label in front
	said = bool(LAST_TEXT.match(text))
	low = said or bool(LAST_TAGS & set(tags)) or any(LAST_RAW.search(r) for r in raw)
	if low and not last: return None
	labels = ['abwertend'] if low and not said else []
	for t, de in LABELS:
		if t in tags and de not in labels: labels.append(de)
	if labels: text = ', '.join(labels) + ': ' + text
	n = (s.get('sense_index') or '').strip()
	return f'[{n}] {text}' if n else text


def own(e, last=False):
	"""an entry's meanings (form-of senses aside), in order"""
	return [m for m in (meaning(s, last) for s in e.get('senses') or [] if not form_of(s)) if m]


def explain(entries, lemmas):
	"""entries: the word's German entries; lemmas: base form -> its entries.
	-> (list or None, 'own' | 'base' | 'none'). Derogatory meanings only when nothing else is there."""
	seen = []
	for e in entries:
		for s in e.get('senses') or []:
			if not form_of(s): continue
			for f in s.get('form_of') or []:
				w = f.get('word')
				if w and w not in seen: seen.append(w)
	for last in (False, True):
		out = [[e['word'], e.get('pos_title') or '', ms[:MAX_SENSES]] for e in entries for ms in [own(e, last)] if ms]
		if out: return out[:MAX_ENTRIES], 'own'
		out = [[le['word'], le.get('pos_title') or '', ms[:MAX_SENSES]] for w in seen for le in lemmas.get(w, []) for ms in [own(le, last)] if ms]
		if out: return out[:MAX_ENTRIES], 'base'
	return None, 'none'


def fixes(path):
	"""gloss-fix.txt: {WORT: text or None}"""
	res = {}
	if not os.path.exists(path): return res
	with open(path, encoding='utf-8') as f:
		for n, line in enumerate(f, 1):
			line = line.rstrip('\n')
			if not line.strip() or line.startswith('#'): continue
			if '\t' not in line: sys.exit(f'{path}:{n}: WORT<TAB>text or WORT<TAB>-')
			w, text = line.split('\t', 1)
			res[key(w.strip())] = None if text.strip() == '-' else text.strip()
	return res


def batch_words(b):
	ws = set()
	for d in b['days']: ws |= set(d['targets']) | set(d['bonus'])
	return ws


def pool_words(p, bonus=True):
	"""the words of a Kopfnuss pool's boards"""
	ws = set()
	for b in p['boards']: ws |= set(b['targets']) | (set(b['bonus']) if bonus else set())
	return ws


def build(words, data):
	"""{WORT: explanation or None} for the words, from the dump (two passes)"""
	path = os.path.join(data, DUMP)
	if not os.path.exists(path): sys.exit(f'gloss.py: {path} missing (kaikki.org dewiktionary, see {DUMP} in gloss.py)')
	hits = {}
	for w, line in lines(path):
		k = key(w)
		if k in words:
			e = german(line)
			if e: hits.setdefault(k, []).append(e)
	need = set()
	for es in hits.values():
		for e in es:
			for s in e.get('senses') or []:
				if form_of(s): need |= {f.get('word') for f in s.get('form_of') or [] if f.get('word')}
	lemmas = {}
	for w, line in lines(path):
		if w in need:
			e = german(line)
			if e: lemmas.setdefault(w, []).append(e)
	both = {k: explain(hits.get(k, []), lemmas) for k in words}
	return {k: v[0] for k, v in both.items()}, {k: v[1] for k, v in both.items()}


def apply_fixes(res, fx):
	for w, text in fx.items():
		if w not in res: continue
		if text is None: res[w] = None
		else:
			first = res[w][0] if res[w] else [w.capitalize(), '', []]
			res[w] = [[first[0], first[1], [text]]]


def write(path, obj):
	with open(path + '.part', 'w', encoding='utf-8') as f:
		json.dump(obj, f, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
	os.replace(path + '.part', path)


def run(out, data, names=None, stats=False):
	"""gloss files for the batches named (file names in out) or every batch of index.json;
	sets each index entry's "gloss" field"""
	ipath = os.path.join(out, 'index.json')
	idx = json.load(open(ipath, encoding='utf-8'))
	todo = [i for i in idx['batches'] if not names or i['file'] in names]
	if names and len(todo) != len(set(names)): sys.exit(f'gloss.py: not all of {sorted(names)} in index.json')
	batches = {i['file']: json.load(open(os.path.join(out, i['file']), encoding='utf-8')) for i in todo}
	pools = {i['file']: json.load(open(os.path.join(out, i['kopfnuss']), encoding='utf-8')) for i in todo if i.get('kopfnuss')}
	words = set().union(*(batch_words(b) for b in batches.values()), *(pool_words(p) for p in pools.values()))
	res, kind = build(words, data)
	apply_fixes(res, fixes(os.path.join(HERE, 'gloss-fix.txt')))
	for i in todo:
		b = batches[i['file']]
		gname = f"gloss-{b['start']}.json"
		ws = batch_words(b)
		write(os.path.join(out, gname), {'v': 1, 'kind': 'wortnetz-gloss', 'batch': i['file'], 'source': SOURCE,
			'license': LICENSE, 'words': {w: res[w] for w in sorted(ws)}})
		i['gloss'] = gname
		T = {w for d in b['days'] for w in d['targets']}
		B = ws - T
		print(f"wrote {gname}: targets {sum(1 for w in T if res[w])} of {len(T)}, bonus {sum(1 for w in B if res[w])} of {len(B)}", flush=True)
		if stats: report(b, res, kind)
		if i['file'] in pools:
			# the batch's Kopfnuss pool carries its own explanations (gen.py --kopfnuss)
			p = pools[i['file']]
			p['gloss'] = {w: res[w] for w in sorted(pool_words(p))}
			p['source'], p['license'] = SOURCE, LICENSE
			with open(os.path.join(out, i['kopfnuss']) + '.part', 'w', encoding='utf-8') as f:
				json.dump(p, f, ensure_ascii=False, separators=(',', ':'))
			os.replace(os.path.join(out, i['kopfnuss']) + '.part', os.path.join(out, i['kopfnuss']))
			T = pool_words(p, bonus=False)
			print(f"wrote {i['kopfnuss']}: targets {sum(1 for w in T if res[w])} of {len(T)}", flush=True)
	with open(ipath + '.part', 'w', encoding='utf-8') as f:
		json.dump(idx, f, ensure_ascii=False, indent='\t')
		f.write('\n')
	os.replace(ipath + '.part', ipath)


def report(b, res, kind):
	T = {w for d in b['days'] for w in d['targets']}
	B = batch_words(b) - T
	for name, ws in (('targets', T), ('bonus', B)):
		c = {k: sum(1 for w in ws if kind[w] == k and res[w]) for k in ('own', 'base')}
		print(f"  {name}: {len(ws)} distinct, {c['own']} own entry, {c['base']} via base form, {len(ws) - c['own'] - c['base']} none")
	slots = [w for d in b['days'] for w in d['targets']]
	print(f"  target slots {sum(1 for w in slots if res[w])} of {len(slots)}; days with every target "
		f"{sum(1 for d in b['days'] if all(res[w] for w in d['targets']))} of {len(b['days'])}")


def main():
	ap = argparse.ArgumentParser(description='wortnetz word explanations from the German Wiktionary')
	ap.add_argument('files', nargs='*', help='batch files (default: every batch in index.json)')
	ap.add_argument('--out', default=os.path.join(HERE, '..', 'puzzles'))
	ap.add_argument('--data', default=os.environ.get('WORTNETZ_DATA', os.path.join(HERE, '..', '..', 'wortnetz-private', 'gen')))
	ap.add_argument('--stats', action='store_true', help='coverage per batch')
	a = ap.parse_args()
	run(a.out, a.data, [os.path.basename(f) for f in a.files] or None, a.stats)


if __name__ == '__main__':
	main()
