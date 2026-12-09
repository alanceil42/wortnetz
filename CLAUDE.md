# Working on wortnetz (for Claude sessions)

Read the private decision log first (the maintainer's setup says where); it wins over this file.
docs/HOW-IT-WORKS.md has the core (the game, expected times, what is kept, offline, the
generator), written for someone who codes.

- Changes: one task, one branch `claude/<topic>` from an up-to-date main, one pull request;
  never push to main, never force-push: a branch behind main gets main merged in, and pushed
  history is never rewritten (no rebase, amend or squash after a push). Merging: as the
  maintainer's setup says; without it, the pull request stays open for the maintainer.
  User-visible changes get a line under "## Unreleased" in CHANGELOG.md, in the same pull
  request. No `Claude-Session:` line and no session links in commits.
- Before each commit: `bash tools/public-check.sh` (and on a pull request's text before it goes
  up: `bash tools/public-check.sh FILE`); a hit: rewrite, never push past it.
- Before pushing: `npm test`, `bash tools/vendor.sh --check`, and `node tools/ui-check.mjs` for
  anything the page shows. The maintainer's own tests run outside this repository; say in the
  pull request when a change touches the game core, the backup file or the service worker.
- Releases: the version stands in package.json, VERSION in src/build.js and CHANGELOG.md
  (tests/version.test.js keeps them in step); `tools/release-notes.sh <version>` prints the
  notes.
- No decision records in this repository. Code comments give the reason where it matters,
  without decision numbers or names. docs/HOW-IT-WORKS.md changes only when the core changes,
  and stays at about 100 lines.
- The game stays German: every text a player sees, one word for one thing everywhere. The docs
  are English. No alert(), confirm() or prompt(); an Undo in the toast instead of asking first.
- Puzzles: new batches are made on the maintainer's computer with the word data, which is not
  in this repository, and come in a pull request; never generate boards in CI. Players read
  this repository: don't quote the words of days not yet played in commits or pull request
  texts. A slip in a batch is fixed by a word list and `gen/gen.py --redo DAY,...`; a list
  change that only adds bonus words by `gen/gen.py --rebonus` (`gen/check.py --bonus` checks).
- The page loads nothing from other sites. Every GitHub Pages project of alanceil42 shares one
  origin (alanceil42.github.io) and with it the browser's storage: storage keys and caches stay
  under the prefix "wortnetz", the service worker's scope stays /wortnetz/, and the page refuses
  to run inside another site's frame. There is never a repository named alanceil42.github.io:
  its site would sit at / and its service worker could take over every project's pages.
- A change to what is kept or to the backup file must still read every older backup file.
- Docs: lines at most 101 columns, tables padded for reading in vi. Bash: indent with tabs.
- Plain JavaScript modules, no build step, no dependencies at run time.
