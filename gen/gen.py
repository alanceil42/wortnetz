#!/usr/bin/env python3
# wortnetz generator 4: a batch of daily puzzles.
#
#	python3 gen/gen.py --days 365 --start 2026-11-26           writes puzzles/batch-2026-11-26.json
#	                   [--out puzzles] [--data ../wortnetz-private/gen] [--seed 1]
#	python3 gen/gen.py --board 501 [--theme Auto]               one themed board, printed (a probe)
#	python3 gen/gen.py --redo 2027-01-05,2027-03-02             new boards for these days only (after
#	                                                            a list fix; the other days stay)
#	python3 gen/gen.py --rebonus                                every day's bonus list by today's
#	                                                            lists, boards unchanged
#	python3 gen/gen.py --kopfnuss 60 [--batch batch-2026-11-30.json]   the batch's Kopfnuss pool:
#	                                                            hard extra boards, one rare word each
#
# What changed for 0.2 (generator 4):
# - a board is the best of MAX_TRIES tries, no wall time: a seed always gives the same board
# - themes: every board places 2-3 words of one group from themes.txt first, then fills;
#   theme words are targets even when rare; the group and its words are kept per board
# - no headline twice and no pair of theme words twice across all batches in --out, not only
#   within one; a new batch cuts the earlier batches at its start
# - disallow.txt (prefix) and disallow-exact.txt (the word only) are read from the data folder
#   (private), like the lexicon
# - base forms: nouns.tsv (nouns.py, from Wiktionary) says which words
#   are noun lemmas (AUGE, KATZE, MEINUNG) and which only plurals (GESETZE, HÜTE, THEMEN);
#   Hunspell stores AUGE as Aug + e exactly like GESETZE as Gesetz + e
# - no zu-infinitive as a target (ANZULEGEN); easy days skip a compound that already failed
# 0.2.2: short imperatives (LIEG) are bonus words; allow.txt holds sailing words
# 0.5: no board over HARD_CAP by the page's expected time (draft3): busy boards were the slow days
# 0.6: word explanations: --redo, --rebonus and a new batch end with gloss.py for the batches they
#   wrote (needs the Wiktionary dump in --data)
# 0.7: --kopfnuss: a pool of hard extra boards per batch, each with one rare noun whose meaning
#   the page shows at the end (puzzles/kopfnuss-<start>.json, its explanations inside);
#   kopfnuss-skip.txt keeps words out (peoples, nations, followers of a faith); after the first
#   two on a test instance went too easy: rarer words (under KN_ZIPF, the name test lifted: the
#   meaning's "Substantiv" keeps names out), over KN_CAP, KN_LINES to KN_MAXLINES lines
# 0.8: word cores: score() rewards a target found inside several others (core()); --redo --jobs N
#   makes the days in N processes; --kopfnuss-redo makes new boards for Kopfnüsse with the same
#   rare word; --rebonus also refreshes the Kopfnuss pools from KN_RULES_FROM
# 0.2.4: --rebonus: a list change that only adds bonus words refreshes every day's bonus list in
#   place (boards and ids unchanged); --redo alone left them on the days it didn't touch
#
# Generator 3 (0.1):
# Grown from generator 2, a prototype. What changed for 0.1:
# - one JSON per batch, one puzzle per day from --start; puzzles/index.json lists the batches
# - each board's id is a hash of its letters and lines (g2-302 once named two boards)
# - easy boards ("a nice breather"): about two a week, never on two days in a row, each
#   with a 12-16 letter compound as its headline whose two parts are targets too
# - no inflected verb form as a target (BRICHT, TRAF, GALT: igerman98 stores strong-verb forms as
#   stems of their own); the imperative rule no longer needs form + T in wordfreq (EICH: EICHT
#   isn't in its top 200,000, so the old rule never fired)
# - allow.txt: bonus words the lexicon lacks (BRIE, DART, LEIN), never targets
# - each target carries what the page's expected time needs: z (Zipf) and fam (its stem's family)
#
# Data (--data, or WORTNETZ_DATA): lexicon.tsv (lexicon.py, from the word list `words`),
# nounstems.txt, lowstems.txt, nouns.tsv (nouns.py), disallow.txt, disallow-exact.txt and the
# igerman98 dictionary in package/ (npm pack dictionary-de@3.0.0). The other word lists, themes.txt
# and rules-from.txt (the first day the word rules hold for) are here in gen/.
#
# 0.3 (the fuller lexicon): the Scrabble-style word list is the base, so every inflected form it
# has is a bonus word and its stray names go by Wiktionary's name rows; simple nouns of 4-9
# letters may be targets down to NOUN_FLOOR; fill words picked uniformly, or weighted by Zipf
# (PICK_MID, PICK_SD: off by default); a compound splits without a link first
import argparse, datetime, hashlib, itertools, json, math, os, random, re, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
MAX_TRIES = int(os.environ.get('MAX_TRIES', 1000))  # board attempts per board (no wall time: a seed always gives the same board)
CAP = 300            # placements enumerated per word (randomised DFS, then best by reuse)
N = 4
GEN = 'g4'
MIN_GAP = 28         # days before a theme group comes back (a seasonal one: SEASON_GAP)
SEASON_GAP = 6
NOUN_FLOOR = 2.0     # the Zipf a simple noun target needs (other targets: 3.0)
PICK_MID = float(os.environ.get('PICK_MID', 2.5))   # fill picks: rare words fade out around here
PICK_SD = float(os.environ.get('PICK_SD', 0))       # ... over this width; 0: every pool word alike (the default)
EASY_PROBE = 250     # an easy board's pairing of headline and group is dropped if these tries keep none
HARD_CAP = 291       # s: no board whose expected time (draft3, the page's formula) is over 1.5 x the median
                     # of the 2026-11-30 batch (194 s); the days past it were one player's slowest
CAP_FROM = '2026-12-07'   # the first day the cap holds for (check.py); days before stay as played

DATA = None
LEX = {}             # WORD -> (zipf_de, zipf_en, kind, stem, flags)
NAMES = STOP = BAD = EXACT = NOUNS = LOWS = ALLOW = LEMMA = PLURAL = set()
TARGET = set(); PRE = set(); POOL = []; POOL_CUM = []; SEEDS = []; LONG = []
THEMES = []          # (name, window or None, [usable words]); window = ('MM-DD', 'MM-DD')
THEME = set()        # every usable theme word


def wordfile(path):
	try:
		with open(path, encoding='utf-8') as f:
			return {w for l in f for w in l.split('#')[0].upper().split()}
	except FileNotFoundError:
		return set()


def rules_from():
	"""the first day the word rules hold for (rules-from.txt); days before it stay as played"""
	with open(os.path.join(HERE, 'rules-from.txt'), encoding='utf-8') as f:
		return next(l.strip() for l in f if l.strip() and not l.startswith('#'))


def bad(w):
	return w in EXACT or any(w.startswith(b) for b in BAD)


def namelike(w):
	z, ze, kind, stem, flags = LEX[w]
	return stem[:1].isupper() and set(flags) <= set('SmR')


def up(s):
	return s.upper().replace('ß', 'SS')


def verbform(w):
	"""an inflected verb form igerman98 keeps as a stem of its own: fand/Z, galt/VZ, bricht/VXW"""
	z, ze, kind, stem, flags = LEX[w]
	f = set(flags)
	return bool(stem[:1].islower() and f and f <= set("EVWXZ") and f & set("VWXZ") and w not in NOUNS)


def imperative(w):
	"""a verb stem used as imperative or first person: STEH, SETZ, EICH (eichen), WANDER"""
	z, ze, kind, stem, flags = LEX[w]
	if kind != 'infl' or not stem[:1].islower() or w.endswith('E') or w in NOUNS:
		return False
	if w.endswith('ER') and w[:-2] in LEX:
		return False                                   # a comparative (MILDER)
	st = up(stem)
	if st.endswith('EN') and w == st[:-2]:
		return True                                    # eichen -> EICH (not needing EICHT)
	if re.search('[LR]N$', st) and w == st[:-1]:
		return True                                    # wandern -> WANDER
	return (w + 'T') in LEX and LEX[w + 'T'][3] == stem   # the old rule, still right where it fires


