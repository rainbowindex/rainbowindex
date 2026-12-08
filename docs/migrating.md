# Migrating from Tailwind

Move a Tailwind v4 project over without rewriting your components. The command translates your theme, keeps every class name you already write resolving and lists the classes that won't.

```bash
pnpm add -D rainbowindex
pnpm rainbowindex migrate tailwind "src/**/*.{ts,tsx}"
```

Nothing is overwritten. The translated entry is written beside the original as `<name>.rainbowindex.css`, and `migration-report.md` says what came across, what didn't and which of your classes stop resolving. Read both, then run the command again with `--write` to apply it. `--dry-run` writes neither, and lists what a run would write. A file of yours already at either path is saved as `.bak` first, with `[RI-1604]`. The command's own, from an earlier run, it replaces.

## Differences to expect

Your classes keep resolving, and most render as they did. These are the differences you're most likely to see, and the list `migration-report.md` links rather than repeats:

- **Directional utilities emit logical properties.** `pl-4` is `padding-inline-start`, not `padding-left`. Identical in LTR, mirrored in RTL.
- **`hover:` has no `@media (hover: hover)` around it,** so it also applies on a device whose primary input can't hover.
- **`before:` and `after:` don't set `content`.** `before:block` renders in Tailwind. Here it needs `before:content-['']`.
- **Color tokens are one `light-dark()` declaration**, not a `:root` block plus a `.dark` block.
- **Nothing ships unnamed.** The preset restores Tailwind's scales. Without it, only what you declare exists, besides the [elevation shadows](theming.md#elevation-shadows) Rainbow Index ships.

