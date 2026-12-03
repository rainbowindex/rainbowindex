# Preset protocol

Ship your theme as an npm package, and any Rainbow Index project can install it with 1 `@import`. There's no plugin API and no registry for tokens: the package exports a stylesheet of directives and says where its own classes live. The cost: the package ships directives, not compiled CSS, so every consumer needs Rainbow Index in its build.

```css
/* the consumer's CSS entry */
@import "rainbowindex";
@import "@scope/tokens/rainbow.css";
```

That's the whole setup on the consumer's side. A working pair, the package and an app that installs it, is in
[`examples/design-system-package`](https://github.com/rainbowindex/rainbowindex/tree/main/examples/design-system-package)
and
[`examples/design-system-consumer`](https://github.com/rainbowindex/rainbowindex/tree/main/examples/design-system-consumer).

## What the package ships

### 1. A stylesheet of directives, in `exports`

```json
{
	"name": "@scope/tokens",
	"exports": {
		".": "./lib/index.js",
		"./rainbow.css": "./rainbow.css"
	},
	"files": ["lib", "rainbow.css"]
}
```

```css
/* rainbow.css */
@color {
	surface: oklch(0.98 0.005 265) / oklch(0.19 0.01 265);
	accent: 0.16 20;
}

@rounded {
	control: 0.625rem;
}

@utility ds-focus-ring {
	outline: 2px solid var(--color-accent-500);
	outline-offset: 2px;
}
```

The consumer's build resolves the bare specifier through the package `exports` map and reads the file's directives as if they'd been written in the entry. This is the [`@import` resolution](cli.md#import) the CLI, the PostCSS plugin, the Vite plugin and the editor session share.

**Don't put `@import "rainbowindex"` in it.** Activation belongs to the consuming project, and the compiler drops a nested copy, so it does nothing. Keep the file to directives, so a consumer can import it before or after their own tokens and the last definition wins.

**Comment your stylesheet freely. The comments don't reach the consumer.** The compiler drops comments from a package import, the package's own relative imports included, and keeps them in the project's own files. Your notes are for whoever opens your package, and the consumer's build output is for whoever opens their stylesheet.

For a comment that must reach the consumer, such as a license header or an attribution notice, use the `/*!` form:

```css
/*! @scope/tokens 2.1.0, MIT. https://example.com/license */
@color {
	accent: 0.16 20;
}
```

The notice stays in the unminified build. `rainbowindex --minify` drops it, because the package's CSS isn't at the start of the output. Other minifiers decide for themselves, so check the output of the build you ship.

### 2. Where its own classes live

```json
{
	"rainbowindex": {
		"safelistSources": ["./lib/**/*.js"]
	}
}
```

The classes your package's components render live inside the consumer's `node_modules`, which their scanner doesn't walk. Without this entry a class only your package uses never reaches the build, the component renders unstyled and **nothing warns**: a class the scanner never saw looks the same as a class nobody used.

Point it at the built files a consumer installs, not at your source. Patterns are relative to the package root and may not traverse out of it. An entry that does is skipped with [`RI-1410`](diagnostics.md). See [source-scanning.md](source-scanning.md#dependency-safelists) for the scan rules.

Discovery walks the consumer's `dependencies` and `peerDependencies`. It skips `devDependencies`, so a package meant to be consumed can't rely on being one.

## What the consumer writes

A single import. No `@source` for `node_modules`, no plugin configuration, no allow-list.

Ordering is ordinary CSS ordering: the last definition of a token wins, so a consumer overrides a package token by declaring it after the import. The package's own utilities read the new value, and every class in your markup stays the same.

```css
@import "rainbowindex";
@import "@scope/tokens/rainbow.css";

@color {
	/* the package's accent, but yours */
	accent: 0.18 330;
}
```

## Composing several packages

Imports are inlined in source order, depth-first. A circular import is dropped with `RI-1042`. A chain more than 8 deep warns with `RI-1043`, and the deepest import is left in place.

When 2 packages both define `accent`, they resolve the way 2 `@color` blocks in a single file would: the later import wins, and it replaces the earlier `accent` whole, options included. A package can add tokens beside another's palette, but it can't partly change a token: it either declares the token or it doesn't.

## What a package can't do

- **Ship compiled CSS as its tokens.** The protocol carries directives. A package that ships a built stylesheet of `--color-*` declarations gives a consumer no theme to compile against: `bg-accent-500` won't resolve, and `ri()` won't know `accent` is a color.
- **Change the consumer's activation.** Importing a package stylesheet doesn't activate Rainbow Index on its own. The consumer's entry does that.
- **Add to the compiler.** There's no plugin API. The ways in are the directives `@utility`, `@custom` and `@register`, the same ones a consumer has.
- **Scan a `devDependency`.** See [Where its own classes live](#2-where-its-own-classes-live).

## Checking it works

An `@import` that can't be read warns with `RI-1041`, and its directives aren't read. A `safelistSources` pattern that's valid and matches nothing says nothing: the build succeeds and the stylesheet has less in it. So assert against the built CSS, and keep the 2 halves apart so a failure says which one broke. `examples/verify.mjs` holds the pattern worth copying, in its `design-system-consumer` group:

- **The import was read.** Assert a class your own source uses and only the package's directives can compile: a named radius, a stop from the package's ramp.
- **`safelistSources` was honored.** Assert a class that exists only inside the installed package.
