# Getting started

Add Rainbow Index to a Vite app, write a theme in CSS and compile your first class. If you aren't on plain Vite, [Framework guides](frameworks.md) has the setup for React Router, SvelteKit, Astro and Next.js, and [Without Vite](#without-vite) covers the rest.

## Requirements

- Node.js 20.19 or later on the 20 line, or 22.12 or later.
- ESM. The package has no CommonJS build.
- `postcss` is a required peer dependency. `vite` is an optional one.

## Install

```bash
pnpm add rainbowindex
```

## Add the Vite plugin

Add the plugin to `vite.config.ts`. It adds the PostCSS config and finds your CSS entry the first time the dev server starts.

```ts
// vite.config.ts
import { defineConfig } from "vite";
import rainbowindex from "rainbowindex/vite";

export default defineConfig({
	plugins: [rainbowindex()],
});
```

## Write your theme

Choose where to start. You can move from one to the other later, and your classes stay as they are as long as the tokens they name still exist.

### Start from your own tokens

Declare the tokens your design system has, and nothing else. `@color { brand: 0.18 330; }` is a chroma and a hue, and the compiler generates the whole ramp from them, each stop with a light and a dark value.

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

### Start from Tailwind's names

One extra import brings Tailwind v4's default theme: 26 color families, the `sm` to `2xl` breakpoints, `text-xs` to `text-9xl`, and the weight, leading, tracking, radius, shadow, blur, easing and animation names.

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

Import the preset after the package. Later blocks win, so anything you declare below it overrides it. Importing the preset alone also activates the compiler, but you lose the preflight that `rainbowindex` carries, so import both.

The preset is a plain directive file you can read and copy from. It costs what you use: its tokens are pruned to what your build references, and a token kept alive only because another token's value names it comes along too.

## See it work

Import `src/index.css` from your app entry, then start the dev server. The `div` renders on your `brand-500`, and the stylesheet holds the classes your source uses and the tokens they name. `--color-brand-500` is there, and the ramp's other stops aren't.

## When a class doesn't resolve

A fresh project ships 3 scales: the neutral `theme` color, the `0.25rem` spacing base and the [elevation shadows](theming.md#elevation-shadows), `shadow-px` and `shadow-1` to `shadow-7`. Text sizes, breakpoints, weights, leading, tracking, radii, blur, easing, animations, fluid ranges and every other shadow name are empty until a directive names them. Color names work the same way: `blue-500` doesn't exist until you declare it, while `black`, `white`, `paper`, `ink`, `transparent`, `current` and `inherit` are always there. That's a cost, since you have to declare things, and it's the point: the stylesheet is your system. See [Theming](theming.md).

The forms that compute rather than look up need no theme: `p-4`, `rounded-4`, `font-600`, `z-10`, `text-[18px]`, `blur-none`.

Here's what you'll see for the three common mistakes, with the theme above:

| You wrote | The build | What tells you |
| --- | --- | --- |
| `md:flex`, with no `md` in `@breakpoint` | Drops the class. | The terminal: `[RI-1004] Unknown variant "md" in "md:flex".` and a link to the page for that code. |
| `text-lg`, with no `lg` in `@text` | Drops the class, with no warning. | The extension and the `no-unknown-class` lint rule. |
| `bg-brnad-500` | Drops the class, with no warning. | The extension and `no-unknown-class`, which suggest `bg-brand-500`. |

So install the [extension](editor.md) or turn on the [lint rules](lint.md) on your first day: the build alone doesn't report a utility it can't resolve.

## Other ways to start

### Scaffold a new app

```bash
pnpm dlx rainbowindex create my-app --template react-ts
```

### Wire an existing Vite app

```bash
pnpm dlx rainbowindex init
```

The command installs the package, adds the plugin to your Vite config and adds the CSS import, then prints each file it touched. Pass `--dry-run` to see that list first. See [CLI](cli.md).

### Without Vite

Use the [PostCSS plugin](postcss-plugin.md), or the [CLI](cli.md):

```bash
rainbowindex "src/**/*.{ts,tsx}" -o dist/styles.css --watch
```

The CLI can't expand `@apply`. Use the PostCSS plugin for that.

## Add autocomplete

```bash
rainbowindex generate-types
```

The command writes `rainbowindex-env.d.ts` with the classes of your theme. Add the file to the `include` list in your `tsconfig.json`.

## Merge classes at runtime

`ri()` merges class strings against your theme. The right-most class wins, and it works out what each class sets from your own tokens.

```ts
import { ri } from "rainbowindex";

ri("px-2 py-1", isActive && "bg-brand-500", "px-4");
// → "py-1 bg-brand-500 px-4"
```

See [Class merge](class-merge.md).

## Where to go next

- [Theming](theming.md): every directive, dark mode and the default theme.
- [Class syntax](class-syntax.md): variants, arbitrary values and modifiers.
- [Utility reference](utilities.md): every utility family.
- [Differences from Tailwind](utilities.md#differences-from-tailwind): what the preset can't paper over.
- [Fonts](fonts.md): `@font` and metrics fallbacks.
