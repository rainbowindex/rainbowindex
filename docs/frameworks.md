# Framework guides

Find your framework, paste its files and start the dev server. Every framework here runs on 1 of 2 plugins: the Vite plugin, or the PostCSS plugin where there's no Vite. Install the package and write this stylesheet first, since it's the same in all of them:

```bash
pnpm add rainbowindex
```

```css
/* src/styles.css */
@import "rainbowindex";
@import "rainbowindex/tailwind.css";

@color {
	brand: 0.18 330;
}
```

The second import gives you Tailwind v4's class names, and `@color` generates the ramp behind `bg-brand-500`. Drop the second import and only what you declare exists, besides the [elevation shadows](theming.md#elevation-shadows) Rainbow Index ships.

## Which plugin your stack takes

| Stack | Plugin | Working example |
| --- | --- | --- |
| [Vite + React](#vite--react) | Vite plugin | [`examples/vite-react`](https://github.com/rainbowindex/rainbowindex/tree/main/examples/vite-react) |
| [React Router](#react-router) | Vite plugin | [`examples/react-router`](https://github.com/rainbowindex/rainbowindex/tree/main/examples/react-router) |
| [SvelteKit](#sveltekit) | Vite plugin | [`examples/sveltekit`](https://github.com/rainbowindex/rainbowindex/tree/main/examples/sveltekit) |
| [Astro](#astro) | Vite plugin | [`examples/astro`](https://github.com/rainbowindex/rainbowindex/tree/main/examples/astro) |
| [Next.js](#nextjs) | PostCSS plugin | [`examples/nextjs`](https://github.com/rainbowindex/rainbowindex/tree/main/examples/nextjs) |

Another Vite app, such as Vue, takes the Vite plugin: follow [Vite + React](#vite--react) without the React plugin.

On webpack, Rspack, Rollup, esbuild or Farm, the [PostCSS plugin](postcss-plugin.md) compiles your CSS, and a bundler plugin (`rainbowindex/webpack`, `/rspack`, `/rollup`, `/esbuild`, `/farm`) publishes the theme for `ri()`. See [class-merge.md](class-merge.md).

Each example declares the same theme, so you can diff them against each other. CI builds them and checks each built stylesheet for the classes it should hold. [`examples/`](https://github.com/rainbowindex/rainbowindex/tree/main/examples) also holds [a design-system package and its consumer](preset-protocol.md).

## Two snags to check first

**Your code may not be in `src/`.** The default scan reads `*.html` at the project root and `src/**/*.{html,js,jsx,ts,tsx,mdx,vue,svelte,astro}`. A framework that keeps code elsewhere, as Next.js does in `app/`, has to say so:

```css
@source "./**/*.{ts,tsx}";
```

The pattern is read from the working directory, not from the stylesheet. One positive `@source` replaces the default patterns, so list everything you still need.

When the defaults match no file at all, the build warns `[RI-1401]`. When they match some files and miss the folder that holds your classes, nothing warns, because the build can't tell that from a project with no classes. If your stylesheet has the base layer and none of your utilities, this is why. Run `rainbowindex scan "app/**/*.tsx"` to see what the scanner finds, and read [source-scanning.md](source-scanning.md) for the rest.

**Class names have to exist in the source text.** The scanner reads files and doesn't run them, so `` className={`bg-brand-${stop}`} `` compiles nothing: it finds `bg-brand-` and stops. Interpolate whole class names, or list the ones you build with `@source inline("bg-brand-100 bg-brand-500")`.

## Vite + React

The Vite plugin adds PostCSS and finds your CSS entry when the dev server starts, so you don't write a `postcss.config.js` or list any globs. The cost is that it takes no options: to pass any, see [vite-plugin.md](vite-plugin.md).

```ts
// vite.config.ts
import react from "@vitejs/plugin-react";
import rainbowindex from "rainbowindex/vite";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [react(), rainbowindex()],
});
```

The plugin finds the stylesheet on disk, but only your import puts it on the page. Import it once from your entry:

```tsx
// src/main.tsx
import "./styles.css";
```

When it works, the dev server's log includes this line, and `bg-brand-500` on an element paints it:

```text
[rainbowindex] CSS entries: src/styles.css
```

`ri()` works in the browser with no setup of yours, because the plugin publishes the theme.

To wire a Vite app with one command, run `npx rainbowindex init`. See [cli.md](cli.md#init).

## React Router

React Router is a Vite app, so the plugin goes in the same place:

```ts
// vite.config.ts
import react from "@vitejs/plugin-react";
import rainbowindex from "rainbowindex/vite";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [react(), rainbowindex()],
});
```

In framework mode (`@react-router/dev`), add `rainbowindex()` to the `plugins` array you already have. Framework mode keeps your code in `app/`, which the default scan doesn't read, so add this line to your stylesheet:

```css
@source "app/**/*.{ts,tsx}";
```

Import the stylesheet once from the module that renders your root: `src/main.tsx`, or `app/root.tsx` in framework mode. When it works, the dev server logs `[rainbowindex] CSS entries:` and your stylesheet's path.

`ri()` earns its place in a router, where an active state has to beat a base class rather than sit beside it:

```tsx
// src/Nav.tsx
import { ri } from "rainbowindex";
import { NavLink } from "react-router";

const link = (active: boolean) =>
	ri("rounded-lg px-3 py-1.5 font-medium text-gray-600", active && "bg-brand-500 text-white");

export function Nav() {
	return (
		<NavLink to="/" className={({ isActive }) => link(isActive)} end>
			Home
		</NavLink>
	);
}
```

Without `ri()`, both `text-gray-600` and `text-white` ship and the stylesheet's order decides which wins, not the argument order you wrote.

## SvelteKit

```ts
// vite.config.ts
import { sveltekit } from "@sveltejs/kit/vite";
import rainbowindex from "rainbowindex/vite";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [sveltekit(), rainbowindex()],
});
```

Import the stylesheet from your root layout:

```svelte
<!-- src/routes/+layout.svelte -->
<script lang="ts">
	import "../styles.css";
	let { children } = $props();
</script>

{@render children()}
```

When it works, the dev server logs `[rainbowindex] CSS entries: src/styles.css`.

Svelte's `class:` directives are scanned as well as plain `class` attributes, so `class:active={isActive}` contributes `active` to the build, and `class:p-0.5={tight}` contributes `p-0.5`. The directive names a whole utility, dots included.

A framework's other directives are syntax, not classes: `class:`, `on:`, `use:`, `transition:`, `bind:`, Astro's `client:`, `is:`, `set:` and `define:`, and Vue's and Alpine's `v-*:` and `x-*:` are skipped by the token scan instead of being read as a variant plus a utility. A spelling that isn't one of those is still your class: `hoverr:flex` in a `class` attribute reports `[RI-1004]`, and so does a mistyped container variant.

## Astro

Astro builds on Vite, so the plugin goes in `vite.plugins`. There's no Astro integration to install.

```js
// astro.config.mjs
import rainbowindex from "rainbowindex/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
	vite: { plugins: [rainbowindex()] },
});
```

Import the stylesheet from a page or a layout. `.astro` files are scanned in both halves, the markup and the JavaScript frontmatter, so a class list built above the fence resolves:

```astro
---
// src/pages/index.astro
import "../styles.css";
const card = "rounded-xl border border-gray-200 bg-white p-6 shadow-md";
---

<div class={card}>A card</div>
```

When it works, the card renders with its border and shadow, though its classes appear only in the frontmatter.

## Next.js

Next.js has no Vite, so the PostCSS plugin compiles your CSS. That leaves you 3 things the Vite plugin would do on its own: register the plugin, say where your code is and publish the theme for `ri()`.

**Register the plugin.** This is the form Turbopack, the default builder in Next 16, loads. `next build --webpack` needs a CommonJS wrapper: see [class-merge.md](class-merge.md).

```js
// postcss.config.mjs
import rainbowindex from "rainbowindex";

export default { plugins: [rainbowindex()] };
```

**Say where your code is.** Next.js puts code in `app/` or `src/app/`, and only the second is covered by the defaults:

```css
/* app/styles.css */
@import "rainbowindex";
@import "rainbowindex/tailwind.css";

@source "./**/*.{ts,tsx}";

@color {
	brand: 0.18 330;
}
```

**Generate a snapshot so `ri()` knows your theme.** The Vite plugin does this on its own, and PostCSS can't, so it's a build step:

```json
{
	"scripts": {
		"prebuild": "rainbowindex generate-snapshot --css app/styles.css -o app/rainbowindex-snapshot.ts",
		"build": "next build"
	}
}
```

`prebuild` runs only before `build`, and the imports below fail until the file exists. So run the command yourself before your first `next dev`, and again when the theme changes:

```bash
npx rainbowindex generate-snapshot --css app/styles.css -o app/rainbowindex-snapshot.ts
```

When it works, it prints `[rainbowindex] Wrote: app/rainbowindex-snapshot.ts`, and on an unchanged theme `[rainbowindex] Up to date: app/rainbowindex-snapshot.ts`.

**Import both from your root layout.**

```tsx
// app/layout.tsx
import type { ReactNode } from "react";
import "./rainbowindex-snapshot";
import "./styles.css";

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<body>{children}</body>
		</html>
	);
}
```

**In a client component, import `ri` from that snapshot, not from `rainbowindex`.** This is the one place Next.js differs from the other frameworks here. Next.js bundles the client boundary separately, so a `"use client"` component can end up reading module state that the server-side import never wrote. The snapshot's own `ri` export carries the theme with it:

```tsx
// app/Toggle.tsx
"use client";

import { ri } from "./rainbowindex-snapshot";

export function Toggle({ on }: { on: boolean }) {
	return <button className={ri("bg-brand-500 text-white", on && "bg-brand-700")} />;
}
```

Get this wrong and the build or the browser console prints this once per process:

```text
[RI-2004] ri() merged "text-lg" with no theme published, so its meaning was guessed.
```

It's worth reading rather than silencing: without the theme, `ri()` can't tell a text size from a color and drops classes it should have kept.
