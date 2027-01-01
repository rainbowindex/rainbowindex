# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.2] - 2026-12-20

### Fixed

- **`rainbowindex build`, `compileProject()` and the editor's `render()` keep your `@import`s above what they generate.** An `@import url(…)`, and the `@charset`, `@layer` and `@namespace` statements a stylesheet opens with, came out below the generated rules, where a browser drops an `@import` without a word and `--minify` stopped with `RI-1626`. An `@import` that inlining a local one left below a rule is moved up too. The `sections` and `userCSS` fields are unchanged.
- **The PostCSS plugin puts a Google font's `@import` where a browser reads it** when your stylesheet has a `@namespace`, or a `@layer` statement after its own `@import`s. It went below them, and the font never loaded.
- **Under Vite, a stylesheet that imports your entry declares every token its rules read.** In an app that links only that stylesheet, `--spacing`, `--color-paper`, `--color-ink`, the radii and the `@fluid` bounds were declared nowhere, so `p-4` and `var(--color-paper)` resolved to nothing. Preflight and the utilities still need the entry linked: see [Link your entry from your app](https://github.com/rainbowindex/rainbowindex/blob/main/docs/vite-plugin.md#link-your-entry-from-your-app).
- **A stylesheet that only applies classes declares a radius its entry doesn't have**, one from the theme its `@reference` names or from its own `@rounded`.
- **docs/theming.md no longer says a `var()` in a comment keeps a color stop.** It never did. `@source inline("bg-brand-600")` keeps one that only a script reads.

## [1.1.1] - 2026-12-20

### Fixed

- **`ri()` tells a project's `@utility` names apart as the build does.** With `@utility ratio-*` and `@utility ratio-16` both declared, `ratio-16/9` is the `ratio-*` utility in `ri()` too, not `ratio-16` with a modifier, so it conflicts with what it sets.
- **A class under a project's `@utility` that has no usable value no longer drops one that works.** `glow-` and `glow-[a;b]` under `@utility glow-*`, and `card/` under `@utility card`, compile to nothing, so `ri("p-4 card/")` keeps `p-4`.
- **`migrate tailwind` matches an animation to a `@keyframes` name written with a hex escape.** `--animate-x: a\31 b 1s` finds `@keyframes a\31 b` and is translated to `@animate`, rather than left as a manual step: the space after `\31` ends the escape, not the name.
- **`RI-1047` no longer warns about text in a string.** An `animation` or `animation-name` inside a string in an `@animate` body, such as `content: "my animation: x"`, is not a declaration. One in a nested block still warns.
- **`init` places its import after a comment that ends the last one.** With a comment over several lines between the last import of `vite.config` and its `;`, the plugin's import goes after the statement, rather than inside the comment.
- **`rainbowindex scan` and `migrate` skip a source file over 1 MB with `RI-1405`, as the build does.** They read sources themselves, and read one of any size before.

### Changed

- **The browser build reads `RI_DOCS_ORIGIN` when it first writes a diagnostic link, not when it is imported.** A change made after import and before the first diagnostic now takes effect there.

## [1.1.0] - 2026-12-08

### Added

- **Elevation shadows ship by default.** `shadow-px` is a 1px edge, and `shadow-1` to `shadow-7` stack 1 to 7 drops under it. `shadow-1-inset` and `shadow-2-inset` draw the edge inside the box. Each step is 1 value whose layers are `light-dark()` pairs: a hairline and soft drops in light mode, an inner ring, a top highlight and darker drops in dark mode. `@shadow` is no longer empty by default: an entry with a step's name replaces that step, and `key: initial;` removes it. Every other shadow name, `shadow-md` included, still needs a directive. `migrate tailwind` writes a removal for each step when the Tailwind theme clears `--shadow-*` or `--*`. See [Elevation shadows](https://github.com/rainbowindex/rainbowindex/blob/main/docs/theming.md#elevation-shadows).
- **`lookUpAccepted()`'s answer holds `passedOver`**, always `null`, so it has the shape of `lookUpEntry()`'s answer and 1 reader takes both.

### Changed

- **An invalid PostCSS `sources` pattern warns `RI-1404`**, the code an invalid `@source` pattern and CLI glob have, instead of `RI-1015`. `RI-1015` now means only an `@utility` body above 10,000 characters, so a `ri-disable RI-1015` written for a glob names `RI-1404` instead.
- **A CLI glob the build rejects is a build warning like any other.** Its `RI-1404` prints after the entry lookup's findings, and the entry's `ri-disable` silences it.
- **`cwd` reads the same in every integration.** The PostCSS plugin takes a relative `cwd`, resolved against the process's working directory, and an empty string counts as unset. The bundler plugins and the lint rules refuse a `cwd` that holds a null byte, as the PostCSS plugin does. All of them refuse with `[RI-0002]`: `"cwd" must be a path`.
- **`RI-0001` adds a hint only for a CSS syntax error.** It no longer guesses a glob hint from the words of the error.
- **The shipped themes set the control heights as variables.** `page.css` writes `--control-height-sm`, `-md`, `-lg` and `-xl` (24, 28, 32 and 40px) and `--touch-height` (40px) on `:root`, and the controls that come in sizes read them, so retuning a step is 1 declaration after the theme. The buttons and rows no longer scale with `@spacing` or the root font size: they keep the fields' heights. At a 16px root and the default `0.25rem` spacing nothing moves. See [Theme presets](https://github.com/rainbowindex/rainbowindex/blob/main/docs/theming.md#theme-presets).
- **`inspector.explain()` returns `null` only for an invalid class.** A valid class that declares nothing, such as a custom utility an `@apply` cycle left empty, now gets `declarations: []`, `css: ""` and the selector its rule would have had. A host that read `null` as "nothing to show" checks `css === ""` as well.
- **`rainbowindex init` writes `vite.config.ts` for a TypeScript entry file at the project root** (`main.ts`, `main.tsx`), as it already did for one under `src/`.
- **`migration-report.md` links the standing differences** in [docs/migrating.md](https://github.com/rainbowindex/rainbowindex/blob/main/docs/migrating.md#differences-to-expect) instead of repeating them, and names the tokens Rainbow Index ships without the preset. The step for a `--*: initial` clear names the directive blocks its removals are written in.
- **Diagnostic wording.** `RI-1404` for a candidate stylesheet it couldn't read says `Candidate CSS file "…"` and why. `RI-1605` and `RI-1613` say a file that's there "couldn't be opened", with the reason, and `RI-1605` calls a folder "a folder, not a file". `RI-1027` names the characters a `@fluid` range name takes, those the source scanner reads in a class name, letters and marks among them, and says `text` and `spacing` configure the built-in ranges.

### Fixed

- **Two custom utilities that share a name can apply each other.** With `@utility glow` and `@utility glow-*`, one applying the other no longer reports a false circular `RI-1005` and drops the class.
- **`@color` checks an entry's name before its block.** `@color { Bad.name { … } }` reports `RI-1035` alone, rather than also the block's `RI-1126` and `RI-1127`.
- **`declarationSites()` names what the theme holds.** A `--DEFAULT` key is the site `DEFAULT`, and a lifted block the theme refuses, such as `@rounded { Bad.name { … } }`, is no site.
- **`tokens.json` holds what `:root` writes.** A custom `@font <name>: system;` slot has its `--font-<name>` token, the system sans stack. `--color-paper` and `--color-ink` hold the pole's value where the palette has an entry of that name that writes no variable of its own, rather than that entry's swatch.
- **A `lookUpEntry` host whose `readText` throws on `rainbowindex.json`** gets `RI-1613`, as the docs said, rather than the throw.
- **A command that writes several files writes all of them or none.** When `init`, `migrate tailwind` or another command can't write one of its files, the files before it are left as they were, rather than already replaced.
- **A weight is checked against the font family named last, built-in slots included.** `font-mono font-serif font-550` no longer reports `RI-1504` for the mono font's weights: a built-in slot `@font` leaves alone, such as `font-serif`, is its system stack, which has every weight.
- **The scanner reads a few more shapes as the code means them.** A `compoundVariants` element a comment leads is read. A `<script>` holds JSX only where its `lang` or `type` names a JSX language (`lang="tsx"`, `type="text/babel"`), not where its `src` does. A ```` ```babel ```` fence holds JSX, and `<script.x>` opens no script block. A `[` after a regex literal, as in `/a/[0]`, is a property access. A drive alone, `C:`, is an absolute pattern (`RI-1404`).
- **Candidate origins agree across spellings.** An option value of a function call in a Svelte quoted `class="{…}"` or in `safelist(…)` is `expression`, as it is in `class={…}`. A bare key no script can write, such as `{ p-2: on }`, is no candidate, and `cn({ café: on })` reports `café` as `helper`.
- **The header of `rainbowindex/tailwind.css`** says what Rainbow Index ships without it, the `theme` color, the spacing base and the elevation shadows, instead of that it ships no scales.
- **`migrate tailwind` keeps a `@keyframes` body's nesting.** A declaration inside a step such as `100% { … }` is written one tab deeper than the step, as it was in the source, rather than at the step's own level.

## [1.0.0] - 2026-12-03

The first stable release, and the first version this changelog records. From 1.0, ordinary semver applies to every surface [docs/stability.md](https://github.com/rainbowindex/rainbowindex/blob/main/docs/stability.md) lists as stable: a removal or a breaking change waits for a major.

### Added

- **A design system compiled from CSS.** `@color { brand: 0.18 330; }` generates an OKLCH ramp with a light and a dark value for every stop, and `@text`, `@spacing`, `@breakpoint`, `@rounded`, `@shadow`, `@font`, `@utility`, `@custom` and the other directives declare the rest of the theme. A class exists only once a directive defines it.
- **Tailwind v4 compatibility.** `@import "rainbowindex/tailwind.css"` brings Tailwind v4's scales, the compiler covers all of Tailwind v4's class surface, and `rainbowindex migrate tailwind` translates a v4 theme and lists the classes that stop resolving.
- **Numbered diagnostics.** Every problem the compiler finds carries an `RI-NNNN` code, never reassigned, and reaches you in the build log, in `result.warnings()` and in your editor.
- **Build integrations.** The PostCSS plugin (the default export of `rainbowindex`), the Vite plugin (`rainbowindex/vite`), and theme-snapshot plugins for webpack, Rspack, Rollup, esbuild and Farm, with the `unplugin` factory behind them (`rainbowindex/unplugin`).
- **A CLI.** `rainbowindex build` (with `--watch` and `--minify`), `init` and `create` to set up a Vite app, `generate-types`, `generate-snapshot`, `generate-tokens`, `preload-fonts`, `scan` and `migrate tailwind`.
- **Runtime helpers.** `ri()` and `createRi()` merge classes against your theme in place of `clsx` and `tailwind-merge`, and `recipe()` (`rainbowindex/recipe`) gives typed component variants.
- **Font fallbacks.** `@font` generates a local fallback matched to the web font's metrics, so the layout holds while the web font loads.
- **Editor and lint tooling.** `rainbowindex/editor` is an IO-free toolkit for completions, hovers and diagnostics, with `editorCapabilities` to feature-detect against. The `no-unknown-class`, `no-conflicting-classes` and `prefer-ri` rules run under Oxlint (`rainbowindex/oxlint`) and ESLint (`rainbowindex/eslint`).
- **A shipped theme and a preset protocol.** `rainbowindex/themes/neutral.css`, and a way to publish your own theme as a package any project can `@import`.
- **`public-api.txt`** at the package root, listing every exported name, importable stylesheet and directive, so a removal between versions shows up as a deleted line.
