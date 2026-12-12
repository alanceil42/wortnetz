# How wortnetz works

For someone who codes and wants to understand the project: the game, the puzzles, what is kept
and how the page stays offline. The files named are the place to read on.

## A puzzle

A puzzle (one day of a batch in puzzles/) is 16 letters on a 4 x 4 grid, numbered 0-15 row by
row, and the lines (edges) between neighbouring letters, diagonals included. It lists:

    targets    the hidden words: each with every path it can be traced along, its frequency
               (z, the Zipf value from wordfreq) and its family (the first letters it shares
               with related words)
    bonus      every other word the lines allow (a real word, but not hidden)
    theme      a small group of related words placed first (shown nowhere, found by playing)
    headline   the longest target; on an easy day a long compound whose two parts are targets
    id         a hash of the letters and lines, so a board is the same board wherever it shows

Every line is used by some target: the generator drops the others.

## The game (src/core/game.js)

Pure functions on one object; the page passes the time and the random numbers, so a recorded
game replays exactly (tests/game.test.js replays one).

- **Tracing**: a path grows along visible lines; back onto the letter before takes the last one
  back. Tapping works the same, and tapping the last letter again sends the word.
- **Sending**: shorter than four letters, a repeat, a target, a bonus word, or nothing. A bonus
  word takes 10 s off the clock.
- **Vanishing**: what is visible is the union of every path of every target not yet found.
  When a target is found, its letters and lines go unless an open target still needs them.
- **Hints**: three per puzzle. A hint picks a target from a family nobody has started (else any
  open target) and shows its next letter; the next hint goes on with the same word.
- **Time**: a new board stays covered until tapped; the tap starts the clock, so there is no
  looking before it runs. Active time runs while the page is in front and not paused. The clock
  shown is active time minus the bonus words. Every event is logged with its active time.

## Expected time (src/core/timing.js)

A formula gives each target a cost: opening a family costs e^(0.75 + 0.68 x the mean number of
lines at its path's cells) - 1 s (7 s at 2 lines, 31 s at 4: a busy path hides a word, its
frequency and length told nothing); a word whose family is already found costs 1.5 s + 0.3 s per
letter, unless it goes more than 3 letters past the found word (a compound: opening a family
again). The expected time is the sum, times your factor: the geometric mean of time / formula
over your last ten first solves, taken anew from each solve's time and board, so a new formula
starts from the same solves. So it learns your pace without a server.

## Days (src/core/days.js)

The day turns at midnight in Berlin. The batches in puzzles/index.json follow each other; a
later batch replaces an earlier one's days from its start. The archive holds the days reached.
Thirty days before the last day of the last batch, a quiet line says new puzzles are coming;
after it, the page says so instead of a board, and the archive still plays.

After today's solve the page loads the **Kopfnüsse** (puzzles/kopfnuss-<start>.json, named in the
batch's index entry; src/core/kopfnuss.js): numbered hard extra boards, the same for everyone, one
at a time from Nr. 1. An unsolved one resumes from the end screen's card; its hints come back on
each new day, and the ones used before still count. One skip a (Berlin) day, in the header during
play, passes one by and opens the next; it stays in the archive, playable, and counts for nothing.

## What is kept (src/core/records.js, src/ui/store.js)

One object in localStorage, under keys that start with "wortnetz.":

    solves     the first solve of each puzzle (a replay never replaces it): time, active time,
               words, hints, the two ratios for the factor; a Kopfnuss's has its number and no
               date, so it counts for "Gelöst" but never for the streak or the factor
    started    when each puzzle was first started ("Gespielt")
    skipped    the Kopfnüsse skipped, by number, with the time of the skip
    current    a snapshot of each unsolved game, so a reload resumes it (paused); read back,
               it keeps only what fits its board, and one that can't go on is dropped
    games      the last 120 games' event logs, for the debug report
    settings   hide the time, the backup file's name, the end screen's details

