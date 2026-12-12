# Changelog

What changed from one release to the next, newest first. Versions are MAJOR.MINOR (0.2, 0.3,
1.0), with a third number only for a release that just fixes something (0.2.1). Changes on main
that are not released yet collect under "Unreleased".


## Unreleased

## 0.8 - 2026-12-12

New puzzles: more boards where one word hides inside others.

- New puzzles from 2026-12-13: more boards where one word turns up inside several others. The
  days already played stay as they were.
- Some everyday nouns that are also names now count: a few as targets, more as bonus words.

## 0.7 - 2026-12-11

Kopfnüsse: hard extra boards, each with a rare word to learn.

- After today's puzzle the end screen offers a Kopfnuss: a numbered hard extra board, the same
  for everyone, with one rare word. Once it is solved, the end screen explains that word. Nr. 2
  comes after Nr. 1, and so on.
- One at a time: a started Kopfnuss waits until it is solved. Its hints come back each day, and
  the words found and the time are kept.
- One skip a day: "Überspringen" at the top while you play opens the next one, and "Rückgängig"
  brings the skipped one back. Solved and skipped Kopfnüsse are in the Archiv, where a skipped
  one can be played at any time.
- A Kopfnuss counts for Gelöst, not for the streak or the expected times. Teilen works as on a
  day.
- The backup file carries the Kopfnuss number with its solve, and the skips. Older backup files
  still read.

## 0.6.1 - 2026-12-10

Updates that load whole, in Safari too.

- After an update, Safari's engine could run the old version's code under the new version's page,
  and kept doing so at every reload until the app was closed. The page no longer preloads its
  modules, which is what left the old code behind.
- Safari could still miss a new version: even right after the page had fetched the new service
  worker, it compared an old copy and found nothing new, until its cache was emptied. When the
  server has a newer version and Safari installs nothing, the page now registers the service
  worker under a new address, which Safari has no old copy of, and the new version loads.
- Offline, every start wrote an error to the error log (the look for a new version found no
  server). The page now just goes on without the answer, as intended.

## 0.6 - 2026-12-09

Word explanations, and a button for a new version.

- A tap on a found word explains it, from the German Wiktionary: during play in a sheet that
  stops the clock while it is open, after the solve in a card under the words (Extrawörter in
  Details too). The explanations come with the puzzles and work offline; the page names the
  Wiktionary entry of each.
- Search engines may list the page now, and its description says what it is: a daily German word
  puzzle. A shared link shows the name, a line about the game and its icon. The browser tab says
  just "wortnetz".
- Einstellungen, Version: the version and its build, and "Neue Version laden", which looks for a
  newer version and loads it at once, in the middle of a puzzle too (the puzzle goes on after it).
  It says "Das ist die neueste Version" only when the server has no newer one either. The debug
  report shows what the last updates did.
- Safari finds a new version at once: it looked at an old copy of the page's service worker and saw
  nothing new until its cache was emptied. The page now also looks at every start.
- The page's foot names the build after the version ("Version 0.6 · a1b2c3d"), so two builds of
  one version can be told apart.

## 0.5.1 - 2026-12-08

A more telling debug report.

- The error log in the debug report says more about each error: what failed to load, where in
  the code it happened, whether the page was in the background or offline, which version ran,
  and what the page's security policy blocked. Errors of the offline part (the service worker),
  a failed update among them, are now kept there too.

## 0.5 - 2026-12-06

Fairer expected times, and no more very hard days.

- The expected time ("erwartet") now goes by how busy a word's letters are: the more lines meet
  at them, the longer it takes to see the word. Rare or long words no longer count extra. Your
  factor is worked out anew from your past solves, so nothing is lost.
- No more very hard days: 23 boards of the coming year that the new formula puts far above the
  rest are new boards. The days already played stay as they were.

## 0.4 - 2026-12-04

Teilen after a solve, more bonus words, and no more vibration.

- Teilen on the end screen: a line with the day, your time and the hints used, a row of a green
  square per word and a bulb per hint, and the address, for a group chat. It names no word. On
  a phone the share sheet opens; elsewhere the line is copied.
