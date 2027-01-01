# PostCSS plugin

The package's default export is a PostCSS plugin: it compiles your directives, scans your source files and writes the generated CSS in front of your own CSS. Use it directly when you run PostCSS without Vite, since the [Vite plugin](vite-plugin.md) injects it for you. The cost against the Vite plugin: `ri()` needs its theme published some other way (see [class-merge.md](class-merge.md)), and an edit in a source file doesn't rebuild the CSS under a watcher that relies on PostCSS messages.

```js
// postcss.config.js
import rainbowindex from "rainbowindex";

export default {
	plugins: [rainbowindex({ sources: ["src/**/*.{ts,tsx,html}"] })],
};
```

The package is ESM-only. Use an ESM `postcss.config.js` or a `.mjs` file.

## Options

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `sources` | `string[]` | none | Extra glob patterns to scan for class names. An invalid pattern warns with `[RI-1404]`, as an `@source` pattern does, and is skipped. |
| `cwd` | `string` | `process.cwd()` | Base directory for glob resolution, and where the project's CSS entry is looked for, `css` in its `rainbowindex.json` first. Absolute, or relative to the process's working directory when a pass runs. An empty string counts as unset, and a value that isn't a string or holds a null byte throws `[RI-0002]`. |
| `aliases` | `Record<string, string>` | none | Import aliases, `{ "@": "./src" }`: a key names a specifier exactly, or as the part before a `/`. Values are absolute, or relative to `cwd`. They're tried before the aliases the plugin reads itself: see [Aliases](#aliases). A key with a `*`, or a value that isn't a path, throws `[RI-0002]`. |

When you set `sources`, or when the CSS contains a positive `@source` glob, the default scan patterns turn off. List every pattern you need.

## How the plugin processes your CSS

