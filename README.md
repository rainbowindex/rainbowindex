<p align="center">
  <a href="https://rainbowindex.dev" target="_blank">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/rainbowindex/rainbowindex/HEAD/.github/assets/logo-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/rainbowindex/rainbowindex/HEAD/.github/assets/logo-light.svg">
      <img alt="Rainbow Index" src="https://raw.githubusercontent.com/rainbowindex/rainbowindex/HEAD/.github/assets/logo-light.svg" width="161" height="41" style="max-width: 100%;">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/rainbowindex/rainbowindex/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/rainbowindex/rainbowindex/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://www.npmjs.com/package/rainbowindex"><img alt="npm" src="https://img.shields.io/npm/v/rainbowindex.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/npm/l/rainbowindex.svg"></a>
</p>

**Rainbow Index** compiles a design system out of CSS. Your theme lives in CSS directives rather than a JavaScript config, and the compiler turns it into utilities, a typed contract for your editor and numbered diagnostics when something's wrong.

- **The theme is CSS.** `@color { brand: 0.18 330; }` declares a generative OKLCH palette, and `@text`, `@breakpoint`, `@shadow` and the rest work the same way. There's no config file to keep in sync.
- **Nothing ships until you name it.** `text-lg` and `bg-blue-500` don't exist until a directive defines them, so the output is your system rather than a filtered copy of someone else's. One import brings Tailwind v4's scales.
- **The compiler tells you when you're wrong.** Numbered diagnostics for a color that fails contrast, a class that can never match and a token that resolves to nothing. The build drops an unknown utility with no warning, and the extension and the `no-unknown-class` lint rule report it.
- **Your editor knows your theme.** `rainbowindex/editor` enumerates ~5,900 completions from your own CSS, and says what a class compiles to and why a merge dropped one.