[Differences from Tailwind](utilities.md#differences-from-tailwind) has the full list.

Rainbow Index compiles [100% of Tailwind v4's class surface](https://github.com/rainbowindex/rainbowindex#tailwind-class-coverage), the 23,289 names on Tailwind's own class list, and that figure is measured. Spellings Tailwind keeps off that list aren't covered, such as `bg-gradient-to-r`, and the [class check](#the-class-check) reports them.

## What it does

Tailwind v4 puts its theme in CSS and so does Rainbow Index, which makes most of the translation a rename:

| Tailwind | Rainbow Index |
| --- | --- |
| `--color-brand-500` | `@color { brand-500: … }` |
| `--font-display` | `@font { display: … }` |
| `--font-weight-bold` | `@weight { bold: … }` |
| `--text-lg` + `--text-lg--line-height` | `@text { lg: <size>, <leading>; }` |
| `--tracking-tight`, `--leading-snug` | `@tracking`, `@leading` |
| `--breakpoint-tablet` | `@breakpoint { tablet: … }` |
| `--radius-card` | `@rounded { card: … }` |
| `--shadow-card`, `--blur-soft`, `--ease-snap` | `@shadow`, `@blur`, `@ease` |
| `--animate-shimmer` + its `@keyframes` | `@animate { shimmer { animation: <shorthand>; @keyframes shimmer { … } } }` |
| `--spacing` | `@spacing { base: … }` |
| a bare `--shadow`, `--radius`, `--blur` | the scale's bare key, `--DEFAULT` |
| `--drop-shadow-glow`, `--inset-shadow-*`, `--text-shadow-*`, a bare `--drop-shadow` | one `@utility drop-shadow-glow { … }` per size, its body what `drop-shadow-[…]` compiles to |
| `@custom-variant name (…)` | `@custom name (…)`, unless a built-in variant answers `name`: [see below](#a-variant-named-like-a-built-in) |
| `@utility` | carried through, with `--value(<type>)` rewritten to `var(--value)` |
| `--color-*: initial` (a cleared namespace) | one `initial` removal per token the preset ships, and per [elevation shadow](theming.md#elevation-shadows) for `--shadow-*` |
| `--color-red-500: initial` (one token) | `@color { red-500: initial; }` |
| `@source` | rebased: Tailwind resolves a pattern from the stylesheet, Rainbow Index from the project root |

It also adds `@import "rainbowindex/tailwind.css"`, the [Tailwind-default preset](getting-started.md), so every class name you already write keeps resolving. Drop that line later and the theme is exactly your own directives.

Everything the file already had is carried through in source order: rules, `@utility`, a `@keyframes` no animation claimed and the comments. A comment written directly above a statement belongs to it and moves with what the statement becomes: above the `@color dark` block or the `@custom` a variant turns into, into the first token of a `@theme` block, up with an import. It goes away with a statement that has none, such as a dropped `@plugin`.

Statements CSS reads only at the top keep their place and their order there: `@charset`, and the `@import`, `@layer` and `@namespace` statements that lead the file. The header goes where the imports begin, and an `@import` that followed a rule is moved up to join them, so nothing lands after a generated block where the browser would ignore it.

Two more things the translation does on its own. A project that imported Tailwind in parts, `tailwindcss/theme.css` and `tailwindcss/utilities.css` without the preflight, gets `@preflight off;`, so the base styles stay off. And `--font-*--font-feature-settings` and `--font-*--font-variation-settings` become the slot's `features:` and `variation:` entries rather than a manual step.

### `@source`

Tailwind resolves an `@source` pattern from the stylesheet it's written in. Rainbow Index resolves it from the project root. So each pattern is rebased, which needs the entry's path: `migrate tailwind` knows it, and `migrateTailwindCSS(css, { entry })` takes it. A directory becomes a glob (`@source "./components"` → `src/components/**/*.{html,js,…}`), and because a positive `@source` replaces the default scan here rather than adding to it, the default patterns are written out beside yours. A pattern that resolves outside the project root is reported instead: Rainbow Index doesn't scan there.

### `@utility` bodies

A Tailwind functional utility reads its value with `--value()` and its modifier with `--modifier()`. Rainbow Index substitutes one thing, `var(--value)`, and neither Tailwind function is CSS a browser resolves. A body carried through as written would emit a declaration the browser drops while the class itself still resolves, which is the quietest way to lose a rule.

So `--value(<type>)` is rewritten. The argument is a check Tailwind runs on the suffix before substituting it, and this compiler runs no check, so dropping it only widens what the class accepts. `--spacing(--value(integer))` becomes `calc(var(--value) * var(--spacing))` with it, because `--spacing()` here is compiled at build time and takes a literal number.

The forms that change what the value *is* are reported, one manual step each:

| Form | Why |
| --- | --- |
| `--value(--tab-size-*)` | a lookup in a theme namespace: the suffix names a token rather than being the value |
| `--value([length])` | a bracketed type accepts only an arbitrary value, and there's no type check here to restrict it |
| `--value('flex', 'grid')` | a fixed list of literal suffixes |
| `--modifier(…)` | the `/…` part of a class, which a custom utility here never sees |

Each is left as written, and the compiler warns `[RI-1051]` if one reaches a build. A step you skip is a step you hear about again, not a rule that quietly disappears.

### Keyframes across files

`@animate` keeps an animation in one entry and emits its `@keyframes` only where `animate-<name>` is used, so keyframes that went into an entry are taken out of the carried-through CSS, unless a rule still names them. `migrate tailwind` reads the stylesheets the entry imports and keeps any keyframes a rule over there animates with, so `.ticker { animation: marquee 20s }` in an imported file keeps working.

It answers only for imports it could read. With a missing file, a `url()` on a CDN or a chain past the depth or byte cap in the entry, the command asks nothing and reports each removal instead, because the answer would be a guess and a wrong one deletes a rule's animation. An import with a `layer()`, `supports()` or media condition is read like any other, so a rule behind `@import "./motion.css" layer(components);` keeps the keyframes it runs.

`migrateTailwindCSS(css)` on its own reads one string and can't look. Without the `usesKeyframesElsewhere` option ([Editor API](editor-api.md)), it reports each such removal as a manual step whenever the entry imports a stylesheet it can't read.

### A theme in an imported file

Tailwind documents putting the theme in a layer of its own:

```css
@layer theme, base, components, utilities;
@import "tailwindcss";
@import "./theme.css" layer(theme);
```

That shape keeps working. Every pipeline reads an `@import` with a condition, the way Vite and postcss-import do, so the directives in `theme.css` are the project's theme under `build`, the lint rules, the editor and any PostCSS setup. They apply to the whole theme, not to the `theme` layer: a directive has no conditional form, so each one warns `[RI-1036]`. Drop `layer(theme)` from the import to silence it. The rest of the file stays inside `@layer theme`.

`migrate tailwind` translates the entry's own `@theme`, not one in a file it imports, and the class check then lists the classes that file declares as unknown. Run it once more with `--css src/theme.css` to translate that file, and delete the `@import "rainbowindex"` and `@import "rainbowindex/tailwind.css"` it adds at the top, which the entry already has.

### Dark mode

`@custom-variant dark (&:where(.dark, .dark *))` becomes `@color dark { variant: selector(".dark"); }`. Both `dark:` utilities *and* your color tokens then follow the `.dark` class, which is what the Tailwind project had. A `prefers-color-scheme` dark variant is already the default here, so nothing is added for it. See [Theming](theming.md).

Any selector the setting can express is kept, in either spelling: `&:where(…)` and `&:is(…)`, the one-selector and the `<sel>, <sel> *` forms, and the block form `@custom-variant dark { … { @slot; } }`. A shape it can't express is reported with both ways out: set the strategy by hand, or rename the variant and keep it as a `@custom`.

### A variant named like a built-in

Tailwind lets a `@custom-variant` take over a built-in's name, and its own docs override `hover` that way. Here a built-in variant is asked before a `@custom` one, so a `@custom hover` would never apply: the build warns `[RI-1017]`, skips it, and `hover:` goes on meaning the built-in. That covers more names than the fixed ones: any `data-…` or `aria-…`, a breakpoint the migrated theme declares (the preset's `md`, or a `--breakpoint-tablet` of yours) and `group-thing` once `thing` is a variant. So each such variant is decided by what it says:

| The variant | Becomes |
| --- | --- |
| does what the built-in does: `@custom-variant pointer-fine (@media (pointer: fine))` | nothing: the declaration is dropped, with a comment saying so, and the class means what it meant |
| does something else: `@custom-variant hover (&:hover:not(:disabled))` | `@custom custom-hover (…)`, and a step in the report: change `hover:` to `custom-hover:` in the classes that use it |
| does something else, and `custom-<name>` is taken | left out, with a step: declare it under a name of your own |

The migration rewrites no markup and no `@apply`, so until you make that change those classes are the built-in's. A variant named like one of the preset's breakpoints is always kept under the new name: the migration knows the preset's breakpoint names but not their lengths, so it can't tell that the two agree. `dark` is the one name settled otherwise, as the section above says.

## What it doesn't do

Everything below is reported in `migration-report.md`, with what to do instead.

- **Plugins.** `@plugin "@tailwindcss/typography"` has no equivalent. Reimplement what it added with `@utility` and `@custom`.
- **A v3 JavaScript config.** `tailwind.config.js` isn't read. If your theme still lives there, move it into the CSS entry first. Tailwind v4 can read both, so do that migration under Tailwind before this one. An entry that's still on v3, `@tailwind base; @tailwind components; @tailwind utilities;`, is refused with that same advice rather than migrated: there's no v4 theme in it to translate.
- **Namespaces with no counterpart.** `--container-*` (the ladder is built in), `--perspective-*`, `--aspect-*`, `--max-width-*` (use an arbitrary value). A shadow-family value no class bracket can carry (one with `[`, `]` or `!important`) is reported with the `@utility` to write by hand.
- **`@variant`** applied to a rule body. Write the variant on the class instead.
- **Options on the Tailwind import.** `prefix(tw)` (there's no class prefix here), `important`, `source(…)` and `theme(…)`, and `@theme inline`.
- **Namespaced steps and per-token descriptors.** A named `--spacing-*` step (`@spacing` sets only `base`), and a per-size `--text-lg--font-weight` or `--tracking-lg--letter-spacing`. A `--spacing-*` property is still written into `:root`, so your own `var(--spacing-header)` keeps resolving. What it doesn't get is an `h-header` utility.
- **A cleared namespace with no tokens to remove.** `--drop-shadow-*: initial`, and the 2 other families the preset ships as `@utility` blocks: an `@utility` is deleted rather than removed, so there's no removal to write. `--*: initial`, which cleared Tailwind's whole default theme, is the same answer one step up: delete the preset import. The elevation shadows, which Rainbow Index ships without the preset, get one `initial` removal each, so your own directives are all that's left. Both are reported with that as the step.
- **A clear of something built in rather than shipped.** `--font-*` and `--font-sans` (an undeclared `@font` slot falls back to the system stack), `--spacing` and `--spacing-*` (`@spacing` has a built-in base step, and `base: initial` isn't a length), `--container-*` (the ladder is built in) and the `white` and `black` half of `--color-*`, which are color keywords rather than `@color` entries. The removals a `--color-*: initial` does reach are still written. What no removal reaches is reported, so `font-sans`, `p-4`, `max-w-sm` and `bg-white` still resolving is something you read rather than discover.
- **`@source not inline(…)`**, and brace expansion inside `inline(…)`: each word is added as written, so `inline("p-{1,2}")` is reported rather than expanded.

## The class check

Pass globs and every class you wrote is validated against the migrated theme:

```
1 of 16 classes in your source don't resolve. Grouped by why:

### unknown-utility (1)

- `prose-lg`
```

Only classes in a real class position are checked: a `class` or `className` attribute, a class helper, a `cva`, `tv` or `recipe` config. A word in a paragraph isn't reported as a broken utility.

If `rainbowindex/tailwind.css` can't be resolved because the package isn't installed yet, the check is skipped and the report says so, rather than reporting every class from Tailwind's own scales as unresolved.

## After

```bash
rainbowindex migrate tailwind "src/**/*.{ts,tsx}" --write
pnpm remove tailwindcss @tailwindcss/vite
```

`--write` keeps the original beside the entry as `<name>.css.tailwind.bak`, and refuses rather than overwrite: a backup of that name already there, or an entry that no longer looks like a Tailwind v4 file, stops the command with nothing written.

Then swap the plugin in `vite.config.ts` by following [Framework guides](frameworks.md), or run [`rainbowindex init`](cli.md) to have it done for you.
