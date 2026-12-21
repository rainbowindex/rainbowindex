# Contributing

Thanks for looking. Rainbow Index is a small project with one maintainer, so
the fastest path from idea to merged change is: open an issue first for
anything larger than a bug fix, then send one focused pull request.

## Setup

```sh
pnpm install
pnpm check
```

`pnpm install` needs pnpm `>=10.21` — the version in `packageManager` installs
itself, so plain `pnpm install` picks it up. Node `^20.19.0 || >=22.12.0` is
required; CI runs `20.19` and `24`.

`pnpm check` is the single gate. It runs, in order:

| Step | Command |
| --- | --- |
| Formatting | `pnpm format:check` |
| Types | `pnpm typecheck` |
| Lint | `pnpm lint` |
| Unit tests, and the published surface | `pnpm test` |
| Prettier, Oxfmt and Biome over every directive spelling | `pnpm test:compat` |
| Built-artifact tests | `pnpm test:artifacts` (builds first) |

Fixers: `pnpm format` and `pnpm lint:fix`. `pnpm test:watch` while you work.

Set `RI_OFFLINE=1` to run without network access. Font weight resolution falls
back to bundled metadata, which is what CI does — if a test only passes online,
that is a bug in the test.

### Dependencies that cannot go to latest

`pnpm update --latest` will offer these, and each one breaks something. Check
before taking them, and delete the row when the blocker clears:

| Held at | Latest | Why |
| --- | --- | --- |
| `typescript@^6.0.3` | 7.x | tsup builds the `.d.ts` bundle with rollup-plugin-dts, which crashes on TypeScript 7 (`useCaseSensitiveFileNames` of undefined). The engine itself typechecks fine on 7. |

Two pnpm settings in `pnpm-workspace.yaml` also hold the line: `minimumReleaseAge`
keeps a release out for its first week, so "latest" here means the newest
version that is seven days old, and `trustPolicyExclude` names the one package
whose own publisher signal weakened, with the reason beside it.

## Repository layout

```
src/
  cascade/       class semantics: rule ordering, variants and their wrappers,
                 the width variants, one class resolved (resolve-class), a
                 custom @utility body, the @apply lints
  cli/           one run of the command line (main.ts, which entries/cli.ts
                 only hands the process to), argv parsing (args.ts), the help
                 screens rendered from the same command table (help.ts) and
                 the `rainbowindex` subcommands
  compile/       the headless pipeline: analyze → scan → finalize, the render
                 core (render.ts, what the editor and the build both run),
                 section assembly, the client theme and the snapshot
  css/           the CSS lexer and what reads over it: values, keywords, names,
                 @import preludes, shadow colour, alpha, escaping — nothing
                 that reads a theme
  directives/    @color, @text, @font, @utility, @custom, … parsing, the
                 directive registry and scales, @apply aliases and groups,
                 the removed-spelling table, stripping directives out. @font
                 is four files: the body (font.ts), a slot's family and its
                 trust boundary (font-family.ts), a slot's options and faces
                 (font-slot-body.ts), and the slot built from them
                 (font-slot-build.ts)
  editor/        the `rainbowindex/editor` surface (index.ts holds what it
                 exports, capabilities.ts the capability roster), the session,
                 the class sort
  engine/        the compile loop (index.ts): candidates in, rules out — plus
                 the class inspector, the support blocks and the theme snapshot
  entries/       one file per built entry: entries/<name>.ts → dist/<name>.mjs
  fonts/         font model and emission, Google Fonts resolution, fallback metrics
  integrations/  Vite, PostCSS, unplugin and lint adapters — only entries/ imports
                 them. The PostCSS plugin is postcss/index.ts, over the decision
                 about what a stylesheet compiles as (decide.ts, which never
                 touches the tree) and the tree surgery (tree.ts). The lint
                 rules are one plugin for ESLint and Oxlint, lint/index.ts
  js/            the JavaScript reader: a cursor over script text, strings and
                 templates, object literals, import statements — what the
                 scanner extracts classes with and the CLI edits sources with
  merge/         ri() — class merging and the compilation snapshot it reads
  migrate/       Tailwind v4 CSS entry → directives
  project/       the project model: rainbowindex.json, the entry lookup and
                 the choice among the stylesheets it finds (choose-entry.ts),
                 entry kind, @import inlining and resolvers, path aliases — none
                 of it reads a disk, so an editor host runs it on its own files.
                 What does is project/node/: the disk probes, the Node
                 resolver, kept projects
  scanner/       class extraction from source files
  styles/        the shipped CSS, laid out as in dist/ (base, Tailwind preset, themes)
  theme/         resolved theme shape and what it ships with (defaults.ts, the
                 elevation shadows in elevation.ts), its variables, colour
                 ramps, contrast, swatches, and the CSS readers that read a
                 theme: CSS functions, token references, fluid bounds, preflight
  utilities/     the utility generators and their ladders
  vocabulary/    the class grammar the engine and ri() share: roots, value
                 kinds, property maps, the lexical grammar, marker classes,
                 the arbitrary-value reader, the pseudo-element variant names
```