It compiles [100% of Tailwind v4's class surface](#tailwind-class-coverage), so moving over is mostly copy-paste. `rainbowindex migrate tailwind` translates the theme, then lists the classes that stop resolving ([docs/migrating.md](docs/migrating.md)). [Why Rainbow Index?](docs/why.md) compares it with Tailwind CSS, UnoCSS, Panda CSS and StyleX, losses included.

The documentation is in [docs/](docs/README.md) and at [rainbowindex.dev](https://rainbowindex.dev). [docs/frameworks.md](docs/frameworks.md) has setup you can paste for Vite, React Router, SvelteKit, Astro and Next.js.

## Install

```sh
pnpm add rainbowindex
```

Requires Node.js `^20.19.0 || >=22.12.0`. The package is ESM only. There's no CommonJS build, so `require("rainbowindex")` works only on runtimes that can `require()` ES modules (Node.js 20.19 or later on the 20 line, 22.12 or later after it). Use `import` otherwise, as in an ESM `postcss.config.js` or `.mjs`. `postcss` is a required peer dependency and `vite` an optional one. `lightningcss`, `chokidar`, `tinyglobby` and `unplugin` are direct dependencies.

## Quick start (Vite)

Add the Vite plugin to `vite.config.ts`. It adds the PostCSS config and finds your CSS entry the first time the dev server starts.

```ts
// vite.config.ts
import { defineConfig } from "vite";
import rainbowindex from "rainbowindex/vite";

export default defineConfig({
	plugins: [rainbowindex()],
});
```

Then pick a starting theme, and import the stylesheet from your app entry.

**From your own tokens.** Declare the tokens your design system has, and nothing else.

```css
/* src/index.css */
@import "rainbowindex";

@color {
	brand: 0.18 330;
}

@text { body: 1rem, 1.5; }
@breakpoint { sm: 40rem; }
```

```tsx
// src/App.tsx
export default function App() {
	return <div className="sm:flex gap-4 px-6 py-3 text-body bg-brand-500 text-white">Hello</div>;
}
```

**From Tailwind's names.** One extra import brings Tailwind v4's default theme: 26 color families, the `sm` to `2xl` breakpoints, `text-xs` to `text-9xl`, and the weight, leading, tracking, radius, shadow, blur, easing and animation names.

```css
/* src/index.css */
@import "rainbowindex";
@import "rainbowindex/tailwind.css";
```

```tsx
// src/App.tsx
export default function App() {
	return <div className="sm:flex gap-4 px-6 py-3 text-lg font-bold rounded-lg shadow-md bg-blue-600 text-white">Hello</div>;
}
```

### What doesn't ship by default

The package ships 3 scales: the neutral `theme` color, the `0.25rem` spacing base and an [elevation scale](docs/theming.md#elevation-shadows) of shadows that follows light and dark: `shadow-px` and `shadow-1` to `shadow-7`. Breakpoints, text sizes, weights, leading, tracking, radii, blur, easing, animations, fluid ranges and every other shadow name start empty, so `sm:flex`, `text-lg`, `font-bold`, `shadow-md` and `rounded-lg` compile to nothing until a directive names them. The fixed color names `black`, `white`, `paper`, `ink`, `transparent`, `current` and `inherit` are always there, and `blue-500` doesn't exist until you declare it.

An unknown variant warns with `[RI-1004]`. An unknown utility gets no warning from the build, so install the extension or turn on the lint rules. See [When a class doesn't resolve](docs/getting-started.md#when-a-class-doesnt-resolve).

The forms that compute rather than look up need no theme: `p-4`, `rounded-4`, `font-600`, `z-10`, `text-[18px]`, `blur-none`.

`rainbowindex/tailwind.css` is a plain directive file you can read and copy from. Import it after the package, and override any token by declaring it again below. It costs what you use: its tokens are pruned to what your build references, so a page that names 4 colors emits 4.

To scaffold a new app, or wire an existing Vite app, use the CLI:

```sh
pnpm dlx rainbowindex create my-app --template react-ts
```

```sh
pnpm dlx rainbowindex init
```

## CLI

The `rainbowindex` binary's default command is `build`. [docs/cli.md](docs/cli.md) has every command and flag.

```
rainbowindex <glob> [options]        Generate CSS from source files
rainbowindex init                    Wire Rainbow Index into the current Vite app
rainbowindex create <dir>            Scaffold a Vite app with Rainbow Index ready
rainbowindex migrate tailwind        Translate a Tailwind v4 project into Rainbow Index directives
rainbowindex generate-types          Generate TypeScript types for ri() autocomplete
rainbowindex generate-snapshot       Generate a theme snapshot module so client ri() is theme-aware
rainbowindex generate-tokens         Generate typed token exports and a W3C Design Tokens file
rainbowindex preload-fonts           Generate <link rel="preload"> tags
rainbowindex scan <file...>          Show what the class scanner extracts
```

```sh
rainbowindex "src/**/*.{ts,tsx}" -o dist/styles.css --watch
```

The CLI can't expand `@apply`. Use the PostCSS plugin for that.

## PostCSS plugin

The package's default Node.js export is a PostCSS plugin. [docs/postcss-plugin.md](docs/postcss-plugin.md) has its options.

```js
// postcss.config.js
import rainbowindex from "rainbowindex";

export default {
	plugins: [rainbowindex({ sources: ["src/**/*.{ts,tsx,html}"] })],
};
```

## Vite plugin

```ts
import rainbowindex from "rainbowindex/vite";
```

It finds your CSS entry, adds a PostCSS config if there's none and handles hot updates. It takes no options, so to pass PostCSS options, create a `postcss.config.js` and register the PostCSS plugin there yourself. See [docs/vite-plugin.md](docs/vite-plugin.md).

## Other bundlers

```ts
import rainbowindex from "rainbowindex/webpack";   // or /rspack, /rollup, /esbuild, /farm
```

These publish your theme into the client bundle, which is what makes `ri()` correct in a browser: it asks the published theme whether `text-lg` is a size or a color. The plugin builds the theme from your CSS entries and prepends its import to each module that reaches `ri()`.

Your CSS is still compiled by the PostCSS plugin on these bundlers, through `postcss-loader` or your usual PostCSS setup. `rainbowindex/vite` wires both up for you. `rainbowindex/unplugin` exports the raw [unplugin](https://github.com/unjs/unplugin) factory for anything not listed above.

**Next.js is the exception.** Next.js 16 builds with Turbopack by default and Turbopack has no JavaScript plugin API, so run `rainbowindex generate-snapshot` there and import the file it writes. See [docs/class-merge.md](docs/class-merge.md).

## Vite+

[Vite+](https://viteplus.dev) works with Rainbow Index. Write your directives in their canonical forms and there's nothing to configure beyond the Vite plugin. If a stylesheet still uses a removed form, the plugin hides that file from the formatter, so `vp check` keeps running. See [docs/vite-plus.md](docs/vite-plus.md).

## Component variants

`recipe()` is a typed variant layer whose output is ordinary class names. It has the shape of `cva` and `tv`, and it merges through `ri()`, so conflicts resolve against your compiled theme.

```ts
import { recipe } from "rainbowindex/recipe";

const button = recipe({
	base: "inline-flex items-center rounded-card font-medium",
	variants: {
		tone: { solid: "bg-brand-600 text-white", quiet: "text-brand-700" },
		size: { sm: "h-8 px-3 text-sm", md: "h-10 px-4" },
	},
	defaultVariants: { tone: "solid", size: "md" },
});

button({ size: "sm" });   // → "inline-flex … bg-brand-600 text-white h-8 px-3 text-sm"
button({ size: "xl" });   // ✗ Type error: "xl" isn't a size
```

The classes live in the config, where the scanner already reads them. See [docs/recipe.md](docs/recipe.md).

## Editor support

Rainbow Index for VS Code gives you diagnostics, completions, hovers, color boxes, refactors and the Theme and Elements views from your own theme. The extension prefers the copy of Rainbow Index your project installs, so the editor and the build run the same engine. With no usable copy installed, it runs the one it bundles, which may not match your build. There's nothing for other editors yet. See [docs/editor.md](docs/editor.md). The source is at https://github.com/rainbowindex/code.

## Lint rules

3 opt-in rules for Oxlint and ESLint. `no-unknown-class` reports a class that compiles to nothing, with the typo suggestion as an editor fix. `no-conflicting-classes` reports a class that another class in the same string erases. Both read your compiled theme, so they can say a class is wrong rather than unusual. `prefer-ri` reports an import of `clsx`, `classnames` or `tailwind-merge`.

```ts
// vite.config.ts
export default defineConfig({
	lint: {
		jsPlugins: [{ name: "rainbowindex", specifier: "rainbowindex/oxlint" }],
		rules: {
			"rainbowindex/no-unknown-class": "error",
			"rainbowindex/no-conflicting-classes": "warn",
			"rainbowindex/prefer-ri": "error",
		},
	},
});
```

See [docs/lint.md](docs/lint.md) for the ESLint flat-config form and the options.

## Class syntax

### Utilities

The same utility families as Tailwind (spacing, sizing, typography, color, layout, borders, effects, animations and SVG), but not the same named tokens. `text-lg` and `shadow-md` resolve only once a directive names them, or once you import the preset. See [What doesn't ship by default](#what-doesnt-ship-by-default). [docs/utilities.md](docs/utilities.md) lists every family and the differences from Tailwind.

### Variants

Prefix any utility with one or more variants, separated by `:`.

```html
<button class="bg-brand-500 hover:bg-brand-600 dark:bg-brand-400 sm:px-6">…</button>
```

- **Pseudo-classes:** `hover`, `focus`, `focus-visible`, `active`, `visited`, `disabled`, `enabled`, `checked`, `empty`, `first`, `last`, `odd`, `even`, `only`
- **Pseudo-elements:** `before`, `after`, `placeholder`, `file`, `marker`, `selection`, `first-line`, `first-letter`, `backdrop`
- **Media:** `dark`, `print`, `portrait`, `landscape`, `motion-safe`, `motion-reduce`, `starting`
- **Breakpoints:** each name from `@breakpoint`, and none ships
- **Container queries:** the same names with an `@` prefix
- **Attribute selectors:** `data-[state=open]`, `aria-[pressed=true]`
- **Arbitrary:** `[selector]`, `[@media(...)]`

This list is a subset. The full tables are in [docs/class-syntax.md](docs/class-syntax.md).

### Arbitrary values

```html
<div class="w-[37rem] bg-[#1a73e8] data-[state=open]:opacity-100"></div>
```

CSS variable shorthand:

```html
<div class="bg-(--brand-color) text-(--brand-text)"></div>
```

### Variant groups

When several classes in `@apply` share a variant prefix, group them with `(…)` instead of repeating the prefix:

```css
.link {
  /* These two lines are equivalent */
  @apply hover:text-brand-500 hover:bg-brand-100 hover:underline;
  @apply hover:(text-brand-500 bg-brand-100 underline);
}
```

Prefixes chain (`sm:hover:(bg-theme-700 text-white)`) and groups nest (`sm:(hover:(a b) c)`). Only plain prefixes work: bracketed variants like `data-[state=open]:` can't prefix a group. Expansion input is capped at 500,000 characters, and what it adds at 100,000.

A class list has no groups. The browser reads `class="hover:{underline p-4}"` word by word and nothing rewrites it, so the build emits no rule for it and `[RI-1413]` names the classes to write: `hover:underline hover:p-4`.

## Theming

You write your theme in your CSS input. The compiler recognizes these directives, and [docs/theming.md](docs/theming.md) has each one in full:

| Directive | Purpose |
| --- | --- |
| `@color` | Color tokens and dark-mode options: generative (`chroma hue`), explicit (`oklch(...)`, `#rrggbb`), light and dark pairs and aliases. |
| `@text` | Text size tokens (`size, line-height`). |
| `@spacing` | The spacing base unit. |
| `@font` | Font slots, from Google or your own files. Known families get a metrics-adjusted fallback (`metrics: none` opts out). Plain `@font-face` rules pass through. |
| `@rounded` | Corner shape (`round`, `squircle`, `superellipse(N)`) and named radii. Unnamed radii are spacing multiples: `rounded-4`. |
| `@breakpoint`, `@shadow`, `@weight`, `@ease`, `@blur`, `@z`, `@leading`, `@tracking`, `@opacity`, `@duration` | Key-value token scales. `key: initial;` removes a token. |
| `@animate` | Named animations with keyframes. |
| `@fluid` | Fluid type and spacing ranges. |
| `@utility` | Custom utilities, static or functional (`name-*`). |
| `@custom` | Custom variants. `@slot` marks the insertion point. |
| `@apply`, `@a` | Utility composition inside a rule. |
| `@source` | Scan globs. Supports `not "..."` and `inline("...")`. |
| `@preflight` | Base style control. |
| `@cascade` | Cascade-layer placement of the output. Standard `@layer` passes through. |
| `@register` | CSS `@property` registration. |

Standard at-rules such as `@media` and `@import` are CSS and stay CSS. A named scale can also hold utilities: a `name { … }` block with no colon before it defines a utility in that scale's class family, so `@shadow { lifted-\* { … } }` makes `shadow-lifted-*`. See [Utility blocks](docs/theming.md#utility-blocks).

```css
@import "rainbowindex";

@color {
	brand: 0.18 330;                   /* generative: chroma hue */
	brand-soft: oklch(0.92 0.04 330);  /* explicit */
	surface: oklch(0.98 0.01 260) / oklch(0.15 0.01 260);  /* light and dark pair */
}

@spacing { base: 0.5rem; }

@text {
	display: 4rem, 1.05;
	body: 1rem, 1.5;
}

@font {
	sans {
		family: "Inter", ui-sans-serif, sans-serif;
		from: google;
		weight: 400 700;
	}
	display {
		family: "Satoshi";
		weight: 300 900;
		face { src: url("/fonts/Satoshi.woff2"); }
		face { src: url("/fonts/Satoshi-Italic.woff2"); style: italic; }
	}
}

@source "emails/**/*.html";
@source not "src/**/legacy/*";
```

## `ri()`: runtime class merger

`ri()` merges class strings, and the right-most class wins a conflict. It replaces `clsx` for conditional composition and `tailwind-merge` for conflict resolution, and it reads your own theme to decide what each class sets.

```ts
import { ri } from "rainbowindex";

ri("px-2 py-1", isActive && "bg-brand-500", "px-4");
// → "py-1 bg-brand-500 px-4"   (px-2 is dropped: px-4 wins)
```

It takes strings, falsy values and arrays of them. The object form of `clsx` isn't supported. A shorthand claims its longhands, so `ri("px-2 py-1", "p-4")` returns `"p-4"`. A longhand to the right doesn't drop a shorthand to its left: `ri("p-4", "px-2")` returns `"p-4 px-2"`, and the cascade settles it.

### `ri()` or `createRi()`

| Situation | Use | What you have to do |
| --- | --- | --- |
| Vite: client, SSR and build | `ri()` | Nothing. Add the plugin from `rainbowindex/vite`. |
| Webpack, Rspack, Rollup, esbuild, Farm | `ri()` | Nothing. Add the plugin for your bundler. |
| A bundler with no plugin API, such as Next.js on Turbopack | `ri()` | Run `rainbowindex generate-snapshot`, then import the file once. |
| Node.js with no bundler: a script, a server, a test | `ri()` or a bound merger | Publish a theme, or bind one. A compile doesn't publish. |
| Many themes in one process: multi-tenant, per-request themes | `createRi(snapshot)` | Build one merger per theme. |

`ri()` asks the published theme what properties a class sets. Each text size, weight, font slot and color name is project-defined, so with no theme published, `ri("text-lg text-white")` reads `text-lg` as a color and returns only `text-white`. It warns `[RI-2004]` once per process when that happens, naming the class it had to guess about. Publishing a theme silences it.

Compiling doesn't publish a theme. The Vite and bundler plugins publish one for you. Where no plugin can attach, a generated module does the same job:

```sh
rainbowindex generate-snapshot   # writes rainbowindex-snapshot.ts
```

```ts
// app entry, before anything that calls ri()
import "./rainbowindex-snapshot";
```

If 2 requests can merge classes against 2 different themes in the same process, bind each to its own frozen snapshot with `createRi(snapshot)`:

```ts
import { createRi } from "rainbowindex";
import { createEditorSession } from "rainbowindex/editor";

// At server startup, once per theme:
const ri = createRi(createEditorSession({ css }).snapshot());

// In your request handler:
function render(req, res) {
	const html = `<div class="${ri("px-2 py-1", req.dark && "dark:bg-slate-900")}">…</div>`;
	res.send(html);
}
```

See [docs/class-merge.md](docs/class-merge.md).

## Editor tooling API

`rainbowindex/editor` lets you build an editor integration or a sandbox on the compiler. Strings go in and structures come out, with no `node:` imports in its module graph, so it runs in a browser as it does in Node.js. Feature-detect with `editorCapabilities` rather than versions, since an integration loads whichever version the workspace installed.

```ts
import { createEditorSession } from "rainbowindex/editor";

const session = createEditorSession({ css: themeCss });

session.diagnostics;                     // positioned problems in the CSS input
session.inspector.validate("felx");      // { ok: false, reason: "unknown-utility", offender: "felx", suggestion: "flex" }
session.inspector.explain("px-4");       // parsed structure, declarations, selector and generated CSS
session.enumerate();                     // ~5,900 probe-verified completions, plus templates
session.analyzeMerge(["px-2", "px-4"]);  // which classes ri() drops, and what overrode them
session.swatch("brand", 500);            // light and dark oklch and hex, for completions
session.extractCandidates(source, path); // class tokens with exact source spans
session.setCss(nextCss);                 // the theme changed: every cache invalidates together
```

See [docs/editor-api.md](docs/editor-api.md) for the rest of the surface and what its tests hold.

## Environment variables

| Variable | Effect |
| --- | --- |
| `RI_DEBUG` | Any non-empty value turns on `[RI-DEBUG]` logs. |
| `RI_OFFLINE` | `1` or `true` fetches nothing and uses cached font data. |
| `RI_FETCH_FONTS` | `0` or `false` stops Google Fonts metadata requests. |
| `RI_CACHE_DIR` | The font cache directory, as a relative path (default: `node_modules/.cache/rainbowindex`). |
| `RI_FONT_CACHE_TTL` | The font cache lifetime in seconds (default: `604800`, 7 days). |
| `RI_DOCS_ORIGIN` | The host of the documentation URLs the compiler prints. |

See [docs/environment-variables.md](docs/environment-variables.md).

## Diagnostics

Diagnostics carry `RI-NNNN` codes. Ranges:

| Range | Subsystem |
| --- | --- |
| 00xx | Plugin bootstrap: an integration's options. Thrown. |
| 10xx | Compilation and directives. |
| 11xx | Color directives and resolver catch-alls. |
| 12xx | Fonts. |
| 13xx | Merge context registration. Dev only. |
| 14xx | Source scanner. |
| 15xx | Typography utilities. |
| 16xx | Integrations: Vite, PostCSS and CLI wiring. |
| 20xx | CSS functions, the `ri()` runtime and `compile()` validation. |

Warnings are deduplicated per compile and capped at 200, with the last 20 slots held for errors. See [docs/diagnostics.md](docs/diagnostics.md) for each code's cause and fix.

## Benchmarks

Measured against a generated 10,000-file codebase (12.75 MB of source, 13,507 distinct classes), with Rainbow Index loading its Tailwind preset so all 3 engines compile the same strings. The note under the table says when and where each column was measured.

| Engine | Cold build | Rebuild (watched) | Rebuild (unchanged) | Rebuild (1 file) | Scan only | Output | Peak RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| rainbowindex 0.7.0 | 856 ms | 138 ms | 601 ms | 601 ms | 554 ms | **932 KB** | 358 MB |
| Tailwind CSS 4.3.3 | **325 ms** | 42 ms | **39 ms** | **82 ms** | **40 ms** | 1.01 MB | 357 MB |
| UnoCSS 66.8.1 | 1.37 s | **31 ms** | 506 ms | 508 ms | 432 ms | 1.00 MB | 452 MB |

**Rainbow Index produces the smallest stylesheet of the 3, and Tailwind beats it on every timing.** On a cold build the gap to Tailwind is about 2.6×, and on a watched rebuild, what you pay when you save a file, it's about 3.3×. Against UnoCSS, Rainbow Index wins cold build, output size and peak memory, and UnoCSS wins every rebuild column and the scan. Peak memory against Tailwind is a tie: 358 MB against 357 MB is noise, not a result.

**Where these numbers come from.** **Output** doesn't depend on the machine, so that column is the current one, measured 2026-09-18: 954,219 bytes for rainbowindex, 1,054,402 for Tailwind, 1,051,111 for UnoCSS. Every **timing** and the **peak RSS** column comes from one run of `pnpm bench` on 2026-09-07, on an Apple M4 (10 cores) with Node.js 24.20.0. That run measured 982 KB (1,005,466 bytes) for rainbowindex, so the 5.1% drop came after it, and the same byte counts as today for Tailwind and UnoCSS. The run isn't kept in the repository: `pnpm bench` writes its own to `bench/results/`, on your machine. Treat the timings as the shape of the gap, not as what today's compiler does on your hardware. Timings only compare within one run, so a new run replaces the table whole.

**Rebuild (watched)** is the column that describes a dev server. Each engine runs its own watch path over the tree on disk and is told which file changed. The other 2 rebuild columns hand each engine the whole file list on every iteration, which compares full-rebuild cost fairly and models a dev server badly. Rainbow Index's 138 ms is an upper bound: watch mode also drops a per-file `stat()` worth about 24 ms of it, which the harness can't reach through public API.

On a cold build, almost all of the gap is the scanner, 554 ms of an 856 ms build on that run, because Tailwind's is compiled Rust (`@tailwindcss/oxide`) and this one is JavaScript. On a watched rebuild it isn't: 1 file is scanned, and about 40% of the 138 ms is PostCSS re-parsing and re-assembling the generated stylesheet.

### Tailwind class coverage

```bash
pnpm bench:parity
```

This asks Tailwind v4 for its own class list, the 23,289 names its IntelliSense uses, renders each one and reports which Rainbow Index doesn't implement.

**100.00%.** All 23,289 render, and the sweep recomputes that on demand. The figure covers Tailwind's own list: spellings Tailwind keeps off it, such as `bg-gradient-to-r`, aren't covered, and some classes on it compile differently. See [differences from Tailwind](docs/utilities.md#differences-from-tailwind).

The harness, the method and where the comparison stops being fair are in [bench/README.md](bench/README.md). Reproduce with:

```bash
pnpm bench --sizes=1k,10k
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, the test layout, how to add a utility and how `RI-NNNN` codes are allocated. Security reports go through [SECURITY.md](SECURITY.md).

[docs/stability.md](docs/stability.md) says what's a contract under semver, what warning a change gives you and which runtimes are supported.

## License

MIT. See [LICENSE](LICENSE). Rainbow Index began as a fork of Tailwind CSS v4 and carries work derived from `tailwind-merge` and `tw-animate-css`. Their notices are in [NOTICE.md](NOTICE.md).