SEP = ('', 'AB', 'AN', 'AUF', 'AUS', 'BEI', 'DAR', 'EIN', 'FEST', 'HER', 'HIN', 'MIT', 'NACH', 'UM',
	'VOR', 'WEG', 'ZU', 'ZURÜCK', 'ÜBER', 'DURCH')


def participle(w):
	"""a past participle: GELEBT, GELEISTET, ZUGETRAUT, BEMERKT (Hunspell keeps them as adjectives),
	and since 0.2 also without the adjective flag: GEKLICKT, GEGUCKT, GEHOLFEN, NACHGEGANGEN"""
	z, ze, kind, stem, flags = LEX[w]
	if not stem[:1].islower():
		return False
	def verb(v):
		return v in LEX and LEX[v][2] == 'base' and LEX[v][3][:1].islower()
	for pre in SEP:
		r = w[len(pre):]
		if not w.startswith(pre) or not r.startswith('GE') or len(r) < 5: continue
		r = r[2:]
		if r.endswith('ET') and verb(pre + r[:-2] + 'EN'): return True
		if r.endswith('T') and (verb(pre + r[:-1] + 'EN') or verb(pre + r[:-1] + 'N')): return True
		if r.endswith('EN') and len(r) >= 5 and 'I' not in flags: return True   # strong: GEHOLFEN; not GEWINNEN (an infinitive, flag I)
	if w[:2] in ('BE', 'ER', 'GE', 'VE', 'ZE', 'EN') and w.endswith('T'):
		if verb(w[:-1] + 'EN') or (w.endswith('ET') and verb(w[:-2] + 'EN')): return True
	return False


SEP_IMP = ('AB', 'AN', 'AUF', 'AUS', 'BEI', 'DA', 'DAR', 'DURCH', 'EIN', 'FEST', 'FORT', 'HER', 'HIN',
	'HINTER', 'KENNEN', 'KLAR', 'LOS', 'MIT', 'NACH', 'UM', 'UNTER', 'VOR', 'WEG', 'WEITER', 'WIEDER',
	'WOHL', 'ZU', 'ZURÜCK', 'ZUSAMMEN', 'ÜBER')


def short_imperatives():
	"""imperatives without -e (LIEG, BEKOMM, VERLIER): igerman98 lacks them and wordfreq has few, so
	they were no words at all; bonus words since 0.2.2, never targets. Only where the -st form is the
	same verb's (LIEGST; not GEBST or NEHMST, whose imperatives are GIB and NIMM), not after d or t
	or a consonant + n or m (REDE, ÖFFNE), and no separable verb (HOL AB, not ABHOL). [(WORD, stem)]"""
	def verb(v):
		return v in LEX and LEX[v][2] == 'base' and LEX[v][3][:1].islower()
	out = []
	for w, (z, ze, kind, stem, flags) in list(LEX.items()):
		if kind != 'base' or not stem[:1].islower() or not w.endswith('EN') or up(stem) != w: continue
		x = w[:-2]
		if len(x) < 4 or x in LEX or x in NAMES or bad(x) or x[-1] in 'DT': continue
		if re.search('(?:[^LRNMH]|CH)[NM]$', x): continue
		if any(x.startswith(p) and verb(x[len(p):] + 'EN') for p in SEP_IMP): continue
		if any(x + e in LEX and LEX[x + e][3] == stem for e in ('ST', 'EST')): out.append((x, stem))
	return out


def zu_infinitive(w):
	"""a zu-infinitive Hunspell keeps as a stem of its own: ANZULEGEN, ABZUSEHEN, ZUZUGEBEN (0.2,
	189 targets); not a verb of its own in HINZU- (hinzugeben, hinzukommen: flag I)"""
	z, ze, kind, stem, flags = LEX[w]
	if 'I' in flags or not stem[:1].islower(): return False
	for pre in SEP[1:]:
		if w.startswith(pre + 'ZU') and len(w) > len(pre) + 4:
			v = pre + w[len(pre) + 2:]
			if v.endswith('N') and v in LEX and LEX[v][2] == 'base' and LEX[v][3][:1].islower(): return True
	return False


def plural(w):
	"""a noun plural Hunspell keeps as a stem for compounds: THEMEN, KONTEN, FIRMEN, MEDIEN, NAMEN"""
	z, ze, kind, stem, flags = LEX[w]
	if not stem[:1].isupper() or not w.endswith('N') or w in LEMMA: return False   # SAMEN, DRACHEN
	sing = [w[:-2] + 'A', w[:-2] + 'O', w[:-2] + 'UM', w[:-1]] if w.endswith('EN') else [w[:-1]]
	return any(s != w and s in NOUNS and s in LEX and LEX[s][2] == 'base' for s in sing)


def why_not_target(w, hand=False, floor=3.0):
	"""None when w may be a target; hand: a word picked by hand (a theme word), which
	may be rare or an English loan; floor: the Zipf a target needs (4 letters: 0.3 more)"""
	z, ze, kind, stem, flags = LEX[w]
	if w in ALLOW and kind == 'allow': return 'allow'
	if kind == 'imp': return 'imperative'
	if w in STOP: return 'stop'
	if namelike(w) and ze >= 3.0 and w not in LEMMA: return 'name?'
	if not hand and z < floor + (0.3 if len(w) == 4 else 0): return 'rare'
	if not hand and ze - z >= 1.0: return 'english'
	if verbform(w): return 'verbform'
	if imperative(w): return 'imperative'
	if participle(w): return 'participle'
	if zu_infinitive(w): return 'zu-infinitive'
	if plural(w): return 'plural'
	return None


def form_ok(w):
	"""base forms only"""
	z, ze, kind, stem, flags = LEX[w]
	# a noun plural that is no lemma (GESETZE; HÜTE, THEMEN, which Hunspell keeps as stems), unless
	# it is also a verb or adjective in its base form (TRAGEN, WARTEN: DIE TRAGEN is no noun of ours)
	if w in PLURAL and w not in LEMMA and not (kind == 'base' and stem[:1].islower()) \
		and not (w in LOWS and w not in NOUNS): return False
	if kind == 'base': return True
	# a free compound only when Wiktionary has it as a noun lemma: the frequency list also holds
	# inflected compounds (BAHNHOFS, FACHKRÄFTEN) and compound names (DARMSTADT, BACHMANN)
	if kind == 'comp': return w in LEMMA
	# lexicon.tsv keeps only Hunspell's first reading: SCHRAUBE came out as a form of schrauben,
	# but it is also the noun Schraube. A word that is itself a noun stem is a base form. (0.1 also
	# took any lowercase stem: that let in compound parts like ZEIGE- and plurals like PUNKTE.)
	if w in NOUNS: return True
	# a noun lemma Hunspell stores as a noun stem + ending: AUGE (Aug + e), KATZE, MEINUNG (Meinen +
	# ung); not a verb or adjective form Wiktionary also lists as a noun (SCHAUTE, FÜHRE, NEUE), and
	# not the plural of a noun that is a lemma itself (SCHIFFE, ZELTE)
	if w not in LEMMA or not stem[:1].isupper(): return False
	return not (w in PLURAL or w[:-1] == up(stem) or w[:-2] == up(stem)) or up(stem) not in LEMMA


def fold(s):
	return s.upper().translate(str.maketrans('ÄÖÜ', 'AOU'))


def family(w):
	stem = LEX[w][3] if w in LEX else ''
	return fold(stem or w)[:5]


