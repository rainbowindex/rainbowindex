# Benchmark harness

A reproducible comparison of **rainbowindex**, **Tailwind CSS v4** and **UnoCSS**
on the same generated codebase, so claims about speed come with a way to check
them.

```bash
pnpm bench                        # 1k and 10k trees, all three engines
pnpm bench --sizes=1k,10k,50k     # add the large tree (slow; see below)
pnpm bench --engines=rainbowindex # one engine, for a before/after
pnpm bench:cli --sizes=1k         # the shipped CLIs, end to end
pnpm bench:profile                # where a watched rebuild's time goes
pnpm bench:record                 # every committed table is what its rows render to
```

Results land in `results/<date>.jsonl` (one row per line, appended, each saying
what it was measured under), `results/<date>.md` (the table, from the last row of
each engine and size) and `results/latest.md`. The table is also printed to
stdout. A scenario that fails stops the run with its error, and records nothing.

Every table in `results/` is what the current renderer makes of the rows beside
it, and `pnpm bench:record` fails if one is not: a table with no rows, or one an
older renderer wrote. After a change to how a column is *described*, `pnpm
bench:record --write` renders them again; a change to how one is *measured*
starts new rows instead.

`results/archive/` holds the documents from before this format, as they were
recorded, and nothing reads them. Two of them, `2026-09-07.json` and
`2026-09-08.json`, are the rows of `results/2026-09-07.jsonl` and
`2026-09-08.jsonl`, converted field for field; the conversion left out the
fields the protocol no longer has (`phase`, `candidates`, `warmMaxRssKb`), whose
values are still in the archive. The rest cannot be expressed as rows:
`2026-09-06.json` predates the watched scenario, and the `.cli.json` documents
record no version or environment.

## What is measured

A cold build, three rebuild scenarios, extraction alone, the output's size, peak
memory and class coverage. The Method section at the end of
[results/latest.md](results/latest.md) says how each column is measured. It is
written by the code that measures it, from the rows of the run it shows.

## Why it is built this way

**One process per measurement.** Every engine memoizes something at module
scope, so a cold build is only cold once per process — timing three engines in
one process measures whichever ran first. `run.mjs` spawns `measure.mjs` afresh
for each sample. Peak RSS likewise only means anything when one engine is the
sole occupant of the heap.

**A generated tree, not a curated class list.** Fixtures are seeded
(mulberry32, seed `0x5eed`) and deterministic, with a Zipf-skewed draw over a
286-utility vocabulary: a handful of utilities on nearly every element and a
long tail, which is what real markup looks like. A flat list of every utility
exactly once would understate every engine's cache hit rate. The tree is 60%
`.tsx`, 15% `.html`, 15% `.vue`, 10% `.svelte`, and the JSX includes the shapes
a scanner has to look inside: `clsx()` calls, template literals and conditional
expressions.

**Coverage is measured against ground truth, not against an engine.** The
generator records every class it wrote into `manifest.json`. An engine that
does not implement one of them shows up as coverage below 100% — not as a
smaller stylesheet that could be mistaken for efficiency. All three engines are
at 100% on this vocabulary today; `pnpm bench:parity --list` names every class
an engine misses across the whole Tailwind surface, which the timed run's
integer counts deliberately do not.

**All three see the same files.** Every engine is pointed at the same glob, and
Tailwind is given `source(none)` so it does not walk the whole directory —
its default would otherwise have it scanning `manifest.json`, a file that
contains every class in the tree, while the other two never saw it.

**The incremental scenario has to defeat the caches.** All three engines cache
compiled candidates, so replaying the same edit would time a cache lookup. Each
iteration introduces an arbitrary value no iteration before it used.

## The two rebuild tiers

The library tier hands every engine the same in-memory file list on every
rebuild. That is the right shape for comparing how fast each engine can compile
a whole project, and the wrong shape for answering "what happens when I save a
file", because no shipped watch mode works that way. All three ship incremental
machinery the library tier steps around:

