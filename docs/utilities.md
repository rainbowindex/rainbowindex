# Utility reference

This page lists every utility family by category, so you can look up the class you need and the values it takes. The grammar around a class (variants, arbitrary values, alpha modifiers and the `!` suffix) is in [class-syntax.md](class-syntax.md).

```html
<div class="flex items-center gap-4 p-4 rounded-full bg-black text-white"></div>
```

These rules apply across the page:

- **Directional utilities emit CSS logical properties.** `pl-4` emits `padding-inline-start`, `border-t` emits `border-block-start-width` and `top-0` emits `inset-block-start`. Margin, scroll margin, scroll padding and radius work the same way. Add the `-physical-` infix for the physical property: `pl-physical-4` emits `padding-left`. `text-left`, `float-left`, `clear-left` and `origin-left` stay physical, and `text-start`, `float-start` and `clear-start` are the logical spellings.
- **Numeric spacing values multiply the spacing base.** `p-4` emits `calc(4 * var(--spacing))`. The default base is `0.25rem`. Decimals accept `.` or `_`: `p-1.5` and `p-1_5` are equal. `px` means `1px`.
- **A number is written the way CSS writes one:** digits, with an optional `.` or `_` decimal. `rotate-1e2`, `scale-Infinity`, `skew-x-0x10` and `from-1e2%` aren't numbers, so they emit nothing, and neither does a percentage with no digits, such as `mask-t-from-%`.
- **No named scale ships but the elevation shadows.** Radii, text sizes, leading, tracking, breakpoints, weights, easing, blur and animations are empty until a directive names them, and so is every shadow but `shadow-px`, `shadow-1` to `shadow-7` and the 2 inset steps: see [theming.md](theming.md). A class below that reads a named token resolves to nothing until you define it. The keyword and arbitrary forms work without one. Each named token is also a variable your own CSS can read, such as `var(--weight-bold)`: see [theming.md](theming.md#scale-directives). For Tailwind v4's names in one line, add `@import "rainbowindex/tailwind.css";` after the package import: see [getting-started.md](getting-started.md#start-from-tailwinds-names).

## Spacing

| Family | Roots | Values |
| --- | --- | --- |
| Padding | `p`, `px`, `py`, `pt`, `pb`, `pl`, `pr`, `ps`, `pe`, `pbs`, `pbe` | Spacing scale, `px`, `0`, arbitrary, `(--var)`. No `auto`. No negatives. `p-full` emits `100%` with warning `[RI-1018]`. |
| Margin | `m`, `mx`, `my`, `mt`, `mb`, `ml`, `mr`, `ms`, `me`, `mbs`, `mbe` | Same as padding, plus `auto` and negatives. |
| Gap | `gap`, `gap-x`, `gap-y` | Spacing scale, arbitrary. No `auto`. No negatives. |
| Space between | `space-x`, `space-y`, `space-x-reverse`, `space-y-reverse` | Spacing scale, arbitrary, negatives. Applies to `:where(& > :not(:last-child))`, which adds no specificity, so a utility on the child still wins. |
| Inset | `inset`, `inset-x`, `inset-y`, `inset-s`, `inset-e`, `inset-bs`, `inset-be`, `top`, `bottom`, `left`, `right`, `start`, `end` | Spacing scale, `auto`, `full`, fractions such as `inset-1/2`, negatives, arbitrary. |
| Scroll margin | `scroll-m` and its directional forms | Spacing scale, negatives, arbitrary. No `auto` and no `full`: `scroll-margin` takes lengths only. |
| Scroll padding | `scroll-p` and its directional forms | Spacing scale, arbitrary. No `auto`. No negatives. |
| Fluid spacing | A padding, margin, gap or inset root plus `-fluid-`: `p-fluid-4`, `gap-fluid-4` | A `clamp()` ramp across the `@fluid` viewport range. See [theming.md](theming.md). |
| Fluid spacing pair | `p-fluid-4/8`, `gap-fluid-0/6`, `p-fluid-[0.5rem]/(--x)` | Both endpoints stated: from the first to the second across the range. A descending pair shrinks as the viewport grows. Steps, arbitrary lengths and `(--var)` mix. |
| Fluid range scope | `fluid-{name}` | Points the fluid utilities on the element and its descendants at the named `@fluid` range. |

## Sizing

| Family | Roots | Values |
| --- | --- | --- |
| Width and height | `w-`, `h-`, `size-` | Spacing scale, fractions up to `11/12`, `auto`, `full`, `screen`, `svw`, `lvw`, `dvw`, `svh`, `lvh`, `dvh`, `min`, `max`, `fit`, arbitrary, plus the container ladder `3xs` to `7xl` on `w-` only. `h-screen` emits `100vh`. `h-lh` emits `1lh`. |
| Logical sizing | `inline-`, `block-` | `inline-` takes the values of `w-`. `block-` takes the values of `h-`: `block-screen` emits `100vh`, and `block-lh` emits `1lh`. Bare `inline` and `block` stay display utilities. |
| Constraints | `min-w-`, `max-w-`, `min-h-`, `max-h-`, `min-inline-`, `max-inline-`, `min-block-`, `max-block-` | The inline axis adds the container ladder `3xs` to `7xl` (16rem to 80rem), and `max-w` also has `prose` (65ch). The block axis doesn't. `auto` is on the `min-` roots only, because `max-width: auto` isn't valid CSS. |

## Typography

No type scale ships. `text-{size}`, `leading-{name}` and `tracking-{name}` resolve only for tokens that `@text`, `@leading` and `@tracking` define. The other value forms below work without them.

| Family | Form | Values |
| --- | --- | --- |
| Font size | `text-{size}` | `@text` tokens. Each size also sets the line height. An arbitrary size is a length or a percentage: `text-[18px]`, `text-[50%]`, `text-(length:--fs)`. Any other arbitrary value is a text color: `text-[red]`, `text-(--x)`. See [a value or a color](class-syntax.md#a-value-or-a-color). |
| Line-height modifier | `text-lg/6`, `text-lg/tight`, `text-lg/[1.5]`, `text-lg/(--lh)` | The `leading-*` values except `px`: a bare number (a spacing multiple), `@leading` tokens, arbitrary, `(--var)`. A modifier that resolves to nothing makes the whole class invalid. It doesn't fall back to the size's own line height. |
| Fluid type | `text-fluid-{size}` | A `clamp()` from one step below up to the size. Display sizes from `4xl` up interpolate from 2 steps below. |
| Fluid type pair | `text-fluid-sm/3xl` | Both sizes stated: from the first to the second across the `@fluid` range. The last size sets the line height. A trailing segment that isn't a size is the line-height modifier: `text-fluid-lg/7`, `text-fluid-sm/3xl/tight`. |
| Font family | `font-{name}` | `sans`, `serif`, `mono`, plus `@font` slots. An arbitrary value is read as Tailwind reads it. A list of names is the family (`font-[Open_Sans]`, `font-["Open_Sans"]`, `font-[Open_Sans,sans-serif]`) unless a name starts with a digit or they're all `var()`. A number, a math function (`calc()`, `min()` and the rest) and a value starting with `var(` are the weight. `font-[family-name:…]` forces the family, and any other hint forces the weight. |
| Font weight | `font-{weight}` | Names from `@weight`, or a number from 1 to 1000: `font-500`, `font-617`. A number that no loaded font provides warns with `[RI-1504]`, and so does one that the family in the same `@apply` list lacks. `font-[850]` also works. |
| Font features | `font-features-[...]` | `font-feature-settings`. |
| Font stretch | `font-stretch-{value}` | One of 9 keywords, a number, a percentage or arbitrary. |
| Leading | `leading-{value}` | `@leading` tokens, `px`, arbitrary. |
| Tracking | `tracking-{value}` | `@tracking` tokens, arbitrary. |
| Alignment | `text-left`, `text-center`, `text-right`, `text-justify`, `text-start`, `text-end` | Static. |
| Wrap | `text-wrap`, `text-nowrap`, `text-balance`, `text-pretty` | Static. |
| Transform | `uppercase`, `lowercase`, `capitalize`, `normal-case` | Static. |
| Overflow | `truncate`, `text-clip`, `text-ellipsis`, `line-clamp-{n|none|[v]}` | Static and numeric. |
| Decoration | `underline`, `overline`, `line-through`, `no-underline`, `decoration-{style}`, `decoration-{n}`, `decoration-{color}`, `underline-offset-{value}` | Numbers set the thickness. Colors set `text-decoration-color`. |
| Whitespace and breaks | `whitespace-*`, `break-*`, `wrap-*`, `hyphens-*` | Static sets. |
| Numeric figures | `tabular-nums`, `lining-nums`, `oldstyle-nums`, `ordinal`, `slashed-zero`, `proportional-nums`, `diagonal-fractions`, `stacked-fractions`, `normal-nums` | Composable. |
| Other | `italic`, `not-italic`, `antialiased`, `subpixel-antialiased`, `align-*`, `list-*`, `indent-{n}`, `tab-{n}`, `content-none`, `content-['...']` | Static, numeric or arbitrary. |

## Color

| Family | Roots | Notes |
| --- | --- | --- |
| Color setters | `text-`, `bg-`, `border-` (with logical sides), `outline-`, `accent-`, `caret-`, `fill-`, `stroke-`, `decoration-`, `divide-`, `placeholder-` | Values: theme colors, stops such as `brand-500`, `transparent`, `current`, `inherit`, `black`, `white`, arbitrary, `(--var)`. An alpha modifier works on all of them except the CSS-wide keywords (`inherit`, `initial`, `unset`, `revert`, `revert-layer`): a value that's one *is* the keyword, so `bg-inherit/50` has no reading and emits nothing. `divide-` colors the children and `placeholder-` colors `::placeholder`. Both are scoped, so neither conflicts with `border-` or `text-`. |
| Gradients | `bg-linear-to-{dir}`, `bg-linear-{angle}`, `bg-conic-*`, `bg-radial-*` | An interpolation modifier follows a slash: `bg-linear-to-r/oklch`, or `bg-linear-45/[in_hsl_longer_hue]` for any method. A bracket that doesn't read as written, such as `bg-linear-45/[in_(]`, makes the class emit nothing rather than emit the gradient without it. |
| Gradient stops | `from-`, `via-`, `to-` | A color, or a position: `from-50%`, `from-[20px]`, `from-(percentage:--p)`. An arbitrary value is the position only when it's a length or a percentage, so `from-(--x)` and `from-[red]` are stop colors. `via-none` returns to 2 stops. |
| Background keywords | `bg-cover`, `bg-contain`, `bg-auto`, positions, repeats, `bg-fixed`, `bg-local`, `bg-scroll`, `bg-clip-*`, `bg-origin-*`, `bg-blend-*`, `bg-none` | A theme color with the same name wins over the keyword. |
| Background images | `bg-[url(...)]`, `bg-(image:--v)`, `bg-position-[v]`, `bg-size-[v]` | Arbitrary only. |

Color stops such as `brand-500` exist only for generative colors and their aliases. An explicit color has no stops. See [theming.md](theming.md).

## Layout

- Display: `block`, `inline-block`, `inline`, `flex`, `inline-flex`, `grid`, `inline-grid`, `contents`, `hidden`, `table` and the `table-*` set, `flow-root`, `list-item`.
- Position: `static`, `relative`, `absolute`, `fixed`, `sticky`.
- Flex: `flex-row`, `flex-col` and reverses, wrap control, `flex-auto`, `flex-initial`, `flex-none`, `flex-{n}`, `flex-{n/m}`, `grow-*`, `shrink-*`, `basis-*`. `basis-*` and `flex-*` compute any fraction. `basis-*` also takes the whole spacing grammar, `basis-px` included, and the container ladder `3xs` to `7xl`.
- Grid: `grid-cols-{n|none|subgrid|[v]}`, `grid-rows-*`, `grid-flow-*`, `col-span-*`, `col-start-*`, `col-end-*`, `col-{n}`, the same for rows, `auto-cols-*`, `auto-rows-*`.
- Alignment: `items-*`, `justify-*`, `justify-items-*`, `justify-self-*`, `content-*`, `self-*`, `place-*`, plus `-safe` forms such as `items-center-safe`.
- Order: `order-{first|last|none|n|[v]}`, negatable.
- Overflow and visibility: `overflow-*`, `overscroll-*`, `visible`, `invisible`, `collapse`.
- Stacking: `z-{n|auto|[v]}`. There's no default z scale. Numbers emit as written. Named tokens come from `@z`.
- Shape: `aspect-{auto|square|video|16/9|[v]}`, `columns-*`, `object-*` with corner names such as `object-top-left`.
- Interactivity: `cursor-*`, `pointer-events-*`, `select-*`, `touch-*`, `resize-*`, `appearance-*`, `field-sizing-*`, `scheme-*`, `forced-color-adjust-*`, `will-change-{auto|scroll|contents|transform|[v]}`.
- Scroll: `scroll-auto`, `scroll-smooth`, the `snap-*` set, `scrollbar-{auto|thin|none}`, `scrollbar-gutter-*`, and the composable pair `scrollbar-thumb-{color}` and `scrollbar-track-{color}`.
- Tables: `border-collapse`, `border-separate`, `table-auto`, `table-fixed`, `caption-*`, `border-spacing-*`.
- Fragmentation: `break-before-*`, `break-after-*`, `break-inside-*`.
- Screen readers: `sr-only`, `not-sr-only`.
- Containment: `contain-*`, `isolate`, `isolation-auto`, `box-border`, `box-content`, `box-decoration-*`, `float-*`, `clear-*` with logical `start` and `end`.
- Container queries: `@container`, `@container-normal`, `@container/{name}`.
- Anchor positioning: `@anchor/{name}` sets `anchor-name`. `@anchor-to/{name}` sets `position-anchor`. `position-area-*` and `anchor-scope-*` complete the set.

## Borders

| Family | Values |
| --- | --- |
| Width | `border`, `border-{0|2|4|8|n|[v]}`, sides `border-{t|b|l|r|s|e|bs|be|x|y}`. A bare side is 1px. Sides emit logical properties. |
| Style | `border-{solid|dashed|dotted|double|hidden|none}`. |
| Radius | `rounded-{n}` (`calc(n * var(--spacing) * var(--ri-rounded-scale, 1))`), `rounded-none`, `rounded-full`, arbitrary, plus named radii from `@rounded`. Sides and corners take logical names: `rounded-t-4`, `rounded-ss-2`. Bare `rounded`, and a bare side or corner such as `rounded-t` and `rounded-tl`, read the `DEFAULT` token, as `shadow` and `blur` do, and resolve to nothing until `@rounded { --DEFAULT: …; }` names one. |
| Radius scale | `rounded-scale-{n|none|[v]}` sets `--ri-rounded-scale` on the element. |
| Corner shape | `corner-{round|scoop|bevel|notch|square|squircle}`, `corner-[superellipse(2)]`. |
| Dividers | `divide-x`, `divide-y` with widths, `divide-{style}`, `divide-{color}`, reverse forms. Applies to `:where(& > :not(:last-child))`, which adds no specificity, so a utility on the child still wins. |
| Outline | `outline`, `outline-{n}`, styles, `outline-none` (style none), `outline-hidden` (invisible 2px outline for forced-color modes), `outline-offset-{n}`, `outline-{color}`. A width draws in the style `outline-{style}` set: the rule emits `outline-style: var(--ri-outline-style, solid)`, so an outline with no style class is solid. |

## Effects

**Shadows and rings** compose. Each family writes its own slot variable, and one `box-shadow` combines them, so a ring doesn't erase a shadow.

`shadow-{color}` tints the shadow beside it: `shadow-md shadow-red-500`. The cost is that a size utility emits the shadow's value rather than `var(--shadow-md)`, so the `--shadow-*` token reaches `:root` only when your own CSS references it. Tailwind does the same.

The [elevation shadows](theming.md#elevation-shadows) ship: `shadow-px`, `shadow-1` to `shadow-7`, `shadow-1-inset` and `shadow-2-inset`, each 1 value that follows light and dark. Any other named size, such as `shadow-md`, works only after `@shadow { md: …; }` defines it. `shadow-none`, `shadow-{color}` and `shadow-[v]` work with no token.

- `shadow-none`, `shadow-{color}`, `shadow-initial`, `shadow-[v]`, plus `shadow` and `shadow-{name}` for your own `@shadow` tokens. Bare `shadow` reads the bare key, `@shadow { --DEFAULT: …; }`.
- `inset-shadow-none`, `inset-shadow-{color}`, `inset-shadow-initial`, `inset-shadow-[v]`.
- `ring` (1px), `ring-{n}`, `ring-{color}`, `inset-ring-*`, `ring-offset-*`. The default ring color is `currentColor`. An arbitrary ring width has to be a length: `ring-[3px]`, `ring-(length:--w)`. Anything else is the ring color, `ring-(--c)` and `ring-[red]` included.
- `text-shadow-none`, `text-shadow-{color}`, `text-shadow-initial`, `text-shadow-[v]`.

`*-initial` unsets the family's color variable so the shadow value's own color applies again, as in `shadow-red-500 dark:shadow-initial`. It's a reset on those 3 families only, which is where Tailwind has it.

A size takes a `/alpha`, in all 4 families: `shadow-md/20`, `inset-shadow-sm/50`, `text-shadow-lg/50`, `drop-shadow-md/25`, and the arbitrary spelling `shadow-[0_2px_4px_red]/50`. A ring takes no modifier, because its value is a width. See [alpha modifiers](class-syntax.md#alpha-modifiers).

The `inset-shadow-*`, `text-shadow-*` and `drop-shadow-*` families read no theme namespace, so no token block can name their sizes. The preset supplies Tailwind's sizes for them as `@utility` definitions, and you can write your own the same way.

**Filters** compose the same way:

- `blur-{none|[v]}`, plus names from `@blur`. Bare `blur` reads the bare key, `@blur { --DEFAULT: …; }`.
- `brightness-*`, `contrast-*`, `saturate-*`, `grayscale`, `invert`, `sepia`, `hue-rotate-*`, `drop-shadow-{none|color|[v]}`, `filter-none`, `filter-[v]`. `blur-none`, `backdrop-blur-none` and `drop-shadow-none` clear their own slot (`--ri-blur: initial`) and leave the rest of the chain standing. `filter-none` drops the whole chain.
- Bare `filter` and `backdrop-filter` turn the chain on without adding to it, so a migrated `filter blur-sm grayscale` works.
- The full `backdrop-*` mirror set, plus `backdrop-opacity-*`.

**Transitions**: `transition`, `transition-{all|colors|opacity|shadow|transform|none|[v]}`, `transition-{normal|discrete}`.

- `duration-{n}` and `delay-{n}` time the transition and only the transition, as they do in Tailwind. `animate-duration-{n}` and `animate-delay-{n}` time an animation.
- `ease-{linear|[v]}`, plus names from `@ease`.
- To time one property apart from another, read a `@duration` or `@ease` token as a variable: `transition: opacity var(--duration-fast) var(--ease-standard)`. See [theming.md](theming.md#scale-directives).
- `opacity-{n}` emits a percentage: `opacity-50` emits `opacity: 50%`.

**Transforms** emit the individual properties:

- `translate-*`, `translate-x/y-*`, negatable, taking spacing steps, `px`, `full` or a fraction (`translate-x-1/3`). `translate-z-*` takes lengths only, because a percentage there is invalid against its registered `<length>` syntax. `translate-none`, `translate-3d`.
- `rotate-{n}`, `rotate-x/y/z-*`, `rotate-none`.
- `scale-{n}`, `scale-x/y/z-*`, `scale-3d`, `scale-none`.
- `skew-{n}`, `skew-x/y-{n}`.
- `transform` and `transform-{none|gpu|cpu|flat|3d|content|border|fill|stroke|view}`, `origin-*`, `perspective-*`, `perspective-origin-*`. Bare `transform` is the same declaration as `transform-cpu`, as it is in Tailwind: it reads the rotate and skew slots and sets none of them, so on its own it computes to `none`.
- `backface-hidden`, `backface-visible`.
- `zoom-{n|[v]}` emits the CSS `zoom` property.

**Masks**: the composable `mask-*` system.

- Statics: composite, clip, mode, origin, position, repeat, size and type.
- Gradient families: `mask-linear-*`, `mask-conic-*`, `mask-radial-*`.
- Edge fades `mask-{t|r|b|l}-from/to-*`, axis fades `mask-x/y-from/to-*`, and `mask-none`.

Each gradient family and each edge draws its own layer, and the layers intersect: one `mask-image` lists all 7 and `mask-composite: intersect` combines them, so a top fade and a linear gradient both apply. `mask-{add|subtract|intersect|exclude}` overrides that composite.

**Blend**: `mix-blend-{mode}` with 18 modes.

## Animations

- `animate-none` and `animate-[v]`, plus names from `@animate`.
- Enter and exit: `animate-in`, `animate-out`, with `fade-in-{n}`, `fade-out-{n}`, `zoom-in-{n}`, `zoom-out-{n}`, `spin-in-{n}`, `spin-out-{n}`, `blur-in-{n}`, `blur-out-{n}`, `slide-in-from-{top|bottom|left|right}-{n}`, `slide-out-to-*`.
- Timing: `animate-duration-{n}`, `animate-delay-{n}`, `animate-ease-{token}`, `animate-{infinite|once|twice}`, `animate-fill-*`, direction statics, `animate-{running|paused}`.

```html
<div class="animate-in fade-in-50 zoom-in-95 slide-in-from-top-4 animate-duration-300"></div>
```

## SVG

- `fill-{color|none}`, `stroke-{color|none}`, `stroke-{n}` for the width. Decimals work: `stroke-1.5`.
- `stroke-cap-{butt|round|square}`, `stroke-join-{arcs|bevel|miter|miter-clip|round}`.
- `stroke-dash-{none|dotted|dashed|long|dense|loose|dot-dash|[v]}`, `stroke-offset-{n}`, `stroke-miter-{n}`.
- `stroke-opacity-{0..100|[v]}`. `stroke-opacity-50` emits `0.5`.
- `paint-{normal|stroke|fill|markers}` and the combined `paint-order` forms.
- `vector-{none|non-scaling-stroke|non-scaling-size|non-rotation|fixed-position}`.

## Marker classes

`group`, `peer` and their named forms `group/{name}` and `peer/{name}` are classes the markup wears so a relational variant has something to anchor on. They emit no CSS of their own (`group-hover:underline` is what produces a rule), but they're valid classes, so an editor or lint rule won't flag them.

Define `@utility group { … }` yourself and it overrides the marker and emits your rule instead. `[RI-1032]` doesn't fire for that, because no generator resolves a marker.

```html
<div class="group/item">
	<span class="group-hover/item:underline">…</span>
</div>
```

## Differences from Tailwind

The utility families match. These 20 behaviors don't. The list comes from comparing both compilers on 2026-10-30, against Tailwind v4.3.3. It isn't a guarantee of completeness: a difference found and left off it is a bug in this page.

- **Directional utilities emit CSS logical properties.** `pl-4` is `padding-inline-start`, not `padding-left`, and `rounded-t` sets the block-start corners. Identical in LTR, correct in RTL. Add the `-physical-` infix when you need the physical property.
- **No named scale ships but the elevation shadows.** `text-lg`, `shadow-md`, `rounded-lg`, `sm:` and the rest resolve only after a directive names them, or after `@import "rainbowindex/tailwind.css";`. `shadow-px` and `shadow-1` to `shadow-7` are Rainbow Index's own, and Tailwind has none of them.
- **`dark:` and the color tokens can follow different things.** `dark:` compiles to `prefers-color-scheme` by default, as it does in Tailwind, while color tokens flip through `light-dark()` and `html[data-appearance]`. `@color dark { variant: appearance | selector("<sel>") }` switches `dark:`, and `selector(".dark")` gives the class-based strategy. See [theming.md](theming.md).
- **A leading `!` emits nothing.** Tailwind accepts `!p-4` and `hover:!p-4`. Write `p-4!` and `hover:p-4!`.
- **A named container query puts the name first.** Write `@sidebar/sm:`. Tailwind's `@sm/sidebar:` reports `[RI-1004]`.
- **Container variants read `@breakpoint`.** Tailwind has a separate container scale, where `@sm:` is 24rem. Here `@sm:` is whatever `@breakpoint` says, which is 40rem under the preset, and the class still resolves, so `rainbowindex migrate tailwind` can't flag it. `@3xs:`, `@2xs:`, `@xs:` and `@3xl:` to `@7xl:` report `[RI-1004]` until you declare them.
- **`hover:` has no `@media (hover: hover)` around it.** The rule is a plain `:hover`, so it also applies on a device whose primary input can't hover, where Tailwind's doesn't. The same goes for `group-hover:`, `peer-hover:`, `in-hover:`, `has-hover:` and `not-hover:`. Write `[@media(hover:hover)]:hover:underline` when you want the query.
- **`before:` and `after:` don't set `content`.** Tailwind adds `content: var(--tw-content)` with an empty default, so `before:block` renders there. Here it needs `before:content-['']`.
- **`marker:` and `selection:` style the element they're on.** Tailwind's reach descendants too. Write `**:selection:bg-brand-100` to reach them.
- **A `group-*` or `peer-*` selector carries one more class of specificity.** `.group:hover .x` is (0,3,0), and Tailwind's `.x:is(:where(.group):hover *)` is (0,2,0). So where both match, `group-hover:p-1` beats `hover:p-2` here, and `hover:p-2` wins in Tailwind.
- **A few spellings Tailwind accepts emit nothing.** `nth-[2n+1_of_.a]:`, `supports-grid:` and a modifier on an arbitrary property, `[color:red]/50`. Write `[&:nth-child(2n+1_of_.a)]:` and `supports-[display:grid]:` for the first 2.
- **A compound refuses a `::` only where it's syntax.** Both compilers refuse `not-before:`, `group-[::before]:` and the rest. A `::` in a quoted string is text here, so `group-[[data-x='a::b']]:` and `not-data-[x='a::b']:` compile, while Tailwind finds the 2 characters and emits nothing.
- **`not-[:before]:` does nothing here and applies everywhere in Tailwind.** Neither compiler refuses the single-colon `:before`, `:after`, `:first-line` and `:first-letter`. In Chrome 152, the `:not(:before)` written here drops the rule, and Tailwind's `:not(:is(:before))` reads as `:not(:is())`, which matches every element. Under `has-`, `in-`, `group-` and `peer-` the rule matches nothing in both.
- **Classes outside Tailwind's own class list don't resolve.** Tailwind compiles spellings that it keeps out of its list, and those aren't covered: `bg-gradient-to-r`, `max-w-screen-lg`, `flex-grow`, `flex-shrink`, `decoration-slice`, `overflow-ellipsis`, `bg-left-top`, `object-left-top`. Write `bg-linear-to-r`, `max-w-(--breakpoint-lg)`, `grow`, `shrink`, `box-decoration-slice`, `text-ellipsis`, `bg-top-left` and `object-top-left`. `rainbowindex migrate tailwind` lists the ones in your source.
- **An underscore inside `url()` decodes to a space,** as it does elsewhere in an arbitrary value: `bg-[url(/img/hero_bg.png)]` fetches `hero bg.png`. Tailwind leaves `url()` alone. Escape it, as in `bg-[url(/img/hero\_bg.png)]`, or keep file names free of underscores.
- **`decoration-[2]` is a thickness,** where Tailwind reads a bare number in that family as the color. It matches `decoration-2`, which both compile as a thickness.
- **An arbitrary value hinted with a type that doesn't exist compiles to nothing.** `border-[foo:bar]` and `p-[foo:bar]` emit no rule here. Tailwind strips the hint and takes the value, writing `border-color: bar` and `padding: bar`. The hints that do name a type are listed in [class-syntax.md](class-syntax.md#arbitrary-values).
- **A hint that does name a type names the family's own value, whatever the type.** `color` forces the color and each other hint forces the family's own value, on each family and in both spellings, so `ring-[percentage:var(--x)]` is a ring width here and `text-(any:--x)` a font size. Tailwind keeps a per-family list of hints and falls back to the *color* for anything outside it, so both of those are a color there. The 2 agree on `color`, on the hints a family's own list names and on the 4 shadow families, whose value has no type to infer.
- **A custom `@utility` replaces the built-in rather than emitting beside it.** A project owns the name it declares, in all 3 shapes, and `[RI-1032]` names the class or value family your definition took over.
  - An exact static: `@utility p-4 { color: red }` is `.p-4 { color: red }` here and `.p-4 { padding: calc(var(--spacing) * 4); color: red }` in Tailwind.
  - A functional root: `@utility p-* { color: red }` makes each `p-<value>` class your body, so `p-4` *and* `p-zzz` emit `color: red`, and only the family's own keywords, `p-full` here, stay the built-in's. Tailwind ignores a custom root inside a family it owns, so there `p-4` is padding and `p-zzz` is nothing.
  - A name that opens with `-`: `@utility -mt-4 { color: red }` is `.-mt-4 { color: red }` here and `.-mt-4 { margin-top: calc(var(--spacing) * -4); color: red }` in Tailwind.
  - A body that declares nothing at the root adds to the built-in, in both: `@utility p-4 { &:hover { … } }` keeps the padding and adds the nested block.
- **A color-only family compiles to nothing for a value that's no color.** `bg`, `accent`, `caret`, `fill`, `placeholder`, `divide`, `scrollbar-thumb` and `scrollbar-track` have no second reading, so `accent-[50%]`, `bg-[3px]` and `scrollbar-thumb-[length:var(--x)]` emit no rule and `ri()` claims nothing for them. Tailwind takes the value anyway: `accent-color: 50%`, `background-position: 3px`, `--tw-scrollbar-thumb: var(--x)`. For `bg`, write `bg-position-[3px]` and `bg-size-[length:var(--x)]`.

Some slots still inherit. A parent's shadow, ring or filter class doesn't reach a child, because those slots are registered with `inherits: false`, as they are in Tailwind. The rotate and skew slots of `transform`, the slots of `font-variant-numeric`, and the position and color slots of `mask-*` aren't registered yet. So a parent's `rotate-x-45` reaches a child's `skew-x-2`, whose `transform` computes both. Tailwind registers them.

Three narrower differences change no class that renders anything:

- `mask-t-from-(--x)/50` compiles to the stop color here and to nothing in Tailwind. A named stop with an alpha (`mask-t-from-red-500/50`) compiles in both.
- `bg-[_]`, an arbitrary value that decodes to a single space, emits an empty `background-color:` here and nothing there.
- An alpha modifier on a CSS-wide keyword emits nothing here. For `bg-inherit/50`, and the same on `text-`, `border-` and `ring-`, Tailwind writes `color-mix(in oklab, inherit 50%, transparent)`, a declaration no browser can read. `shadow-inherit/50`, `inset-shadow-inherit/50` and `text-shadow-inherit/50` emit nothing in both. `drop-shadow-inherit/50` emits nothing here and the same unreadable `color-mix` in Tailwind.

The class list itself has no gap. `pnpm bench:parity`, in the Rainbow Index repository, renders the 23,289 classes Tailwind v4.3.3 lists and reports **100.00%** coverage, measured on 2026-10-30. `ring-offset-*` and `ring-inset` are part of that and need no preset, because the offset width is a length and `ring-inset` is a keyword. Like Tailwind, `ring-offset-*` emits no `box-shadow` of its own, so it's visible only beside a class that composes the chain, such as `ring-2`. Tailwind has no `items-normal` and neither does Rainbow Index, while `justify-items-normal` exists in both.

## Resolution order

A project's own `@utility` definitions come first. A custom utility is asked before any generator, so a project owns the name it declares, a leading `-` included: `@utility -mt-4` is the class `-mt-4`. `[RI-1032]` says so when that name, or the value family a `name-*` root takes over, was a built-in's.

Among the generators, a prefix that 2 categories claim resolves in a fixed order. `text-` tries typography before color. `bg-` tries color before keywords. Bare `inline` and `block` belong to display.

An invalid class emits no CSS and doesn't stop the build: see [error behavior](class-syntax.md#error-behavior) for which ones warn. Use `rainbowindex scan` or the editor API to inspect a class. See [cli.md](cli.md) and [editor-api.md](editor-api.md).

## Diagnostic codes on this page

| Code | Meaning |
| --- | --- |
| `RI-1018` | `full` was used with a spacing-scale utility: padding, margin, gap, space or scroll padding. It resolves to `100%`. |
| `RI-1032` | A custom `@utility` took a class the built-ins would have answered. Yours wins. |
| `RI-1501` | `text-fluid-*` needs a rem-based font size. |
| `RI-1502` | `text-fluid-*` has no smaller size to interpolate from. |
| `RI-1503` | `fluid-<name>` has no `@fluid` range of that name. |
| `RI-1504` | `font-<number>` names a weight no loaded `@font` face provides. |

The full table is in [diagnostics.md](diagnostics.md).