def load(data):
	"""the lexicon and the word lists; data is the folder with lexicon.tsv and friends"""
	global DATA, NAMES, STOP, BAD, EXACT, NOUNS, LOWS, ALLOW, KN_SKIP, LEMMA, PLURAL, TARGET, PRE, POOL, POOL_CUM, SEEDS, THEMES, THEME
	DATA = data
	for need in ('lexicon.tsv', 'nounstems.txt', 'lowstems.txt', 'nouns.tsv', 'disallow.txt', 'disallow-exact.txt'):
		if not os.path.exists(os.path.join(data, need)):
			sys.exit(f'gen.py: {need} missing in {data} (--data)')
	NAMES = wordfile(os.path.join(HERE, 'names.txt'))   # not a word at all
	STOP = wordfile(os.path.join(HERE, 'bonusonly.txt'))     # a word, but no target (bonus only)
	BAD = wordfile(os.path.join(data, 'disallow.txt'))       # vulgar or slur: no word, nor any word starting with it
	EXACT = wordfile(os.path.join(data, 'disallow-exact.txt'))   # the same, this word only (ASSI, not ASSISTENT)
	ALLOW = wordfile(os.path.join(HERE, 'allow.txt'))   # bonus words the lexicon lacks
	KN_SKIP = wordfile(os.path.join(HERE, 'kopfnuss-skip.txt'))   # never a Kopfnuss's rare word
	NOUNS = wordfile(os.path.join(data, 'nounstems.txt'))
	LOWS = wordfile(os.path.join(data, 'lowstems.txt'))
	LEMMA, PLURAL, wnames = set(), set(), set()
	with open(os.path.join(data, 'nouns.tsv'), encoding='utf-8') as f:
		for line in f:
			w, k = line.split()
			{'L': LEMMA, 'P': PLURAL, 'N': wnames}[k].add(w)
	LEX.clear()
	with open(os.path.join(data, 'lexicon.tsv'), encoding='utf-8') as f:
		for line in f:
			cols = line.rstrip('\n').split('\t')
			if len(cols) != 7: sys.exit('gen.py: lexicon.tsv is from before the word list (run gen/lexicon.py)')
			w, z, ze, kind, stem, flags, src = cols
			if kind == 'name' or len(w) > 16 or w in NAMES or bad(w): continue
			if kind == 'comp' and w in wnames: continue          # DARMSTADT, BODENSEE: a name, no word
			if src == 'h':
				# not in the word list: kept where the list has a gap, not where it left out a name.
				# A free compound or a noun only as Wiktionary's (APFELKUCHEN; not BACHMANN, JAPAN,
				# CHRISTIAN), a verb, adjective or adverb as Hunspell's (HINBEKOMMEN, IRGENDWOHER)
				if (kind == 'comp' or stem[:1].isupper()) and w not in LEMMA and w not in PLURAL: continue
			# the word list still holds names (LAURA, SEEHOFER, SOLINGEN) and their genitives
			if kind == 'enz' and w not in LEMMA and w not in PLURAL and (w in wnames or
				(w.endswith('S') and w[:-1] in wnames)): continue
			if kind == 'enz' and w in LEMMA:
				kind = 'base'                                     # ZEDER, MINZE: a noun Hunspell lacks
			# BERLINS, PRAGER (a name and its -er), but FREUDE (Freud + e) is a noun
			if up(stem) in NAMES and (w not in LEMMA or w == up(stem) + 'ER'): continue
			LEX[w] = (float(z), float(ze), kind, stem, flags)
	for w in ALLOW:
		if w not in LEX and not bad(w): LEX[w] = (0.0, 0.0, 'allow', w.capitalize(), '')
	for x, stem in short_imperatives(): LEX[x] = (0.0, 0.0, 'imp', stem, '')
	TARGET = {w for w in LEX if why_not_target(w) is None and form_ok(w)}
	# rarer nouns (ZEDER, ILTIS, SCHLEHE): a written corpus under-counts concrete words, so a
	# simple noun of 4-9 letters may go down to NOUN_FLOOR; a compound of two targets may not
	# (a rare compound is a head scratcher). Split against the common targets only.
	TARGET |= {w for w in LEX if w not in TARGET and w in LEMMA and len(w) <= 9
		and why_not_target(w, floor=NOUN_FLOOR) is None and form_ok(w) and split_compound(w) is None}
	THEMES, THEME = [], set()
	for name, window, words in themes_file(os.path.join(HERE, 'themes.txt')):
		ok = [w for w in words if theme_ok(w)]
		THEMES.append((name, window, ok)); THEME |= set(ok)
	TARGET |= THEME
	PRE = {w[:i] for w in LEX for i in range(1, len(w))}
	POOL = sorted(w for w in TARGET if 4 <= len(w) <= 9)
	POOL_CUM = list(itertools.accumulate(pick_weight(LEX[w][0] if w in LEX else 0.0) for w in POOL))
	SEEDS = sorted(w for w in POOL if 7 <= len(w) <= 9 and LEX[w][0] >= 3.3)


def themes_file(path):
	"""themes.txt: one group a line, 'Name: WORD WORD ...' or 'Name @MM-DD..MM-DD: ...' for a
	group that only comes in that window of the year"""
	out = []
	with open(path, encoding='utf-8') as f:
		for l in f:
			l = l.split('#')[0].strip()
			if not l: continue
			name, ws = l.split(':', 1)
			m = re.fullmatch(r'(.+?)\s*@(\d\d-\d\d)\.\.(\d\d-\d\d)', name.strip())
			window = (m.group(2), m.group(3)) if m else None
			out.append(((m.group(1) if m else name).strip(), window, ws.upper().split()))
	return out


def theme_ok(w):
	"""a theme word is a target if the lexicon has it as a base form and only its frequency
	or an English count would keep it out (TULPE, MÖWE)"""
	return w in LEX and not bad(w) and why_not_target(w, hand=True) is None and (form_ok(w) or w in LEMMA)


def in_window(window, day):
	if not window: return True
	md = day.strftime('%m-%d')
	a, b = window
	return a <= md <= b if a <= b else (md >= a or md <= b)


# ---------- easy boards: a long compound whose parts are targets ----------
LINKS = ('', 'S', 'N', 'EN', 'ES', 'E', 'ER')


def split_compound(w):
	"""(first, link, head) when w is first + link + head, both parts targets of 4+ letters; of
	several splits the one without a link, then the longer first part (KLEIN + GEWERBE, not the
	rarer KLEI + N + GEWERBE)"""
	best = None
	for i in range(4, len(w) - 3):
		a = w[:i]
		if a not in TARGET: continue
		for link in LINKS:
			b = w[i + len(link):] if w[i:i + len(link)] == link else None
			if b and len(b) >= 4 and b in TARGET and b in NOUNS:
				k = (-len(link), len(a))
				if not best or k > best[0]: best = (k, (a, link, b))
	return best[1] if best else None


def umlaut_plural(b):
	"""PLÄTZE, KRÄFTE, LÄNDER: an umlaut plural whose singular is a noun stem (Hunspell keeps
	some umlaut plurals as stems of their own, as HÜTE)"""
	for i in range(len(b) - 1, -1, -1):
		if b[i] in 'ÄÖÜ':
			s = b[:i] + {'Ä': 'A', 'Ö': 'O', 'Ü': 'U'}[b[i]] + b[i + 1:]
			return any(s.endswith(e) and s[:len(s) - len(e)] in NOUNS for e in ('E', 'ER'))
	return False


