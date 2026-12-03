# Stability

Use this page to decide what you can build on before 1.0, what a minor can break and how you'll find out. Rainbow Index is pre-1.0: 4 minors in a row have removed or changed behavior, and until 1.0 a minor may do it again. Read the `Removed` and `Changed` sections of the [changelog](https://github.com/rainbowindex/rainbowindex/blob/main/CHANGELOG.md) before you upgrade a minor.

```json
{
	"dependencies": {
		"rainbowindex": "~0.7.0"
	}
}
```

On a 0.x version, `~0.7.0` and `^0.7.0` are the same range, `>=0.7.0 <0.8.0`. Both take patches and neither takes a minor, so moving to 0.8.0 is a change you make and can read about first. To hold patches still too, write the exact version, `0.7.0`.

## What a release can change

| Release | What it can contain |
| --- | --- |
| `0.x.0` minor | New features. Removals and behavior changes, each listed under `Removed` or `Changed` in the release notes. |
| `0.x.y` patch | Fixes only. No removals, no new required configuration. |

- **A minor can remove a form outright.** A removal needs no warning release before it, and the release notes are where it says so.
- **A security fix can remove something in a patch.** It's the one exception to the patch row.
- **Two older patches broke that row.** 0.4.1 and 0.5.1 each have a `Removed` section in the changelog. No patch has shipped since.

From 1.0, ordinary semver applies: a removal is a major, and this table goes away.

## How a change reaches you