The class layers import in one direction, lowest first: `vocabulary/` →
`cascade/` → `utilities/` → `engine/`. Among the four, each imports only the
ones before it. `cascade/` sits below `utilities/`: the utility layer runs the
cascade — `utilities/custom.ts` expands a custom `@utility` body through
`cascade/custom-body.ts` — and the cascade runs no code of the utility layer.
It is handed the resolver and the classes already parsed, and names that
layer's types only, which are erased before anything runs.
`__tests__/core/layering.test.ts` reads the imports and fails on one that
points the other way, as it does on an import of `integrations/` from anywhere
but `entries/`, or of `project/node/` from the rest of `project/`.

A file sits at the root of `src/` only if several areas import it (`chars`,
`text`, `paths`, `io`, `suggest`, `runtime`, `atomic-file`, `display-path`,
`diagnostic-codes.generated`, `diagnostics`, `report`, `sink`, `memo`, `records`, `jsonc`,
`json-file`, `safelist`). Anything else lives in the area that uses it, a
single-file feature behind a public export included: `recipe` in `merge/`,
`preset` in `project/`. `__tests__/core/docs-figures.test.ts` holds this section to
the tree: an area, a root module or a file it names that is not there fails it.

## Tests

Tests live in `__tests__/`, mirroring those areas:

| Directory | Covers |
| --- | --- |
| `__tests__/<area>/` | `src/<area>/` — `cascade`, `cli`, `compile`, `css`, `directives`, `editor`, `engine`, `entries`, `fonts`, `integrations`, `merge`, `migrate`, `project`, `scanner`, `styles`, `theme`, `utilities`, `vocabulary`. One file per module of the area. |
| `__tests__/apply/` | `@apply` on every surface it compiles on — a stylesheet rule, a `@utility` body and markup — and that they agree |
| `__tests__/core/` | checks that span the repository: diagnostic codes against their docs, the docs' links and counts, the direction the layers import in, engines, line endings and workflows, the release plan (`scripts/release.mjs`), the diagnostics channel every surface shares, what modules export and which reader owns a decision, the generated files against their generators, the bench and the build scripts, and the issue templates |
| `__tests__/root/` | the modules at the root of `src/` |
| `__tests__/artifacts/` | the built package and CLI (`pnpm test:artifacts` only) |
| `__tests__/golden/` | whole-stylesheet fixtures — see below |
| `__tests__/helpers/` | shared theme fixtures, and the helpers several suites read through: a directive body on its own, a compile's rules as one text, a temporary project |

A single-file feature is tested with the area it serves: `safelist` in
`scanner`, `preset` in `cli`, `recipe` in `merge`.

`__tests__/artifacts/` runs against `dist/` and is excluded from `pnpm test`;
`pnpm test:artifacts` builds and runs it.

### Golden tests

`__tests__/golden/` asserts the *whole* emitted stylesheet for a handful of
fixtures, so a change to any declaration shows up as a readable diff instead of
silently passing tests that only assert fragments.

A fixture is a directory under `__tests__/golden/fixtures/<name>/`:

```
input.css        the CSS entry
sources/         optional source files whose classes get scanned
expected.css     the committed output
```

