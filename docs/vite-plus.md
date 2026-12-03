# Vite+

[Vite+](https://viteplus.dev) is 1 CLI (`vp`) over Vite, Vitest, Oxlint, Oxfmt, Rolldown and tsdown, and Rainbow Index works with it. Write your directives in their canonical forms and there's nothing to configure beyond the Vite plugin.

```ts
// vite.config.ts: nothing here is specific to Vite+ but the import
import { defineConfig } from "vite-plus";
import rainbowindex from "rainbowindex/vite";

export default defineConfig({
	plugins: [rainbowindex()],
});
```

## The forms a strict parser stops on

`vp fmt` and `vp check` format CSS with [Oxfmt](https://oxc.rs/docs/guide/usage/formatter.html), which parses CSS strictly. These 7 Rainbow Index forms weren't valid CSS. They were **removed** and do nothing. Each reports the code beside it where it's read, and [stability.md](stability.md#removed-spellings) lists them all. Write the canonical form and the rest of this page doesn't apply to your project:

| Form | Removed | Canonical | Reported as |
| --- | --- | --- | --- |
| A block after a declaration | `sans: "Sans" { … }` | `sans { family: "Sans"; … }` | `[RI-1053]` |
| A removal | `!brand;` | `brand: initial;` | `[RI-1035]` |
| A bare keyword | `inline;` in `@color`, `parabolic;` in `@fluid` | `data-theme: true;`. In `@fluid`, delete it: it never had an effect. | `[RI-1127]`, `[RI-1054]` |
| A variant group | `@a hover:{px-2 py-1};` | `@a hover:(px-2 py-1);` | `[RI-1005]` |
| A face source | `face: /fonts/x.woff2;` | `face: url("/fonts/x.woff2");` | `[RI-1217]` |
| A functional utility block | `roof-minus-* { … }` | `roof-minus-\* { … }` | `[RI-1035]` |
| The `@layer` block | `@layer { order: … }` | `@cascade { order: … }` | `[RI-1046]` |

A form a parser stops on is a failure, not a warning: `vp check` reports a `Syntax error` and exits before it can lint or type check. Measured against Oxfmt 0.67, it stops on 3 of the 7 (a removal, a bare keyword and a variant group in `@apply`) and reformats the rest. Biome stops on all 7. PostCSS stops on the same 3 as Oxfmt, so a file that holds one doesn't build under the Vite plugin either, which compiles through PostCSS.

## Until you migrate: hide those files from the formatter

A file left on a removed form doesn't compile the way it reads, so this is a migration to finish rather than a setting to keep. Until you finish it, list the stylesheets that still use a removed spelling, not every stylesheet, since a canonical file formats like any other:

```ts
// vite.config.ts
import { defineConfig } from "vite-plus";

export default defineConfig({
	fmt: { ignorePatterns: ["src/legacy-theme.css"] },
});
```

Oxfmt matches `ignorePatterns` against the directory that holds the configuration file, so in a monorepo write them in the root `vite.config.ts`, or use [`fmt.overrides`](https://viteplus.dev/guide/monorepo). `vp fmt` also reads `.gitignore` and `.prettierignore`. A project without a Vite configuration can list the stylesheet in `.prettierignore` instead. Vite+ prefers `ignorePatterns`, and prints a migration hint when it finds a `.prettierignore`.

## What a CSS linter needs told

An entry name and a CSS type selector are the same shape by design: the point of `@animate { pulse { … } }` is that a CSS parser can read it. A CSS linter then reads `pulse` as an element that doesn't exist, so `noUnknownTypeSelector` (Biome) reports every entry in your theme. It can't tell the 2 apart. `noUnknownAtRules` reports every directive for the same reason, and Biome's CSS parser reads `@apply`, `@utility` and `@source` only with its Tailwind option on, which Tailwind's own spelling of them needs too.

```json
{
	"linter": {
		"rules": {
			"correctness": { "noUnknownTypeSelector": "off" },
			"suspicious": { "noUnknownAtRules": "off" }
		}
	},
	"css": { "parser": { "tailwindDirectives": true } }
}
```

Turn them off for the dialect, not per path: a path exception grows by 1 entry per stylesheet and goes stale.

## Lint rules

Three rules ship with the package, and they work in Oxlint and ESLint alike. They have their own page: [lint.md](lint.md).

## Limits

- **Leave `fmt.sortTailwindcss` off.** It sorts class attributes with the Tailwind algorithm and a Tailwind configuration file. Rainbow Index has its own utility order and its own class grammar, so the result is wrong.