- **The changelog.** [`CHANGELOG.md`](https://github.com/rainbowindex/rainbowindex/blob/main/CHANGELOG.md) follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), with `Added`, `Changed`, `Deprecated`, `Removed` and `Fixed` sections as they apply. A `Removed` entry names what to use instead, where something replaces what went.
- **`public-api.txt`.** At the root of the package, it lists each name the JavaScript entry points export, each stylesheet a project may import and each directive a stylesheet may contain. CI fails when a name leaves the code but not the list, so a removal shows up as a deleted line. Compare the file between 2 versions to see what went.
- **Diagnostics.** Where a form is deprecated before it goes, the warning comes through the diagnostic system, so it reaches you in the build log, in `result.warnings()` and in your editor, not only in the release notes. Before 1.0 a form doesn't have to be deprecated first.
- **Tags.** Releases are tagged, and each tag resolves to a commit on `main`.

## What's stable

These are the parts an integration, a design system or a migration can code against. Each is covered by tests. A change to any of them comes in a minor, or in a patch for a security fix, and is listed in the release notes.

### The class grammar

`[variant:]*utility[-value][/modifier][!]`, arbitrary values in `[]`, arbitrary properties as `[property:value]`, and in `@apply` variant groups as `variant:(a b)`. A class list has no groups: `variant:{a b}` there emits no rule and reports `[RI-1413]`. The grammar is stable. Which utilities exist isn't: a family can be added at any time, and one can be removed in a minor. See [class-syntax.md](class-syntax.md).

### Directive names and their block syntax

`@color`, `@text`, `@spacing`, `@breakpoint`, `@rounded`, `@shadow`, `@weight`, `@ease`, `@blur`, `@z`, `@leading`, `@tracking`, `@opacity`, `@duration`, `@animate`, `@fluid`, `@font`, `@preflight`, `@utility`, `@custom` (with `@slot`), `@source`, `@cascade`, `@register`, `@reference` and `@apply` (with its `@a` alias). A directive's name and the meaning of its entries are stable. Some spellings of an entry have gone, and [Directive spellings](#directive-spellings) lists them. See [theming.md](theming.md).

### `RI-NNNN` diagnostic codes

A code's meaning is stable: once `RI-1124` names a scale entry that clashes with a built-in class, it won't be reassigned to something else. Message text isn't stable, because prose gets clearer. Match on the code, never on the words. The range table and the full code list are in [diagnostics.md](diagnostics.md).

A code can be retired when the condition stops existing, and its number is then never reused.

### The `exports` map

| Entry point | What it is |
| --- | --- |
| `rainbowindex` | `compileProject`, `createCompiler`, `ri`, `createRi`, snapshot helpers and the PostCSS plugin as the default export |
| `rainbowindex/index.css` | The activation stylesheet |
| `rainbowindex/tailwind.css` | The optional preset of Tailwind CSS defaults |
| `rainbowindex/themes/*.css` | The shipped themes, 1 file each. Each imports the controls every theme shares from `controls.css` beside them, and the page-wide rules from `page.css`, neither an entry point of its own |
| `rainbowindex/editor` | The IO-free editor toolkit |
| `rainbowindex/recipe` | `recipe()`, the typed variant layer |
| `rainbowindex/vite` | The Vite plugin |
| `rainbowindex/webpack`, `/rspack`, `/rollup`, `/esbuild`, `/farm` | The theme-snapshot plugin for each bundler |
| `rainbowindex/unplugin` | The raw `unplugin` factory behind those 5 |
| `rainbowindex/oxlint` | The Oxlint plugin |
| `rainbowindex/eslint` | The same rules as an ESLint flat-config plugin |
| `rainbowindex/package.json` | Itself |

Adding an entry point is a minor. Removing or repointing one is a minor too, listed under `Removed`. `./themes/*.css` is the only wildcard, and it resolves 1 stylesheet each. A theme reaches `controls.css` and `page.css` through its own relative `@import`s, so the files ship in the package without a path of their own in the map. No other deep path into `dist/` resolves, and reaching a build artifact some other way is unsupported and can break without notice.

### The editor API

`rainbowindex/editor` carries its own contract, because an editor integration loads whichever version the workspace installed rather than one it chose:

- `editorCapabilities` is the roster to feature-detect against. Entries are added as capabilities ship, and an entry is never renamed while the capability exists. Gate on the capability, not on `version`.
- The roster is typed: `EditorCapability` is its union. Which of its entries aren't a feature is said in [editor-api.md's capability table](editor-api.md#capabilities): what a copy without a changed shape had, and which entry supersedes another.
- Before 1.0 an entry leaves when what it names is removed, under `Removed`. A host that gated on it falls back as it would on an older copy, so the shape-change entries, which a fallback reads, stay until 1.0.
- The roster restarts at 1.0. Every 1.0 copy has every 1.0 capability, so a 1.0 host gates on nothing that 1.0 ships. The shape-change and superseded entries are removed then, all together, and the roster holds only what ships after 1.0.
- The entry's module graph holds no `node:` import, and a test bundles it for a browser on every run to keep that true.

Some of its surface is kept for hosts that still read an older shape, and goes once nothing needs it. Each one works until it's removed, under `Removed`, and the host that needs it is why it stays:

| Kept | Read instead | It goes when |
| --- | --- | --- |
| `warningCode(message)` | A `Diagnostic`'s `code` | The extension's engine ladder no longer reaches a copy without `diagnostics-only`, whose extractors hand back messages rather than diagnostics. |

See [editor-api.md](editor-api.md).

### The CLI

Command names, their flags and their exit codes. A new flag is a minor. Changing what an existing flag does is a minor too, listed under `Changed`. Terminal output is prose and isn't a contract, so parse the files a command writes rather than its stdout. See [cli.md](cli.md).

## What isn't stable

- **Emitted CSS, byte for byte.** Selector escaping, declaration order, section layout and which tokens survive pruning all change as the compiler improves. What's stable is the rendered result and what the sort order means: shorthands before longhands, variants after their base. A golden-file test of your own output can fail on an upgrade, and that's expected.
- **What the class order is made of.** The order is published only as a comparison, `session.compareClasses(a, b)` and `session.sortClasses`. No key stands behind it to store or assert: where a class lands relative to another can move whenever a tier gains ranks, which a new variant does.
- **Which classes exist.** The set grows as it tracks the Tailwind surface, and a class that never compiled can start compiling in any release.
- **Message text**, as above.
- **`dist/` internals.** Chunk names, module boundaries and anything else not in the `exports` map.
- **`bench/` and `examples/`.** Private workspace packages. They aren't published and carry no compatibility promise.

## Directive spellings

### Removed spellings

**What changed.** These spellings no longer take effect. The 0.7.0 changelog said the deprecated forms would go at 1.0, and they've gone ahead of it.

**Who's affected.** A stylesheet that still uses one. Most of them aren't valid CSS, so a formatter can't read a file that holds one.

**What to do.** Write the canonical form. Three of these still read as CSS and would change meaning in silence, so each reports `[RI-1046]` naming the form to write: a declaration in `@animate`, `@layer { order: … }` and `@layer <name>;`. Every other spelling is reported as what the grammar now says of it, under the code in the last column, by a reader that gets to read it (a parse error stops the rest, below).

| Removed | Canonical | Reported as |
| --- | --- | --- |
| A block after a declaration in `@font`, `@animate` or `@color` | The entry as a nested rule: `sans { family: …; }` | `[RI-1053]` |
| `name: <animation>;` in `@animate` | `name { animation: <animation>; @keyframes name { … } }` | `[RI-1046]` |
| `!name;` | `name: initial;` | `[RI-1035]` |
| A bare keyword: an option in `@color`, `parabolic;` or `shift;` in `@fluid` | `data-theme: true;` or `parabolic: false;` in `@color`. In `@fluid`, nothing: the keyword never had an effect, so delete it. | `[RI-1127]` in `@color`, `[RI-1054]` in `@fluid` |
| `@apply v:{ … }` | `@apply v:( … )` | `[RI-1005]`: the statement ends at the brace, so `v:` is a class nothing answers |
| `face: /fonts/x.woff2;` and `face: <src> { … }` | `face: url("/fonts/x.woff2");` and `face { src: …; … }` | `[RI-1217]` |
| A functional utility block, `roof-minus-* { … }` | `roof-minus-\* { … }` | `[RI-1035]` |
| `@layer { order: … }` and `@layer <name>;` | `@cascade { order: … }` and `@cascade <name>;` | `[RI-1046]` |

The `@layer` move changes more than a spelling. `@cascade` carries the Rainbow Index meaning now, and `@layer` passes through untouched, like `@media`.

**Removed means inert, not rejected.** The entry is skipped, the removal doesn't run, the flag is ignored and an `@apply` stops at the brace. The compiler doesn't guess at a reading, because that would put a token in the theme you can't see in your own file.

**A parse error is the exception.** A CSS parser can't read `!name;`, a bare keyword or a brace group inside `@apply`:

| Where | What happens |
| --- | --- |
| The Vite plugin, plain PostCSS and `postcss-cli` | A `CssSyntaxError` for the whole file. A `{` or a `!` where a declaration goes stops the parse before any plugin runs, and the Vite plugin compiles through PostCSS. |
| The editor toolkit and the CLI | Inert, with the code in the table above. Neither runs PostCSS. |

The other removed spellings, and `\32 xl` and `selector(".dark")` below, are ordinary CSS on every path. A brace group inside an `@utility` body is reported when the directive is read, not when the utility is used.

### Spellings a formatter can read

These 3 forms read the same to the compiler and survive a formatter. The first column is what to write.

| Write | Instead of | Why |
| --- | --- | --- |
| `\32 xl: 96rem;` | `2xl: 96rem;` | A scale key can't begin with a digit, so `2xl:` makes the file unparseable to a formatter. `\32 xl` is `2xl`: class names don't change, and both spellings resolve to one token. |
| `--DEFAULT: …;` | `DEFAULT: …;` | A formatter folds a declaration's name to lower case, so `DEFAULT:` comes back as `default:`, a named entry, and a bare `rounded`, `shadow` or `blur` stops resolving with no warning. A name with 2 leading dashes keeps its case. The theme holds it as `DEFAULT` either way, so the variable is still `--rounded-DEFAULT`. `DEFAULT:` is still read: a formatter is what makes it unsafe, not the compiler. |
| `selector(".dark")` | `selector(.dark)` | Biome's parser stops at the `.` in `@color dark { variant: selector(.dark); }`. This one isn't removed: the bare form still compiles and warns about nothing. `migrate tailwind` writes the quoted form. |

### What a formatter leaves alone

Format a directive file at each formatter's defaults, with no ignore rule, and it compiles to the same stylesheet. That holds for Prettier and Oxfmt, the 1.0 gate's 2 formatters, and for Biome, which needs `tailwindDirectives` on for `@apply` and `@utility` in any spelling. `__tests__/golden/formatted.test.ts` checks every golden fixture, which between them cover every directive, and every shipped sheet in `src/styles/` on every run, comparing the stylesheet, the theme and the diagnostics. It fails on a new shortfall and on a recorded one that's been fixed, and its record is empty. The shipped stylesheets, the registry skins and the examples all format under Biome.

Whitespace a formatter adds doesn't change a value. `chroma +0.02` and `chroma + 0.02` read alike in a `dark:` shift. `theme-282/52` and `theme-282 / 52` are both a color at 52% alpha, because a bare number after the slash is an alpha. A line break after a slash doesn't end an entry, which is where Prettier wraps a light/dark pair past 80 columns and Oxfmt past 100.

## Supported runtimes

### Node.js

`^20.19.0 || >=22.12.0`, as `engines` states. `unplugin` and `vite` declare the same range. CI runs the suite on 20.19 and 24.

The package is ESM-only, with no CommonJS build. `require("rainbowindex")` works only where `require()` of an ES module does without a flag: Node.js 20.19+ and 22.12+, not 22.0 to 22.11.

Raising the floor is a minor, and only to a version whose predecessor has reached end of life.

### Browsers

| Output | Chrome and Edge | Firefox | Safari |
| --- | --- | --- | --- |
| Unminified | 123 | 128 | 17.5 |
| `--minify`, using an alpha modifier or a shadow color | 111 | 113 | 16.2 |
| `--minify`, using `shadow-md/(--o)` or `shadow-[0_2px_4px]/50` | 119 | 128 | 16.4 |

The unminified stylesheet uses `light-dark()`, `@property`, `color-mix()`, `oklch()`, relative color syntax (`oklab(from … l a b / 20%)`, which a `/alpha` on a shadow size emits) and CSS nesting. The first row is roughly where all 6 are available.

`rainbowindex build --minify` runs Lightning CSS at Chrome 96, Firefox 91 and Safari 15.4, which lowers most of that. `light-dark()` becomes a `prefers-color-scheme` pair, `oklch()` gains hex fallbacks under `@supports (color: lab(…))` and nesting is flattened. What it can't lower is a color function over a `var()`, since the arguments aren't known statically:

- A color alpha emits `color-mix()`: for a theme color (`bg-brand-500/50`), and for any shadow-family color class, which multiplies through its family's `--ri-<family>-alpha` slot. That sets the second row. Only a project with no alpha modifiers and no shadow color goes lower.
- A shadow size's own `/alpha` does lower, because its relative color sits over the color the size bakes in: `shadow-md/20` minifies to a hex with a `lab()` refinement under `@supports`.
- Two spellings stay as written, because their relative color sits over something no minifier knows: an alpha that's itself a variable (`shadow-md/(--o)`) and one on a shadow layer that names no color of its own, whose color is `currentColor` (`shadow-[0_2px_4px]/50`). That sets the third row.

A browser floor is a documented number, not a compiler assumption. Nothing feature-detects at build time, so a project that must go lower has to avoid the features above rather than expect a fallback.

## What 1.0 will freeze

At 1.0 the sections above stop being treated as a contract and become one, under ordinary semver. Before it ships:

- The standard-CSS syntax RFC is decided and implemented, so a directive file formats under Prettier and Oxfmt with no ignore rule.
- The class grammar and directive set are final for the major.
- `rainbowindex.json`, its field names and the icon library values, joins the CLI's contract. The file is optional and a project without one is unaffected, but a project with one shouldn't have to rewrite it for a minor.

Until then, read the `Removed` section before upgrading a minor. It's where the surprises are.