Adding a fixture needs no test code — the suite discovers directories. After an
intentional change to emitted CSS:

```sh
pnpm test:golden:update
```

Read the resulting `expected.css` diff before committing it. That diff is the
change; if it contains something you did not intend, the fix is in `src/`, not
in the fixture.

## Adding a utility

Every built-in root is registered once, by a row its family module states: each
module under `src/utilities/` exports one `Family` — its rows and its static
table — and [`src/utilities/roots/index.ts`](src/utilities/roots/index.ts) lists
the families, with
[`src/utilities/roots/contested.ts`](src/utilities/roots/contested.ts) for the
roots two families read.
[`src/vocabulary/root-names.generated.ts`](src/vocabulary/root-names.generated.ts), the list the
parser and `ri()` find roots in, is generated from the rows (`pnpm gen roots`),
and the generator refuses a root on two rows. A row binds the root to its
resolvers (in probe order) *and* to its value space — the values editor
enumeration will try for it: a `ladder`, or `kinds`, plus any `samples` and
`whole` names. A class reads the row
of the longest root its name begins with, so `inset-shadow-sm` reads the
`inset-shadow` row and `inset-4` the `inset` row. A root whose value reads as one
of the common ladders — a theme scale, keywords, an integer with a unit, a
decimal, a fraction, a spacing step, a bracket — is a `Ladder` row
(`src/utilities/ladder.ts`), and a keyword family is a row of its module's static
table.

1. Add the row to its family's `rows`, with a `ladder` or `kinds`
   (`kinds: STATICS_ONLY` for a statics-only root), and run `pnpm gen roots`.
   A new family module adds its `Family` to `FAMILIES`. The value space may
   over-approximate: every enumeration candidate is probed through the real
   resolver, which stays the authority.
2. Implement the resolver in the family module, beside the row that names it:
   a ladder, or a resolver function of its own.
