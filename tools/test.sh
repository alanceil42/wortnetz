#!/usr/bin/env bash
# test.sh — the test suite as CI runs it, with quiet output: dots, each failure in full, one
# totals line and one coverage line. Exit code: node's (a failure or coverage under the gate), or
# the generator's when its tests fail.
#
# Usage: tools/test.sh [-v] [node --test arguments, e.g. tests/game.test.js]
#   -v first: node's full output.
#   With arguments only those files run, without the coverage gate or the generator.
# Without arguments, and with the word data beside the repository (../wortnetz-private/gen, or
# WORTNETZ_DATA) and python3, also the generator's tests and the batches against the lexicon
# (gen/test_gen.py, gen/check.py); and the maintainer's own tests when ../wortnetz-private/tests
# is there. CI has neither.
#
# The coverage gate: src/ only; src/ui/ runs only in a page, so no test loads it and it is not in
# the report. The thresholds sit 1-2 points under the numbers measured when they were set
# (coverage shifts a little between Node versions); raise them when tests are added.

set -euo pipefail

cd "$(dirname "$0")/.."
cores="$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)"
verbose=0
if [[ "${1:-}" == -v ]]; then verbose=1; shift; fi
gate=()
gen=0
if (($# == 0)); then
	gate=(98 88 96)
	set -- --experimental-test-coverage --test-coverage-include='src/**' \
		--test-coverage-lines="${gate[0]}" --test-coverage-branches="${gate[1]}" \
		--test-coverage-functions="${gate[2]}" tests/*.test.js
	if [[ -d ../wortnetz-private/tests ]]; then
		set -- "$@" ../wortnetz-private/tests/*.test.js
	fi
	data="${WORTNETZ_DATA:-../wortnetz-private/gen}"
	if [[ -f "$data/lexicon.tsv" ]] && command -v python3 >/dev/null; then gen=1; fi
fi

# the generator's tests: one line each when they pass, their whole output when not
genrc=0
if ((gen)); then
	for t in gen/test_gen.py gen/check.py; do
		set +e
		out="$(python3 "$t" 2>&1)"
		trc=$?
		set -e
		if ((trc)); then
			printf '%s\n' "$out"
			echo "$t: FAILED (exit $trc)"
			genrc=$trc
		else
			echo "$t: $(grep -E '^(Ran |check: )' <<<"$out" | paste -sd' ' -)"
		fi
	done
fi

if ((verbose)); then
	set +e
	node --test --test-concurrency="$cores" "$@"
	rc=$?
	set -e
	exit $((rc ? rc : genrc))
fi

tap="$(mktemp "${TMPDIR:-/tmp}/wortnetz-tap.XXXXXX")"; trap 'rm -f "$tap"' EXIT
set +e
node --test --test-concurrency="$cores" --test-reporter=dot --test-reporter-destination=stdout \
	--test-reporter=tap --test-reporter-destination="$tap" "$@" \
	| grep -vE '^[.X]*$|^ +at .*(node:|async )|^ℹ '
rc=${PIPESTATUS[0]}
set -e
# a file that fails before its tests (an import) says why only in the TAP file
{ grep -E '^# \S*Error\b' "$tap" || true; } | sort -u | head -5
grep -E '^# (pass|fail|skipped|duration_ms) ' "$tap" | sed 's/^# //' | paste -sd' ' -
if ((${#gate[@]})); then
	# "# all files | 99.42 | 92.88 | 97.41 |" in node's coverage report
	got="$(grep -E '^# all files' "$tap" | awk -F'|' '{ gsub(/ /, ""); print $2 "/" $3 "/" $4 }')"
	echo "coverage src ${got:-not reported} (lines/branches/functions), gate ${gate[0]}/${gate[1]}/${gate[2]}"
	grep -E '^# Error: .*coverage' "$tap" || true
fi
exit $((rc ? rc : genrc))