def long_compounds(dic):
	"""12-16 letter nouns from wordfreq (Zipf >= 2.5) that Hunspell takes capitalised only, split
	into two target parts. The wordfreq and Hunspell part is cached in DATA/long.tsv (wordfreq is
	needed once); the rules are applied on every run, so the cache doesn't go stale with them."""
	cache = os.path.join(DATA, 'long.tsv')
	if os.path.exists(cache):
		with open(cache, encoding='utf-8') as f:
			first = f.readline()
		if not first.startswith('# raw'): os.remove(cache)        # 0.1's cache held filtered words
	if not os.path.exists(cache):
		from wordfreq import top_n_list, zipf_frequency
		raw = []
		for w in top_n_list('de', 300000):
			if not re.fullmatch(r'[a-zäöü]{12,16}', w): continue      # no ß: SS would make it longer
			z = zipf_frequency(w, 'de')
			if z < 2.5: continue
			# a noun: Hunspell takes it capitalised only (adverbs, verbs, adjectives also lowercase)
			if not dic.lookup(w.capitalize()) or dic.lookup(w): continue
			raw.append((w.upper(), z))
		with open(cache, 'w', encoding='utf-8') as f:
			f.write('# raw: 12-16 letter wordfreq nouns, Hunspell capitalised only (gen.py long_compounds)\n')
			f.writelines(f'{w}\t{z:.2f}\n' for w, z in raw)
	with open(cache, encoding='utf-8') as f:
		raw = [(l.split('\t')[0], float(l.split('\t')[1])) for l in f if l.strip() and not l.startswith('#')]
	out = []
	for W, z in raw:
		if bad(W) or W in STOP or W in NAMES: continue
		parts = split_compound(W)
		if not parts: continue
		h = LEX[parts[2]]
		if h[2] != 'base' or not h[3][:1].isupper() or up(h[3]) != parts[2] or umlaut_plural(parts[2]): continue   # head: a noun in its base form
		if W not in LEMMA: continue                                  # a compound Wiktionary has (no DARMSTADT)
		out.append((W, z))
	return out


# ---------- the board ----------
NB = []
for i in range(N * N):
	r, c = divmod(i, N)
	NB.append([(r + dr) * N + c + dc for dr in (-1, 0, 1) for dc in (-1, 0, 1)
		if (dr or dc) and 0 <= r + dr < N and 0 <= c + dc < N])


def E(a, b):
	return (a, b) if a < b else (b, a)


def placements(word, letters, edges, need_reuse, rng):
	res = []
	def dfs(path, k):
		if len(res) >= CAP: return
		if k == len(word):
			reused = sum(1 for i in path if letters[i] is not None)
			if need_reuse and reused == 0: return
			olde = sum(1 for a, b in zip(path, path[1:]) if E(a, b) in edges)
			res.append((reused, len(path) - reused, olde, list(path))); return
		cand = list(NB[path[-1]]) if path else list(range(N * N))
		rng.shuffle(cand)
		for i in cand:
			if i in path: continue
			if letters[i] is None or letters[i] == word[k]:
				path.append(i); dfs(path, k + 1); path.pop()
	dfs([], 0)
	return res


def pick_weight(z):
	"""how likely a pool word is picked to fill a board, by its Zipf: the normal distribution's
	cumulative function, so common words all weigh 1 and the rare end fades out"""
	if PICK_SD <= 0: return 1.0
	return 0.5 * (1 + math.erf((z - PICK_MID) / (PICK_SD * math.sqrt(2))))


def fill_pick(rng):
	"""a pool word to fill a board with, weighted by pick_weight"""
	return rng.choices(POOL, cum_weights=POOL_CUM)[0]


def build(rng, seed, second=None):
	"""a board grown from seed, filled with pool words; second: a word placed right after the
	seed, sharing at least one of its letters (a Kopfnuss's rare word)"""
	letters = [None] * (N * N); edges = set(); placed = []
	p = placements(seed, letters, edges, False, rng)
	if not p: return None
	path = p[0][3]
	for i, ch in zip(path, seed): letters[i] = ch
	edges |= {E(a, b) for a, b in zip(path, path[1:])}; placed.append(seed)
	if second:
		p = [x for x in placements(second, letters, edges, True, rng) if x[1] >= 1]
		if not p: return None
		p.sort(key=lambda x: (-x[0], -x[2], rng.random()))
		path = p[0][3]
		for i, ch in zip(path, second): letters[i] = ch
		edges |= {E(a, b) for a, b in zip(path, path[1:])}; placed.append(second)
	tries = 0
	while None in letters and tries < 3000:
		tries += 1
		w = fill_pick(rng)
		if w in placed: continue
		p = [x for x in placements(w, letters, edges, True, rng) if x[1] >= 1]
		if not p: continue
		p.sort(key=lambda x: (-x[0], -x[2], rng.random()))
		path = p[0][3]
		for i, ch in zip(path, w): letters[i] = ch
		edges |= {E(a, b) for a, b in zip(path, path[1:])}; placed.append(w)
	if None in letters: return None
	return letters, edges


def trace(letters, edges):
	adj = {i: [] for i in range(N * N)}
	for a, b in edges: adj[a].append(b); adj[b].append(a)
	found = {}
	def dfs(path, s):
		if len(s) >= 4 and s in LEX: found.setdefault(s, []).append(list(path))
		if s not in PRE: return
		for j in adj[path[-1]]:
			if j not in path:
				path.append(j); dfs(path, s + letters[j]); path.pop()
	for i in range(N * N): dfs([i], letters[i])
	return found


def evaluate(letters, edges, extra=()):
	"""targets: every traceable target word (plus `extra`, an easy board's headline); lines no
	target uses are dropped and the search repeated"""
	for _ in range(4):
		found = trace(letters, edges)
		targets = {w: p for w, p in found.items() if w in TARGET or w in extra}
		used = set()
		for ps in targets.values():
			for p in ps: used |= {E(a, b) for a, b in zip(p, p[1:])}
		if used == edges: break
		edges = used
	nodes = {i for ps in targets.values() for p in ps for i in p}
	bonus = {w: p for w, p in found.items() if w not in targets}
	return edges, targets, bonus, nodes


CORE_W = 4           # score per word of a board's word core, up to CORE_CAP: over a year, 56 % of
CORE_CAP = 5         # the days get one (3 points: 45 %; none: 16 %)


def core(targets):
	"""the board's biggest word core: for one target a, the targets holding a, plus those holding it
	not at their start (POST in POSTEN, VORPOSTEN, APOSTEL: 3 + 2 = 5). The family term (first five
	letters) misses a word inside another."""
	ts = list(targets)
	best = 0
	for a in ts:
		k = 0
		for b in ts:
			if b != a and a in b: k += 1 if b.startswith(a) else 2
		best = max(best, k)
	return best