| Engine | What its watch mode does | How the watched tier reaches it |
| --- | --- | --- |
| rainbowindex | `compileScannedProject` keeps a per-file scan cache keyed on path and validated on mtime + size, and folds classes into a multiset so an edit re-folds one file rather than re-unioning the tree. | `postcss([rainbowindex()])` over the CSS entry, tree on disk — the surface the Vite plugin and the CLI both sit on. |
| Tailwind CSS | One long-lived `Scanner`, handed only the files the watcher named; it returns candidates it has not seen before, and the CLI skips the CSS build entirely when that list is empty. | One `Scanner` built from the compiler's resolved `@source` list, then `scanFiles([changed])` — the CLI's own incremental branch. |
| UnoCSS | The Vite plugin extracts tokens per module and holds the union across rebuilds, never retiring a token it has seen. | A running token set, with only the edited file re-extracted. |

Both tiers are opened the same way, as a session (`src/harness.mjs`): the first
build, one edit to the edit target, a rebuild, and the edit's class has to be in
the stylesheet before anything is timed. Every engine here caches, and a cache
that goes stale shows up as a very good number rather than as a failure. The
library tier makes its edits to its own in-memory copy of the tree; the watched
tier writes them to disk and tells the engine what a watcher would. The edits
are the same on both tiers.

Both rebuild scenarios stage their edit outside the timed window: making it is
the editor's cost, not the compiler's, and a few milliseconds of it inside the
window would be a larger share of the fast engines' figures than of the slow
ones'.

## Sizes

| Size | Files | Source | On disk | Generation |
| --- | --- | --- | --- | --- |
| `1k` | 1,000 | 1.3 MB | ~4 MB | under a second |
| `10k` | 10,000 | 13 MB | ~39 MB | a second |
| `50k` | 50,000 | 64 MB | ~196 MB | about three seconds |

On disk is much larger than the source because 50,000 small files each round up
to a filesystem block. The engines only ever see the source bytes.

Trees are cached: a tree whose `manifest.json` matches its count and the hash of
the modules that generate it is left alone, so repeat runs measure the engines
and not the filesystem. Each engine's entry and the edit target are written on
every run, so neither can go stale. `pnpm bench` generates what it needs; `node
src/fixtures.mjs --force --sizes=<size>` regenerates one whatever its manifest
says. The trees are `.gitignore`d — they are reproducible from the seed, and 50,000
generated files do not belong in a diff.

## Parity

```bash
pnpm bench:parity              # summary, gaps grouped by family
pnpm bench:parity --list       # every missing class
pnpm bench:parity --json       # results/parity.json
pnpm bench:parity --min=100    # exit 1 if parity has dropped
```

A speed comparison between two engines that compile different sets of classes
is not a comparison. This asks Tailwind's own design system for its complete
class list — the same list its IntelliSense uses, currently 23,289 renderable
names — renders every one, and reports which Rainbow Index does not implement.

It is deliberately separate from the timed run: it takes a while, it does not
change from one machine to the next, and it answers a different question. That
machine-independence is also why `--min` is safe to fail a build on while a
timing regression is not.

Currently **100.00%** — all 23,289. `ring-offset-*` and `ring-inset` were the
last 297 outstanding and are implemented, so `--min=100` is the setting that
keeps it there: any drop is now a regression rather than a known omission.

## The CLI tier

`pnpm bench:cli` measures the three shipped command-line tools from `argv` to a
written stylesheet. This is a different measurement, not a duplicate: the
library tier hands every engine the same in-memory file list, which skips the
part each does for itself in real use — expanding a glob and reading the tree.