The **backup file** holds solves, starts, skips and settings; stats and the factor follow from them.
Reading one treats it as a file anyone could have edited: only known fields of the right type,
words of A-Z and ÄÖÜ, ids and dates of the expected shape, times only as the page writes them
(toISOString), at most 4 MB and 5000 solves (a year of daily play is about 0.4 MB). The maps keyed
by puzzle id have no prototype. An import merges: per puzzle the earlier solve wins, starts keep
the earlier, the file's settings replace these. Undo in the toast puts the state from before back;
if the browser's storage refuses the merged state, the import is undone at once.

The **debug report** (vendored from xxl-scorer) is a file the player saves: the page's state,
the recent games, the device's facts and the error log. Nothing is ever sent.

## Offline and updates (sw.js, src/ui/update.js)

The service worker's scope is the site's folder. `git archive` writes the commit into sw.js, so
every release is a new worker with its own cache, wortnetz-<commit>. Installing fetches every
file and every batch with its explanations into it, all or none; the page is then served from
that cache. A new release waits. Once no game is running, the page offers it once ("Neue Version
da." with "Neu laden"); left alone, it takes over at the next start. Then the old caches go, and
the page says "Neue Version geladen." "Neue Version laden" in Einstellungen looks at once and
takes a new release over even during a game, which goes on after the reload. The page looks
at every start and when it comes back to the screen, and reads the commit in the server's sw.js
itself: Safari may compare an old copy and see nothing new. When the server has a newer release
and the browser installs nothing within 5 s, the page registers the worker as sw.js?r=<commit>,
a URL with no old copy, and that installs it; later starts register the URL the worker has.
The site's own settings (local/config.json) can change without a release: the worker answers
them from its cache and fetches them anew behind it, so a change shows from the next start. A
checkout that wasn't archived is "dev": network first.

The page loads nothing from anywhere else (Content-Security-Policy in index.html, checked by
tests/static.test.js). Links out (the original game, the source, an explanation's Wiktionary
entry and licence) are plain links.

## The generator (gen/)

The lexicon (gen/lexicon.py) is a Scrabble-style word list (every inflected form, no names),
each word with its wordfreq frequency and, from the igerman98 Hunspell dictionary, its stem and
whether it is a base form, an inflection, a compound or a name; wordfreq and Hunspell fill the
list's gaps (attested compounds, some verbs). A word may be a **target** when it is common
enough (Zipf 3.0; a simple noun down to 2.0), not English more than German, and a base form: no
verb forms, imperatives, participles, zu-infinitives or plurals (Wiktionary's nouns tell a plural
from a singular that looks like one, and its names keep the list's stray names out). names.txt
and the private never-list keep words out entirely; bonusonly.txt keeps a word a bonus word only.

A board starts from a theme group and a seed word, then places more words where they reuse
letters, until all 16 cells are full. Then every word the lines allow is traced; targets and
bonus words are what the lexicon says. The best of a fixed number of tries wins (about 14
targets, several families, a word found inside several other targets, a long headline, a few
bonus words); a board whose expected time is
over 1.5 x the year's median is never kept. A seed always gives the same
board. No headline and no pair of theme words comes twice across all batches. check.py proves
a batch against the lists as they are today; words.py lists every word of a batch for reading.

gloss.py writes each batch's explanations (puzzles/gloss-<start>.json, named in index.json) from
the German Wiktionary's dump as wiktextract reads it: a word's own entry, else the base forms it
is listed under; no names, no vulgar meanings, derogatory ones only when nothing else is left.
gen.py reruns it for a new or changed batch, and check.py fails when the two drift apart.

`gen.py --kopfnuss N` writes a batch's Kopfnuss pool: for each rare word (a simple noun under
KN_ZIPF, its own Wiktionary entry a noun with a meaning, nothing derogatory, no member of a people
or a faith, not in kopfnuss-skip.txt), in an order from the batch's seed, the first board with it
placed second that is hard (over KN_CAP, 21 or 22 lines); numbers run on across pools, no rare word
twice.