1. It reads the full CSS text. CSS above 5 MB warns with `[RI-1019]`, and the plugin does nothing else.
2. CSS without Rainbow Index activation passes through byte-identical. Activation means a Rainbow Index directive or an `@import` of `"rainbowindex"`, `"rainbowindex/index.css"`, `"rainbowindex/tailwind.css"` or a theme, `"rainbowindex/themes/<name>.css"`, in the file or in a file it `@import`s.
3. It scans the source files and compiles the theme, the utilities and the variants. A stylesheet whose only activation is `@apply` isn't an entry and takes a shorter path: see [A stylesheet that only applies classes](#a-stylesheet-that-only-applies-classes).
4. It removes the directive at-rules and the Rainbow Index imports from your CSS. A directive nested inside `@media`, `@supports` or `@layer` is removed too, after it's read: the theme is resolved once, at build time, so the wrapper decides nothing and the directive warns `[RI-1036]`. The wrapper stays, with whatever else it holds. Your other CSS stays.
5. It expands `@apply` (see [below](#apply-expansion)).
6. It resolves Rainbow Index CSS functions in the declaration values and at-rule preludes of your CSS. Generated CSS (custom utilities, arbitrary values, theme values) arrives with its functions already resolved, on every surface.
7. It puts the generated CSS sections before your CSS, after the `@charset`, `@import`, `@layer` and `@namespace` statements your CSS opens with. The `@import` a Google font needs goes right after yours, where a browser still reads it.
8. Warnings surface through `result.warn`, deduplicated, with a limit of 200 per compile.

An unexpected error is rethrown as `[RI-0001]` with the file, line and column, plus a hint about the probable cause.

Two stylesheets take a different turn at step 2, both because of an `@import` that couldn't be opened. When the lookup names such a file as the project's entry, it compiles with its own rules and warns `[RI-1041]`. When the lookup passed such a file over for a stylesheet its walk found, the file passes through unchanged and warns `[RI-1620]`. See [`@import`](#import).

## Where class names come from

The plugin scans files from 3 sources, in this order:

1. `@source` directives in the CSS. See [source-scanning.md](source-scanning.md).
2. The `sources` option.
3. Dependency safelists. A dependency can declare `"rainbowindex": { "safelistSources": ["./dist/*.mjs"] }` in its own `package.json`, and the plugin then scans those files inside the package.

When neither `@source` nor `sources` gives a positive glob, the defaults apply: `*.html` and `src/**/*.{html,js,jsx,ts,tsx,mdx,vue,svelte,astro}`, with the standard excludes (`node_modules/**`, `dist/**`, `build/**`, `coverage/**`, `public/**`, `**/*.config.*`, `**/*.d.ts`).

A [stylesheet that only applies classes](#a-stylesheet-that-only-applies-classes) is the exception: nothing is scanned for it at all.

## `@apply` expansion

The `@apply` at-rule composes utilities into one CSS rule, and `@a` is its only alias. Expansion runs inside this plugin, so the CLI alone can't do it.

```css
[data-slot="hero"] {
	@a grid gap-4 p-8 hover:ring hover:bg-theme-600;
}
```

Rules of expansion:

- A variant group is written `hover:(px-2 py-1)`, which is ordinary CSS. The brace form `hover:{...}` was removed and applies nothing: a raw `{` is a CSS parse error before this plugin runs, so a file holding one doesn't reach it, under the Vite plugin too, which compiles through this plugin. The editor toolkit and the CLI, which run no PostCSS, end the statement at the brace and report the `hover:` before it as `[RI-1005]`.
- All variants that work in class attributes also work in `@apply`, and `@custom` variants too.
- Classes sort the way their standalone rules would emit: the stack's heaviest variant, then its second heaviest, then the lowest property group, then breadth. So does the one rule each variant stack produces. See [variant order](class-syntax.md#variant-order).
- Only an exact tie keeps the written order, where the last declaration wins: `@apply px-2 px-4` and `@apply px-4 px-2` give different results.
- Across lines the written order decides: each `@apply` line's rules come after the rules of the lines before it in the same rule, whatever their variants, so `@apply hover:bg-a; @apply active:bg-b;` lets the press win.
- An unknown utility warns with `[RI-1005]` and is skipped. An unknown variant warns with `[RI-1004]` and skips that class. An `@apply` inside a `@utility` body reports both the same way, naming the utility.
- A circular or over-deep `@apply` between custom utilities warns `[RI-1005]` wherever the utility is expanded: in a stylesheet `@apply`, in another utility's body or used as a class in markup.
- `@apply` at the top level, outside a rule, warns with `[RI-1006]` and is removed.
- A [marker class](utilities.md#marker-classes) (`group`, `peer`, `group/{name}`, `peer/{name}`) emits no declarations and isn't reported as unknown. `group` also marks the rule as a group root: `group-*` variants resolve against the nearest one and are emitted at the document root with full selectors. A `@utility` of a marker's name wins, here as in a class attribute. A named group variant, `group-hover/item:`, isn't re-anchored: it tests an ancestor carrying `group/item`, which a rule declaring `@apply group` isn't.

The limits are 500 classes per directive and 5 expansion passes for nested `@apply`, both reported with `[RI-1006]`.

## A stylesheet that only applies classes

A CSS module, such as `Button.module.css` imported from a component, reaches PostCSS on its own, apart from your entry. Its only Rainbow Index content is the classes it applies, so it isn't compiled as an entry:

```css
/* src/Button.module.css */
.btn {
	@apply px-4 bg-brand-500;
}
```

- Its `@apply` expands against your project's theme, so your own roles, scales, custom utilities and variants resolve.
- It emits its own rules and [the tokens those rules read](#the-tokens-such-a-file-reads), and nothing else: no utilities, no preflight, no base. Those belong to the entry, since a second copy of them landing after the entry's would override your tokens with the defaults.
- No source files are scanned for it. What it emits depends on the classes it applies, not on the classes your app uses.

The cost is that the bundle has to carry the entry, which is what an `@import` of it does: the `@import` is left in this file's output and your bundler resolves the compiled entry through it. Under Vite it's already inlined when this plugin runs, so nothing carries the preflight and the utilities. Link the entry from your app there, as in [vite-plugin.md](vite-plugin.md#link-your-entry-from-your-app).

### How the plugin finds the theme

The theme is read from disk, so this works whether or not the bundler inlines `@import`. The plugin looks for the project's CSS entry the way `build` does: `css` in `rainbowindex.json`, then the candidate paths (`src/index.css`, `src/styles.css`, `app/globals.css`, …), then the stylesheets on disk, nearest first, 6 folders below the working directory and 200 stylesheets at most, `*.module.css` files aside. See [cli.md](cli.md#css-input-auto-detection) for the rule. Past that, name the entry with [`@reference`](#reference).

Which of them is the project's entry is a question about the set. A stylesheet another one `@import`s is that one's partial, and a stylesheet that reaches its whole theme through a single other one is that one's consumer. So a theme split across partials resolves to the stylesheet assembling them rather than to whichever sorts first, and a component resolves to the entry it imports.

Each stylesheet the lookup reads is registered as a watch dependency, so editing your theme recompiles the module. The lookup runs once per project, not once per stylesheet: a build handing the plugin 300 CSS modules reads the entry once, and a dev server reads it again when you edit it or its tokens. What it reads is `rainbowindex.json`, every candidate path, there or not, the entry and every file the entry imports, the config files an alias was read from and the folders the walk listed. A project whose stylesheets name a package nothing answers is looked up afresh each time.

### Which stylesheets count

The entry is the file the lookup names. Every other stylesheet of the project is compiled this way when everything it would contribute to a theme is already inside that entry: the entry itself, or a stylesheet the entry `@import`s.

That's decided on the directives a stylesheet reaches, not on its text as the bundler hands it over. An entry whose tokens live in a partial is an entry:

```css
/* src/styles.css: an entry */
@import "./tokens.css"; /* @color, @spacing, … */

.card {
	@apply px-4 bg-brand-500;
}
```

Vite inlines that `@import` before this plugin runs. postcss-cli, Next.js, webpack and Parcel don't, and the plugin reads it itself so that every pipeline answers the same. An `@import` that reaches no directives changes nothing: a CSS module that imports a plain stylesheet is still a CSS module.

Both `./tokens.css` above and the component below are compiled as stylesheets that only apply classes, for the same reason: the entry's output already declares every token they reach.

```css
/* src/components/card.css: not an entry, src/styles/app.css is */
@import "../styles/app.css";

.card {
	@apply px-4 bg-brand-500;
}
```

It emits its own rules and the tokens they read, against `app.css`'s theme. Compiled as an entry, it would put a second `:root` and a second preflight in the bundle after the entry's, and the later copy of the reset would override the entry's own element rules. [`@reference`](#reference) says this outright, and is what to use when the file needs no CSS from the entry.

Where you keep `@import "rainbowindex"` is your choice, and on a candidate path it doesn't move the entry: put it in a partial that `src/index.css` imports and `src/index.css` is still the entry, since it's the file your app links and its own rules are what `build` has to emit. Off the candidate paths it does decide. Between 2 stylesheets where one imports the other's whole theme, the imported one is the entry when it's a stylesheet in its own right, carrying CSS besides the directives or the package import, and the importing one is the entry when what it imports is a bag of tokens.

### Under Vite

Every pipeline gives a file the same kind. Vite splices the `@import` into the component before this plugin sees it, so the text handed over is byte-for-byte an entry's. The kind is read off the file's own source instead, with its `@import`s read the way Vite reads them: through its `resolve.alias` entries, from its `root` for a path like `/src/…`, and out of its `publicDir`. So `@import "@/styles/app.css"` is read too.

The text Vite hands over is judged only when the file's own source reaches nothing of Rainbow Index's: an import only another Vite plugin's own `resolveId` can resolve, or, with this plugin registered in a `postcss.config.*` of your own, an alias declared only in `vite.config`, which that registration can't read. A component that imports the entry that way compiles as a second entry. Declare the alias where that registration reads it (`rainbowindex.json` `aliases`, or tsconfig `paths`: see [Aliases](#aliases)), or import by a relative path or from the root.

What the bundle holds isn't the same, because under Vite the `@import` this plugin would have left in place is gone before it runs. An app that links the entry, as in `import "./styles/app.css"` beside the component, which is what `rainbowindex init` writes, gets one preflight and one `:root`. An app that links only the component gets that component's rules and the tokens they read, but no preflight and no utilities, with no warning. [vite-plugin.md](vite-plugin.md#link-your-entry-from-your-app) has that shape, and the byte cost of the other one.

### `@reference`

When the lookup can't find your entry, in a monorepo, an unusual layout or 2 apps in one tree, name it:

```css
@reference "../../app/src/styles.css";

.btn {
	@apply px-4 bg-brand-500;
}
```

`@reference` resolves like an `@import`: a relative path, or a package specifier through the exports map. Several of them read as one theme, the last one winning. It contributes nothing to the output and is removed. A target that doesn't resolve warns `[RI-1616]`. A stylesheet with no `@reference` in a project where no entry was found warns `[RI-1615]`, and its `@apply` falls back to the built-in defaults.

The spelling is Tailwind's, so a CSS module carried over from Tailwind keeps working, including the component pattern, where the partial declares a utility of its own beside the classes it applies:

```css
/* src/Local.module.css */
@reference "./styles.css";

@utility local-pad {
	padding: 3rem;
}

.x {
	@apply local-pad bg-brand-500;
}
```

A `@reference` settles what the file is. Without it, one directive of the file's own makes it an entry. With it, the file expands against the theme it names, adds its own `@utility` and `@custom` declarations on top of that theme, and still emits nothing but its own rules and the tokens they read.

In an entry, `@reference` isn't Tailwind's: an entry declares its own theme and reads no other stylesheet for reference, so a `@reference` there is removed and warns `[RI-1617]`, naming the at-rule that made the file an entry. Two shapes are an entry whatever else they carry: one that `@import`s the package, and one that declares a theme and applies no classes. Use `@import` if you meant to read that file's directives.

`@reference` should name your own entry. It decides what the file compiles against, and the entry decides what the page renders: see [below](#the-tokens-such-a-file-reads).

### The tokens such a file reads

The entry's `:root` carries the tokens its own compile used, so a palette stop or a text size that only a CSS module applies would reach no `:root` at all. The module declares those values itself, beside its rules:

```css
/* src/Button.module.css, compiled */
:where(:root) {
	--color-brand-500: light-dark(oklch(0.663 0.209 329.365), oklch(0.663 0.209 329.365));
}
.btn { background-color: var(--color-brand-500); }
```

- The values come from your theme, the same ones the entry would have written.
- It declares only the tokens the file's own rules read, whether an `@apply` wrote them or you did. What the entry declares for every project whatever it uses (`--spacing`, the radii, `--color-paper`, `--color-ink`, the `@fluid` bounds) isn't repeated, because the entry's `:root` carries it. A radius that isn't in the entry, from the theme `@reference` names or from the file's own `@rounded`, is declared like any other token the rules read.
- Where no entry carries that baseline, the file declares it. With no entry found (`[RI-1615]`), that's all of it, at the built-in defaults its `@apply` was expanded with. With the entry spliced into the file, [as Vite does](#under-vite), it's what the file's rules read of it, at your theme's values.
- `:where(:root)` has no specificity, so every one of these declarations loses: to the entry's `:root`, to a `[data-theme]` override, to your own `html { … }` and to the copy another module emitted. It can only fill a hole.
- A token both the entry and a module use is declared twice, because a module can't know which tokens the entry already declared without scanning your sources. The value is the same and the entry's copy wins, as long as `@reference` names the stylesheet your bundle's entry compiled. Name a different theme and the file's rules resolve against what `@reference` names, while the page renders what the entry declared. `[RI-1618]` reports each token where they disagree.
- With `@cascade`, the block goes in the same layer as the entry's `:root`, under the same layer statement, so a module landing first in the bundle can't reorder your layers.

A file that reads a token but applies no class isn't compiled at all, since nothing in it activates Rainbow Index. Add the `@apply` the rule wanted, or declare the token in the entry.

## `@import`

An `@import` naming a local file or a package stylesheet is read for its directives, recursively:

```css
@import "rainbowindex";
@import "./theme/tokens.css";      /* its @color, @text, … apply */
@import "some-preset/theme.css";   /* resolved through the package exports map */
```

Reading isn't emitting. The plugin builds its output from the PostCSS AST, so your `@import` at-rules are emitted as you wrote them, the browser resolves them and nothing is duplicated. You don't need `postcss-import` ahead of this plugin to make a token file's directives count. Keep it if you want the imported CSS inlined into the output, which is still its job, and it composes either way.

One `@import` is the exception: a local import at the top of the file, whose file applies classes and has no `@import` of its own. The plugin inlines that one, so its `@apply` expands against the theme of the stylesheet importing it. Its rules land after your other leading imports.

A condition on the import doesn't stop it being read. `@import "./theme.css" layer(theme);`, `… screen;` and `… supports(display: grid);` are read inside the at-rules the condition spells, the way postcss-import and Vite inline them: `@media` outside, then `@supports`, then `@layer`. Its directives apply to the whole theme, because a directive has no conditional form, and each one warns `[RI-1036]`. To silence it, import the file without the condition.

A resource query or a fragment names the file without it: `@import "./tokens.css?v=2";` and `@import "./tokens.css#x";` read `./tokens.css`, as webpack and Vite resolve them. The same holds for `@reference`.

| Import | What happens |
| --- | --- |
| `@import "rainbowindex"` | Activation. Kept at the entry, and dropped inside an imported file, so a preset can't activate twice. |
| `@import "rainbowindex/tailwind.css"` | The Tailwind-default preset. It activates too, and unlike the marker above it's a real stylesheet, so it's resolved and read like any other package preset. |
| `@import "rainbowindex/themes/<name>.css"` | A shipped theme. It activates and is read the same way. |
| `@import url("https://…")`, `@import "//cdn.example/a.css"` | Left for the browser to fetch. No warning. |
| `@import "/src/tokens.css"` | A path from the project's root, read from there as Vite and webpack 5 read it. One that names no file of the project, such as `/site.css` served from `public/`, is left for the browser, with no warning. |
| `@import "@/styles/tokens.css"` | An alias: see [Aliases](#aliases). |
| `@import "~pkg/theme.css"` | css-loader's spelling of the package `pkg`. |
| An import that doesn't resolve | Left in place, `[RI-1041]`. |
| A cycle | The repeat is dropped, `[RI-1042]`. |

A file reached twice by different paths is read once. A file imported under 2 different conditions, as in `@import "./a.css" print;` and then `@import "./a.css";`, is read under each, which is what postcss-import, and so Vite, writes. The chain may nest 8 deep (`[RI-1043]`) and total 5 MB (`[RI-1044]`).

Every stylesheet the plugin compiles reports these for its own `@import`s, whether it's compiled as the entry or against the entry's theme.

An import that couldn't be opened doesn't cost a stylesheet its place in the entry lookup, because what it holds is unknown, not absent:

- When no other stylesheet the lookup compares it with declares a theme, it's the entry, and this plugin compiles it as one. `@import "./tokens.css";` with no `tokens.css` beside it, above the entry's own rules, compiles with those rules and warns `[RI-1041]`.
- When the lookup does find a stylesheet that declares a theme, on the walk behind the candidate paths, that one is the entry. Unless it `@import`s the file on the candidate path, that file warns `[RI-1620]` in its own pass: the import it couldn't read, and the entry the lookup took instead.

See [cli.md](cli.md#css-input-auto-detection) for the lookup.

## Aliases

A bare specifier is an alias before it's a package. The plugin reads aliases from files, and needs none restated in its options:

1. `aliases` in the project's `rainbowindex.json` (under `cwd`).
2. `paths` in the nearest `tsconfig.json` or `jsconfig.json`, with `extends`, `baseUrl` and, from a solution that holds no files of its own, `references` followed the way TypeScript follows them.

That's where Next.js, shadcn, SvelteKit and Nuxt declare `@`, `$lib` and `~`, so a per-file pipeline (Next.js, postcss-cli, webpack) reads `@import "@/styles/tokens.css"` as its bundler does. The `aliases` option comes before both, for an alias only your build config knows. The rules are in [cli.md](cli.md#aliases).

Under the Vite plugin, which injects this plugin for you, the plugin reads what Vite reads and nothing more: Vite's own `resolve.alias`, then paths and packages. Vite applies neither tsconfig `paths` nor `rainbowindex.json` `aliases` to a stylesheet's `@import`, so the injected plugin reads neither. A monorepo whose tsconfig maps `@repo/ui/*` to the package's source, for TypeScript, has that package's compiled stylesheet read, as Vite inlines it.

Registered in a `postcss.config.*` of your own, the plugin has no Vite config to read. Declare the alias in `rainbowindex.json` or tsconfig, or pass `aliases`.

## Watch dependencies

The plugin registers a PostCSS `dependency` message for each stylesheet it reads through an `@import`: a local file it inlines, a file whose `@import` stays for the bundler and a package stylesheet. An edit to one of them rebuilds the stylesheet that imports it. The entry a [stylesheet that only applies classes](#a-stylesheet-that-only-applies-classes) reads its theme from is registered the same way.

Scanned source files aren't registered. Under `postcss --watch`, webpack or any watcher that relies on those messages, an edit in a scanned source file doesn't rebuild the CSS. Only a CSS edit does. For development, use the Vite plugin, which recompiles on source changes, or the CLI with `--watch`. See [vite-plugin.md](vite-plugin.md) and [cli.md](cli.md#build---watch).

## Caching

Dependency safelist discovery is cached per working directory, keyed on the modification time of your `package.json`. In a running dev server or watcher, a change to a dependency's `safelistSources` is read once your `package.json` changes.

## Limits

- CSS input: 5 MB.
- Scanned source file: 1 MB per file. Larger files are skipped.
- Inline `@source` content: 100 KB.
- Glob timeout: 30 seconds.
- Warnings: 200 per compile, with 20 slots reserved for high-severity errors.

## Diagnostic codes on this page

| Code | Meaning |
| --- | --- |
| `RI-0001` | The plugin failed with an unexpected error. Thrown. |
| `RI-0002` | The `cwd` option isn't a path, or the `aliases` option isn't an object of paths. Thrown. |
| `RI-1004` | Unknown variant in `@apply`. |
| `RI-1005` | Unknown utility in `@apply`, or circular `@apply`. |
| `RI-1006` | Top-level `@apply`, too many classes or depth limit reached. |
| `RI-1019` | The CSS input is above 5 MB. |
| `RI-1036` | A directive is nested inside a standard at-rule, such as the one a conditioned `@import` is read into. It's read, applies globally and is removed from the output. |
| `RI-1037` | `@slot` outside a `@custom` block. |
| `RI-1041` | An `@import` couldn't be read. One written as an alias names where to declare it, and one over 5 MB, or not readable, says so. |
| `RI-1042` | A circular `@import`. |
| `RI-1043` | An `@import` chain nests more than 8 deep. |
| `RI-1044` | The inlined `@import` files exceed 5 MB. |
| `RI-1046` | A removed directive spelling that still reads as CSS: a declaration in `@animate`, `@layer { order: … }` or `@layer <name>;`. |
| `RI-1404` | A `sources` or `@source` pattern was rejected: absolute, empty, a null byte or `..`. The pattern is skipped. Also a candidate CSS file the entry lookup couldn't read. |
| `RI-1410` | Invalid `safelistSources` entry in a dependency. |
| `RI-1605` | The `css` in the project's `rainbowindex.json` names no file. Thrown. |
| `RI-1613` | The project's `rainbowindex.json` can't be read, or holds a value that can't be used. Thrown. |
| `RI-1615` | A stylesheet that only applies classes found no theme to expand them against. |
| `RI-1616` | A `@reference` didn't resolve. |
| `RI-1617` | A `@reference` in a stylesheet that is itself an entry, where it's inert. |
| `RI-1618` | A `@reference` names a stylesheet that gives a token a different value than the entry does. |
| `RI-1620` | The entry lookup passed this file over: its `@import` couldn't be read, and the stylesheet the lookup's walk found is the entry. One written as an alias names where to declare it. |

The full table is in [diagnostics.md](diagnostics.md).
