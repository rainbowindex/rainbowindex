# Vite plugin

Add the plugin and Vite compiles your directives, recompiles the CSS as you edit and gives `ri()` your theme in the browser. It's the recommended integration for development. The cost: it takes no options, so to pass any you create a `postcss.config.js` and register the [PostCSS plugin](postcss-plugin.md) there yourself.

```ts
// vite.config.ts
import { defineConfig } from "vite";
import rainbowindex from "rainbowindex/vite";

export default defineConfig({
	plugins: [rainbowindex()],
});
```

```css
/* src/index.css */
@import "rainbowindex";
```

## What the plugin does, and what you still do

The compile itself is the PostCSS plugin's. The Vite plugin does these 5 jobs around it:

| Job | Effect | Dev | Build |
| --- | --- | --- | --- |
| [PostCSS injection](#postcss-injection) | Adds the PostCSS plugin, unless you configure PostCSS yourself. | yes | yes |
| [CSS entry discovery](#css-entry-discovery) | Warns `[RI-1602]` when no stylesheet activates Rainbow Index. | yes | no |
| [Hot updates](#hot-updates) | Recompiles the CSS when a source file's classes change. | yes | no |
| [Theme snapshot](#theme-snapshot-for-the-client) | Publishes your theme, so `ri()` works in the browser. | yes | yes |
| [Font preload](#font-preload) | Adds `<link rel="preload">` tags to `index.html`. | yes | yes |

Production builds compile the same CSS as the dev server, and client, SSR and production bundles all get the snapshot.

You still:

- Write a stylesheet that [activates](#activation) Rainbow Index.
- Import that stylesheet from your app, as in `import "./index.css";`. The plugin finds it on disk, but only your import puts it on the page: see [Link your entry from your app](#link-your-entry-from-your-app).
- Register the PostCSS plugin in your own config, if you keep one: see [PostCSS injection](#postcss-injection).
- Run `rainbowindex generate-types` if you want `ri()` autocomplete from TypeScript. The plugin writes no types.
- Run `rainbowindex preload-fonts` if your framework renders its own HTML.
- Write the canonical spelling of every directive. The plugin doesn't rewrite your CSS, so a [removed spelling](stability.md#removed-spellings) that isn't valid CSS, such as `!brand;` or a brace group in `@apply`, stops the parse of its file as it does under plain PostCSS.

### PostCSS injection

If the project configures PostCSS nowhere Vite reads, the plugin injects the PostCSS plugin, with `cwd` set to the Vite root, not the directory the command ran in. The dev server logs `[rainbowindex] Injected PostCSS plugin (no local PostCSS config found).`

Vite reads a PostCSS config where postcss-load-config looks: `postcss.config.{js,cjs,mjs,ts,cts,mts}`, `.postcssrc`, `.postcssrc.{json,yaml,yml,js,cjs,mjs,ts,cts,mts}` and a `postcss` key in `package.json`, at the Vite root or at the path a string `css.postcss` names. An inline `css.postcss` object in the Vite config makes Vite skip that search.

With any of those present, the plugin injects nothing and the dev server logs `Using local PostCSS config`. Your config must then register the PostCSS plugin itself, and pass `cwd` yourself when your root isn't the working directory.

### CSS entry discovery

When the dev server starts, the plugin looks for CSS files that activate Rainbow Index. If it finds some, it logs `[rainbowindex] CSS entries: src/index.css`. If it finds none, it warns with `[RI-1602]` and points you to `rainbowindex init`. A stylesheet that only applies classes activates Rainbow Index without being an entry, so a project of nothing but those is silent here although it has no entry.

This runs only at dev-server start. A production build without an active CSS entry gets no warning from this plugin.

### Hot updates

New utility classes appear without a full page reload.

- A change in a tracked CSS file re-reads the file and checks the activation again.
- A change in a source file with extension `html`, `js`, `jsx`, `ts`, `tsx`, `md`, `mdx`, `vue`, `svelte` or `astro` recompiles the tracked CSS, unless the edit leaves the file's class names as they were.
- Other extensions don't recompile the CSS. Class names in a `.php` file don't appear in dev until you edit the CSS itself.
- The scanner keeps each file's scan between rebuilds. A file Vite's watcher covers, under the root and outside `node_modules`, `test-results` and every hidden folder, is trusted until the watcher reports a change. Any other file the scan reads, a dependency's `safelist()` sources among them, is checked for a change on every rebuild. With `server.watch` turned off or given `ignored` patterns of your own, every file is checked.

### Theme snapshot for the client

The plugin serves a virtual module holding your compiled theme and prepends an import of it to every module that imports `rainbowindex` or `rainbowindex/recipe`, the 2 entries that merge through the module-level `ri()`. ES imports evaluate in order, so the theme is published before your code runs, and `ri()` resolves your project's text sizes, weights, font slots, color names and custom utilities in the browser with no code of yours. See [class-merge.md](class-merge.md).

The theme is your CSS entry's, found by the [entry lookup](cli.md#css-input-auto-detection) and read with its `@import`s resolved as Vite resolves them. It's the one `rainbowindex generate-snapshot` writes and the bundler plugins publish, and the injected PostCSS plugin compiles against the same one. Another stylesheet that activates Rainbow Index, or a CSS module with a `@utility` of its own, isn't in it.

Editing a file the theme is read from republishes it over hot update, and the page picks up the new theme without a reload. An edit to one of those files that leaves the theme as it was, such as a comment or a rule, sends no snapshot. An edit to a stylesheet the theme doesn't rest on sends no snapshot either, unless the theme rests on no stylesheet at all, when any stylesheet may have become the entry.

### Font preload

For each `@font` face your CSS entry marks `preload`, the plugin adds a `<link rel="preload">` to the `<head>` of `index.html`, so the browser fetches the font with the stylesheet rather than after it. The faces are the snapshot's theme's, so a second stylesheet's fonts get no tag. See [fonts.md](fonts.md#preload).

- Tags go only into HTML that Vite transforms, such as `index.html`. A framework that renders its own HTML doesn't get them: use `rainbowindex preload-fonts` there.
- A face marked `preload` at a relative path, or at a `/` path outside `public/`, gets no tag, because Vite renames that file in the build. The plugin warns with `[RI-1222]` instead.

## Activation

A CSS file activates Rainbow Index when it contains one of these, outside comments and strings:

- A Rainbow Index directive, for example `@color { ... }`. An `@import` isn't required.
- `@import "rainbowindex"`, `@import "rainbowindex/index.css"`, `@import "rainbowindex/tailwind.css"` or `@import "rainbowindex/themes/<name>.css"`.

A CSS file without activation passes through unchanged.

## CSS modules

A `.module.css` file isn't the project's entry: Vite hands it to PostCSS on its own. When the only Rainbow Index content in it is the classes it applies, it's compiled as a stylesheet that applies classes rather than as an entry. Its `@apply` expands against your project's theme, and it emits its own rules plus the token declarations those rules read, with no preflight and no utilities to override the entry's.

Name the entry with `@reference "../styles.css";` when the project's layout hides it. A `@reference` settles the question even where the file declares a `@utility` of its own, which is Tailwind's component pattern. The rules, the diagnostics (`[RI-1615]`, `[RI-1616]`, `[RI-1617]`, `[RI-1618]`) and how the tokens are written are in [postcss-plugin.md](postcss-plugin.md#a-stylesheet-that-only-applies-classes).

This runs in dev and build alike. It's the PostCSS plugin's work, so a project with its own PostCSS config gets it too.

## Misuse guard

The default `rainbowindex` export is the PostCSS plugin, not the Vite plugin. If you put it in Vite's `plugins` array, the build throws `[RI-1606]` and tells you the correct import, rather than doing nothing in silence.

```ts
// Wrong: throws [RI-1606]
import rainbowindex from "rainbowindex";
export default defineConfig({ plugins: [rainbowindex()] });

// Correct
import rainbowindex from "rainbowindex/vite";
export default defineConfig({ plugins: [rainbowindex()] });
```

## Gotchas

### Link your entry from your app

Link your entry from your app, not only from a component that `@import`s it. Vite splices an `@import` into the importing file before the plugin sees it, so the entry is never a module of its own here. An app whose JavaScript imports only `components/card.css` gets that component's rules and the tokens they read, and nothing else: no preflight, no utility layer and no warning. Every other pipeline is safe in that shape, because the component's `@import` survives into its output and the bundler resolves the compiled entry through it.

Import the entry from your app (`import "./styles/app.css"`), which is what a `rainbowindex init` project does, and the component can keep its `@import` or use `@reference`.

### A component that imports your entry doubles its rules

A component that `@import`s your entry emits the entry's own rules a second time: Vite hands the plugin the entry's text spliced in, and a referencing compile keeps the rules it's given. The entry's own module emits them again afterward, so the later copy wins and the cascade is the entry's. The cost is doubled bytes, and an entry rule in the earlier copy can outrank a component rule it would otherwise lose to.

`@reference "../styles/app.css";` in place of the `@import` avoids the doubling, because Vite splices nothing into a `@reference`. Your app then has to link the entry, as above. See [postcss-plugin.md](postcss-plugin.md#a-stylesheet-that-only-applies-classes).

### Your own PostCSS config

The injection check reads the same places Vite does, so a PostCSS config of your own at the root isn't ignored or doubled. The one thing it can't see is a config file above the root, which postcss-load-config finds by walking up to the workspace root: with your config there, the plugin injects its own and the 2 run together. Keep the config at the Vite root, or name its folder with `css.postcss`.

A PostCSS plugin you register yourself gets no `cwd` from Vite. Its default is `process.cwd()`, so an app built from a monorepo's root (`vite build --config apps/web/vite.config.ts`, an Nx or Turbo task) resolves the entry of whatever directory the runner started in. Pass `cwd` in your `postcss.config.*`. The plugin Vite injects for you is given the root.

### Declare your aliases for the tools without a Vite config

Vite resolves a `resolve.alias` path such as `@/styles/tokens.css`, and so does the plugin under Vite. It reads a stylesheet's imports through Vite's aliases, its `root` and its `publicDir`, and nothing else, because Vite applies nothing else to a stylesheet's `@import`: not tsconfig `paths`, which `vite-tsconfig-paths` adds for scripts only, and not `rainbowindex.json` `aliases`.

The CLI, the lint rules, the extension and a PostCSS config of your own have no Vite config to run. They read aliases from files: `paths` in your tsconfig, and `aliases` in `rainbowindex.json` (see [cli.md](cli.md#aliases)). A project set up by create-vite and shadcn, or by SvelteKit or Nuxt, already declares `@`, `$lib` or `~` in its tsconfig, which those tools read.

An alias declared only in `vite.config` is one they can't open. To them, `src/index.css` holding `@import "@/styles/tokens.css";` is only a guess at the entry, and they walk the project:

- When the walk finds `src/styles/tokens.css`, that file is their entry, and `build` compiles it without the rules of `src/index.css` and warns `[RI-1620]`, naming the file, the import and the ways to declare the alias.
- When it finds no stylesheet with a theme, `src/index.css` stays the entry and `build` warns `[RI-1041]`.

Add the alias to `aliases` in `rainbowindex.json`, or to your tsconfig's `paths`, beside `resolve.alias`.

### A condition on a token file's import

A condition on a token file's `@import` doesn't make its tokens conditional. Vite inlines `@import "./tokens.css" layer(base);` before the plugin runs, as `@layer base { … }` around the file's text, and does the same with `supports(…)` and a media query. The CLI, the lint rules and a PostCSS pipeline that doesn't inline `@import` read the import the same way.

Under Vite, the plugin reads the directives inside, warns `[RI-1036]` for each one because it's nested, and removes them. The emptied `@layer base {}` stays in the output, and the tokens apply everywhere, whatever the condition says. Import token files without a condition to silence the warning, and write a dark value as the second half of a pair rather than behind `(prefers-color-scheme: dark)`.

### An import with a query

Vite leaves an `@import` with a query in the built CSS. It doesn't inline `@import "./tokens.css?v=2";`, so the at-rule stays at the top of the built stylesheet, and the browser requests `tokens.css?v=2` from the built site. The plugin reads the file behind it, so its tokens are in the theme. Drop the query from a stylesheet's `@import`.

### The disk scan

The formatter patterns and the dev server's list of CSS entries come from one walk of the project on every configuration load, including `vp dev`, `vp build` and `vp fmt`. It reads each CSS file it finds. A folder it can't read warns `[RI-1601]`, in development only.

The walk skips `node_modules`, `dist`, `build`, `out`, `public`, `static`, `coverage`, `vendor`, `storage` and every folder whose name starts with a dot, and it doesn't follow directory symlinks. The entry lookup every command makes, and so the snapshot's theme, skips the same folders.

## Diagnostic codes on this page

| Code | Meaning |
| --- | --- |
| `RI-1036` | A directive is nested inside a standard at-rule, such as the wrapper a conditioned `@import` is inlined into, by Vite or by the compiler. It's read, applies globally and is removed from the output. |
| `RI-1041` | An `@import` the compiler's own resolver couldn't open. The CLI reports it for a `resolve.alias` path declared only in `vite.config`, in a file it compiles, and names where to declare it. |
| `RI-1046` | A removed directive spelling that still reads as CSS: a declaration in `@animate`, `@layer { order: … }` or `@layer <name>;`. The message names the canonical form. |
| `RI-1222` | A face marked `preload` is at a URL Vite rewrites, so no preload tag was added. |
| `RI-1601` | The disk scan for stylesheets couldn't read a folder. Dev only. |
| `RI-1602` | No stylesheet that activates Rainbow Index was found at dev-server start. |
| `RI-1606` | The PostCSS default export was placed in Vite's `plugins` array. Thrown. |
| `RI-1615` | A stylesheet that only applies classes found no theme to expand them against. |
| `RI-1616` | A `@reference` didn't resolve. |
| `RI-1617` | A `@reference` in a stylesheet that is itself an entry, where it's inert. |
| `RI-1618` | A `@reference` names a stylesheet that gives a token a different value than the entry does. |
| `RI-1620` | The CLI's entry lookup couldn't open a candidate's `@import`, such as a `resolve.alias` path declared only in `vite.config`, and took the stylesheet its walk found as the entry instead. |

The full table is in [diagnostics.md](diagnostics.md).
