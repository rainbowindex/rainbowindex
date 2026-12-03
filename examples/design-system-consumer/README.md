# `@rainbowindex-example/design-system-consumer`

An app that installs [`@rainbowindex-example/design-system`](../design-system-package)
and builds with the CLI. It is the proof half of the
[preset protocol](../../docs/preset-protocol.md) example: two lines of setup,
and a stylesheet that [`../verify.mjs`](../verify.mjs) reads after the build,
failing if either half of the protocol stops working. `pnpm examples:build` runs
it; after building this app alone, `node ../verify.mjs design-system-consumer`
does.

```css
/* src/index.css */
@import "rainbowindex";
@import "@rainbowindex-example/design-system/rainbow.css";

@color {
	brand: 0.18 330;
}

@text {
	\32 xl: 1.5rem, calc(2 / 1.5);
}

@weight {
	bold: 700;
}
```

The two imports are the whole protocol. What follows them is this app's own
theme: the colour, size and weight its own markup writes. No `@source` for
`node_modules`, no plugin configuration.

## What `verify.mjs` checks, and why

Both halves of the protocol fail *silently* — the build succeeds and the
stylesheet simply has less in it — so an example that only builds proves
nothing. The checks are written with every other example's, in
[`../verify.mjs`](../verify.mjs), and split so a failure names the half that
broke:

| Half | Checked with | Why that class |
| --- | --- | --- |
| The `@import` was resolved and read | `rounded-control`, `text-accent-700` | Written by hand in this app's own source, so the scanner finds them either way. They compile only if the package's directives reached the theme. |
| `safelistSources` was honoured | `bg-accent-500`, `bg-surface`, `ds-focus-ring` | These exist **only** inside the installed package's `lib/`. |
| The package ships the tokens its components read | `font-medium`, `shadow-md` | Its `lib/` writes them, and its `rainbow.css` declares them: a consumer need not know. |
| The consumer's own theme still works | `text-brand-700`, `min-h-screen`, `text-2xl`, `font-bold` | A package's tokens must not displace yours. |

Beside those groups, every class this app and the package's `lib/` write is
checked to compile, as the `no-unknown-class` lint rule reads them: a class
added to either and declared nowhere fails the run.

Deleting `rainbowindex.safelistSources` from the package fails the second group
and nothing else; deleting the `@import` fails the first, and the second along
with it, because the package's classes need its tokens to compile.
