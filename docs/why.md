# Why Rainbow Index?

Rainbow Index compiles a design system out of CSS. This page is the honest version of why you'd use it, including where another tool is better and you should use that one.

Every number here was measured. Download counts are npm's for the week of 2026-08-23, editor extension counts are the marketplaces', and the performance figures come from [`bench/`](https://github.com/rainbowindex/rainbowindex/blob/main/bench/README.md), which you can run yourself.

## The short version

Pick Rainbow Index if you want your **tokens to live in CSS**, want the compiler to **tell you when a token is wrong** rather than emit it anyway, and are willing to trade build speed and ecosystem size for that.

Pick something else if you need a large plugin ecosystem, editor tooling beyond VS Code or type-checked style props. Those are real, and Rainbow Index doesn't have them.

## What's different here

These only matter if you care about them.

**Your tokens are CSS.** `@color { brand: 0.18 330; }` is the whole declaration, and it generates the ramp:

```css
--color-brand-100: light-dark(oklch(0.937 0.0475 329.117), oklch(0.233 0.0475 329.117));
--color-brand-500: light-dark(oklch(0.663 0.209 329.365), oklch(0.663 0.209 329.365));
--color-brand-900: light-dark(oklch(0.233 0.0687 329.372), oklch(0.937 0.0525 329.372));
```

Perceptually even steps, a light and dark pair per stop, from two numbers. None of the other four generate a palette.

**The compiler tells you when you're wrong.** 154 numbered diagnostics, each with a cause and a fix in [Diagnostics reference](diagnostics.md). A color whose stop fails APCA contrast against your own paper and ink says so at build time. A class whose arbitrary value contains whitespace, and so can never match an element, says so instead of vanishing. None of the other four has numbered codes of its own.

There are limits. The build doesn't report a utility it can't resolve: `text-lg` with no `@text` entry compiles to nothing, with no warning. The [extension](editor.md) and the [`no-unknown-class` lint rule](lint.md) report it. And Tailwind's CLI prints a file, line and column for CSS parse errors, where Rainbow Index mostly prints a line number at best. The difference is the index, not the position.

**Fonts come with metrics.** `@font` generates a local fallback `@font-face` matched to the web font's average glyph width and line metrics, so the page holds its layout while the web font loads. The match is on the average, so a line can still wrap differently. None of the other four do this.

**Nothing ships until you name it.** The package ships 3 scales: a neutral palette, a spacing base and an elevation scale of shadows. `text-lg` doesn't exist until you declare it. That's a cost, since you have to declare things, and it's the point: the stylesheet is your system, not a subset of someone else's defaults.

## The comparison

| | Rainbow Index | Tailwind CSS v4 | UnoCSS | Panda CSS | StyleX |
| --- | --- | --- | --- | --- | --- |
| **Tokens live in** | CSS directives | CSS (`@theme`), or a JS config via `@config` | a JS or TS config | a TS config | JS or TS `defineVars` files |
| **Typed contracts** | `generate-types` for classes, `generate-tokens` for the token tree; `--strict` closes them | hand-written `.d.ts` for its JS API; none from your tokens | none, runtime enumeration instead | `panda codegen`: ~33k lines, tokens, recipes and JSX props | TS inference over your own objects, plus style-prop contracts |
| **Generative color** | yes, one chroma and hue pair becomes a full ramp | no, 26 hand-authored ramps | no, 308 literal values | no, 22 hand-authored ramps | no palette system |
| **Contrast checking** | automatic APCA at build time | none | none | manual WCAG 2 picker in Studio | none |
| **Font-metric fallbacks** | generates `size-adjust` faces | no | no | no | no |
| **Diagnostics** | 154 numbered `RI-NNNN` codes, each documented | prose; positions on some errors; editor-side codes | ~a dozen prose strings; most failures silent | TypeScript's codes, plus 1 LSP diagnostic | Babel code frames, plus 9 named ESLint rules |
| **Class merging** | first-party, on class strings | none, `tailwind-merge` (82.5M/wk) is the answer | not solved first-party | merges style objects; `cx` **doesn't** resolve conflicts | first-party and structural, by design |
| **First-party editor extension** | **yes**, VS Code, new; an editor API under it | yes, 14.5M installs | yes, 421k installs, plus an LSP binary | yes, 5.2k installs | no, a DevTools extension instead |
| **Weekly downloads** | new | 125.6M | 478k | 428k | 1.9M |
| **Output model** | utility classes, no runtime | utility classes, no runtime | utility classes, no runtime | atomic classes; `css()` runs in the browser | compiled-away atomic; ~850 B gzip runtime |

StyleX doesn't belong in a utility-class comparison, and the table above bends to fit it. It has no class vocabulary to enumerate, so "class coverage" and "arbitrary values" have no StyleX answer. See [below](#stylex).

## Where Rainbow Index loses

### Tailwind CSS

**Speed.** Tailwind's scanner is a Rust crate shipped as prebuilt binaries. Rainbow Index's is JavaScript. On a 10,000-file codebase, a cold build is 325 ms against 856 ms, about 2.6×. Saving a file costs 42 ms against 138 ms, about 3.3×. Both figures are measured on the path each tool runs, and both come from one run of `pnpm bench`: 2026-09-07, an Apple M4 on Node.js 24.20.0. Read the ratios rather than the milliseconds.

**Ecosystem.** 125.6M weekly downloads against a package nobody has installed yet, 9 years of accumulated answers, an official IntelliSense extension with 14.5M installs and an automated v3 to v4 upgrade codemod.

Rainbow Index compiles 100% of Tailwind v4's own class list, so the syntax you know keeps working. That's a migration path, not a reason to leave.

Tailwind v4 didn't drop the JS config, either. `@config "./tailwind.config.js"` still loads a full legacy config, plugins included. If you like configuring in JavaScript, that's not a reason to switch.

### UnoCSS

**Editor tooling.** A first-party VS Code extension since 2021 with 421k installs, backed by a standalone language server any LSP client can run: hover showing the generated CSS, color swatches and fuzzy completion over the live config. It also mounts a dev-server inspector at `/__unocss` that shows which rule matched which token. Rainbow Index has an editor API and a VS Code extension built on it, and nothing for any other editor.

**Input syntaxes with no equivalent here.** Attributify (`p="y-2 x-4"`), tagify and shortcuts.

**Extensibility in JavaScript.** `@unocss/core` ships 0 rules. Rules, variants, extractors and transformers are all pluggable, so a preset can define a design language with no resemblance to Tailwind's. Rainbow Index extends through CSS (`@utility`, including functional `name-*` forms, and `@custom` for variants), but its built-in generators are fixed and there's no plugin API.

### Panda CSS

**Typed contracts, at a scale Rainbow Index doesn't reach.** Both generate types. `rainbowindex generate-types` writes closed token and variant unions (`--strict` makes an unknown class a compile error), and `generate-tokens` writes the token tree itself, so `tokens.color.brand[500]` completes and `brnad` doesn't compile. But `panda codegen` emits around 33,000 lines: per-recipe variant interfaces, typed JSX props and typed pattern signatures. If your team wants the type system to be the design system's enforcement layer, Panda CSS is further along.

**Guides and tooling.** 19 framework install guides, a token-usage analyzer and a Studio site that renders your theme. Rainbow Index has 5 framework guides.

### StyleX

A different model, not a competitor on the same axis: styles are objects in your TypeScript, compiled to hashed atomic classes, and the authored call disappears.

**Type-constrained style props.** A component can declare which CSS properties a caller may pass, and TypeScript enforces it. A `class` string is opaque to the type system, so no utility-class system can express this, and Rainbow Index is no exception.

**Merging that can't be wrong.** Because compiled styles are keyed by property identity, the last style that sets a property wins, structurally. `ri()` resolves conflicts against your theme, but it's resolving a string.

**Production evidence.** Meta's launch post states StyleX styles every major Meta product, Facebook and Instagram among them. That was 2023, and it's still the strongest maturity claim any of these tools makes.

## When not to use it

- You need editor tooling outside VS Code, or an extension with years of use behind it. Use Tailwind or UnoCSS.
- You want the type system to enforce the design system. Use Panda CSS or StyleX.
- Cold-build speed on a very large codebase is your binding constraint. Use Tailwind.
- You want a large plugin ecosystem and lots of Stack Overflow answers. Use Tailwind.
