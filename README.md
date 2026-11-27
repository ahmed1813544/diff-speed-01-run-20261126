# Diff two texts faster

[![make.fun bounty](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/ahmed1813544/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/ahmed1813544/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own `makefun-diff` 1.0.0: for every case it
returns exactly the patch `makefun-diff` returns — same lines, same Myers
greedy search with the deletion-preferred tie-break, same hunks — in about a
third of the CPU time.

## How it works

- **Lines are interned.** Each distinct line body gets one small integer id
  from a single `Map` shared by both texts, and a line's key is
  `(id << 1) | hasNewline`, so two lines are equal exactly when their keys
  are equal and the hot loop compares integers, never strings.
- **Typed-array Myers.** The common prefix and suffix are trimmed on the
  keys, then the greedy search runs on the middle: for each edit count `d`
  and each diagonal `k` it keeps the furthest old position reached, in one
  `Int32Array` per `d` (so the path can be walked back), taking the deletion
  when deletion and insertion reach the same point, never stepping past
  either text's end, and following every run of equal lines as far as it
  goes. Only the diagonal `k = N - M` can reach both ends, so the end is
  checked once per level. The walk back marks deleted and inserted lines; a
  forward pass over those marks builds the change runs, and the patch is
  printed exactly as `makefun-diff` prints it: 3 kept lines of context, runs
  at most 6 kept lines apart sharing a hunk, a `%` line after a line with no
  trailing newline.

## Layout

- `solve.js` — the entry: `run(input)` returns `makefun-diff`'s patch of
  `{ old, new }` as one JSON string. Dependency-free ES module.
- `main.ts` — the program the harness runs: reads every case from
  `/input/cases.json`, answers each with `run`, writes
  `/output/answers.json`.

## Verification

On the kit's practice set (4 cases, 20,000–40,000 lines each) the answers
are byte-identical to the reference on all 4 cases (the kit's own scorer:
`passed: 1, cases_passed: 4`), and the diff work runs about 3.1x faster than
the house baseline (median 405 ms vs 1268 ms for the 4 cases in-process).
Also checked against the baseline on 4,000+ fuzzed cases — random small
texts, CRLF, missing trailing newlines, empty texts, identical and
all-different texts, moved blocks, swapped and doubled lines, and texts
drawn from tiny line pools — with no mismatches.