- 165 more bonus words that the word list holds but the dictionary took for names (LIDO, MATHE,
  CASANOVA, HERTZ); never targets.
- No more vibration: the ticks on Android phones and the "Vibration" switch in Settings are gone.
  iPhones never had them. Older backup files still read; their vibration setting is ignored.

## 0.3 - 2026-11-28

A fuller word list and a new year of boards.

- More plant and animal names count as bonus words (ZEDER among them).
- A fuller word list: every inflected form of a Scrabble-style list counts as a bonus word, and
  rarer simple nouns (trees, birds, kitchen words) can be hidden words too; names that had
  slipped in are out.
- New boards from 2026-11-30 to 2027-11-25, made with the fuller word list; people from a
  place, and things named after one, are bonus words only.

## 0.2.9 - 2026-11-27

A small fix in Settings.

- Settings: the Import button reads "Importieren" without the dots, so it fits on one line.


## 0.2.8 - 2026-11-26

A quicker start and three small fixes.

- The page starts a little sooner: its scripts and the puzzles load all at once, not one after
  the other (felt most on the first visit, over the network).
- A day's game left open for more than a day of playing time is now kept as solved; before, it
  was open again after a reload.
- A backup that would bring this browser past 5000 games is no longer imported (a toast says
  so); before, the newest games went missing at the next reload. Past 5000 the oldest go.
- The debug report no longer fails on games stored in an unexpected form.


## 0.2.7 - 2026-11-26

The Archive only.

- The Archive no longer marks some days "leicht": the days with a long headline word aren't
  easier, just different.


## 0.2.6 - 2026-11-26

The Home Screen app's top only.

- Started from the Home Screen icon, the page begins a little lower, clear of the frosted strip
  iOS draws under the status bar. In Safari it looks as before.


## 0.2.5 - 2026-11-25

The foot of the page only.

- The foot of the page names the version (a link to its release notes) and links to the source
  code and its licence, GPLv3. The commit and date stay in "So geht's".


## 0.2.4 - 2026-11-25

Word lists only.

- "Gram" counts as a bonus word.
- The short commands and sailing words of 0.2.2 count as bonus words on every board of the
  year; until now only the 59 remade boards had them.


## 0.2.3 - 2026-11-24

- A new puzzle stays covered until you tap "Start"; the clock starts with that tap, so the
  letters can't be studied before it runs.
- The expected time counts a long compound (a word that goes on well past one you already
  found) as a new search, not as an easy follow-up: seeing where its parts join takes time.
- "Ried" counts as a bonus word.


## 0.2.2 - 2026-11-23

Word lists only.

- More words count as bonus words: short commands such as "lieg" or "bekomm", and sailing words
  such as Liek, Gaffel or Klampe.
- Words that felt odd as puzzle answers are now bonus words only, among them Soli, Kita, User
  and lies. 59 of the year's boards were remade without them.


## 0.2.1 - 2026-11-21

Fixes only.

- A started puzzle that can't be read back from the browser's storage no longer keeps that
  day's board shut: whatever still fits is kept, otherwise the board opens afresh
- When the browser refuses to save (its storage full or locked), a message says so once:
  "Nicht gespeichert: …", with the way to keep the solves in a backup file
- A new Impressum link on the site reaches installed copies from their next start, without a
  new release
- Times in storage and in backup files count only in the form wortnetz writes them, and the
  first solve of a puzzle is found by time: a file can no longer replace a real solve with a
  made-up time


## 0.2 - 2026-11-21

The first public release: a puzzle a day until 25 November 2027.

- A German word puzzle after Zanagrams by PZL games: 16 letters joined by lines, trace the hidden
  words, bonus words take 10 seconds off the clock, three hints per puzzle, an archive of the
  days reached
- Every board has a small hidden theme: two or three related words
- The first visit shows how it works with an example puzzle, and on iPhone and iPad how to put
  it on the Home Screen
- Plays offline after the first visit; a new version shows "Neue Version da." and loads with
  "Neu laden", or at the next start
- Larger text follows the system's text size; a wider layout on the iPad
- Settings: Backup (export and import), the backup file's name, hide the time, vibration (on
  Android), a debug report
- Thirty days before the last puzzle a note says new ones are coming