3. If the utility sets CSS properties that can conflict with another class, run
   `pnpm gen roots` and `pnpm gen claims` and read the diff: both claim tables
   are generated from what the resolvers emit — see
   [the claim tables](#the-claim-tables). If the class should claim something
   other than what it emits, that is a ledger entry with its reason in
   `scripts/claims/ledgers.mjs`, not an edit to the table.
4. Run `pnpm test`. `__tests__/utilities/enumerate.test.ts`,
   `__tests__/utilities/roots.test.ts` and `__tests__/utilities/parser.test.ts`
   are the tripwires: they walk the rows and fail when a root has no value
   space, when a whole name splits or resolves to nothing, when a root is not
   the cut the parser makes, or when enumeration emits something the resolver
   rejects. A change to a root's value space shows as a diff of
   `__tests__/utilities/__snapshots__/value-spaces.txt`, which completions
   offer; read it, and accept it with
   `pnpm exec vitest run __tests__/utilities/ladder.test.ts -u`.
5. Document it in `docs/utilities.md`.

Row order is load-bearing: it fixes `PREFIX_DISPATCH` key insertion order, which
drives cross-root enumeration dedup. Append rather than reorder unless you mean
to change that.

## Diagnostic codes

Warnings carry an `RI-NNNN` code. Allocate the next free number inside the range
for the subsystem:

| Range | Subsystem |
| --- | --- |
| 00xx | PostCSS plugin bootstrap (thrown) |
| 10xx | Compilation & directives |
| 11xx | Color directives & resolver catch-alls |
| 12xx | Font system |
| 13xx | Merge / compilation context |
| 14xx | Source scanner |
| 15xx | Typography utilities |
| 16xx | Integration plugins (Vite, PostCSS, CLI wiring) |
| 20xx | CSS functions, `ri()` runtime & `compile()` validation |

A new code needs a row in [`docs/diagnostics.md`](docs/diagnostics.md) giving
cause and fix, and a decision on whether `ri-disable` may suppress it
(`isSuppressible` in `src/directives/suppress.ts`). Codes are part of the public
surface: never renumber one, and never change what an existing code means.

## Documentation

Docs are checked, not just written. `__tests__/core/docs-figures.test.ts`
asserts that the capability list in `docs/editor-api.md` matches
`editorCapabilities` in `src/editor/capabilities.ts`, and holds the figures the
pages quote from the code. Adding a capability without a doc line fails CI.
`__tests__/core/diagnostics-parity.test.ts` holds `docs/diagnostics.md` to every
code `src/` emits, and `__tests__/core/docs-links.test.ts` every relative link
and its anchor.

## Generated files

Every generator is listed once, with what it reads and writes, in
`scripts/generators.mjs`, and is named for its script: `scripts/generate-roots.mjs`
is `pnpm gen roots`. The headers of the engine's generated files name that
command from the list, a run fails when a generator returns a file its row does
not declare, and `__tests__/core/generated.test.ts` runs each one in process and fails
when a committed file is not what it writes. A generated TypeScript module ends
in `.generated.ts`, which is how `biome.json` leaves it to its generator.

```bash
pnpm gen                  # run every generator
pnpm gen --check          # exit 1 if any file would change
pnpm gen roots [--check]  # one generator
```

A generated module of the engine is data: literal `export const`s and types,
and nothing a reviewer would have to read as code. What decodes it — splitting
a packed list, building a lookup table — is written once in source, beside what
reads it, and the generator imports the same module to encode with:
`src/merge/claim-codec.ts` for the claim tables, `src/migrate/preset-scales.ts`
for the preset's token names, `src/vocabulary/roots.ts` for the root lists. The
test fails on a generated module with code in it.

Every generator runs with `scripts/lib/engine.mjs` preloaded
(`node --import ./scripts/lib/engine.mjs scripts/generate-<x>.mjs`), which is
what `pnpm gen` does, and the ones that read the engine's `.ts` sources need
Node >= 22.18 on the command line. The hook maps each `.js` specifier of the
sources to the `.ts` beside it, so a bare `node scripts/generate-<x>.mjs` fails
at link time: run it through `pnpm gen <x>`. `pnpm test` runs all of them, on
every Node the repository supports.

`__tests__/helpers/checkout/docs.ts` reads the pages in `docs/` for their links and the
anchors their headings get, and `scripts/lib/docs.mjs#proseLines` tells their
prose from fenced code. `scripts/lib/diagnostics-reference.mjs` reads the
diagnostics table with the rules its preamble states. A range heading in
`docs/diagnostics.md` is written `## NNxx · Subsystem`, and the reader throws on
one that isn't rather than file its rows under the section before it. The
`RiCode` generator and the docs tests read the pages through them.

Outside `scripts/`, the bench and `examples/verify.mjs` import the build helpers
they use (`repo.mjs`, `class-rule.mjs`, `prng.mjs`) by their own paths.

## The Tailwind preset

`src/styles/tailwind.css` is generated, not hand-written. It transcribes
Tailwind v4's default theme into directives, and
`scripts/generate-preset.mjs` is the only thing that should ever
write it:

```bash
pnpm gen preset           # rewrite both files
pnpm gen preset --check   # exit 1 if stale
```

The same run writes `src/migrate/preset-scales.generated.ts`, the token names the
Tailwind migrator removes when a `@theme` clears a namespace. It reads the
`theme.css` of the `tailwindcss` the bench workspace installs, offline, so that
install is the preset's pin: bumping it fails `__tests__/core/generated.test.ts`
until the preset is regenerated.

Read the diff before committing. A Tailwind release that adds a color family
shows up as new `@color` blocks; one that renames a namespace shows up as a
block that silently disappeared, which is why the generator only understands
the namespaces it lists.

Biome never formats it: `biome.json` excludes the path, by name, since it
publishes under that name rather than as a `.generated.ts`. A CSS formatter
lower-cases idents, and `DEFAULT` — the key a bare `rounded`, `shadow` or
`blur` reads — would become `default` with nothing failing but those classes.
`__tests__/golden/formatted.test.ts` formats this file with Biome, Prettier and
Oxfmt on every run and records what each one does to it.

Two things are added by hand in the generator rather than read from upstream,
because Tailwind implements them as utilities rather than tokens: `leading-none`
and `container`. If you add a third, say so in a comment next to it.

The header is generated too. What ships without the preset is read from
`defaultTheme()`, and the known differences from Tailwind are data in
`scripts/preset/differences.mjs`, each with the classes that show it.
`__tests__/styles/preset-differences.test.ts` compiles every one, so a
difference that closes or changes fails there rather than shipping as a false
header.

The values are Tailwind's, so `NOTICE.md` has to keep saying so — MIT's notice
clause is the reason that section exists.

`__tests__/styles/tailwind-preset.test.ts` is the gate: a table of the classes a
Tailwind v4 codebase writes, which must all validate, a list of known gaps
asserted red, and a check that the preset's `@utility` blocks still match the
engine's own composition chains.
`__tests__/golden/fixtures/tailwind-preset/` diffs the whole emitted stylesheet.

## The claim tables

Two tables say what `ri()` claims: `src/merge/static-props.generated.ts`, the
properties each static utility claims, and
`src/merge/prefix-props.generated.ts`, what a class under each root claims, one
claim per *reading* of its value (a size or a colour, a width or a style). Both
are generated, not hand-written, and `scripts/generate-claims.mjs` is the only
thing that should ever write them:

```bash
pnpm gen claims           # rewrite both
pnpm gen claims --check   # exit 1 if either is stale
```

Every root is resolved with the engine's family probes, a set of arbitrary shapes
and its enumerated values; `readingOf` in `src/merge/resolve.ts` — the function
`ri()` runs in the browser — says which reading each probe is, and the reading
claims what its probes emit. The script throws when two probes of one reading
emit different properties and no waiver says why, and when a ledger entry no
longer changes anything.

The static table is derived first: the generator resolves every static
utility through the real resolvers and writes down what it emits, so no claim
is a second copy of a generator kept in step by hand, and none can over-claim
(`italic: ["font-style", "font-weight"]` would make `ri("font-bold italic")`
drop `font-bold`).

The deliberate exceptions are the two ledgers in `scripts/claims/ledgers.mjs`,
each entry with its reason: a claim scoped to a `~family:` merge key, a reset
that claims the slots it clears, a declaration that reads a slot rather than
setting it, and a waiver for a reading whose probes it cannot tell apart. The
script also derives `NAMES_WITH_NO_NEGATIVE`, the value forms whose `-` spelling compiles to nothing
(`-inset-auto`, `-order-first`) — the sign table admits the root, and only a
generator knows the value refuses the sign. Both files are data: the
generator writes each group with `src/merge/claim-codec.ts`'s encoder, and
`src/merge/claim-tables.ts` decodes them with its decoder into the tables
`ri()` reads.

`__tests__/core/generated.test.ts` re-runs the derivation in process and fails when
a checked-in table is not what it produces, so a hand edit or a generator
change that was not regenerated shows up in `pnpm test`. It does the same for
every generated file the registry (`scripts/generators.mjs`) lists. `__tests__/merge/static-props-generated.test.ts` holds
the derivation's hand-kept inputs to what they claim.
`__tests__/merge/merge-parity-props.test.ts` is the wider gate: over the whole
enumeration, plus every prefix root in every arbitrary spelling, the properties
a class emits and the properties it claims must be the same set — in both
directions, against two ledgers of deliberate asymmetries that fail when a row
stops naming a real one.

The build never runs the script, and CI runs it only through that test, which
is what holds the file honest.

## Changelog

Every user-visible change needs an entry in
[`CHANGELOG.md`](CHANGELOG.md) under an `## [Unreleased]` heading, in
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) sections (`Added`,
`Changed`, `Deprecated`, `Removed`, `Fixed`). The release workflow's first job
(`scripts/release.mjs`) reads the section for the version being released and
stops the release before anything is built if it finds none, so an entry is
not optional.

Write entries for someone upgrading: what changed, what they have to do about
it. Removals and behavior changes get the most detail.

## Pull requests

- Branch from `main`; one logical change per branch.
- `pnpm check` green locally before you push. CI runs the same gate on Node
  20.19 and 24. A release runs CI's workflow whole before it packs anything.
- Version bumps and releases are the maintainer's; do not bump `version` in a
  PR.

## Security

Do not open a public issue for a vulnerability — see [SECURITY.md](SECURITY.md).
