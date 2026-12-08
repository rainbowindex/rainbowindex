# Class syntax

This page is the grammar of a class: what you can write in a `class` attribute, a helper call or `@apply`, and what the compiler does with it. It's the grammar of Tailwind CSS with a few changes and additions, so most of what you know carries over.

```html
<button class="px-4 -mt-2 hover:bg-brand-500/50 sm:dark:underline opacity-50!"></button>
```

`bg-brand-500` needs `@color { brand: 0.18 330; }` and `sm:` needs `@breakpoint { sm: 40rem; }`, because neither name exists until a directive names it: the package ships only a neutral palette, the spacing base and the [elevation shadows](theming.md#elevation-shadows). A class has this shape:

```
[variant:]* [-] utility [-value] [/modifier] [!]
```

- Variants come first and chain with `:`.
- A leading `-` makes the value negative.
- A `/modifier` after a color sets the alpha, and after a shadow size it sets the shadow's alpha. After a text size, it sets the line height.
- A trailing `!` adds `!important`.

The list of utilities is in [utilities.md](utilities.md).

## If you know Tailwind

The grammar is the same, and with `@import "rainbowindex/tailwind.css";` so are the names. These are the spellings that change:

| In Tailwind | Here | Why |
| --- | --- | --- |
| `!p-4`, `hover:!p-4` | `p-4!`, `hover:p-4!` | A leading `!` emits no rule. |
| `@sm/sidebar:` | `@sidebar/sm:` | The container name comes first. The Tailwind spelling reports `[RI-1004]`. |
| `@sm:` (24rem) | `@sm:` (your `@breakpoint`) | Container variants read `@breakpoint`, so under the preset `@sm:` is 40rem. `@3xs:`, `@2xs:`, `@xs:` and `@3xl:` to `@7xl:` report `[RI-1004]` until you declare them. |
| `before:block` | `before:block before:content-['']` | `before:` and `after:` don't set `content`, so a pseudo-element renders only when you write it out. |
| `hover:underline` | `[@media(hover:hover)]:hover:underline` | `hover:` is a plain `:hover`, with no `@media (hover: hover)` around it. Write the longer form when you want the media query. |
| `selection:bg-brand-100` on a parent | `**:selection:bg-brand-100` | `selection:` and `marker:` style the element they're on, not its descendants. |
| `nth-[2n+1_of_.a]:` | `[&:nth-child(2n+1_of_.a)]:` | `nth-[…]` takes no `of`. |
| `supports-grid:` | `supports-[display:grid]:` | `supports-` takes a bracket only. |

The other differences, such as how `pl-4` compiles, are in [differences from Tailwind](utilities.md#differences-from-tailwind). `rainbowindex migrate tailwind` lists the classes in your source that stop resolving, so it finds `!p-4` and `@sm/sidebar:`. It can't find `@sm:`, which still resolves, at another width.

## What Tailwind doesn't have

Each of these compiles here and doesn't compile in Tailwind v4.3.3. The cost goes with them: a class on this list stops resolving if you move back.

| You can write | What it does |
| --- | --- |
| `@apply hover:(px-2 py-1);` | A [variant group](#variant-groups): one variant, several classes. |
| `light:flex` | The mirror of `dark:`. |
| `pl-physical-4` | The physical property, where the default is logical. |
| `font-617` | Any weight from 1 to 1000. `[RI-1504]` warns when no loaded font has it. |
| `rounded-4`, `rounded-t-4` | A radius on the spacing scale, with no token. |
| `corner-scoop`, `corner-[superellipse(2)]` | `corner-shape`. |
| `text-fluid-lg`, `p-fluid-4/8` | A `clamp()` across the `@fluid` range. |
| `animate-in fade-in-50 zoom-in-95` | Enter and exit animations, with no extra package. |
| `stroke-dash-dotted`, `paint-fill`, `vector-none` | SVG dash patterns, paint order and vector effects. |
| `@anchor/tip`, `@anchor-to/tip`, `position-area-top` | CSS anchor positioning. |

## Variant groups

When several classes share a variant, a group lets you write the variant once. Groups work in `@apply`, and only there:

```css
.link {
	/* the same as @apply hover:text-brand-500 hover:underline; */
	@apply hover:(text-brand-500 underline);
}
```

That parses as CSS and it expands in your stylesheet, so it works with no other step.

A class list has no groups, so write each class with its own prefix:

```html
<div class="hover:text-brand-500 hover:bg-brand-100 hover:underline"></div>
```

The browser reads a `class` attribute word by word, and nothing rewrites your markup. `hover:{text-brand-500 bg-brand-100 underline}` would reach the DOM as `hover:{text-brand-500`, `bg-brand-100` and `underline}`, and no rule could target the first or the last. So the build emits no rule for any word in it, and `[RI-1413]` names the classes to write. A class attribute, a helper call such as `ri()` and `safelist()` all report it.

A string the scanner can't tie to a class list, such as `const c = "hover:{a b}"`, emits no rule either, and says nothing, because the same text may be no class at all. A [Svelte](frameworks.md) `hover:{extra}` is an expression, and is read as one.

The cost is the repeated prefix. A build step could rewrite the attribute, but PostCSS never sees your markup, a published package keeps what it shipped, and a string built at runtime never reaches a build, so one class would work on some paths and not on others.

To change existing markup, [the extension's refactor](editor.md) rewrites `hover:{px-2 py-1}` to `hover:px-2 hover:py-1` in your source, and `expandVariantGroups()` from `rainbowindex/editor` does the same to a string.

These rules hold for a group in `@apply`:

- Prefixes chain: `sm:hover:(bg-brand-700 text-white)` expands to `sm:hover:bg-brand-700 sm:hover:text-white`.
- Groups nest: `sm:(hover:(a b) c)` is `sm:hover:a sm:hover:b sm:c`. Each level expands, with every prefix in front of each class.
- A `!` after a group marks each class in it important: `hover:(p-4 p-2)!` is `hover:p-4! hover:p-2!`. The `!` belongs to its own group, so `sm:(hover:(a b)! c)` is `sm:hover:a! sm:hover:b! sm:c`. A class already marked keeps its one `!`.
- A bracketed value is read whole, with its strings and escapes: the `]` inside `content-['a]']` closes nothing, so `sm:(content-['a]'] p-2)` expands to `sm:content-['a]'] sm:p-2`.
- A prefix takes letters, digits, `_`, `.`, `@` and `-` in each segment, so `hover:`, `dark:`, `@md:`, `data-open:` and `sm:hover:` work. A bracket, a `*` or a `/` doesn't. Write `data-[state=open]:`, `aria-[…]:`, `[&_p]:`, `*:`, `**:` and `group-hover/item:` classes without a group: `data-[state=open]:(p-2 m-2)` reports `[RI-1005]`.

The limits:

| Limit | Value | When it's passed |
| --- | --- | --- |
| Input | 500,000 characters | The text isn't expanded. `[RI-1407]` |
| Growth | 100,000 characters | The group is dropped whole, and the rest of the file is still read. `[RI-1408]`. Only what expansion adds counts, so file size alone doesn't trip it. |
| Depth | 32 levels | The group is dropped whole, and no level of it compiles. `[RI-1409]` |

A brace group inside `@apply` applies nothing, because `{` opens a block to every CSS parser. Under PostCSS, and so under the Vite plugin, the file doesn't parse at all. The editor toolkit and the CLI, which run no PostCSS, end the statement at the brace, so the group's classes aren't applied and `[RI-1005]` names the `hover:` left before it.

## Variants

A variant limits when a utility applies. Chain as many as you need: `sm:hover:bg-brand-600`.

### Pseudo-classes

| Variant | Selector |
| --- | --- |
| `hover` | `:hover` |
| `focus` | `:focus` |
| `focus-visible` | `:focus-visible` |
| `focus-within` | `:focus-within` |
| `active` | `:active` |
| `visited` | `:visited` |
| `disabled` | `:disabled` |
| `enabled` | `:enabled` |
| `checked` | `:checked` |
| `indeterminate` | `:indeterminate` |
| `required` | `:required` |
| `optional` | `:optional` |
| `valid` | `:valid` |
| `invalid` | `:invalid` |
| `user-valid` | `:user-valid` |
| `user-invalid` | `:user-invalid` |
| `in-range` | `:in-range` |
| `out-of-range` | `:out-of-range` |
| `placeholder-shown` | `:placeholder-shown` |
| `autofill` | `:autofill` |
| `read-only` | `:read-only` |
| `empty` | `:empty` |
| `first` | `:first-child` |
| `last` | `:last-child` |
| `odd` | `:nth-child(odd)` |
| `even` | `:nth-child(even)` |
| `only` | `:only-child` |
| `first-of-type` | `:first-of-type` |
| `last-of-type` | `:last-of-type` |
| `only-of-type` | `:only-of-type` |
| `target` | `:target` |
| `default` | `:default` |

### Breakpoints and container queries

| Variant | Condition |
| --- | --- |
| `<name>` | `@media (min-width: <breakpoint>)` |
| `min-<name>` | `@media (width >= <breakpoint>)` |
| `max-<name>` | `@media (width < <breakpoint>)`. Exclusive. |
| `min-[600px]` | `@media (width >= 600px)` |
| `max-[40rem]` | `@media (width < 40rem)`. Exclusive. |
| `@<name>` | `@container (min-width: <breakpoint>)` |
| `@min-<name>` | `@container (width >= <breakpoint>)` |
| `@max-<name>` | `@container (width < <breakpoint>)` |
| `@sidebar/<name>` | `@container sidebar (min-width: <breakpoint>)` |
| `@sidebar/max-<name>` | `@container sidebar (width < <breakpoint>)` |

No breakpoint ships. Each name comes from the `@breakpoint` directive: `@breakpoint { sm: 40rem; }` makes `sm:`, `max-sm:` and `@sm:`. There's no separate container scale. The `min-[…]` and `max-[…]` forms need no token.

`max-` rules emit before `min-` rules, widest first for `max-` and narrowest first for `min-`, so a narrower rule wins over a wider one at the width they overlap. The length decides, not the spelling: `min-[700px]:` lands between `sm:` (40rem) and `md:` (48rem). A length with no fixed pixel value, such as `50vw` or `30ch`, sorts after the lengths that have one. Both width families outweigh the state variants: see [which variant decides the cascade](#which-variant-decides-the-cascade).

`min-[...]` and `max-[...]` accept only a number with one of these units: `px`, `em`, `rem`, `ch`, `vw`, `vh`, `svw`, `svh`, `dvw`, `dvh`, `cqw`, `cqh`. Percentages, `calc()` and negatives aren't accepted. There's no arbitrary container size. Instead of `@[600px]`, write `[@container(min-width:600px)]`.

### Media variants

| Variant | Condition |
| --- | --- |
| `dark` | `@media (prefers-color-scheme: dark)` |
| `light` | `@media (prefers-color-scheme: light)` |
| `portrait` | `@media (orientation: portrait)` |
| `landscape` | `@media (orientation: landscape)` |
| `print` | `@media print` |
| `motion-safe` | `@media (prefers-reduced-motion: no-preference)` |
| `motion-reduce` | `@media (prefers-reduced-motion: reduce)` |
| `contrast-more` | `@media (prefers-contrast: more)` |
| `contrast-less` | `@media (prefers-contrast: less)` |
| `forced-colors` | `@media (forced-colors: active)` |
| `inverted-colors` | `@media (inverted-colors: inverted)` |
| `pointer-fine` | `@media (pointer: fine)` |
| `pointer-coarse` | `@media (pointer: coarse)` |
| `pointer-none` | `@media (pointer: none)` |
| `any-pointer-fine` | `@media (any-pointer: fine)` |
| `any-pointer-coarse` | `@media (any-pointer: coarse)` |
| `any-pointer-none` | `@media (any-pointer: none)` |
| `noscript` | `@media (scripting: none)` |
| `starting` | `@starting-style` block inside the rule |

Dark mode uses the media query `prefers-color-scheme` by default. `@color dark { variant: … }` changes what `dark:` and `light:` compile to: `appearance` follows the `data-appearance` attribute the color tokens already follow, and `selector(".dark")` gives the class strategy a Tailwind project expects. See [theming.md](theming.md#choosing-a-strategy).

### Pseudo-elements

| Variant | Selector |
| --- | --- |
| `before` | `::before` |
| `after` | `::after` |
| `placeholder` | `::placeholder` |
| `file` | `::file-selector-button` |
| `marker` | `::marker` |
| `selection` | `::selection` |
| `first-line` | `::first-line` |
| `first-letter` | `::first-letter` |
| `backdrop` | `::backdrop` |
| `details-content` | `::details-content` |

### Attribute and relational variants

| Pattern | Selector |
| --- | --- |
| `data-open` | `[data-open]` |
| `data-[state=open]` | `[data-state=open]` |
| `aria-checked` | `[aria-checked="true"]` |
| `aria-[pressed=true]` | `[aria-pressed=true]` |
| `group-hover` | `.group:hover &` |
| `group-[sel]` | `.group:is(sel) &` |
| `group-[&.open]` | `.group.open &`. The `&` is the group element. |
| `peer-focus` | `.peer:focus ~ &` |
| `peer-[sel]` | `.peer:is(sel) ~ &` |
| `in-hover` | `:where(*:hover) &` |
| `in-[sel]` | `:where(sel) &` |
| `has-hover` | `&:has(:hover)` |
| `has-[sel]` | `&:has(sel)` |
| `not-hover` | `:not(:hover)` |
| `not-[sel]` | `:not(sel)` |
| `not-sm` | `@media not (min-width: <breakpoint>)` |
| `nth-3` | `:nth-child(3)` |
| `nth-[2n+1]` | `:nth-child(2n+1)` |
| `nth-last-[...]` | `:nth-last-child(...)` |
| `nth-of-type-[...]` | `:nth-of-type(...)` |
| `nth-last-of-type-[...]` | `:nth-last-of-type(...)` |
| `supports-[cond]` | `@supports (cond)` |

- The bracket of `data-[...]` holds what comes after `data-`. Write `data-[state=open]`, not `data-[data-state=open]`.
- `group-`, `peer-`, `in-`, `has-` and `not-` accept a variant that names a **state of an element**: a pseudo-class name, the [special selectors](#special-selectors) `open`, `inert`, `rtl` and `ltr`, a `data-` or `aria-` form, another relational variant or a `[...]` selector. `group-open:` is `.group:is([open], :popover-open, :open) &`.
- They don't accept a variant that names something else: `starting`, or `*` and `**`, whose `&` is a position in the tree rather than a state. Those report `[RI-1004]`. So does a media query or an `@supports` condition (`sm:`, `dark:`, `print:`, `supports-[…]`) under `group-`, `peer-`, `in-` and `has-`.
- They don't accept a pseudo-element, in either form. `not-before:`, `group-details-content:`, `has-[::before]:`, `in-[&::before]:` and `peer-[.x::before]:` report `[RI-1004]`, and so does one of these prefixes over a `@custom` variant whose selector holds `::`. A browser refuses `:not(::before)` and `.group::before .x`, and Tailwind refuses these spellings too. To style a pseudo-element under a state, put it last: `group-hover:before:block`.
- A `::` in a quoted string or after a backslash is text, so `group-[[data-x='a::b']]:` compiles. The single-colon `:before` isn't refused: `not-[:before]:` compiles to `:not(:before)`, and a browser drops the rule. See [Differences from Tailwind](utilities.md#differences-from-tailwind).
- `not-` is the one that takes a condition, and negates it: `not-sm:` is `@media not (min-width: 40rem)`, `not-print:` is `@media not print` and `not-supports-[display:grid]:` is `@supports not (display:grid)`. `not-dark:` works under the media strategy, and reports `[RI-1004]` under `appearance` or `selector(...)`.
- An `&` inside the bracket names the element the bracket describes, not the element being styled. Under `group-` and `peer-` that's the anchor: `group-[&.open]` is `.group.open &`. Under `has-`, `not-` and `in-`, which wrap rather than anchor, it's the universal selector: `has-[&_p]` is `&:has(* p)`, `not-[&>div]` is `&:not(* > div)`, `has-[.foo_&]` is `&:has(.foo *)` and `in-[&>div]` is `:where(* > div) &`. The universal is dropped where the part after it implies it: `has-[&.foo]` is `&:has(.foo)` and `in-[&.foo]` is `:where(.foo) &`. These are the selectors Tailwind emits. `group-has-` and `peer-has-` read their `has-…` part as a variant of its own, so they take the same brackets: `group-has-[&_p]` is `.group:has(* p) &`.
- A name after a `/` picks one group or peer out of several. The markup wears `group/item`, and `group-hover/item:underline` emits `.group\/item:hover .group-hover\/item\:underline`. The bracket form takes the name too: `group-[.open]/item:`. `peer/{name}` works the same way. See [utilities.md](utilities.md#marker-classes).
- `nth-[...]` accepts `odd`, `even` or an `An+B` expression. The `of <selector>` form isn't supported, so write `[&:nth-child(2n+1_of_.a)]:`. A bare number works on all 4 forms: `nth-3:`, `nth-last-3:`, `nth-of-type-3:`, `nth-last-of-type-3:`.
- An `&` in a `data-[…]` or `aria-[…]` value is part of the value and is written escaped: `data-[x=a&b]` is `[data-x=a\&b]`. Inside quotes it's left as written: `data-[x="a&b"]` is `[data-x="a&b"]`.

### Special selectors

| Variant | Selector (`&` is the element) |
| --- | --- |
| `inert` | `&:is([inert], [inert] *)` |
| `rtl` | `&:where(:dir(rtl), [dir="rtl"], [dir="rtl"] *)` |
| `ltr` | `&:where(:dir(ltr), [dir="ltr"], [dir="ltr"] *)` |
| `open` | `&:is([open], :popover-open, :open)` |
| `*` | `:is(& > *)`: direct children |
| `**` | `:is(& *)`: all descendants |

### Arbitrary variants

Wrap a selector or an at-rule in `[...]`:

- `[&_p]`: `&` becomes the element selector and `_` becomes a space. The result is `& p`.
- `[>div]`, `[+svg]`, `[~span]`: relative combinators.
- `[p]`, `[.active]`: a self match, emitted as `:is(p)`.
- `[@media(width>=600px)]`: an at-rule wrapper. Only `@media`, `@supports`, `@container` and `@layer` are allowed.
- An `&` inside a quoted string, or after a backslash, is text rather than the element: `[&[data-x='&']]` is `&[data-x='&']`.

The limit is 500 characters. Text with `{`, `}`, `;`, or a parenthesis, bracket or quote left open rejects the class.

## Variant order

Variants apply left to right:

- Selector parts concatenate in written order. `hover:before:flex` emits `:hover::before`, so put pseudo-elements last.
- At-rules nest with the leftmost variant outside. `sm:dark:flex` puts the `sm` media query around the `dark` media query.

One unknown variant drops the whole class and warns with `[RI-1004]`. The other classes aren't affected.

### Which variant decides the cascade

Where 2 classes with the same specificity both match, the later rule wins. A stack's place in the sheet is decided by its **heaviest** variant, not by how many it carries. The order, lightest first:

1. `*`, `**`, then each `not-*`, then each `group-*`, then each `peer-*`: the ones that retarget the match. Inside each of those 3, the order is the order of the variant it wraps, so `group-disabled:` follows `group-hover:` as `disabled:` follows `hover:`, and `group-[.sel]:` closes its block.
2. Pseudo-elements, from `first-letter` to `after`, then `first`, `last`, `only`, `odd`, `even`, then the `-of-type` forms.
3. State: `visited`, `open`, `checked`, `empty`, `hover`, `focus`, `active`, `disabled`, `inert`, then `in-*`, `has-*`, `aria-*`, `data-*`, `nth-*`, `supports-*`.
4. `motion-safe`, `motion-reduce`, `contrast-more`, `contrast-less`.
5. Breakpoints and `min-[…]` or `max-[…]`.
6. Container queries.
7. `portrait`, `landscape`, `ltr`, `rtl`, `dark`, `light`, `starting`, `print`, `forced-colors`, `pointer-*`, `noscript`.
8. `@custom` variants and arbitrary `[…]` ones.

So `sm:hover:p-4` is a `sm:` rule that also wants `:hover`: it sits with the other `sm:` rules, after the state-only rules and before `lg:` and `dark:`. Two stacks with the same heaviest variant are separated by their second heaviest, and `focus:hover:p-4` follows `focus:p-2` because it asks for what `focus:` asks for and more.

Each variant of a stack is compared, heaviest first, so `sm:dark:hover:first:` precedes `sm:dark:hover:last:` as `first:` precedes `last:`. A width condition orders by its length to the whole pixel, however long, so `min-[5000px]:` precedes `min-[6000px]:`.

The classes one `@apply` names sort in this order too, and so do the rules their stacks emit. Two `@apply` lines are 2 statements: each rule of the later line comes after the rules of the earlier one, whatever their variants. So `.x { @a hover:bg-a; @a active:bg-b; }` paints `bg-b` while pressed, and with the 2 lines swapped `bg-a` wins whenever the pointer is over it, pressed or not. Within a line this order decides. Across lines, the order you write them decides, in a stylesheet rule and a `@utility` body alike.

This order is Tailwind's, as v4.3.3 emits it, with one exception. Tailwind compares a width's *unit* before its number, so a `min-[700px]:` sorts before each rem-spelled breakpoint whatever the 2 lengths are, and a `min-[50em]:` before both. Rainbow Index converts px, em and rem to pixels and orders by the result, so `min-[700px]:` lands between `sm:` and `md:`. Where the units match, the 2 agree: `min-[44rem]:` sits between `sm:` and `md:` under both, and `max-[44rem]:` between `max-md:` and `max-sm:`.

Order isn't the whole cascade. A `group-*` or `peer-*` selector here carries one more class of specificity than Tailwind's: `.group:hover .x` against `.x:is(:where(.group):hover *)`. So where both match, `group-hover:p-1` beats `hover:p-2` here, and `hover:p-2` wins in Tailwind.

## Arbitrary values

Put any CSS value in brackets: `w-[37rem]`, `bg-[#1a73e8]`, `w-[calc(100%-2rem)]`.

- An underscore becomes a space, and `\_` stays a literal underscore. A real space is never legal: `bg-[url('a b')]` splits into 2 words and matches nothing, so the scanner drops it and warns with `[RI-1412]`. Write `bg-[url('a_b')]`. Inside `url()` the decoding still applies, so a file name with an underscore needs the escape: `bg-[url(/img/hero\_bg.png)]`. Tailwind leaves `url()` alone: see [differences from Tailwind](utilities.md#differences-from-tailwind).
- A custom property name keeps its underscores: `p-(--my_pad)` reads `var(--my_pad)`, and so does `w-[var(--my_pad)]`.
- Math operators inside `calc()` and its family get spaces back: `w-[calc(100%-2rem)]` emits `calc(100% - 2rem)`.
- The limit is 500 characters.
- A value that names nothing rejects the class, in either spelling: `text-[]`, `text-()`, `bg-(--)` and `p-[color:]` emit no rule and `ri()` claims nothing for them. `bg-[--]` and `bg-[_]` aren't empty: in the bracket spelling `--` is a value and `_` decodes to a space.
- A value holding `;`, `{` or `}`, which end a declaration or a rule, is refused rather than stripped. The class emits nothing, in a bracket value, the `(--x,fallback)` shorthand and an arbitrary property alike, quoted or not, and so does a fullwidth or small form of one (`；`, `｛`). `[RI-1002]` reports it where you [named the class yourself](#error-behavior).
- A value holding an at-rule keyword (`@import`, `@charset`, `@media`, any `@` that opens a name) is refused the same way, because it starts a rule of its own: `bg-[@import_url(x.css)]` emits nothing. Inside a quoted string or an unquoted `url()` an `@` is text, so `content-['@import']` and `bg-[url(/img/@2x.png)]` are values.
- Other unsafe text is stripped: `expression(`, CSS escapes and script URLs. If nothing safe remains, the class is dropped.

A type hint steers an ambiguous value: `border-[length:1rem]` forces the width and `border-[color:var(--x)]` forces the color. The valid hints are `length`, `color`, `url`, `image`, `number`, `percentage`, `angle`, `time`, `position`, `family-name`, `line-width` and `any`.

- `color` forces the color, so it rejects the class on a root that has no color to read: `p-[color:var(--x)]` and `rounded-[color:var(--x)]` emit no rule and `ri()` claims nothing for them.
- Each other hint forces the family's own value.
- A hint the list doesn't name compiles to nothing, on each family and in each spelling: `border-[foo:bar]`, `p-[foo:bar]`, `bg-[foo:bar]`, `border-(foo:--x)` and `border-[foo:bar]/7` emit no rule, and `ri()` claims nothing for them. A hint is whatever stands in front of the value's first colon, so `border-[FOO:bar]`, `p-[1:2]`, `bg-[--x:1px]` and `bg-[:bar]` name no type either. `[RI-1002]` names the hint where you [named the class yourself](#error-behavior).

Tailwind compiles all of those. It strips a prefix it recognizes as a hint (`border-[foo:bar]` is `border-color: bar`) and keeps one it doesn't (`border-[FOO:bar]` is `border-color: FOO:bar`, `p-[1:2]` is `padding: 1:2`). See [differences from Tailwind](utilities.md#differences-from-tailwind). Keep to the list.

### A value or a color

Several families take either a value of their own or a color, and without a hint the value's own type decides, as it does in Tailwind. A bare `var()` isn't a type, so an untyped custom property is the color: `text-(--x)` is a text color, `from-(--x)` a stop color and `ring-(--x)` a ring color. So is a value CSS reads as a color: a hex, a color function or a CSS color name, `currentcolor` and the system colors included.

| Family | Its own value | The types that are that value |
| --- | --- | --- |
| `border` and its sides | width | a length, a number, or `thin`, `medium` or `thick` |
| `outline`, `stroke` | width | a length, a number or a percentage |
| `decoration` | thickness | a length, a number or a percentage |
| `text` | font size | a length or a percentage |
| `from`, `via`, `to` | stop position | a length or a percentage |
| `ring`, `inset-ring`, `ring-offset` | ring width | a length |

So `text-[20px]` is a font size and `text-[red]` a color. `from-[50%]` is a stop position and `from-[red]` a stop color. `ring-[2px]` is a ring width, while `ring-[50%]` and `ring-[0]` are ring colors, because neither is a length. `border-[red]`, `border-[url(/a.png)]` and `border-[1px_solid_red]` are colors for the same reason. Write the hint to say which you meant: `text-(length:--x)`, `from-(percentage:--x)`, `ring-(length:--x)`.

`decoration` differs from Tailwind in one place: it also takes a bare number, so `decoration-[2]` sets the thickness where Tailwind sets the color. That's the reading `decoration-2` already has.

The shadow families (`shadow`, `inset-shadow`, `text-shadow`, `drop-shadow`) work another way. Their own value is a whole shadow, which has no single type, so what reads as a color is the color and the rest is the shadow: `shadow-[red]` tints the shadow, and `shadow-[0_0_2px_red]` is one.

Because `text-(--x)` is a color, a `/modifier` on it is an alpha, not a line height: `text-(--x)/50` mixes 50% alpha, as `text-[var(--x)]/50` does. `text-(length:--x)/7` keeps the line-height reading.

## Arbitrary properties

Set any property directly: `[color:red]`, `[--my-var:value]`, `[-webkit-box-decoration-break:clone]`.

A value with `;`, `{`, `}` or an at-rule keyword rejects the whole class. Variants and `!` compose with this form: `hover:[--ring-color:red]!`. A `/modifier` doesn't: `[color:red]/50` emits nothing.

## CSS-variable shorthand

`bg-(--brand-color)` emits `background-color: var(--brand-color)`.

- Fallback: `bg-(--x,red)` emits `var(--x,red)`.
- Type hint: `bg-(color:--my-color)`.
- A modifier follows the shorthand: `bg-(--brand)/50` and `border-(--c)/25` mix the alpha in, as the bracket spelling does.
- Underscores in the property name are kept, not decoded: `p-(--my_pad)`.

## Negative values

A leading `-` negates the value: `-mt-4` emits `margin-block-start: calc(4 * var(--spacing) * -1)`.

Only a root with a negative meaning accepts the sign. Those are margin, inset and its sides (`top`, `right`, `bottom`, `left`, `start`, `end`, `inset-x` and the rest), scroll margin, `space-x` and `space-y`, `translate`, `rotate`, `scale` and `skew` with their axes, `z`, `order`, the grid line roots `col`, `col-start`, `col-end` and their row twins, `indent`, `tracking`, `hue-rotate`, `backdrop-hue-rotate`, `bg-linear`, `bg-conic`, `mask-linear`, `mask-conic`, `outline-offset`, `underline-offset`, and the enter and exit pairs `spin-in` and `spin-out`, `zoom-in` and `zoom-out`. A fluid form negates like its base: `-m-fluid-4` is a negative margin.

A class on any other root emits nothing under a `-`, including `-p-4`, `-gap-4` and `-flex`. So does a value with no negative reading on a root that accepts the sign: `-m-auto`, `-z-auto`, `-translate-3d`.

## Important

A trailing `!` adds `!important` to the class's declarations: `p-4!`. The `!` goes after the modifier: `hover:bg-brand-500/50!`. A leading `!` isn't valid syntax and produces no rule.

## Alpha modifiers

On a color utility, `/value` sets the alpha:

```html
<div class="bg-brand-500/50 text-ink/[0.55] border-brand-200/(--o)"></div>
```

- `bg-brand-500/50` emits `color-mix(in oklab, var(--color-brand-500) 50%, transparent)`.
- A bracket number of 1 or less is a fraction: `/[0.5]` is 50%. A larger number is a percentage. The spelling doesn't matter: `/[.5]`, `/[0.50]` and `/[50.0%]` are all 50%, and `/[1.0]` is the plain color.
- A bare modifier may write the percent out: `/50%` is `/50`.
- Values clamp to the range 0 to 100. An alpha of 100 emits the plain color.
- Named alpha tokens come from the `@opacity` directive. The default theme has none.
- A modifier that names no alpha produces **no rule**: `/50x` and `/abc` emit nothing, rather than the color at full opacity. Tailwind is the same.

On a shadow size, `/value` sets the shadow's own alpha. The sizes need `@shadow`, or the preset for the 3 families that read no token:

```html
<div class="shadow-md/20 text-shadow-lg/50 drop-shadow-md/25 inset-shadow-sm/50"></div>
```

- The alpha **replaces** the one baked into the size, where a color's modifier multiplies into it: `shadow-md` is 10% black, and `shadow-md/20` is 20% black, not 2%. So `/100` isn't the plain value here: it's the size's color at full strength.
- It reaches a color class beside it: `shadow-md/20 shadow-red-500` is red at 20%, as it is in Tailwind.
- With **both** alphas written, they **multiply**: `shadow-md/20 shadow-red-500/50` is red at 10%, here and in Tailwind.
- An arbitrary shadow takes one as well: `shadow-[0_2px_4px_red]/50`.
- Bare `shadow` takes one too, on the `--DEFAULT` your `@shadow` sets: `shadow/20`. It's the only bare form of a token scale that does: `rounded` and `blur` take a `--DEFAULT` as well, and a length has no alpha to replace.
- A bare *custom* utility whose body carries a color slot takes one the same way. With the Tailwind preset loaded, `drop-shadow/40` is the preset's own bare `@utility drop-shadow` at 40%.
- A ring takes none, because its value is a width: `ring-2/20` emits nothing.
- `shadow-none/50` and `shadow-initial/50` emit nothing too, because neither carries a color for an alpha to reach.

On a custom utility, what `/alpha` does depends on which color slot the body reads:

- `--ri-shadow-color`, `--ri-inset-shadow-color`, `--ri-text-shadow-color` and `--ri-drop-shadow-color` are the 4 that multiply, and the preset's own sizes read them. The alpha lands on the slot's fallback, so a color class in that family multiplies as above: `text-shadow-lg/50 text-shadow-red-500/40` is red at 20%.
- A slot of your own has nothing reading an alpha for it, so the alpha lands on the whole `var()` and **replaces** what the slot resolved to. With `@utility glow { box-shadow: 0 0 8px var(--my-glow-color, red) }` and `@utility glow-green { --my-glow-color: green }`, `glow/50` is red at 50% and `glow/50 glow-green` is green at 50%.
- A body with no color slot takes no modifier: `card/50` emits nothing.

## Error behavior

A bad class doesn't stop the compile:

- An unknown utility is dropped without a warning. Inside `@apply` it warns with `[RI-1005]`.
- An unknown variant drops the class with warning `[RI-1004]`. So does a malformed one: `group-*:p-1`, `group-hover/:flex`, `has-[[data-x]:flex`. What stands before a colon outside every bracket is a variant, and a bracket that never closes holds no colon.
- An arbitrary value that can't resolve drops the class. `[RI-1002]` reports it only where you named the class yourself: in `@apply`, in `@source inline(...)` or in the `classNames` option of `compileProject`. A scan reads whole files, comments and strings included, so a scanned class is dropped without a warning. The `[RI-1002]` for a malformed value also stays quiet for bracket text that reads as JavaScript, such as `a=b` or `i+1`.

To check a class the compiler stayed quiet about, run `rainbowindex scan` or use the editor API: see [cli.md](cli.md) and [editor-api.md](editor-api.md).

## Diagnostic codes on this page

| Code | Meaning |
| --- | --- |
| `RI-1002` | An arbitrary utility didn't resolve. |
| `RI-1004` | Unknown variant. The class was dropped. |
| `RI-1005` | An unknown utility in `@apply`, such as the `hover:` a brace group leaves before its `{`. It was skipped. |
| `RI-1407` | Variant-group input above 500,000 characters. |
| `RI-1408` | Variant-group expansion exceeds the 100,000 character growth limit. The group was dropped. |
| `RI-1409` | Variant-group brace depth above 32. The group was dropped. |
| `RI-1412` | Whitespace inside an arbitrary value. The class was dropped. |
| `RI-1413` | A brace group in a class list. No rule was emitted for it. |
| `RI-1504` | `font-<number>` names a weight no loaded `@font` face provides. |

The full table is in [diagnostics.md](diagnostics.md).