def score(targets, bonus):
	fams = {}
	for w in targets: fams[family(w)] = fams.get(family(w), 0) + 1
	big = max(fams.values())
	n7 = sum(1 for w in targets if len(w) >= 7)
	head = max(len(w) for w in targets)
	return (- 6 * abs(len(targets) - 14) - 5 * max(0, n7 - 3) + (4 if head >= 9 else 0)
		+ 2 * min(len(bonus), 6) + 3 * len(fams) - 4 * max(0, big - len(targets) // 3)
		+ CORE_W * min(core(targets), CORE_CAP))


def page_fam(w):
	"""the page's family prefix (src/core/game.js fam): up to 5 letters, never the whole word"""
	return w[:min(5, len(w) - 1)]


def draft3(edges, targets):
	"""the board's expected time in s as the page's formula has it (src/core/timing.js expected,
	factor 1): a word opening a family costs e^(0.75 + 0.68 x mean lines at its first path's cells)
	- 1 s, a word of a found family at most 3 letters longer 1.5 s + 0.3 s per letter; cheapest first.
	targets: {word: [paths]}"""
	deg = [0] * (N * N)
	for a, b in edges: deg[a] += 1; deg[b] += 1
	cost = {w: math.exp(0.75 + 0.68 * sum(deg[i] for i in ps[0]) / len(ps[0])) - 1 for w, ps in targets.items()}
	total = 0.0; seen = []
	for w in sorted(cost, key=lambda w: (cost[w], w)):
		fol = any((w.startswith(page_fam(u)) or u.startswith(page_fam(w))) and len(w) - len(u) <= 3 for u in seen)
		total += 1.5 + 0.3 * len(w) if fol else cost[w]
		seen.append(w)
	return total


def board_id(letters, edges):
	s = ''.join(letters) + ';' + ','.join(f'{a}-{b}' for a, b in sorted(edges))
	return 'b' + hashlib.sha1(s.encode('utf-8')).hexdigest()[:10]


def place(word, letters, edges, rng, min_new=1):
	"""put word on the board along its best placement (most reuse, then most old lines);
	False when it doesn't fit"""
	p = [x for x in placements(word, letters, edges, False, rng) if x[1] >= min_new]
	if not p: return False
	p.sort(key=lambda x: (-x[0], -x[2], rng.random()))
	path = p[0][3]
	for i, ch in zip(path, word): letters[i] = ch
	edges |= {E(a, b) for a, b in zip(path, path[1:])}
	return True


def pairs_of(words):
	return {tuple(sorted(p)) for p in itertools.combinations(words, 2)}


def themed_build(rng, words, pairs, headline=None):
	"""Themes, as measured before they were built in: 2 or 3 words of the group first
	(an easy board: after its headline), then the fill as build() does"""
	letters = [None] * (N * N); edges = set(); placed = []
	if headline:
		if not place(headline, letters, edges, rng, 0): return None
		placed.append(headline)
	have = [w for w in words if headline and w in split_compound(headline)[::2]]   # KERZE in KERZENSCHEIN
	rest = [w for w in words if w not in have]
	k = max(1, rng.choice((2, 3)) - len(have)) if len(words) >= 3 else max(1, 2 - len(have))
	if len(rest) < k: return None
	for _ in range(20):
		pick = rng.sample(rest, k)
		if not pairs_of(pick + have) & pairs: break
	else:
		return None
	for w in pick:
		if not place(w, letters, edges, rng, 0 if headline else 1): return None
		placed.append(w)
	tries = 0
	while None in letters and tries < 3000:
		tries += 1
		w = fill_pick(rng)
		if w in placed: continue
		if place(w, letters, edges, rng): placed.append(w)
	if None in letters: return None
	return letters, edges


def need(word, head):
	"""letters word needs beyond those of head (an easy board's headline)"""
	have = list(head); n = 0
	for ch in word:
		if ch in have: have.remove(ch)
		else: n += 1
	return n


def easy_words(group, head):
	"""the group's words that fit next to head: they need no more letters than the cells left"""
	return [w for w in group[2] if need(w, head) <= N * N - len(head)]


def board(seed, group, avoid=frozenset(), pairs=frozenset(), headline=None, place_words=None):
	"""the best of MAX_TRIES tries with 2-3 words of group (name, window, words) as targets.
	avoid: headlines already used (all batches); pairs: theme-word pairs already used;
	headline: an easy board's long compound, placed first; place_words: the group words to
	place (default all)"""
	rng = random.Random(seed); t0 = time.time()
	best = None; tries = 0; kept = 0
	name, window, words = group
	extra = set()
	if headline:
		extra = {headline}
		for i in range(1, len(headline)): PRE.add(headline[:i])
	while tries < MAX_TRIES:
		if headline and tries == EASY_PROBE and not kept: break   # this pairing won't come good
		tries += 1
		b = themed_build(rng, place_words or words, pairs, headline)
		if not b: continue
		letters, edges = b
		edges, targets, bonus, nodes = evaluate(letters, edges, extra)
		if len(nodes) < N * N or not (12 <= len(targets) <= 16): continue
		if max(len(w) for w in targets) < 7: continue
		th = sorted(w for w in targets if w in words)
		if not 2 <= len(th) <= 3 or pairs_of(th) & pairs: continue
		if not headline and max(targets, key=lambda w: (len(w), w)) in avoid: continue   # no headline twice
		if headline:
			parts = split_compound(headline)
			if headline not in targets or not parts or parts[0] not in targets or parts[2] not in targets: continue
		if draft3(edges, targets) > HARD_CAP: continue   # too hard a day
		kept += 1
		s = score(targets, bonus)
		if not best or s > best[0]: best = (s, letters, edges, targets, bonus, th)
	if not best: return None, tries, kept, time.time() - t0
	s, letters, edges, targets, bonus, th = best
	bonus = bonus_words(letters, edges, targets, bonus)
	head = headline or max(targets, key=lambda w: (len(w), w))
	return {
		'id': board_id(letters, edges), 'seed': seed, 'score': s, 'easy': bool(headline), 'headline': head,
		'theme': {'group': name, 'words': th},
		'letters': letters, 'edges': sorted(list(e) for e in edges),
		'targets': {w: {'z': round(LEX[w][0] if w in LEX else HEADZ.get(w, 0.0), 2), 'fam': family(w), 'paths': p}
			for w, p in sorted(targets.items())},
		'bonus': sorted(bonus),
	}, tries, kept, time.time() - t0


HEADZ = {}   # an easy board's headline: its wordfreq Zipf (the lexicon stops at 12 letters)


def easy_days(n, rng, per_week=2):
	"""which day indexes get an easy board: per_week in each 7 days, never two days in a row"""
	days = set()
	for w0 in range(0, n, 7):
		span = list(range(w0, min(n, w0 + 7)))
		k = round(per_week * len(span) / 7)
		for _ in range(200):
			pick = sorted(rng.sample(span, k)) if k <= len(span) else span
			ok = all(b - a >= 2 for a, b in zip(pick, pick[1:])) and not (pick and pick[0] - 1 in days)
			if ok: days |= set(pick); break
	return days


def ranked_groups(day, last, order):
	"""the theme groups for day, best first: a group in its window that has rested longest
	against its gap (MIN_GAP, a seasonal one SEASON_GAP); last: name -> date last used;
	order: name -> rank among groups never used (random, from the batch seed).
	A group never used counts as rested twice its gap, so a seasonal group used once in its
	window comes back before all unused groups are through (run 4: Advent once in its 27 days);
	a seasonal group never used comes first on its window's first day"""
	def key(g):
		name, window, words = g
		gap = SEASON_GAP if window else MIN_GAP
		if name in last: r = (day - last[name]).days / gap
		else: r = 1e9 if window else 2.0 - order[name] / 1000
		return (-r, order[name])
	return sorted((g for g in THEMES if in_window(g[1], day) and len(g[2]) >= 2), key=key)


def batches(out):
	"""every batch file in out: [(file name, batch)] by start date"""
	res = []
	for fn in sorted(os.listdir(out)):
		if re.fullmatch(r'batch-\d{4}-\d{2}-\d{2}\.json', fn):
			with open(os.path.join(out, fn), encoding='utf-8') as f:
				res.append((fn, json.load(f)))
	return res


def bonus_words(letters, edges, targets, found=None):
	"""every bonus word of a board: what trace() finds that is no target, plus the words only
	Hunspell knows (hunbonus); found: trace()'s non-targets when already known. {word: paths}"""
	import hunbonus
	if found is None:
		found = {w: p for w, p in trace(letters, edges).items() if w not in targets}
	bonus = dict(found)
	for w, ps in hunbonus.extra(letters, edges, set(targets) | set(bonus)).items(): bonus[w] = ps
	return bonus


def rebonus(a):
	"""every day of every generator 4 batch gets its bonus list by today's rules; the board, its
	targets and its id stay. Refuses when a day's targets would change (that needs --redo).
	Older batches and days before rules-from.txt's date stay as played."""
	start = rules_from()
	written = []
	for fn, batch in batches(a.out):
		if batch.get('gen', '') < 'g4': continue
		added = removed = days = 0
		for d in batch['days']:
			if d['date'] < start: continue
			edges = {tuple(e) for e in d['edges']}
			found = trace(d['letters'], edges)
			t = set(d['targets'])
			if {w for w in found if w in TARGET or w == d['headline']} != t:
				sys.exit(f"gen.py --rebonus: {d['date']}: the targets changed; --redo that day first")
			new = sorted(bonus_words(d['letters'], edges, t, {w: p for w, p in found.items() if w not in t}))
			old = set(d['bonus'])
			if set(new) != old:
				days += 1; added += len(set(new) - old); removed += len(old - set(new))
				print(f"{d['date']}: +{' +'.join(sorted(set(new) - old)) or '-'}"
					+ (f" -{' -'.join(sorted(old - set(new)))}" if old - set(new) else ''), flush=True)
			d['bonus'] = new
		write_json(os.path.join(a.out, fn), batch, separators=(',', ':'))
		print(f'wrote {fn}: {days} days changed, {added} bonus words added, {removed} removed', flush=True)
		written.append(fn)
	# the Kopfnuss pools from KN_RULES_FROM on, the same way
	for fn, pool in kn_files(a.out):
		changed = 0
		for b in pool['boards']:
			if b['nr'] < KN_RULES_FROM: continue
			edges = {tuple(e) for e in b['edges']}
			found = trace(b['letters'], edges)
			t = set(b['targets'])
			if {w for w in found if w in TARGET or w == b['rare']} != t:
				sys.exit(f"gen.py --rebonus: Kopfnuss Nr. {b['nr']}: the targets changed; --kopfnuss-redo it first")
			new = sorted(bonus_words(b['letters'], edges, t, {w: p for w, p in found.items() if w not in t}))
			if set(new) != set(b['bonus']): changed += 1
			b['bonus'] = new
		write_json(os.path.join(a.out, fn), pool, separators=(',', ':'))
		print(f'wrote {fn}: {changed} Kopfnüsse changed', flush=True)
		if pool['batch'] not in written: written.append(pool['batch'])
	glosses(a, written)


def redo_day(batch, d, avoid, pairs, longs):
	"""a new board for day d of batch (see redo), avoiding the headlines and theme pairs given"""
	groups = {g[0]: g for g in THEMES}
	day = datetime.date.fromisoformat(d['date'])
	n = d.get('redo', 0) + 1
	seed = int(hashlib.sha1(f"{batch['seed']}-{day}-redo{n}".encode()).hexdigest()[:8], 16)
	g = groups.get(d.get('theme', {}).get('group'))
	b = None
	if g and d.get('easy'):
		# the same headline if it is still fine, else other compounds in a seeded order, at most 20
		rest = [w for w in longs if w != d['headline']]
		random.Random(seed).shuffle(rest)
		attempts = 0
		for w in ([d['headline']] if d['headline'] in longs else []) + rest:
			parts = split_compound(w)
			if w in avoid or not parts: continue
			fit = [x for x in easy_words(g, w) if x not in parts[::2]] + [x for x in g[2] if x in parts[::2]]
			if len(fit) < 2: continue
			attempts += 1
			b, tries, kept, dt = board(seed, g, avoid | set(parts[::2]), pairs, headline=w, place_words=fit)
			if b or attempts >= 20: break
	for gg in ([g] if g else []) + [x for x in THEMES if x is not g and in_window(x[1], day) and len(x[2]) >= 2]:
		if b: break
		for s2 in range(seed, seed + 3):
			b, tries, kept, dt = board(s2, gg, avoid, pairs)
			if b: break
	if not b: return None
	b['date'] = d['date']; b['redo'] = n
	return b


def clashes(b, avoid, pairs):
	"""a redone board that takes a headline or theme pair already used (a day redone in parallel
	could not see the others); only what redo_day itself avoids, or a day could never settle"""
	return b['headline'] in avoid or bool(pairs_of(b['theme']['words']) & pairs)


_JOB = None


def _redo_job(i):
	batch, old, avoid, pairs, longs = _JOB
	return i, redo_day(batch, old[i], avoid, pairs, longs)


def redo(a, dates):
	"""new boards for the given days only, inside their batch (after a list fix: every other
	day keeps its board and id). A redone day keeps its theme group (and an easy day its
	headline when that still works) and avoids every other day's headline and theme pairs in
	all batches; its seed is the day's seed with the redo count, recorded as 'redo'.
	--jobs N: the days in N processes, in rounds. Each round makes its days seeing every day
	settled so far; then, in date order, a day whose headline or theme pair an earlier day of the
	round took goes to the next round, the others are settled (the first always is). The same
	seeds and rules, so a second run gives the same boards."""
	import hunbonus
	all_b = batches(a.out)
	want = set(dates)
	hit = [(fn, b) for fn, b in all_b if want & {d['date'] for d in b['days']}]
	if len(hit) != 1: sys.exit(f'gen.py --redo: the days must lie in one batch (found {len(hit)})')
	fn, batch = hit[0]
	if want - {d['date'] for d in batch['days']}: sys.exit(f'gen.py --redo: {sorted(want)} not all in {fn}')
	avoid, pairs = set(), set()
	for _, b in all_b:
		for d in b['days']:
			if d['date'] in want: continue
			avoid.add(d['headline'])
			if d.get('easy') and split_compound(d['headline']): avoid |= set(split_compound(d['headline'])[::2])
			if d.get('theme'): pairs |= pairs_of(d['theme']['words'])
	longs = [w for w, z in long_compounds(hunbonus.D) if len(w) <= 12]   # the lexicon stops at 12 letters
	for w, z in long_compounds(hunbonus.D): HEADZ[w] = z
	idx = [i for i, d in enumerate(batch['days']) if d['date'] in want]
	old = {i: batch['days'][i] for i in idx}

	def settle(i, b):
		d = old[i]
		batch['days'][i] = b
		avoid.add(b['headline'])
		if b['easy']: avoid.update(split_compound(b['headline'])[::2])
		pairs.update(pairs_of(b['theme']['words']))
		print(f"{d['date']} redo {b['redo']}: {d['id']} -> {b['id']}{' easy' if b['easy'] else ''} [{b['theme']['group']}: "
			f"{' '.join(b['theme']['words'])}] {len(b['targets'])} targets | "
			+ ' '.join(sorted(b['targets'], key=lambda w: (-len(w), w))), flush=True)

	if a.jobs <= 1:
		for i in idx:
			b = redo_day(batch, old[i], avoid, pairs, longs)
			if not b: sys.exit(f"{old[i]['date']}: no board for the redo")
			settle(i, b)
	else:
		import multiprocessing
		global _JOB
		todo, rnd = idx, 0
		while todo:
			rnd += 1
			_JOB = (batch, old, frozenset(avoid), frozenset(pairs), longs)
			done = {}
			with multiprocessing.get_context('fork').Pool(min(a.jobs, len(todo))) as pool:
				for i, b in pool.imap_unordered(_redo_job, todo):
					if not b: sys.exit(f"{old[i]['date']}: no board for the redo")
					done[i] = b
			nxt = []
			for i in todo:
				if clashes(done[i], avoid, pairs): nxt.append(i)
				else: settle(i, done[i])
			print(f'round {rnd}: {len(todo)} days, {len(nxt)} to the next round (a headline or theme pair taken)', flush=True)
			if len(nxt) == len(todo): sys.exit(f'gen.py --redo: round {rnd} settled no day')
			todo = nxt
	write_json(os.path.join(a.out, fn), batch, separators=(',', ':'))
	print('wrote', fn, flush=True)
	glosses(a, [fn])


# ---------- Kopfnüsse: hard extra boards, each with one rare word ----------
KN_COUNT = 60        # Kopfnüsse per year batch
KN_TRIES = 2000      # tries per rare word; the first hard board is taken
KN_LINES = 21        # a Kopfnuss has KN_LINES to KN_MAXLINES lines (more get frustrating), and
KN_MAXLINES = 22     # draft3 over KN_CAP
KN_CAP = 350         # s: a fair share of the rare words still finds such a board (about 60 %)
KN_ZIPF = 1.5        # a rare word is under this Zipf: the first pool's words, just under the
                     # target floor, were too easy
KN_RULES_FROM = 4    # the first Kopfnuss the word rules hold for (check.py, --rebonus): players go
                     # through a pool in order, and the ones before it were played under older lists
KN_PEOPLE = re.compile(r'^(?:\[[^\]]*\] )?(?:Staatsbürger|Einwohner|Bewohner|Angehörige|Anhänger)|anhängt|Volksstamm|^(?:\[[^\]]*\] )?Person, die aus .* stammt')


def rare_ok(w, skip=True):
	"""a rare word for a Kopfnuss by the lexicon: a simple noun of 4-9 letters that the frequency
	list has but under KN_ZIPF, and nothing that keeps a word off the boards; not in
	kopfnuss-skip.txt (skip=False ignores it). Its meaning is the other half (rare_gloss_ok): no
	name test here, most rare nouns have a name's inflection flags, and a name has no "Substantiv"."""
	if w not in LEX or not 4 <= len(w) <= 9 or w in TARGET or skip and w in KN_SKIP: return False
	z = LEX[w][0]
	return 0 < z < KN_ZIPF and w in NOUNS and form_ok(w) and not bad(w) and w not in STOP


def rare_gloss_ok(w, expl):
	"""its explanation (gloss.py's form, after gloss-fix.txt): the first entry the word's own and a
	noun, with a meaning; nothing marked derogatory; not the member of a people, a nation or a
	faith (KN_PEOPLE on the first meaning: they teach little as the one word to learn)"""
	import gloss
	if not expl or gloss.key(expl[0][0]) != w or expl[0][1] != 'Substantiv' or not expl[0][2]: return False
	if KN_PEOPLE.search(expl[0][2][0]): return False
	return not any('abwertend' in m for e in expl for m in e[2])


def kn_files(out):
	"""every Kopfnuss pool in out: [(file name, pool)] by its batch's start"""
	res = []
	for fn in sorted(os.listdir(out)):
		if re.fullmatch(r'kopfnuss-\d{4}-\d{2}-\d{2}\.json', fn):
			with open(os.path.join(out, fn), encoding='utf-8') as f:
				res.append((fn, json.load(f)))
	return res


def kn_board(rare, seed):
	"""the first hard board with rare placed second, in at most KN_TRIES tries: 12-16 targets
	(every target word of the lexicon on it, and rare), all 16 letters, one target of 7+, KN_LINES to
	KN_MAXLINES lines, the page's expected time over KN_CAP. None when there is none."""
	rng = random.Random(seed)
	for t in range(KN_TRIES):
		b = build(rng, rng.choice(SEEDS), rare)
		if not b: continue
		letters, edges = b
		edges, targets, bonus, nodes = evaluate(letters, edges, {rare})
		if rare not in targets or len(nodes) < N * N or not 12 <= len(targets) <= 16: continue
		if max(len(w) for w in targets) < 7 or not KN_LINES <= len(edges) <= KN_MAXLINES: continue
		if draft3(edges, targets) <= KN_CAP: continue
		bonus = bonus_words(letters, edges, targets, bonus)
		return {
			'id': board_id(letters, edges), 'seed': seed, 'tries': t + 1, 'rare': rare,
			'headline': max(targets, key=lambda w: (len(w), w)),
			'letters': letters, 'edges': sorted(list(e) for e in edges),
			'targets': {w: {'z': round(LEX[w][0], 2), 'fam': family(w), 'paths': p} for w, p in sorted(targets.items())},
			'bonus': sorted(bonus),
		}
	return None


def kopfnuss(a, count):
	"""the Kopfnuss pool of a batch (--batch, default the last): puzzles/kopfnuss-<start>.json with
	count boards, numbered on from the pools of earlier batches; the rare words in an order from the
	batch's seed, none of another pool's; the file's word explanations by gloss.py, and the batch's
	index entry names it ("kopfnuss"). A second run writes the same bytes."""
	import gloss
	all_b = batches(a.out)
	if not all_b: sys.exit('gen.py --kopfnuss: no batch in --out')
	fn, batch = next(((f, b) for f, b in all_b if f == a.batch), (None, None)) if a.batch else all_b[-1]
	if not fn: sys.exit(f'gen.py --kopfnuss: no {a.batch} in --out')
	start = batch['start']
	name = f'kopfnuss-{start}.json'
	others = [(f, p) for f, p in kn_files(a.out) if f != name]
	used = {b['rare'] for f, p in others for b in p['boards']}
	first = 1 + sum(len(p['boards']) for f, p in others if p.get('start', '') < start)
	if any(p.get('start', '') > start for f, p in others):
		sys.exit('gen.py --kopfnuss: a later batch has a pool already; its numbers would clash')
	cand = sorted(w for w in LEX if rare_ok(w, skip=False) and w not in used)
	expl, _ = gloss.build(set(cand), a.data)
	gloss.apply_fixes(expl, gloss.fixes(os.path.join(HERE, 'gloss-fix.txt')))
	words = [w for w in cand if rare_gloss_ok(w, expl[w])]
	random.Random(f"{batch['seed']}-kopfnuss-{start}").shuffle(words)
	# kopfnuss-skip.txt after the shuffle: a word put on it leaves the other words' order, and
	# with it their boards, as they were
	words = [w for w in words if rare_ok(w)]
	print(f'{len(cand)} rare nouns, {len(words)} with a meaning', flush=True)
	boards = []
	for w in words:
		if len(boards) >= count: break
		seed = int(hashlib.sha1(f"{batch['seed']}-kopfnuss-{w}".encode()).hexdigest()[:8], 16)
		b = kn_board(w, seed)
		if not b:
			print(f'{w}: no hard board in {KN_TRIES} tries', flush=True); continue
		tries = b.pop('tries')
		b['nr'] = first + len(boards)
		boards.append(b)
		print(f"Nr. {b['nr']} {b['id']} {w}: {len(b['targets'])} targets, {len(b['edges'])} lines, "
			f"{draft3({tuple(e) for e in b['edges']}, {x: t['paths'] for x, t in b['targets'].items()}):.0f} s, "
			f"{tries} tries", flush=True)
	if len(boards) < count: sys.exit(f'gen.py --kopfnuss: only {len(boards)} of {count} boards; the rare words ran out')
	write_json(os.path.join(a.out, name), {'v': 1, 'kind': 'wortnetz-kopfnuss', 'batch': fn, 'start': start,
		'first': first, 'boards': boards, 'source': gloss.SOURCE, 'license': gloss.LICENSE, 'gloss': {}},
		separators=(',', ':'))
	ipath = os.path.join(a.out, 'index.json')
	idx = json.load(open(ipath, encoding='utf-8'))
	for i in idx['batches']:
		if i['file'] == fn: i['kopfnuss'] = name
	write_json(ipath, idx, indent='\t')
	print('wrote', name, 'and index.json', flush=True)
	glosses(a, [fn])     # the pool's explanations, with its batch's


def kopfnuss_redo(a, nrs):
	"""new boards for these Kopfnüsse (after a list change made a word on them a target): the same
	rare word and rules, the seed with the redo count, recorded as 'redo'; the number stays"""
	want = set(nrs)
	for fn, pool in kn_files(a.out):
		batch = dict(batches(a.out))[pool['batch']]
		for i, b in enumerate(pool['boards']):
			if b['nr'] not in want: continue
			want.discard(b['nr'])
			if b['nr'] < KN_RULES_FROM: sys.exit(f"gen.py --kopfnuss-redo: Nr. {b['nr']} was played (KN_RULES_FROM)")
			w = b['rare']
			if not rare_ok(w): sys.exit(f"gen.py --kopfnuss-redo: Nr. {b['nr']}'s rare word is no longer one")
			n = b.get('redo', 0) + 1
			seed = int(hashlib.sha1(f"{batch['seed']}-kopfnuss-{w}-redo{n}".encode()).hexdigest()[:8], 16)
			nb = kn_board(w, seed)
			if not nb: sys.exit(f"gen.py --kopfnuss-redo: Nr. {b['nr']}: no hard board in {KN_TRIES} tries")
			tries = nb.pop('tries')
			nb['nr'] = b['nr']; nb['redo'] = n
			pool['boards'][i] = nb
			print(f"Nr. {nb['nr']} redo {n}: {b['id']} -> {nb['id']}, {len(nb['targets'])} targets, {len(nb['edges'])} lines, "
				f"{draft3({tuple(e) for e in nb['edges']}, {x: t['paths'] for x, t in nb['targets'].items()}):.0f} s, "
				f"{tries} tries", flush=True)
		write_json(os.path.join(a.out, fn), pool, separators=(',', ':'))
		print('wrote', fn, flush=True)
		glosses(a, [pool['batch']])
	if want: sys.exit(f'gen.py --kopfnuss-redo: no Kopfnuss {sorted(want)}')


def glosses(a, files):
	"""the word explanations of the batches just written (gloss.py), so they never lag behind"""
	import gloss
	if files: gloss.run(a.out, a.data, files)


def write_json(path, obj, **kw):
	with open(path + '.part', 'w', encoding='utf-8') as f:
		json.dump(obj, f, ensure_ascii=False, **kw)
		if kw.get('indent'): f.write('\n')
	os.replace(path + '.part', path)


def main():
	ap = argparse.ArgumentParser(description='wortnetz generator 4')
	ap.add_argument('--days', type=int, default=365)
	ap.add_argument('--start', help='first day, YYYY-MM-DD (Europe/Berlin)')
	ap.add_argument('--out', default=os.path.join(HERE, '..', 'puzzles'))
	ap.add_argument('--data', default=os.environ.get('WORTNETZ_DATA', os.path.join(HERE, '..', '..', 'wortnetz-private', 'gen')))
	ap.add_argument('--seed', type=int, default=1, help='the batch seed (boards, themes and easy days follow from it)')
	ap.add_argument('--board', type=int, help='probe: one themed board with this seed, printed')
	ap.add_argument('--theme', help="the probe's theme group (default: one picked by the seed)")
	ap.add_argument('--redo', help='YYYY-MM-DD,...: new boards for these days only, in their batch')
	ap.add_argument('--jobs', type=int, default=1, help='with --redo: days in this many processes')
	ap.add_argument('--rebonus', action='store_true', help="every day's bonus list by today's rules, boards unchanged")
	ap.add_argument('--kopfnuss', type=int, metavar='N', help=f'the Kopfnuss pool of a batch: N boards (a year: {KN_COUNT})')
	ap.add_argument('--batch', help='with --kopfnuss: the batch file (default: the last)')
	ap.add_argument('--kopfnuss-redo', metavar='NR,...', help='new boards for these Kopfnüsse, the same rare words')
	a = ap.parse_args()
	load(a.data)
	sys.path.insert(0, HERE)
	import hunbonus
	hunbonus.init(os.path.join(a.data, 'package', 'index'), sys.modules[__name__])
	if a.redo:
		redo(a, [s.strip() for s in a.redo.split(',') if s.strip()])
		return
	if a.rebonus:
		rebonus(a)
		return
	if a.kopfnuss:
		kopfnuss(a, a.kopfnuss)
		return
	if a.kopfnuss_redo:
		kopfnuss_redo(a, [int(s) for s in a.kopfnuss_redo.split(',') if s.strip()])
		return
	if a.board is not None:
		groups = [g for g in THEMES if len(g[2]) >= 2]
		g = next((g for g in groups if g[0] == a.theme), None) if a.theme else groups[a.board % len(groups)]
		if not g: sys.exit(f'no theme group {a.theme}')
		b, tries, kept, dt = board(a.board, g)
		print(json.dumps(b, ensure_ascii=False)[:2000] if b else 'no board', tries, kept, round(dt, 1))
		return
	start = datetime.date.fromisoformat(a.start)
	name = f'batch-{start}.json'
	out = os.path.join(a.out, name)
	os.makedirs(a.out, exist_ok=True)
	# earlier batches: cut at our start (their days from here on are replaced), and what
	# they used: headlines, theme pairs, when each group came last
	avoid, pairs, last = set(), set(), {}
	for fn, b in batches(a.out):
		if fn == name: continue
		if b['start'] >= str(start):
			sys.exit(f'gen.py: {fn} starts on or after {start}; remove it first')
		keep = [d for d in b['days'] if d['date'] < str(start)]
		if len(keep) < len(b['days']):
			print(f'{fn}: cut to {len(keep)} days (was {len(b["days"])}), the rest is replaced', flush=True)
			b['days'] = keep
			write_json(os.path.join(a.out, fn), b, separators=(',', ':'))
		for d in keep:
			avoid.add(d['headline'])
			th = d.get('theme')
			if th:
				pairs |= pairs_of(th['words'])
				last[th['group']] = datetime.date.fromisoformat(d['date'])
	rng = random.Random(f'{a.seed}-{start}')
	easy = easy_days(a.days, rng)
	names = [g[0] for g in THEMES]; rng.shuffle(names)
	order = {n: i for i, n in enumerate(names)}
	longs = [(w, z) for w, z in long_compounds(hunbonus.D) if len(w) <= 12]   # the lexicon stops at 12 letters
	for w, z in longs: HEADZ[w] = z
	rng.shuffle(longs)
	days, heads, spent = [], set(), set()
	for k in range(a.days):
		day = start + datetime.timedelta(days=k)
		seed = int(hashlib.sha1(f'{a.seed}-{day}'.encode()).hexdigest()[:8], 16)
		b = None
		groups = ranked_groups(day, last, order)
		if k in easy:
			# an easy board: the next long compound with one of the first groups whose words fit
			# into its letters (2-4 cells are left), at most 40 attempts, else a normal board.
			# A compound that gave no board with any of its groups is spent: later easy days go on
			# from the next one (run 3 retried the same few on every easy day: 3 easy boards in 19)
			attempts = 0
			for w, z in longs:
				if w in heads or w in avoid or w in spent: continue
				parts = split_compound(w)[::2]
				# first the groups one of its parts belongs to (KERZENSCHEIN: Advent), then the others
				own = [g for g in groups[:20] if set(parts) & set(g[2])]
				whole = True
				for g in own + [g for g in groups[:8] if g not in own]:
					fit = [x for x in easy_words(g, w) if x not in parts] + [x for x in g[2] if x in parts]
					if len(fit) < 2: continue
					attempts += 1
					b, tries, kept, dt = board(seed, g, avoid | set(split_compound(w)[::2]), pairs, headline=w, place_words=fit)
					if b: break
					if attempts >= 40: whole = False; break
				if b:
					heads.add(w); break
				if whole: spent.add(w)
				if attempts >= 40:
					print(f'{day}: no easy board in 40 attempts, a normal one', flush=True); break
		for g in groups:
			if b: break
			for s2 in range(seed, seed + 3):
				b, tries, kept, dt = board(s2, g, avoid, pairs)
				if b: break
			if not b: print(f'{day}: group {g[0]} gave no board', flush=True)
		if not b: sys.exit(f'{day}: no board in any group')
		avoid.add(b['headline'])
		if b['easy']: avoid |= set(split_compound(b['headline'])[::2])
		pairs |= pairs_of(b['theme']['words'])
		last[b['theme']['group']] = day
		b['date'] = str(day)
		days.append(b)
		print(f"{day} {b['id']}{' easy' if b['easy'] else ''} [{b['theme']['group']}: {' '.join(b['theme']['words'])}] "
			f"{len(b['targets'])} targets, {len(b['bonus'])} bonus, {tries} tries, {kept} kept, {dt:.0f} s | "
			+ ' '.join(sorted(b['targets'], key=lambda w: (-len(w), w))), flush=True)
		batch = {'v': 1, 'kind': 'wortnetz-batch', 'gen': GEN, 'seed': a.seed, 'start': str(start),
			'made': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'), 'days': days}
		with open(out + '.part', 'w', encoding='utf-8') as f:
			json.dump(batch, f, ensure_ascii=False, separators=(',', ':'))
	os.replace(out + '.part', out)
	# the index the page reads: every batch file in the folder, by start date
	# (an earlier batch keeps its explanations: its gloss file still covers the days kept; and its
	# Kopfnuss pool)
	ipath = os.path.join(a.out, 'index.json')
	old = {i['file']: i for i in json.load(open(ipath, encoding='utf-8'))['batches']} if os.path.exists(ipath) else {}
	idx = [dict({'file': fn, 'start': b['start'], 'days': len(b['days'])},
		**{k: old[fn][k] for k in ('gloss', 'kopfnuss') if k in old.get(fn, {})}) for fn, b in batches(a.out)]
	write_json(ipath, {'v': 1, 'batches': idx}, indent='\t')
	print('wrote', out, 'and index.json', flush=True)
	glosses(a, [name])


if __name__ == '__main__':
	main()