It takes `--sizes` and `--engines` as `pnpm bench` does, with the same
defaults. It uses [hyperfine](https://github.com/sharkdp/hyperfine) when it is
on `PATH` unless told `--no-hyperfine`, with no shell between it and the
command, and otherwise spawns the commands itself and reports the minimum. Each
row of `results/<date>.cli.jsonl` records which, so no one compares numbers
across the two methods.

## Fairness, and where it runs out

The harness tries to be honest rather than flattering, so the caveats belong
here:

- **rainbowindex is measured with its Tailwind preset loaded**
  (`@import "rainbowindex/tailwind.css"`), which is the configuration that makes
  the three comparable. Its own native theme is smaller and emits fewer tokens;
  those numbers would not be a like-for-like comparison and are not reported.
- **UnoCSS core has no filesystem scanner.** `@unocss/cli` globs and reads, then
  hands content to the generator, so the library tier calls the same
  `applyExtractors` the generator itself calls. That is its scan path, but it is
  reached differently from the other two.
- **Tailwind's scanner is Rust** (`@tailwindcss/oxide`); the other two scan in
  JavaScript. The `Scanner` is stateful and returns only candidates it has not
  seen, so the **library-tier** adapter constructs a fresh one per scan —
  otherwise every rebuild after the first would report no work. The watched tier
  keeps one alive instead, which is what Tailwind's own CLI does, and the
  scenario feeds a genuinely new class each iteration so the statefulness is
  modelled rather than exploited.
- **The watched tier is the only one that writes to the tree during a
  measurement**, and it writes one file: the generator's edit target,
  `src/edit-target.tsx`, the same file at every size. Its session writes the
  baseline back when it closes, and the baseline is also written before any run
  reads the tree, so a killed run leaves nothing behind either.
- **These are single-machine numbers.** Every row of a timed or CLI run records
  the environment it was measured in. Compare runs from one machine; do not
  compare across two.

## Layout

```
src/prng.mjs        seeded PRNG and the Zipf draw
src/vocabulary.mjs  the utility vocabulary the fixtures are built from
src/fixtures.mjs    the generator, its cache, and the ground-truth manifest
src/tree.mjs        a tree once it exists: sizes, the glob, the edit target, loading it into memory
src/engines/        the engine registry (index.mjs), one adapter per engine, and UnoCSS's configuration
src/harness.mjs     opening an engine over a tree: the session, on either tier, proven before it is timed
src/mutate.mjs      the edits both rebuild scenarios make
src/protocol.mjs    the measurement record and the scenarios, shared by measure, run and table
src/tasks.mjs       configuring tinybench and reading its results
src/cli.mjs         options, the sizes and engines among them, and child processes
src/results.mjs     results/: what each file is named, rows appended and read back, tables written
src/record.mjs      the committed tables, checked against the rows they render from
src/measure.mjs     one (engine, size, phase), in a process of its own
src/run.mjs         orchestrator: spawns measurements, writes results
src/table.mjs       markdown rendering, and how each column is measured
src/cli-bench.mjs   the CLI tier
src/parity.mjs      the Tailwind class-surface sweep
src/profile.mjs     self time per function inside a watched rebuild
```

The entry points — `fixtures`, `measure`, `run`, `record`, `cli-bench`,
`parity` and `profile` — export what they compute and run their command line
only when `node` is started with them, so importing one runs nothing.

Adding an engine is an entry in `src/engines/index.mjs` — its label and package,
the file that points it at the tree, how its watch path is reached, its CLI and,
if it has known ones, the hot spots `bench:profile` names — an adapter module
beside it, and its pinned dependencies in `package.json`.

## Profiling a rebuild

`pnpm bench:profile` answers the question the table cannot: not how long a
watched rebuild takes, but what it is spending the time on.

```bash
pnpm bench:profile                          # 10k, 60 watched rebuilds
pnpm bench:profile -- --size=1k --iters=30
pnpm bench:profile -- --tier=library        # the in-memory tier's rebuild instead
pnpm bench:profile -- --out=r.cpuprofile    # keep the last rebuild's raw profile
```

Sampling runs only across each rebuild, so neither the full-tree scan every
engine pays once nor the edit is folded into the shares, and the numbers are
**self** time — the question is which function is burning CPU, and an inclusive
column would put the plugin's entry point on top every time and say nothing.

This is the measurement that redirected Phase 8 of the plan: a 3.3× gap looked
like a scanner problem, and the profile showed the class extractor at 0.0% of a
watched rebuild. It is checked in so the next such question costs one command
rather than an afternoon.
