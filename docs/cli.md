# Command-line interface

The package installs 1 binary, `rainbowindex`, and `build` is its default command. CSS goes to stdout unless you set `--output`, and warnings go to stderr. The CLI doesn't read stdin.

```bash
rainbowindex "src/**/*.tsx" -o dist/styles.css
```

| Command | Effect |
| --- | --- |
| [`build`](#build) (default) | Generate CSS from source files. |
| [`init`](#init) | Connect Rainbow Index to the current Vite app. |
| [`create <dir>`](#create) | Scaffold a new Vite app with Rainbow Index. |
| [`generate-types`](#generate-types) | Generate TypeScript types for editor autocomplete. |
| [`generate-snapshot`](#generate-snapshot) | Generate the theme snapshot that makes the client `ri()` theme-aware. |
| [`generate-tokens`](#generate-tokens) | Generate typed token exports and a W3C Design Tokens file. |
| [`preload-fonts`](#preload-fonts) | Print `<link rel="preload">` tags for local font faces. |
| [`scan <file...>`](#scan) | Print the class names that the scanner finds in files. |
| [`migrate tailwind`](#migrate) | Translate a Tailwind v4 project into directives. |

Run `rainbowindex --help` for global help, and `rainbowindex <command> --help` for help on one command. `rainbowindex` with no arguments prints the global help too. Put the command word before `--help`: `rainbowindex --help build` prints the global help, not the command help.

The command word must be the first token that isn't a flag. If a glob comes first, a later command word becomes a file name: `rainbowindex "src/**" generate-types` scans a file named `generate-types`.

## Options

| Flag | Commands | Default | Effect |
| --- | --- | --- | --- |
| `-o`, `--output <file>` | `build` | stdout | Output CSS file path. The path must stay inside the working directory. Required with `--watch`. |
| `-o`, `--output <file>` | `generate-snapshot`, `generate-tokens` | `rainbowindex-snapshot.ts`, `rainbowindex-tokens.ts` | Module path. The path must stay inside the working directory. A file there that the command didn't write, or a `tokens.json` beside it, is kept as `.bak` first, with `[RI-1604]`. |
| `--watch` | `build` | off | Rebuild when a source file changes. |
| `--minify` | `build` | off | Minify the output and add browser fallbacks with Lightning CSS, for Chrome 96, Firefox 91 and Safari 15.4. `--optimize` is an alias. Output Lightning CSS can't parse stops with `[RI-1626]`. |
| `--css <file>` | `build`, `generate-types`, `generate-snapshot`, `generate-tokens`, `preload-fonts` | auto-detected | CSS input file with directives. |
| `--css <file>` | `migrate` | auto-detected | The Tailwind CSS entry to translate. The path must stay inside the working directory. |
| `--css <file>` | `init`, `create` | `src/index.css` | Stylesheet to create or patch with `@import "rainbowindex";`. The path must stay inside the project: for `create`, inside the new app, where it's read from. |
| `--preset <token>` | `init`, `create` | none | A theme from the playground, written into the stylesheet the command creates. A link that holds a token works too. See [init](#init). |
| `--strict` | `generate-types` | off | Remove the `(string & {})` escape hatch from the generated class type. |
| `--write` | `migrate` | off | Apply the migration in place, keeping the original as `<name>.css.tailwind.bak`. It refuses when that backup already exists, or when the entry doesn't look like a Tailwind v4 file. Without it, the translated entry is written beside the original and nothing is overwritten. |
| `--template <name>` | `create` | `react-ts` | Vite template name. |
| `--dry-run` | `init`, `create`, `migrate`, `generate-types`, `generate-snapshot`, `generate-tokens` | off | Print what the command would write and install, in the future tense, and change nothing. `create` prints the scaffold it would run and stops there. |
| `-v`, `--version` | all | none | Print the version and exit. |
| `-h`, `--help` | all | none | Print help and exit. |

A flag from a different command, an unknown flag, a missing value or an extra argument stops the command with `[RI-1621]`. The first 2 point to the help.

## build

`rainbowindex <glob...> [options]`, or `rainbowindex build [options]`, compiles the CSS for the classes found in the files that match the globs. With no globs, it scans the entry's `@source` patterns, or the [default patterns](source-scanning.md#default-discovery) when the entry has none.

```bash
rainbowindex "src/**/*.tsx" -o dist/styles.css
```

Quote the globs. If you don't, the shell expands them.

Without `-o`, the CLI writes the CSS to stdout:

```bash
rainbowindex "src/**/*.tsx" --css src/styles.css --minify > out.css
```

With `-o`, the CLI creates the output directory, writes a temporary file and renames it over the target, so a stopped build doesn't leave a truncated CSS file. On success it prints `[rainbowindex] Built: <file>`.

The CLI doesn't run PostCSS, so it can't expand `@apply` and warns with `[RI-1009]`. Use the [Vite plugin](vite-plugin.md) or the [PostCSS plugin](postcss-plugin.md) for `@apply`.

If zero utility classes compile, the CLI warns with `[RI-1603]`. This usually means that the globs match no files, or that no globs and no `@source` were given.

## build --watch

Watch mode requires `--output`:

```bash
rainbowindex "src/**/*.tsx" --watch -o dist/styles.css
```

The CLI runs the first build, prints `[rainbowindex] Built: <file>`, then watches for file changes. A first build that stops ends the command, with exit code 1. After that, each rebuild prints `[rainbowindex] Rebuilt: <file>`.

It watches:

- The working directory, recursively, and rebuilds when a file in it is added, changed or deleted. Each rebuild resolves your globs, the default patterns and every `@source` pattern again, so a new file, a new folder and an `@source` edit all apply live.
- The CSS input file and every file it imports, wherever they are, including a theme in `node_modules` or a workspace package.
- Every config file an alias was read through, wherever it is, such as a monorepo's `tsconfig.base.json` above the project or the one SvelteKit generates in `.svelte-kit/`, so remapping an alias rebuilds. A nearer tsconfig written later is seen where the working directory is watched.

It doesn't watch `node_modules`, hidden files and folders such as `.git`, the top-level `dist`, `build`, `coverage` and `public` folders, or the output file. The default scan reads none of them. A source file the scan reads there anyway, one your own pattern reaches or a dependency's `safelist()` sources, starts no rebuild when it changes. The scanner checks each such file on every rebuild, so the next change to a watched file picks up its edit. See [source-scanning.md](source-scanning.md#caching).

Watch behavior:

- Rebuilds start at most once per 500 ms, with a 100 ms debounce.
- A rebuild that stops prints `[rainbowindex] Build error:` and then its diagnostic and page, as a one-shot build does. A crash is said as a bug, with its stack. Neither stops the watcher.
- After 5 build errors in a row, each further one prints on a single line until a build succeeds. Every save still rebuilds.
- On SIGINT or SIGTERM, the CLI waits up to 5 seconds for the current build, prints `[rainbowindex] Watcher stopped.` and exits with code 0.

## init

`rainbowindex init` connects Rainbow Index to an existing Vite app. The directory must look like a Vite project: a `vite` dependency, a script that runs `vite` or a `vite.config.*` file. If it doesn't, the command stops with `[RI-1623]` and points you to `create`.

The command does these steps:

1. Detects your package manager from the lockfile, then from `package.json#packageManager`, then from the npm user agent. The fallback is `npm`.
2. Adds `rainbowindex()` from `rainbowindex/vite` to the `plugins` array of your Vite configuration. If no configuration file exists, it creates one: `vite.config.ts` in a TypeScript project (a `tsconfig.json` or `tsconfig.app.json`, a `typescript` dependency, or a `main.ts` or `main.tsx` entry file, under `src/` or at the root), otherwise `vite.config.js` or `vite.config.mjs`. If the patch fails, the command stops with `[RI-1623]` and prints a snippet to paste by hand.
3. Finds your stylesheet and adds `@import "rainbowindex";` at the top, unless it already imports the package in any spelling: `"rainbowindex"`, `"rainbowindex/index.css"`, `url(rainbowindex)`. An import inside a comment doesn't count. A byte-order mark and a `@charset` rule stay ahead of the import, and the rest of your stylesheet stays as it is.
4. Installs `rainbowindex` as a dev dependency if it's absent. With `RI_OFFLINE=1` it prints the install command instead of running it.

The stylesheet in step 3 is `--css`, else the one your entry file (`src/main.tsx`, `src/main.ts`, …) imports by a relative path, else the one the project's lookup settles on: `css` in `rainbowindex.json`, then the [candidate paths](#css-input-auto-detection), any stylesheet there counting since the theme is what `init` is about to add. If no stylesheet exists, it creates one (default `src/index.css`, or `index.css` with no `src/`), and also imports it from your entry file.

The command works out every step before it takes the first, so a config it can't patch, or a preset token it can't read, stops it with nothing written and nothing installed. The install comes last, since it's the step most likely to fail for reasons of its own, and the files are right by then. Each file is written whole, to a temporary file renamed over it. With `--dry-run` the command prints what it would do and does none of it.

The command doesn't change files that are already correct. A second run prints `[rainbowindex] Rainbow Index was already wired for Vite.`

`--preset <token>` starts the stylesheet from a theme you built in the playground at `rainbowindex.dev/remix`. Pass the token, or a link that holds one. `init` writes the theme only into a stylesheet it creates. If your stylesheet already exists, the theme isn't written: the command prints it for you to paste. A token that can't be read stops the command with `[RI-1611]` before anything is installed or written.

```bash
rainbowindex init --preset <token>
```

## create

`rainbowindex create <dir>` scaffolds a new Vite app and runs the `init` flow inside it.

```bash
rainbowindex create my-app --template vue-ts
```

The target directory must be new or empty, or the command stops with `[RI-1623]`. The CLI runs `create vite` with your package manager and passes `--template` through without validation, so a bad template name fails in the Vite scaffolder. Known names include `vanilla`, `vanilla-ts`, `react`, `react-ts`, `vue`, `vue-ts`, `svelte` and `svelte-ts`.

`--css` and `--preset` go to the `init` that runs inside the new app. With `--dry-run`, `create` prints the scaffold command it would run and stops, because there's no app yet to work the rest out against.

With `--preset`, the theme replaces the stylesheet the template shipped, since it holds none of your work yet: `[rainbowindex] Replaced the template's stylesheet with --preset: src/index.css`. A token that can't be read stops `create` before it scaffolds.

## generate-types

`rainbowindex generate-types` writes `rainbowindex-env.d.ts` to the working directory. The output path is fixed. The file declares the class-name types for `ri()` autocomplete, from your resolved theme. Add it to the `include` list of your `tsconfig.json`.

```bash
rainbowindex generate-types --strict --css src/styles.css
```

Without `--strict`, the class type ends with `| (string & {})`, so any string stays legal and known classes get autocomplete. With `--strict`, only known classes are legal.

If a file with that name exists and isn't auto-generated, the CLI saves it as `rainbowindex-env.d.ts.bak` first and warns with `[RI-1604]`. A `.bak` already there isn't replaced, since it may be the only copy of an earlier hand-written file: the CLI stops with `[RI-1604]`, exit code 1, and writes nothing. Move it aside and run again.

The file is written whole: to a temporary file, renamed over the target. A theme that hasn't changed leaves it untouched, and the CLI prints `[rainbowindex] Types up to date: …`.

Names are the directives' own: `café` and `ふわっ` are typed exactly as `brand` is, because every name this file writes lands inside a string literal. A name that could end one of those literals (a quote, a backtick, a backslash, a `${`) is skipped with warning `[RI-1014]`. No name a directive accepts carries any of them, so the warning is a backstop rather than a rule to design names around.

## generate-snapshot

`rainbowindex generate-snapshot` writes `rainbowindex-snapshot.ts` to the working directory (`-o` overrides the path). Import it once, as early as possible in your app entry:

```ts
import "./rainbowindex-snapshot";
```

That publishes your theme, so the default `ri()` resolves your project's text sizes, weights, font slots, color names and custom utilities. Without it `ri()` has no theme and can read `text-lg` as a color and drop it: see [class-merge.md](class-merge.md).

With Vite you don't need this, because the plugin publishes the theme through a virtual module. webpack, Rspack, Rollup, esbuild and Farm have bundler plugins that do the same: see [class-merge.md](class-merge.md). This command is for the rest: Next.js on Turbopack, or a plain PostCSS setup.

The module also exports `snapshot` and a `ri` bound to it, for rendering more than one theme in one process.

The theme is your CSS entry's, found by the [entry lookup](#css-input-auto-detection): the same theme the Vite plugin and the bundler plugins publish.

Output is sorted and derived from the CSS entry alone, so re-running on an unchanged theme writes nothing: the file keeps its bytes and its modification time, and the CLI prints `[rainbowindex] Up to date: …`. It's safe to commit, and safe as a build step.

```bash
rainbowindex generate-snapshot --css src/styles.css -o src/theme.ts
```

## generate-tokens

`rainbowindex generate-tokens` writes 2 files: `rainbowindex-tokens.ts` and, beside it, `tokens.json`.

A class is the right way to style an element and the wrong way to hand a chart library a series color, tell a canvas what to fill with or give Figma your palette. Those need the token's value, and this is how they get it without the palette being re-declared in JavaScript and drifting.

```ts
import { tokens } from "./rainbowindex-tokens";

<Chart series={[tokens.color.brand[500], tokens.color.brand[700]]} />;
```

The object is `as const`, so `tokens.color.brnad` is a compile error with a "did you mean" and the editor completes every name from your own theme.

**The values are `var()` references, not literals.** `tokens.color.brand[500]` is the string `"var(--color-brand-500)"`, so it still follows the cascade: a `[data-theme]` override or a dark-mode flip changes what it resolves to at use. A baked literal would freeze whichever mode happened to be active when you ran the command.

**The tokens are the variables `:root` writes**, every one and nothing else, so every reference names a variable the build defines. A generative palette, and a color that aliases one, carries every canonical stop, whether or not a class uses one. A text size has its line height beside it (`tokens.text["lg-leading"]`), and `--spacing` and the `@fluid` bounds are there too. A keyword color such as `transparent` isn't: the build writes it in place, not as a variable. Token output isn't pruned by usage, because what reads it is code the scanner never sees. A family with no variable is omitted entirely, so the generated type describes your system rather than the compiler's capabilities.

`tokens.json` is the same theme in the [W3C Design Tokens](https://tr.designtokens.org/format/) format, which is what Style Dictionary and Figma importers read. There the values are resolved, to hex for colors, because a design tool has no cascade to resolve a `var()` against. A color with no hex form, such as a `color-mix()`, keeps the CSS it's written as. A token with no W3C type, such as an animation's shorthand or a font's feature settings, is left out:

```json
{
	"$description": "Generated by `rainbowindex generate-tokens` from src/styles.css. …",
	"color": { "brand": { "500": { "$type": "color", "$value": "#e15fd0" } } },
	"breakpoint": { "sm": { "$type": "dimension", "$value": "40rem" } }
}
```

A Style Dictionary build consumes it with no adapter:

```json
{
	"source": ["tokens.json"],
	"platforms": {
		"css": {
			"transformGroup": "css",
			"buildPath": "build/",
			"files": [{ "destination": "vars.css", "format": "css/variables" }]
		}
	}
}
```

Both files are sorted and derived from the CSS entry alone, so re-running on an unchanged theme writes neither of them. They're safe to commit, and safe as a build step. The `$description` that opens `tokens.json` is how the command tells its own file from yours: a `tokens.json` already there without it, such as one you keep by hand, is saved as `tokens.json.bak` first, with `[RI-1604]`, as the module is.

```bash
rainbowindex generate-tokens --css src/styles.css -o src/tokens.ts
```

## preload-fonts

`rainbowindex preload-fonts` prints 1 `<link rel="preload">` tag per qualifying font face to stdout:

```html
<link rel="preload" href="/fonts/x.woff2" as="font" type="font/woff2" crossorigin>
```

With the Vite plugin, you don't need this command: the plugin adds the tags to `index.html` itself. See [vite-plugin.md](vite-plugin.md#font-preload).

A face qualifies only when both conditions are true:

1. The face is marked `preload` in the `@font` block.
2. The face comes from a local file or a raw URL.

Google fonts and system fonts don't produce a tag. Google serves CSS, not font binaries, so the font file URL isn't known without a network request. When zero faces qualify, the CLI prints `[rainbowindex] No font preload links to generate.` and exits with code 0.

See [fonts.md](fonts.md) for the `preload` marker.

## scan

`rainbowindex scan <file-or-glob>...` shows what the scanner extracts from each file. Use it to find out why a class is missing from the output.

```bash
rainbowindex scan "src/**/*.tsx"
```

For each file, the CLI prints the file path, the class count and each class on its own line, sorted. Scanner warnings go to stderr.

```text
src/App.tsx (5 classes)
  bg-brand-500
  const
  export
  flex
  p-4
```

`scan` applies no excludes, so a scan of files inside `node_modules` is supported. At least 1 file or glob is required (`[RI-1621]`), and zero matches stops the command with `[RI-1401]`. See [source-scanning.md](source-scanning.md) for why a class goes missing.

## migrate

`rainbowindex migrate tailwind [glob...]` translates a Tailwind v4 entry into directives, adds `@import "rainbowindex/tailwind.css"` so the familiar class names keep resolving, checks the globs you pass against the new theme and writes `migration-report.md`.

Nothing is overwritten without `--write`. By default the translation lands beside the original as `<name>.rainbowindex.css`. With `--write`, the original is kept as `<name>.css.tailwind.bak`. A file of yours where the preview or the report goes is kept as `.bak`, and `--dry-run` writes nothing at all. With no Tailwind v4 entry to translate, the command stops with `[RI-1624]`. See [migrating.md](migrating.md).

```bash
rainbowindex migrate tailwind --css app/globals.css --write
```

## rainbowindex.json

Optional, at the root of your project. It holds what a stylesheet can't say: which stylesheet is the entry, and where an import alias points. A project without one runs on the defaults below.

```json
{
  "css": "app/globals.css",
  "aliases": { "@": "src" }
}
```

| Field | Type | Default | Flag |
| --- | --- | --- | --- |
| `css` | `string` | The detected stylesheet | `--css` |
| `aliases` | `Record<string, string>` | None | None |

`css` is the project's entry for the [lint rules](lint.md), the [PostCSS plugin](postcss-plugin.md) and the commands that run the lookup: it's taken before any candidate path, as `--css` is. Name it when the lookup can't find your entry, or finds another.

`aliases` maps an `@import` alias to a folder or a file, `{ "@": "src", "#tokens": "src/styles/tokens.css" }`, for an alias no tsconfig declares, one only your bundler's config knows. A trailing `/` on a key is dropped, and a key with a `*` stops with `[RI-1613]`. See [Aliases](#aliases).

`css` is relative to the project and must stay inside it. An `aliases` value is relative to the project too, and may leave it with `..`, as a monorepo's shared styles do, but may not be absolute.

The file is JSON with comments, as tsconfig is: `//` and `/* */` comments and trailing commas are read. No command writes it.

Each reader holds the file to what it reads of it:

- A file that isn't readable JSON, or whose `css` or `aliases` can't be used, stops the PostCSS plugin, the entry lookup and every command that runs it with `[RI-1613]`, even where `--css` names the entry, because the file's `aliases` are read whatever names it. `scan` doesn't read the file.
- A `css` that names no file stops them with `[RI-1605]`.
- The lint rules then have no theme, and their session lists the error in its diagnostics. The extension shows it on the file and in its status item.
- Any other field is read past.

The theme stays in CSS. This file doesn't hold colors, type or spacing.

## CSS input auto-detection

If you don't set `--css`, the CLI finds the project's entry in this order:

1. `css` in [`rainbowindex.json`](#rainbowindexjson).
2. The first of these paths that holds the entry:

   ```text
   src/index.css, src/style.css, src/styles.css, src/app.css, src/global.css,
   index.css, style.css, styles.css, app.css, global.css,
   app/globals.css, src/app/globals.css, app/app.css, styles/globals.css,
   src/styles/globals.css, src/styles/global.css, resources/css/app.css,
   src/globals.css, app/tailwind.css, app/styles/app.css, src/styles/app.css,
   assets/css/main.css, app/assets/css/main.css
   ```

   The paths after `global.css` are where the frameworks' own templates put it: Next.js, React Router, Remix, TanStack Start, Astro, Laravel and Nuxt.
3. If none of those paths holds one, or all they hold is a guess (an `@import` the lookup can't open, [below](#when-an-import-cant-be-read)), the stylesheets under the working directory, nearest first. The walk goes 6 folders deep and reads 200 files at most, `*.module.css` files uncounted. It skips `node_modules`, hidden folders and build output folders (`dist`, `build`, `out`, `public`, `static`, `coverage`, `vendor`, `storage`), and doesn't follow directory symlinks.

If no active file is found, the build continues with empty CSS input. If an explicit `--css` path, or the `css` in `rainbowindex.json`, names no file, the command stops with error `[RI-1605]`.

The CSS input limit is 5 MB. An explicit file above the limit stops with `[RI-1019]`. The auto-detection skips files above the limit without a message.

These commands find the entry this way: `build`, `generate-types`, `generate-snapshot`, `generate-tokens` and `preload-fonts`. `migrate` looks the same way for a Tailwind entry instead of an active one, and `init` as [its section](#init) says. The [lint rules](lint.md) and the [PostCSS plugin](postcss-plugin.md) find it the same way, `rainbowindex.json` and walk included. They and `--watch` keep the answer, and read it again when a file it rests on changes.

### What makes a file the entry

A file is active when it contains a Rainbow Index directive, or an `@import` of `"rainbowindex"`, `"rainbowindex/index.css"`, `"rainbowindex/tailwind.css"` or a theme, `"rainbowindex/themes/<name>.css"`. Directives inside comments or strings don't count. Being active isn't enough to be the entry, and the lookup leaves out 3 kinds of file:

| Kind | What it is | What the lookup does |
| --- | --- | --- |
| A stylesheet that only applies classes | Its only Rainbow Index content is `@apply`, `@slot` or `@reference`, as in a CSS module. It declares no theme, and compiles [against the project's entry](postcss-plugin.md#a-stylesheet-that-only-applies-classes). | Skips it, so a project of nothing but CSS modules has no entry rather than a theme built out of the defaults. |
| A partial | Another stylesheet `@import`s it. A file of nothing but tokens is a partial. | Takes the importing file. A theme split across `a-colors.css` and `b-radii.css` resolves to the stylesheet importing both, not to whichever sorts first. |
| A consumer | It declares nothing of its own and reaches its whole theme through a single other stylesheet, which carries CSS besides the directives or carries `@import "rainbowindex"`. A component written `@import "../styles/app.css";` is one. | Takes the stylesheet it consumes: `app.css` is the entry. |

`--css` still names any file you like.

Where you keep `@import "rainbowindex"` doesn't move the entry. A candidate path that imports a token file carrying it is still the entry, since it's the file your app links and its own rules are what `build` emits.

An `@import` with a `layer()`, `supports()` or media condition is read like any other (see [`@import`](#import)), so `src/index.css` with `@import "./css/tokens.css" layer(base);` reaches the theme in `tokens.css` and is the entry, not `tokens.css`.

The lookup compares files, not spellings. Every path is resolved through symlinks and in the case the filesystem stores, so a component that imports `../Index.css` on macOS or Windows, or imports the entry through a symlinked folder, imports the entry. The entry is reported at the path of the file itself: when `src/styles` is a link to `design`, the entry is `design/app.css`, and its relative `@import`s resolve from there.

### When an import can't be read

An `@import` the lookup can't open, because it names a file that isn't there or is past the depth or byte cap, doesn't cost a stylesheet its place. The theme may be exactly what that import holds, so the stylesheet is still considered, whatever its own text holds, but only as a guess:

- It's the entry when none of the other stylesheets the lookup compares it with shows a theme: the other candidate paths, or the other files of the walk. Compiling it then prints `[RI-1041]` for the import. So `src/index.css` holding `@import "./tokens.css";` and an `h1`, with no `tokens.css` there, is still the entry, and `build` emits its `h1`.
- When one of those stylesheets does declare a theme, that one is the entry. A guess on a candidate path is compared with the walk too, so a plain `src/index.css` whose one `@import` goes through a bundler alias (`@/fonts.css`) doesn't hide the real entry in `lib/styles/`.
- The walk can also find the very file a misspelled path meant: `src/index.css` holding `@import "./styles/token.css";` and an `h1`, beside `src/styles/tokens.css`, loses to `tokens.css`, and `build` emits the tokens without the `h1`. An alias declared nowhere the compiler reads (see [Aliases](#aliases)) ends the same way.

Whenever the walk's entry is taken over a guess on a candidate path, every command that runs the lookup, `migrate` and `init` among them, warns `[RI-1620]`, naming the candidate, the import it couldn't read and the entry, because what the candidate holds itself isn't in the output. For an import written as an alias nothing declares, it names the 2 places to declare one: tsconfig `paths`, or `rainbowindex.json` `aliases`. Naming the entry with `css` is no fix, since the import stays unread. It says nothing when the entry `@import`s the candidate, which then compiles with it and reports `[RI-1041]`.

Import a token file by a relative path, from the root or through an alias the compiler reads.

### More than one entry

A project has a single entry. When 2 stylesheets are both entries, each declaring part of a theme the other doesn't reach and neither importing the other, the lookup takes the first and warns `[RI-1619]`, naming both files. A class only the other one declares compiles to nothing. `@import` that stylesheet from your entry, or delete it.

An entry you name, with `--css` or `css` in `rainbowindex.json`, is the entry whatever else the project holds. In development the stylesheets the lookup would have compared it with are still read: the candidate paths, and the walk when those don't settle it. One that's an entry too, with a theme the named one doesn't reach, is named in `[RI-1619]` the same way. Naming the entry decides which file is built, and doesn't make the other one go away.

`[RI-1619]` is a development warning: `NODE_ENV=production` silences it, and a production build reads none of those other stylesheets for a named entry.

### `@import`

An `@import` naming a local file or a package stylesheet is read for its directives, recursively:

```css
@import "rainbowindex";
@import "./theme/tokens.css";      /* its @color, @text, … apply */
@import "some-preset/theme.css";   /* resolved through the package exports map */
```

**The CLI emits what it reads.** It runs no PostCSS, so an inlined file's own CSS is written into the output once, in import order, inside the at-rule its condition spells when it has one, and the `@import` at-rule is gone. Every subcommand that reads the CSS entry sees the same imported directives.

An `@import` it leaves for the browser stays above everything the build generates, with the `@charset`, `@layer` and `@namespace` statements your stylesheet opens with. One that inlining would leave below a rule is moved up too, because a browser drops it there.

A condition on the import doesn't stop it being read. `@import "./theme.css" layer(theme);`, `… screen;` and `… supports(display: grid);` are inlined inside the at-rules the condition spells, the way postcss-import and Vite inline them: `@media` outside, then `@supports`, then `@layer`. The file's rules stay inside that wrapper. Its directives apply to the whole theme, because a directive has no conditional form, and each one warns `[RI-1036]`. To silence it, import the file without the condition.

A resource query or a fragment names the file without it: `@import "./tokens.css?v=2";` and `@import "./tokens.css#x";` read `./tokens.css`, as webpack and Vite resolve them. The same holds for `@reference`.

| Import | What happens |
| --- | --- |
| `@import "rainbowindex"` | Activation. Kept at the entry, and dropped inside an imported file, so a preset can't activate twice. |
| `@import "rainbowindex/tailwind.css"` | The Tailwind-default preset. It activates too, and unlike the marker above it's a real stylesheet, so it's resolved and read like any other package preset. |
| `@import "rainbowindex/themes/<name>.css"` | A shipped theme. It activates and is read the same way. |
| `@import url("https://…")`, `@import "//cdn.example/a.css"` | Left for the browser to fetch. No warning. |
| `@import "/src/tokens.css"` | A path from the project's root, read from there as Vite and webpack 5 read it. One that names no file of the project, such as `/site.css` served from `public/`, is left for the browser, with no warning. |
| `@import "@/styles/tokens.css"` | An alias, read where the project declares it: see [Aliases](#aliases). One declared nowhere the compiler reads doesn't resolve. |
| `@import "~pkg/theme.css"` | css-loader's spelling of the package `pkg`: the `~` is read off, and what's left is looked up as an alias and then as a package, so `~@/tokens.css` reads a declared `@/*`. `~/…` is an alias itself. |
| An import that can't be read: nothing there, over 5 MB or not readable | Left in place, `[RI-1041]`, which says which. |
| A cycle | The repeat is dropped, `[RI-1042]`. |

A file reached twice by different paths is read once. A file imported under 2 different conditions, as in `@import "./a.css" print;` and then `@import "./a.css";`, is read under each, which is what postcss-import, and so Vite, writes. The chain may nest 8 deep (`[RI-1043]`) and total 5 MB (`[RI-1044]`).

A `/* ri-disable RI-1041 */` in the entry silences it here as it does under the PostCSS plugin. `build` and the `generate-*` commands print it after the analysis's own warnings.

### Aliases

A bare specifier is an alias before it's a package, the way TypeScript and Vite read one, so an alias may shadow a package. The compiler reads aliases from files alone, and no project code runs. It reads them in this order, and the first file one names that's there is the import:

1. `aliases` in [`rainbowindex.json`](#rainbowindexjson): `{ "@": "src" }`. A key names a specifier exactly, or as the part before a `/`, and the first key written that matches is used, as in Vite's object form.
2. `compilerOptions.paths` in the nearest `tsconfig.json` or `jsconfig.json` above the importing file, read the way TypeScript reads it:
   - Comments and trailing commas are read.
   - `extends` can be a path, a package or an array, and is followed 16 hops from the nearest config: that config and 16 more files. A `null` in a later file clears what a base set.
   - `baseUrl` applies, and without it the folder of the file that declares `paths`. `${configDir}` is read too.
   - The longest matching pattern wins, with its targets in order.
   - A solution, meaning `"files": []` with no `include` of its own and `references`, as create-vite writes its root, holds no files, so it's read through its references, in order, to the first that declares `paths`. A config with files of its own is the project for them, whatever it references, and a solution it references isn't read through in turn.
   - `baseUrl` alone maps nothing: a bare specifier stays a package.

That covers what the frameworks generate: Next.js and shadcn's setup write `@/*` into tsconfig, and SvelteKit's `$lib` and Nuxt's `~` and `@` sit in the tsconfig their root extends. The PostCSS plugin's `aliases` option comes before both. Under Vite neither file is read: Vite applies its own `resolve.alias` to a stylesheet's `@import`, and nothing else, so the plugin it injects reads what Vite reads. See [vite-plugin.md](vite-plugin.md#declare-your-aliases-for-the-tools-without-a-vite-config).

An import that doesn't resolve warns `[RI-1041]`, or `[RI-1620]` when the lookup passes over the file holding it, and both say what reading it takes:

- Written as an alias nothing declares, it names the 2 places to declare one: tsconfig `paths` or `rainbowindex.json` `aliases`.
- Going through an alias that's declared, to a file that isn't there, it names the alias, the file declaring it and the path it maps to, which is the path to correct.
- Written as a scoped name no package answers, such as `@styles/tokens.css`, it says both: install the package, or declare the alias.

Naming the entry with `css` isn't among the fixes, because an entry's own import stays unread once it's named.

## Exit codes

| Code | Condition |
| --- | --- |
| 0 | Success. Help, version and "no font preload links" also exit 0, and so does a run that warned: a warning goes to stderr and the command goes on. |
| 1 | The command stopped: what it was asked can't be done, or the command line can't be read. Its `[RI-NNNN]` diagnostic goes to stderr, with the page that explains it. |
| 70 | Internal error: a bug in rainbowindex. What was thrown goes to stderr with its stack, after a line asking for a report. |

## Environment variables

The CLI reads the same environment variables as the rest of the package. See [environment-variables.md](environment-variables.md).

## Limits

- CSS input: 5 MB.
- Scanned source file: 1 MB per file. Larger files are skipped.
- Glob resolution timeout: 30 seconds.
- Warnings per compile: 200, with 20 slots reserved for high-severity errors.
- Registry item: 1 MB, 100 items per run, 10 seconds per request.

## Diagnostic codes on this page

| Code | Meaning |
| --- | --- |
| `RI-1009` | The CSS input contains `@apply`, and the CLI can't expand it. |
| `RI-1014` | A name can't be written into a generated type literal. |
| `RI-1019` | The CSS entry is over 5 MB, and the command stops. |
| `RI-1036` | A directive is nested inside `@media`, `@supports` or `@layer`, as a conditioned `@import` puts it. It applies globally. |
| `RI-1041` | An `@import` couldn't be read: nothing there, over 5 MB or not readable. |
| `RI-1042` | A circular `@import`. |
| `RI-1043` | An `@import` chain nests more than 8 deep. |
| `RI-1044` | The inlined `@import` files exceed 5 MB. |
| `RI-1401` | `scan`'s files and globs match no file. |
| `RI-1404` | A glob or `@source` pattern was rejected, or a candidate CSS file was unreadable. A rejected glob is a build warning like any other: the entry's `ri-disable` silences it. |
| `RI-1601` | The lookup's scan for a stylesheet couldn't read a folder. Dev only. |
| `RI-1603` | Zero utility classes compiled. |
| `RI-1604` | An existing hand-written `rainbowindex-env.d.ts`, a hand-written file where `generate-tokens` or `generate-snapshot` writes its module or `tokens.json`, or one where `migrate` writes its preview or `migration-report.md`, was saved as `.bak`. Or a `.bak` is already there, as is `migrate --write`'s `.css.tailwind.bak`, and nothing was written. |
| `RI-1605` | The file that `--css` or `css` in `rainbowindex.json` names wasn't found or couldn't be read. |
| `RI-1611` | The `--preset` token couldn't be read. |
| `RI-1613` | `rainbowindex.json` can't be read, or holds a value the CLI can't use. |
| `RI-1619` | The project has more than one CSS entry. The message names the one every command uses. Dev only. |
| `RI-1620` | The lookup passed over a candidate whose `@import` it couldn't read, for the entry its walk found. The message names the candidate, the import and the entry. |
| `RI-1621` | The command line can't be read: an unknown option, one another command takes, a missing value or argument, or one too many. |
| `RI-1622` | A path to write to resolves outside the project. |
| `RI-1623` | `init` or `create` can't wire the app: not a Vite project, a `create` folder that isn't empty or a Vite config `init` can't patch. |
| `RI-1624` | `migrate tailwind` found no Tailwind v4 entry. |
| `RI-1625` | An install or a scaffold the CLI ran failed. |
| `RI-1626` | `--minify` couldn't parse the output. |
| `RI-1627` | A file the command writes couldn't be written, or read first. |

The full table is in [diagnostics.md](diagnostics.md).
