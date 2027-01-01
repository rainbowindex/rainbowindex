# Theming

Your theme is CSS: directives in a stylesheet, with no JavaScript config to keep in sync. Declare a color, a text size, a breakpoint or a shadow, and the compiler generates the utilities and removes the directives from the output. The cost: nothing ships by default, so `text-lg` and `md:` don't exist until you name them.

```css
@import "rainbowindex";

@color {
	brand: 0.18 330; /* chroma, hue: a ramp of stops 1 to 999 */
}

@text {
	body: 1rem, 1.5; /* size, line height */
	display: 4rem, 1.05;
}

@breakpoint {
	md: 48rem;
}

@shadow {
	card: 0 1px 2px oklch(0 0 0 / 0.2);
}
```

```html
<article class="bg-brand-100 text-brand-700 text-body md:text-display shadow-card">…</article>
```

`bg-brand-100` adds a single variable that holds light and dark, and a rule that reads it. Only the stops your build reads are written:

```css
:root {
  --color-brand-100: light-dark(oklch(0.937 0.0475 329.117), oklch(0.233 0.0475 329.117));
}

.bg-brand-100 {
  background-color: var(--color-brand-100);
}
```

Later directives win over earlier ones, so a block after an import overrides it. Inside a single directive, removals apply before overrides. `key: initial;` removes a token.

## What it costs

- **Nothing ships until you name it.** The default theme holds 1 palette (`theme`, a neutral gray), a spacing base, the system font stacks and the [elevation shadows](#elevation-shadows). `bg-blue-500`, `text-lg` and `sm:` do nothing until a directive defines them. That's the point: the stylesheet is your system, not a subset of someone else's. For Tailwind CSS's names in 1 line, add `@import "rainbowindex/tailwind.css";` after the package import.
- **A token nobody reads costs nothing.** A palette you declare and never use adds no bytes. The exceptions are in [Default theme reference](#default-theme-reference).
- **Directives are global.** A directive inside `@media`, `@supports` or `@layer` still applies everywhere and warns with `RI-1036`. A dark value goes in a pair, not in a media query.
- **There's no plugin API.** The ways to add to the compiler are the directives on this page.

## `@color`

Each entry has a name and a value and ends with `;` or a newline. A line that ends in a comma, a colon or a slash carries on to the next, which is where a formatter wraps a long value. The limit is 500 entries per block.

```css
@color {
	brand: 0.18 330;                                       /* generative: chroma hue */
	surface: oklch(0.98 0.01 260) / oklch(0.15 0.01 260);  /* light/dark pair */
	accent: brand;                                         /* alias */
	border: theme-282/52;                                  /* stop reference with alpha */
	clear: transparent;                                    /* keyword */
}
```

### Get a ramp from 2 numbers

`brand: 0.18 330` is an OKLCH chroma and hue. It gives you class stops: `bg-brand-500`, `text-brand-276`, any integer from 1 to 999, written without a leading zero. A low stop is light and a high stop is dark.

- Chroma runs from 0 to 0.4. A value outside that warns with `RI-1102` and is clamped.
- Hue is a number of degrees or an angle, such as `90deg`.
- In dark mode, a stop keeps its hue and takes the lightness of stop `1000 - N`, so stop 500 is the same in both modes. It keeps its chroma too, clamped where that chroma doesn't fit the sRGB gamut at the new lightness.

### Value forms

| Form | Meaning |
| --- | --- |
| `<chroma> <hue>` | A generative palette with stops 1 to 999. |
| `oklch(...)`, `#rgb`, `#rgba`, `#rrggbb`, `rgb(...)`, `rgba(...)`, `hsl(...)`, `color-mix(...)`, `contrast-color(...)`, `device-cmyk(...)`, `var(...)` and the other CSS color functions | An explicit value, the same in both modes. The function name is read in any case. |
| `light / dark` | A light and dark pair. `light-dark(a, b)` is equal. |
| `transparent`, `currentColor`, `inherit` | A keyword, in any case. Inlined, no variable. |
| `<name>-<stop>` | A reference to a stop of another color. |
| `<name>-<stop>/<alpha>` | The same, with alpha. |
| `<name>` | An alias to another color or, when nothing declares that name and CSS has a color for it, that color. |

A value no form reads warns with `RI-1101`.

Of those forms, 2 share the slash, and what follows it tells them apart: a number or a percentage is an alpha, anything else is the dark half. The spacing doesn't matter. `theme-282/52` and `theme-282 / 52` are a single color at 52% alpha, and `a / b` and `a/b` are both pairs, so a formatter can reflow a theme without changing it. Per-side alpha still works, because each slash is read on its own: `theme-282/52 / theme-344/52`.

An explicit color, a pair or a keyword has no stops. Reference those bare: `bg-surface`.

Every color token is written only when something the build writes reads it: a utility class, your own CSS, another token's value in any family, a `@keyframes` body or an `@register` initial value. A `var()` in a comment isn't a read. To keep a stop that only a script reads, name a class that uses it: `@source inline("bg-brand-600");`. `--color-paper` and `--color-ink` are written on every build.

### The default palette and fixed names

The default palette has 1 color: `theme`, a neutral gray. Palette names such as `blue` or `red` don't exist until you declare them. `theme: initial;` removes `theme`, and a value that still names a `theme-` stop then reads a variable nothing declares, with no diagnostic to say so.

`transparent`, `current`, `inherit`, `black`, `white`, `paper` and `ink` work with no declaration. `paper` and `ink` are the only ones you can redeclare. A `@color` entry named `white`, say, never applies and warns with `RI-1124`.

### Aliases and bare names

A bare name inside a value is a reference to another color, not literal CSS: `soft: surface/50` and `duo: surface / raised` compile to `var(--color-surface)` and `var(--color-raised)`, as long as the palette has them. The fixed names resolve the same way there. `line: white/50` writes the color value at 50%, and `duo: black / white` writes the pair, because only `paper` and `ink` have variables of their own. A generative palette has no bare form, since it defines `--color-brand-<stop>` only. Name a stop there, or `RI-1109` says so.

An alias takes the shape of whatever its chain ends at. `accent: brand` over a generative `brand` gives `accent` the same stops, each writing `--color-accent-500: var(--color-brand-500)`, and using `text-accent-500` pulls `--color-brand-500` into `:root` with it. Over an explicit color, a pair or a keyword, the alias is bare: `--color-accent: var(--color-surface)`. An alias to `paper` or `ink` reads their variable (`var(--color-paper)`), and an alias to `black`, `white` or `current` writes the value itself, since those names have no variable. Aliases may chain. A cycle warns with `RI-1107` and writes nothing.

A bare name nothing declares falls back to CSS's own: `danger: tomato` is that color, `sys: Canvas` is the system color, and both are written into the entry's variable as they stand. Every form of the name reads that way: a single value, either side of a pair (`duo: tomato / darkred`) and a side carrying an `/alpha` (`soft: tomato/50`). A declared color of that name wins wherever it's declared, so a `@color { tomato: 0.2 30; }` block after the one that referenced it still takes the reference. `RI-1105` is what's left: a name that's neither a color of yours nor one of CSS's. Referencing a name doesn't declare it, so `bg-tomato` is nothing until you declare `tomato`.

### Color options

A block on an entry holds its value and its options:

```css
@color {
	punchy {
		ramp: 0.18 330;
		data-theme: true;
		dark: shift chroma +0.02 hue +10;
	}
}
```

`ramp` and `value` name the same slot, and either key takes either kind of value. A block with neither warns with `RI-1126` and defines no color.

| Option | Effect | Default |
| --- | --- | --- |
| `dark: mirror` | Mirrored-luminance dark stops. | yes |
| `dark: fixed` | The same value in light and dark. | |
| `dark: shift chroma <n> hue <n>` | Mirror plus per-color deltas. Either delta can be left out. | |
| `data-theme: true` | The palette joins `[data-theme="<name>"]` override blocks. | off |
| `parabolic: true` / `parabolic: false` | Chroma bell across the ramp on or off. The default `theme` palette has it off. | on |

A flag reads the grammar every boolean option does: `true`/`false` or `on`/`off`.

An option the block doesn't take, or a value an option can't take (`inline: true`, `data-theme: yes`, `dark: sometimes`), warns with `RI-1127` and is ignored. These options apply only to a `chroma hue` value: on any other, they warn with `RI-1108` and are ignored.

`data-theme: true` gives a palette a `[data-theme="<name>"]` block that remaps the `theme` palette's stops to its own, so `<html data-theme="punchy">` swaps every `theme-` class. Only the `theme` stops your build reads are remapped, so the block appears once something reads a `theme-` stop.

### The contrast check

If a color your build writes as text has less than 60 APCA contrast against both `paper` and `ink`, the compile warns with `RI-1106`. Text in that color isn't readable on either pole. The poles are the ones your project declares: redeclare `paper` or `ink` and the check follows the page you ship, as an explicit value, a pair, an alias or a stop of your own ramp (`paper: gray-450`).

Where the build writes the color is the whole gate, and it's the same for every kind of entry: a generative stop, an explicit value, either side of a pair, or an alias over any of them, measured by the color at the end of the chain. `text-brand-500` is checked and `bg-brand-500` isn't, because the color of the label on a fill is a token of its own. Your own CSS counts as the build writing it: a hand-written `color: var(--color-brand-500)` or a `-webkit-text-fill-color:`, which overrides it, is checked like the utility. A `color:` inside a comment isn't.

The check has limits:

- It reads a value written as a hex, an `oklch()`, an `rgb()`/`rgba()` or an `hsl()`/`hsla()`, and it drops any alpha in it: a translucent value is measured as the color it is, on a background the check can't know.
- It stays quiet about a value it can't read: a CSS color name, a `color-mix()`, a `light-dark()` or a `var()` that names anything but one of your own color tokens. A theme built out of those isn't measured at all.
- A ramp stop is measured by its light value.
- It measures only the sides your build writes: under `@color dark { mode: off; }` a pair's dark value never reaches the stylesheet, so nothing is said about it.

## How dark mode works

Declare a ramp or a pair and your tokens follow the OS, with no `.dark` class and no second block. `dark:` and `light:` are the other half: `@color dark { variant: … }` picks what they follow, and the default is the OS preference.

- A generative stop or a pair is written once, in `:root`, as `light-dark(lightValue, darkValue)`. There's no duplicated dark block. A single explicit value is the same in both modes.
- The preflight's `modern` category sets `html { color-scheme: light dark; }`, so the browser follows the OS. `html[data-appearance="dark"]` and `html[data-appearance="light"]` force 1 side.
- `light-dark()` follows `color-scheme`, so with `modern` off, or under `@preflight off;`, the tokens stop flipping until your own CSS sets it.

### Choosing a strategy

```css
@color dark {
	variant: appearance;
}
```

| `variant` | `dark:` compiles to | Use it when |
| --- | --- | --- |
| `media` (default) | `@media (prefers-color-scheme: dark)` | The OS preference is the only switch you want. |
| `appearance` | `:where(html[data-appearance="dark"]) &`, plus `@media (prefers-color-scheme: dark) { :where(html:not([data-appearance="light"])) & }` | You want `dark:` to track the tokens exactly, including your `data-appearance` toggle. |
| `selector("<sel>")` | `:where(<sel>, <sel> *) &` | You toggle a class yourself, the way a Tailwind project does. `selector(".dark")` is the usual spelling. |

`appearance` takes 2 rules, because no single rule can say "the attribute is set, or the OS prefers dark and no attribute overrides it". The first is a selector, the second a media query. That pair is exactly when `light-dark()` flips under the shipped preflight, so `dark:` and the tokens agree.

**Quote the selector.** Write `selector(".dark")` or `selector('[data-theme="dark"]')`. Bare, the selector isn't something a CSS parser can read where a value goes, and Biome stops on it: on the `.` of `.dark` and on the `=` of an attribute selector. Quoted, it's an ordinary string, so a project that formats its stylesheets can write it. The bare form still works, and `migrate tailwind` writes the quoted one.

`selector` ignores the OS preference, as the same strategy does in Tailwind, and it changes only `dark:` and `light:`. The tokens still follow `color-scheme`. Wire your toggle to set the class, and set `data-appearance` alongside it if you also want the tokens to follow.

`light:` mirrors whichever strategy you pick, so the 2 never both match. `media` adds no selector and the other 2 are wrapped in `:where()`, so no form adds specificity and a later utility still wins.

### `@color dark` options

```css
@color dark { mode: auto; chroma-boost: 0.015; hue-shift: -4; }
```

| Key | Effect | Default |
| --- | --- | --- |
| `mode` | `auto` or `off`. | `auto` |
| `chroma-boost` | Added to the chroma of every dark stop, except the default `theme` palette's. `0` keeps the light chroma. | `0` |
| `hue-shift` | Added to the hue of every dark stop. | `0` |
| `variant` | How `dark:` and `light:` compile: `media`, `appearance` or `selector("<sel>")`. See [Choosing a strategy](#choosing-a-strategy). | `media` |

A key the table doesn't list warns with `RI-1104`. A `mode` other than `auto` or `off`, or a `chroma-boost` or `hue-shift` that isn't a number, warns with `RI-1127`, and a `variant` it can't read warns with `RI-1111`. Each leaves the setting as it was.

`mode: off` writes the `@color` tokens with their light values only. The built-in `paper` and `ink` tokens keep `light-dark()` and still adapt to dark mode.

## `@text`

```css
@text {
	display: 4rem, 1.05;
	body: 1rem, 1.5;
}
```

The form is `name: <font-size>[, <line-height>];`. The line height defaults to `1.5`. A size can be a function: `hero: clamp(2rem, 5vw, 4rem), 1.1;`. No scale ships, so `text-{size}` and `text-fluid-{size}` resolve only for the names you define here. `text-[13px]` works with none declared. Fluid type needs at least 2 steps: the smallest step has nothing below it, and using it warns with `RI-1502`.

## Scale directives

`@breakpoint`, `@shadow`, `@ease`, `@blur`, `@z`, `@leading`, `@tracking`, `@opacity` and `@duration` share a grammar: `key: value;` entries merge onto what earlier blocks set, and `key: initial;` removes a token. They all start empty but `@shadow`, which starts with the [elevation shadows](#elevation-shadows), so their entries define the whole scale. `@weight` and `@animate` start empty too.

```css
@breakpoint { sm: 40rem; md: 48rem; lg: 64rem; tablet: 50rem; }
@shadow { md: 0 4px 8px oklch(0 0 0 / 0.15); card: shadow-md; }
@z { modal: 100; }
```

No breakpoint ships, so `sm:`, `md:` and the container form `@sm:` exist only after `@breakpoint` names them. Until then, each warns with `RI-1004`.

A `@shadow` value that's only another shadow's class name is an alias. `shadow-card` above writes `var(--shadow-md)` and pulls `--shadow-md` into `:root` with it. `--shadow-card: var(--shadow-md)` is written when something reads `var(--shadow-card)`. An alias to a token that doesn't exist warns with `RI-1123`, and a circular chain warns with `RI-1125`.

`@z`, `@opacity` and `@duration` compute their numeric class forms instead of reading a token: `z-10` writes `10`, `opacity-50` writes `50%`, `duration-200` writes `200ms`. These directives add named tokens.

A `@weight` value is a font weight as `font-weight` reads one: a number from 1 to 1000, `normal` (400) or `bold` (700). Anything else, such as `400abc` or `2000`, warns with `RI-1021` and is skipped.

A weight doesn't need a name. `font-<number>` sets any weight from 1 to 1000. A named token wins over the number of the same spelling and warns with `RI-1124`. See [fonts.md](fonts.md#weight-availability).

`@shadow` and `@blur` take a `DEFAULT` key for the bare class, as [`@rounded`](#named-radii) does.

### Elevation shadows

`@shadow` is the one named scale that doesn't start empty. It ships an elevation scale that follows light and dark by itself:

| Class | What it draws |
| --- | --- |
| `shadow-px` | The 1px edge alone, with no lift. |
| `shadow-1` to `shadow-7` | The edge and 1 to 7 stacked drops, which fall 1, 3, 6, 12, 24, 48 and 96px. The number is how many drops the step stacks. |
| `shadow-1-inset`, `shadow-2-inset` | `shadow-1` and `shadow-2` with the light mode's edge inside the box, for a box whose edge has to stay within its own bounds. |

Light and dark draw elevation differently. Light mode puts a hairline outside the box and stacks soft drops under it. Dark mode lights the box from inside, with a highlight along the top edge and an inner ring, over darker drops. Each step holds every layer either mode draws, and each layer's color is a `light-dark()` pair that's transparent in the mode that doesn't draw it. So a step is 1 value with no `.dark` block, and it flips when the [color tokens](#how-dark-mode-works) do.

| Layer | Shadow | Light | Dark | In |
| --- | --- | --- | --- | --- |
| Top highlight | `inset 0 1px 0 0` | transparent | white, 8% | every step |
| Inner ring | `inset 0 0 0 1px` | transparent | white, 6% | `px`, `1` to `7` |
| Hairline | `0 0 0 1px` | black, 6% | transparent | `px`, `1` to `7` |
| Inset edge | `inset 0 0 0 1px` | black, 6% | white, 6% | `1-inset`, `2-inset` |
| Drop | `0 y y -y/2`, for y = 1, 3, 6, 12, 24, 48, 96px | black, 6% | black, 30% | step n stacks the first n |

So in dark mode `shadow-1-inset` and `shadow-1` look the same: the dark edge is already inside the box.

A step compiles to 1 rule. Its layers go into the `--ri-shadow` slot, and `box-shadow` joins that slot with the ring and inset-shadow slots, so `ring-2` or `inset-shadow-[…]` beside a step adds to it. 2 steps on one element don't add up: both write `--ri-shadow`, and the rule later in the stylesheet wins. Each layer reads `--ri-shadow-color` first, which is what `shadow-{color}` sets, and falls back to its pair. This is `shadow-px`, one layer to a line:

```css
.shadow-px {
  --ri-shadow:
    inset 0 1px 0 0 var(--ri-shadow-color, light-dark(oklch(1 0 0 / 0), oklch(1 0 0 / 0.08))),
    inset 0 0 0 1px var(--ri-shadow-color, light-dark(oklch(1 0 0 / 0), oklch(1 0 0 / 0.06))),
    0 0 0 1px var(--ri-shadow-color, light-dark(oklch(0 0 0 / 0.06), oklch(0 0 0 / 0)));
  box-shadow: var(--ri-inset-shadow, 0 0 #0000), var(--ri-inset-ring-shadow, 0 0 #0000), var(--ri-ring-offset-shadow, 0 0 #0000), var(--ri-ring-shadow, 0 0 #0000), var(--ri-shadow, 0 0 #0000);
}
```

The value is written into the rule rather than read from `--shadow-px`, as every shadow size's is, so `--shadow-px` reaches `:root` only when your own CSS reads `var(--shadow-px)`. A build that uses no step writes none of them.

The cost of 1 value for 2 modes:

- **A tint paints every layer.** `shadow-3 shadow-blue-500` colors the layers the current mode hides as well, so the edge, the inner ring and the highlight all show. For a colored glow, declare a shadow of your own.
- **`/alpha` sets every layer's alpha**, the hidden ones included. A hidden layer keeps the hue of the mode that draws it, so it comes back white on a light surface or black on a dark one, where it barely shows.
- **They follow `color-scheme`**, as `paper` and `ink` do, so `@color dark { mode: off; }` doesn't hold them to their light values.

A step is a token like any other. Declare one to replace it, or remove it with `initial`. Every step but `px` begins with a digit, so a stylesheet a formatter reads writes the name escaped: `\33 ` is `3`. See [Spellings a formatter can read](stability.md#spellings-a-formatter-can-read).

```css
@shadow {
	px: 0 0 0 1px var(--color-theme-300);  /* replaces shadow-px */
	\37 : initial;                          /* removes shadow-7 */
}
```

### Read a token as a variable

Every token these directives name is also a variable, `--<directive>-<name>`: `--breakpoint-md`, `--weight-bold`, `--tracking-tight`, `--z-modal`. It reaches `:root` only when something the build writes reads it with `var()`, the fallback form included: your own CSS, a custom utility, another token's value in any family, a `@keyframes` body or an `@register` initial value. `animate-<name>` reads its variable. Every other class writes the token's value and adds no variable. `--theme(--z-modal)` checks the name, and `--theme(--breakpoint-md inline)` writes the value into a media query, where a variable can't stand.

Read the variable where a class can't say what you mean. `duration-<name>` sets a single `transition-duration` on an element, so a rule that times one property apart from another reads the variables:

```css
@duration { fast: 120ms; slow: 200ms; }
@ease { standard: ease-out; spring: cubic-bezier(0.16, 1, 0.3, 1); }

.tab-bar {
	transition:
		translate var(--duration-slow) var(--ease-spring),
		opacity var(--duration-fast) var(--ease-standard);
}
```

All of these except `@breakpoint` also take [utility blocks](#utility-blocks): a `name { … }` block with no colon before it defines a utility in that scale's class family.

## `@spacing`

```css
@spacing { base: 0.5rem; }
```

The only key is `base`, and any other warns with `RI-1054`. The default is `0.25rem`. The value is a `<number>` that isn't negative, then `rem`, `em`, `px` or `%`. Anything else warns with `RI-1020` and is still used.

## `@rounded`

A radius is a spacing multiple by default: `rounded-4` is `calc(4 * var(--spacing) * var(--ri-rounded-scale, 1))`. To change those at once, change `@spacing`. To change them under a single element, set `--ri-rounded-scale` with `rounded-scale-*`. A [named radius](#named-radii) holds its own value and follows neither. `rounded-none` and `rounded-full` work with none declared.

```css
@rounded squircle {
	--corner-scale: 1.3;
}
```

The word after `@rounded` sets the corner shape: `round`, `scoop`, `bevel`, `notch`, `square`, `squircle` or `superellipse(N)`. A shape it doesn't know warns with `RI-1054` and sets none. A browser without `corner-shape` ignores the shape and draws round corners at the unscaled radius.

`--corner-scale` overrides the radius compensation a browser with `corner-shape` applies for the shape. The defaults are 1 for `round`, `square` and `notch`, 0.8 for `bevel`, 1.2 for `scoop` and 1.6 for `squircle` and `superellipse(N)`. A value that isn't a positive number warns with `RI-1121`, and any other `--` key warns with `RI-1122`.

### Named radii

A key without a `--` prefix names a radius. Each one makes the class `rounded-<name>` and the token `--rounded-<name>`:

```css
@rounded {
	roof: 24px;
}
```

`rounded-roof` sets `border-radius: 24px`. The name also works with the side and corner suffixes: `rounded-t-roof`, `rounded-tl-roof`.

The key `DEFAULT` is what a bare radius class reads: `rounded`, and the bare sides and corners `rounded-t`, `rounded-tl`, `rounded-ss`. Biome, Prettier and Oxfmt fold a declaration's name to lower case, which would turn `DEFAULT` into a named entry, so write it `--DEFAULT`, which reads the same and survives them.

```css
@rounded {
	--DEFAULT: 0.25rem;
	roof: 24px;
}
```

`@shadow` and `@blur` use the same key for the same purpose. Without a `DEFAULT`, bare `rounded` resolves to nothing and a radius states its value.

Radius tokens are written to `:root` whether or not anything reads them, because a block body is raw CSS and no usage pass can see the `var(--rounded-*)` inside it.

### Radius math

`@rounded` takes [utility blocks](#utility-blocks), as the other named scales do:

```css
@rounded {
	roof: 24px;
	roof-minus-\* {
		border-radius: calc(var(--rounded-roof) - var(--value) * var(--spacing));
	}
}
```

`rounded-roof-minus-2` sets `border-radius: calc(var(--rounded-roof) - 2 * var(--spacing))`.

## `@animate`

```css
@animate {
	shimmer {
		animation: 2s linear infinite;
		@keyframes shimmer {
			from { background-position: 200% 0; }
			to { background-position: -200% 0; }
		}
	}
}
```

The form is `name { animation: <shorthand>; @keyframes <name> { … } }`. The entry name becomes `animate-shimmer`, and the keyframes are written when `--animate-shimmer` is read: by the class in any spelling (`animate-shimmer!`, a variant, `@apply`), by a custom utility, by `var()` or `--theme()` in your own CSS, or by another written token. A rule that writes the name without the variable, `animation: shimmer 1s`, reads no token, so it writes neither.

The shorthand can leave out the animation's name. The entry name goes in front, so `--animate-shimmer` is `shimmer 2s linear infinite`. You can also write the name yourself. A shorthand that names a different animation warns with `RI-1049`, because the class would never run the entry's own keyframes.

| You wrote | What happens |
| --- | --- |
| A `@keyframes` name that isn't the entry name | Warns with `RI-1048` and defines no animation, because the written keyframes take the entry's name. |
| A `@keyframes` with no name | Compiles, and warns with `RI-1050`. Keep the name: Biome's CSS parser rejects a `@keyframes` with none. |
| An `animation:` and no keyframes | Read as a [utility block](#utility-blocks) instead, and warns with `RI-1047`. |
| Keyframes and no `animation:` | Warns with `RI-1047` and defines no animation. |

A name may be non-ASCII, because a CSS identifier may be: `@animate { ふわっ { … } }` writes `--animate-ふわっ`, `@keyframes ふわっ` and `.animate-ふわっ`, and the markup scanner reads the class in every position it reads an ASCII one: a `class` attribute, a helper call, `@source inline(…)` and `@apply`. An emoji name defines nothing and warns with `RI-1035`, because the scanner reads the class as the truncated `animate-`. Every directive holds names to the same rule. See [Names](#names).

No animation ships. `animate-none`, `animate-in`, `animate-out` and the enter and exit effects, such as `fade-in`, `zoom-in` and `slide-in-from-top`, need no keyframes of their own and work with none declared.

## `@fluid`

```css
@fluid { min: 20rem; max: 80rem; }
@fluid text { unit: vw; }
@fluid spacing { multiplier: 2.5; }
@fluid compact { min: 20rem; max: 48rem; }
```

| Key | Constraint | Default |
| --- | --- | --- |
| `min` | rem value (`RI-1022`) | none |
| `max` | rem value (`RI-1023`), more than `min` (`RI-1024`) | none |
| `unit` | `vw`, `vi`, `vmin`, `vmax`, `cqw`, `cqi`, `cqmin`, `cqmax` (`RI-1025`) | text: `vi`, spacing: `vw` |
| `multiplier` | number more than 1, only valid for `spacing` (`RI-1026`) | `2` |

A key the table doesn't list warns with `RI-1054` and is ignored.

No range ships. Until `@fluid` states `min` and `max`, no `--fluid-*` token is written and every fluid utility (`p-fluid-4`, `text-fluid-lg`, `fluid-<name>`) resolves to nothing. Once declared, a range's tokens are written whether or not anything reads them.

A family with no `@fluid text` or `@fluid spacing` block of its own falls back to the global range, and both forms of `--theme()` answer with what the ramp reads: `--theme(--fluid-text-min)` writes the chain `var(--fluid-text-min, var(--fluid-min))`, and `--theme(--fluid-text-min inline)` writes the global bound's literal. Write the block and both of that family's bounds become tokens `:root` declares, the end the block leaves out filled from the global range, so the variable form is the plain `var(--fluid-text-min)` and the inline form is that token's own value. With no `@fluid` range at all, the variable form warns with `RI-2001` (an unknown token) and the inline form with `RI-2002` (no static value to write).

Any other word after `@fluid` defines a named range. A name outside the [name characters](#names) warns with `RI-1027`. A named range takes only `min` and `max`, and a `unit` warns with `RI-1039`. Each range makes:

- The scope class `fluid-<name>`. It points every fluid utility on the element, and on its descendants, at that range. It wins over the family overrides.
- The tokens `--fluid-<name>-min` and `--fluid-<name>-max`.

```html
<section class="fluid-compact">
    <h1 class="text-fluid-lg/3xl">…</h1>
    <div class="p-fluid-3/6">…</div>
</section>
```

`text-fluid-*` and `*-fluid-*` utilities read this range. See [utilities.md](utilities.md).

## `@utility`

```css
@utility card {
	@apply rounded-4 ring;
	background: white;
	&:hover { background: whitesmoke; }
}
@utility flex-center { display: flex; align-items: center; }
@utility tab-size-* { tab-size: var(--value); }
```

- A name is bare. Write `card`, not `.card`. A leading `.` warns with `RI-1035`, and the utility is skipped.
- An uppercase name warns with `RI-1038`. See [Names](#names).
- The body limit is 10,000 characters. Above it, the directive warns with `RI-1015` and is skipped.

### Functional utilities

The functional form `@utility name-*` reads its value from the class suffix. The build replaces each `var(--value)` in the body, nested blocks included: `tab-size-4` writes `tab-size: 4`. Bracket suffixes carry arbitrary values (`tab-size-[2ch]`, and underscores decode to spaces). The longest defined name wins, an exact static name beats a functional match, and negative classes (`-tab-size-4`) don't match.

`var(--value)` is the whole of the substitution. Tailwind's `--value(<type>)` and `--modifier()` are functions rather than references, and neither is CSS a browser resolves, so a body that keeps one writes a declaration the browser drops while the class still resolves. `RI-1051` says so. `rainbowindex migrate tailwind` rewrites the forms it can and reports the rest. See [migrating.md](migrating.md).

### What a body holds

Bodies take declarations, `@apply`, nested selectors and nested at-rules. An `@apply` expands where it's written, so the declarations around it keep their order, and a class with a variant becomes a nested block: `@apply hover:underline` writes `&:hover { text-decoration-line: underline; }` into the utility.

- A variant group expands first, so `@apply hover:(underline px-2)` is the 2 classes spelled out.
- The classes an `@apply` names under a single variant share a block, in cascade order, as they share a rule in a stylesheet: `&:hover { padding-inline: …; text-decoration-line: underline; }`.
- Each `@apply`'s blocks follow the blocks of the `@apply`s before it, as a stylesheet rule's lines are written in order ([variant order](class-syntax.md#which-variant-decides-the-cascade)).
- A nested block the body writes itself comes after every block its `@apply`s write, wherever it stands.
- The classes an `@apply` names here are the utility's own. None of them becomes a rule in the output.

### Taking a built-in's name

Your utility wins, whatever it's named: a custom utility is asked before the built-ins, so you own the name you declare. `@utility flex-* { gap: var(--value); }` answers `flex-2`, `@utility bg-noise { … }` answers `bg-noise` and `@utility flex { gap: 1rem; }` answers `flex`. `ri()` and the editor read each of these the way the written rule does.

- A functional root replaces the built-in family's values, whole. After `@utility p-* { color: red; }`, neither `p-4` nor `p-[3px]` sets padding.
- An exact built-in name inside such a family is untouched. `@utility flex-*` owns `flex-2`, while `flex`, `flex-row` and `flex-auto` stay the built-ins they were.
- So is a keyword of the family: `p-full` is still padding under `@utility p-*`, as `m-auto` is still a margin under `@utility m-*`, `ring-inset` under `@utility ring-*` and `blur-none` under `@utility blur-*`. To replace one, declare it by name: `@utility m-auto { … }`.
- A leading `-` is part of the name like any other character, so `@utility -mt-4 { color: red; }` answers the class `-mt-4`, and the built-in negative margin is gone from it.

Taking a name the built-ins would have answered warns with `RI-1032`. Your definition still wins, but from the symptom (`m-2` setting a color and no margin) nothing points back at it. A functional `name-*` warns for the value family it takes over: `@utility p-* { color: red; }` warns, while `@utility glow-*`, which the built-ins answer nothing at, is silent. So is a root that writes what the built-in wrote.

A body that declares nothing at the root replaces nothing at the root. `@utility p-4 { &:hover { padding: 2rem; } }` adds the state and leaves `padding: calc(4 * var(--spacing))` standing under it, so nothing is shadowed and `RI-1032` stays quiet.

### Several utilities in a single block

Several utilities can share a `@utility` block. Each block inside it is a utility, named as written:

```css
@utility {
	flex-center { display: flex; align-items: center; }
	max-w-page { @apply max-w-480 mx-auto; }
	tab-size-\* { tab-size: var(--value); }
}
```

- A block's name sits where CSS expects a selector, so a functional name escapes its star: `tab-size-\*`. A [utility block](#utility-blocks) in a scale follows the same rule. A bare star warns with `RI-1035`, and the block is skipped.
- Anything in the group that isn't a `name { … }` block warns with `RI-1035` and is skipped. A `name: initial` removal warns with `RI-1054`, as in every body that takes none.
- The cost is Biome. With its Tailwind directives on (`css.parser.tailwindDirectives`), Biome can't parse the group, because Tailwind's `@utility` takes a name and Biome stops at the `{`. Browsers, PostCSS and Oxfmt read it. In a file Biome formats, write 1 `@utility name` per utility.

## `@custom` and `@slot`

```css
@custom hocus (&:hover, &:focus);

@custom any-hover {
	@media (any-hover: hover) { @slot; }
}

@custom touch-hover {
	@media (any-hover: hover) {
		&:hover { @slot; }
	}
}

@custom hocus {
	&:hover { @slot; }
	&:focus { @slot; }
}
```

Use the variant like any other: `hocus:underline`.

The inline form takes a selector list, or an at-rule: `@custom any-hover (@media (any-hover: hover));`. The block form puts the utility rule where `@slot;` stands. A variant is 1 optional at-rule around 1 selector list, so the 4 shapes above are the shapes there are: a selector, an at-rule, the 2 nested and several `@slot`s, which are that same selector list written 1 per block. Each part of a list says where the utility goes with `&`.

Anything else warns with `RI-1052` and defines no variant:

- A second at-rule inside the first.
- An at-rule other than `@media`, `@supports`, `@container` or `@layer`.
- A block that isn't `<selector> { @slot; }`.
- A body with no `@slot` in it.
- A selector list with a part that has no `&`.

The name must start with a lowercase letter. A name outside [the rule](#names) warns with `RI-1017`. The selector limit is 2,000 characters, counting the at-rule, and `RI-1016` warns above it. Under the PostCSS and Vite plugins, `@slot` outside a `@custom` block warns with `RI-1037` and is removed.

A built-in variant is asked before a `@custom` one. A name a built-in already answers warns with `RI-1017` and defines no variant, and the class under the name stays the built-in's. Those names are `open` and the like, a breakpoint the theme declares, any `data-…` or `aria-…` name and `group-hocus` once `hocus` is a variant.

## Utility blocks

A named scale can hold utilities as well as tokens. Write the utility as a block with no colon before it:

```css
@shadow {
	card: 0 1px 2px oklch(0 0 0 / 0.2);
	lifted-\* {
		box-shadow: 0 calc(var(--value) * 2px) 8px oklch(0 0 0 / 0.2);
	}
}
```

`shadow-lifted-3` sets `box-shadow: 0 calc(3 * 2px) 8px …`. The block uses the [`@utility`](#utility) grammar. The name gets the family's prefix, so `lifted-\*` becomes `shadow-lifted-*`. A name without a trailing `-\*` makes a plain class.

The point is placement: the math lives beside the tokens it reads, instead of in a separate `@utility` block far from them.

### Which directives take blocks

| Directive | Class prefix |
| --- | --- |
| `@rounded` | `rounded-` |
| `@shadow` | `shadow-` |
| `@blur` | `blur-` |
| `@z` | `z-` |
| `@leading` | `leading-` |
| `@tracking` | `tracking-` |
| `@opacity` | `opacity-` |
| `@duration` | `duration-` |
| `@ease` | `ease-` |
| `@weight` | `font-` |
| `@text` | `text-` |
| `@animate` | `animate-` |

`@color` doesn't. A color name feeds `bg-`, `text-`, `border-`, `ring-` and more, so a block has no single family to go in. `@breakpoint` names variants, not utilities. `@spacing` holds 1 base value.

### Telling the block kinds apart

Other directives use nested blocks for something else, and the body says which is which. In `@color` a block is the entry's options, and `@color` has no utility blocks at all. In `@animate` a block with `animation:` and a `@keyframes` inside it is an animation, and one without keyframes is read as a utility and warns with `RI-1047` when it sets `animation` anyway:

```css
@color {
	brand { ramp: 0.18 330; dark: shift chroma +0.02; }   /* color options */
}

@animate {
	spin {                                                /* keyframes */
		animation: spin 1s linear infinite;
		@keyframes spin { from { rotate: 0deg; } }
	}
	slow-\* { animation-duration: calc(var(--value) * 1s); }   /* a utility */
}
```

A `name { … }` block is the directive's own entry where the directive has one, a color's options or an animation, and a utility everywhere else. A block anywhere else in a body, after an entry's value (`card: 0 1px red { … }`) or in a directive that takes no blocks (`@breakpoint`, `@spacing`, `@fluid`), warns with `RI-1053` and is skipped.

## Theme presets

Rainbow Index ships 2 starting points, both optional, both plain CSS.

| Preset | What it is |
| --- | --- |
| `rainbowindex/tailwind.css` | Tailwind v4's own scale, name for name. For a project arriving from Tailwind. See [why.md](why.md). |
| `rainbowindex/themes/neutral.css` | A theme of roles rather than values. |

```css
@import "rainbowindex";
@import "rainbowindex/themes/neutral.css";
```

That's the whole setup: no components, no JavaScript, no build step beyond the one you have. The `rainbowindex` CLI warns with `RI-1009` on this import, because the theme's `@utility` bodies hold `@a`. Those utilities still expand. The PostCSS and Vite plugins don't warn.

The 2 are different kinds of thing, and the difference is the point. `gray-100` names a value and `component` names a job. Swap a theme for another that declares the same roles and not one class in your markup changes. The neutral theme follows the Interfere design language: a white page on a gray shell, translucent control fills, 3 steps of ink and a single accent. Every color is an `oklch()` value, and all but 6 are light/dark pairs. `positive-solid`, `warning-solid`, `critical-solid`, `on-standout-secondary-foreground`, `shadow-xl-drop-2` and `shadow-xl-drop-3` hold a single value in both modes.

| Group | Roles |
| --- | --- |
| Surfaces | `page`, `shell`, `container`, `container-recessed`, `modal`, `card`, `sunken`, `standout`, `overlay`. `shell` is the backdrop the app sits on, and `card` and `sunken` are translucent tints. |
| Components | `component`, `component-hover`, `component-active`, `component-on-sunken`, `component-on-inverted`, `component-on-container-subtle`, `component-on-container-subtle-hover`, `component-on-container-strong`, `component-on-container-strong-hover`, `transparent-hover`, `transparent-active`: the fill of a control at rest, under the pointer and pressed. |
| Foreground | `primary-foreground`, `paragraph-foreground`, `secondary-foreground`, `secondary-foreground-solid`, `tertiary-foreground`, `tertiary-foreground-solid`, `disabled-foreground` |
| Accent | `accent-solid`, `accent-solid-hover`, `accent-solid-active`, `accent-solid-disabled`, `accent-subtle`, `accent-subtle-hover`, `accent-subtle-active`, `accent-foreground`, `on-accent-solid-foreground`, `on-accent-subtle-foreground` |
| Status | `positive`, `warning` and `critical`, each in the accent's parts: `-solid` (a fill) with `-hover` and `-active`, `-subtle` (a tint) with `-hover` and `-active`, `-foreground` (the status as text), `on-*-solid-foreground` and `on-*-subtle-foreground` (the label on each). Also `critical-placeholder-foreground`. |
| Inverted | `inverted-solid`, `inverted-solid-hover`, `inverted-solid-active`, `on-inverted-foreground`, `on-standout-primary-foreground`, `on-standout-secondary-foreground`, `border-on-standout` |
| Disabled | `disabled`, `field-disabled`, `disabled-foreground` |
| Borders | `border-default`, `border-subtle`, `border-strong`, `border-strong-solid`, `border-inverted`, `indicator-border`, `accent-border-default`, `accent-border-subtle`, `accent-border-focus`, `positive-border-default`, `positive-border-subtle`, `warning-border-default`, `warning-border-subtle`, `critical-border-default`, `critical-border-subtle` |
| Code | `code-divider`, `code-background-nested`, `code-divider-nested` |
| Syntax | `syntax-string`, `syntax-comment`, `syntax-regexp`, `syntax-punctuation`, `syntax-operator`, `syntax-keyword`, `syntax-constant`, `syntax-number`, `syntax-variable`, `syntax-property`, `syntax-attribute`, `syntax-selector`, `syntax-tag`, `syntax-type`, `syntax-function`: the ink of each kind of token in highlighted code, 1 per category a highlighter paints. |
| Type | `heading-1` to `heading-6` (56px to 20px), `body-lg`, `body-base`, `body-sm` (18, 15, 13px), `caption-lg`, `caption-base`, `caption-sm`, `caption-xs` (12, 11, 10, 8px), `code-sm`, `code-xs` (13, 12px) |
| Weight | `normal` (400) for text, `medium` (500) for the other elements. No state changes a weight. |
| Tracking | `tight` for headings, `none`, `wider` for an uppercase caption |
| Radii | `xs`, `sm`, `md`, `lg`, `xl`, `2xl`, `3xl`, `4xl`, `5xl`: 2px to 24px |
| Shadow | `border`, `default`, `large`, `extra-large`, over the `shadow-*` colors |
| Breakpoints | `sm`, `md`, `lg`, `xl`, `2xl`: 40rem to 96rem |
| Layers | `sticky`, `modal`, `popup`, `tooltip`, `toast`: the page's stacking order, 40 to 80, as `z-*` classes |
| Motion | Animations `pulse`, `popup-in`, `overlay-in`, `turn`. Durations `fast`, `normal`, `slow` and curves `standard`, `out`, `spring`, which a skin reads as variables, such as `var(--duration-fast)`. |
| Controls | `focus-ring`, `native-reset`, `field-box`, `field-hover`, `field-focus`, `field-invalid`, `field-invalid-hover`, `field-invalid-focus`, `field-disabled`, `control-disabled`, `control-base`, `bare-field`, `action-control`, `forced-edge`, `forced-button-edge`: utilities built from the roles above. |
| States | `refused`, `pressable`, `field-held`, `field-focused`, `host-field`, `host-held`, `host-focused`, `host-invalid`, `host-refused`, `chosen`: the states a control answers, as variants ([below](#states)). |
| Skin utilities | `field-control`, `field-host`, `field-quiet-ink`, `field-affix`, `field-inset-control`, `field-size`, `field-ghost`, `field-inline`, `trigger-control`, `primary-control`, `tertiary-control`, `transparent-control`, `button-shape`, `control-sm`, `control-size`, `control-md`, `control-lg`, `control-square`, `control-label`, `control-icon`, `icon-edge`, `paint-transition`, `press-give`, `focus-ring-outer`, `focus-ring-inset`, `focus-ring-inside`, `disclosure-mark`, `popup-surface`, `modal-surface`, `modal-veil`, `option-row`, `option-indicator`, `option-caption`, `choice-label`, `choice-label-checked`, `popup-row`, `popup-row-marked`, `choice-group`, `choice-row`, `choice-chip`, `choice-chip-disabled`, `segmented-track`, `segment-button`, `check-box`, `check-box-on`, `check-box-disabled`, `check-box-on-disabled`, `check-box-off`, `drawn-mark`, `drawn-mark-shown`, `forced-chosen`, `forced-chosen-disabled`, `forced-fill`, `data-surface`, `data-band`, `data-row`, `data-row-press`, `data-row-tint`, `chip-box`, `loader-mark`: controls with their states bound, for the registry's skins ([below](#skin-utilities)). |

`neutral.css` is the only theme that ships today. The controls, the skin utilities and the states aren't the theme's own: they're in `controls.css`, a file beside the themes that every shipped theme imports as its first line and that's no entry point of its own. What a theme applies to the page by itself is in `page.css` beside it, which every shipped theme imports next. Each of them reads a role's variable or applies a role's class and holds no value, so 1 copy serves every theme, and a theme that draws a control its own way redeclares that `@utility` after the import. A test holds any theme added to `rainbowindex/themes/` to this set, reading the utilities and the states from `controls.css`'s `@utility` and `@custom` blocks, so a component styled against one theme is styled against all of them.

`page.css` sets the control heights on `:root`: `--control-height-sm`, `--control-height-md`, `--control-height-lg` and `--control-height-xl` (24px, 28px, 32px and 40px), and `--touch-height` (40px). `field-size`, `control-sm`, `control-md`, `control-lg`, `control-size`, `action-control`, `popup-row` and `choice-row` read them, so retuning a step or the touch height is 1 declaration on `:root` after the theme. Under a coarse pointer it also sets `--control-height: var(--touch-height)`. `action-control` reads that, with the `lg` height where it's unset, and a skin with sizes of its own refines it.

### Contrast in the neutral theme

The theme holds its roles to WCAG 2.2 contrast, in light and in dark, and compiles with no `RI-1106` when each role is used the way its class names it.

| Role | Measured on | Ratio |
| --- | --- | --- |
| `primary-foreground` to `secondary-foreground-solid` | Every surface and control fill | 4.5:1 |
| Each status as text | The surfaces and its own `-subtle` tint | 4.5:1 |
| Each `syntax-*` role | Every well a code card draws, and the `card` tint inline code sits on | 4.5:1 |
| `tertiary-foreground`, which repeats what a label says as a hint or a placeholder | Every surface and control fill | 3:1 |
| `critical-placeholder-foreground` | An invalid field's tints | 3:1 |
| The focus edge, a checked control (`accent-solid`), the `tertiary-foreground-solid` mark | The surface around it | 3:1 |
| The label on every solid fill, at rest, under the pointer and pressed | That fill. 3:1 is the threshold for a control set in the medium weight. | 3:1 |

A role is exempt only by category: a disabled role, as WCAG exempts an inactive control. A border or a divider, which is decorative, since a control is found by its fill and its shadow. A ground no ink is set on, such as `overlay` and `container-recessed`. The hover or press step of a tint, whose pair at rest is measured.

**A fill isn't a text role, and isn't held to a text role's contrast.** A `-solid` is the fill of a badge, a box or a button: `positive-solid` is `oklch(0.641 0.133 157.7)`, a green that carries a near-white label at 3:1 and is too light to read as text on white. The status as text is the `-foreground` role: `positive-foreground` is `oklch(0.52 0.126 157.7)` in light mode, 4.5:1 on every light surface. So `text-positive-foreground` is the readable role and `bg-positive-solid` the fill. `RI-1106` measures a color where your build writes it as text and nowhere else, so it says nothing about either fill, and tells you about `text-positive-solid`.

### Changing the values

Redeclare a token after the import. Later blocks win, and no class in your markup changes:

```css
@import "rainbowindex/themes/neutral.css";

@color {
	accent-solid: oklch(0.55 0.2 280) / oklch(0.75 0.14 280);
	on-accent-solid-foreground: oklch(1 0 0) / oklch(0.2 0.04 280);
}
```

`accent-solid` and `on-accent-solid-foreground` are a fill and its label, so change them together. The cost: each role is its own token, so the other accent roles keep their values. A full rebrand also redeclares `accent-solid-hover`, `accent-solid-active`, `accent-solid-disabled`, the `accent-subtle` tints, `accent-foreground`, `on-accent-subtle-foreground` and the `accent-border-*` lines.

The compiler checks the result: a value that fails APCA against your own paper and ink says so at build time with `RI-1106`, a role token as a generative stop does, and both sides of a pair. It checks the values your build writes as text: `text-on-accent-solid-foreground` is checked and `bg-accent-solid` isn't, since a fill says nothing about the label that sits on it.

A duration or a curve changes the same way. `@duration { fast: 100ms; }` retimes every transition that reads `--duration-fast`. The entrances `popup-in` and `overlay-in` read `--duration-normal` and `--ease-standard`, so retiming those retimes them too. `pulse` and `turn` keep times of their own.

Light and dark are declared as pairs, so the tokens flip with no second theme and no class toggling. See [how dark mode works](#how-dark-mode-works) to drive `dark:` off a class or an attribute instead.

### What a theme doesn't include

No fonts and no element styles. `@font` points at files only your project has, and a preset that restyled `body` would make decisions on your behalf that are hard to see and harder to undo. Themes are tokens (colors, type, radii, shadows, motion) and the utilities controls share: the focus ring, a field in each of its states, a disabled control. Nothing in a theme knows what a component is. A utility styles only what names it. The size of a component, its padding and its corners belong to its skin.

In every shipped theme, 2 things apply themselves, from `page.css`: the control heights above and the reduced-motion rules below.

### Shared control geometry and motion preferences

The neutral theme's `focus-ring` is a 2px `accent-border-focus` outline on the control's own edge. An outline takes no room and composes with any shadow, so focus doesn't move the box or replace its elevation. The default skins reset native paint in the base layer with `native-reset`, so your utility classes remain usable: `@layer base { [data-ui="kbd"] { @a native-reset; } }` takes off the border, fill, padding, font and focus edge a browser draws, and measures the box from its border. It isn't part of `control-base`, which a skin applies above the base layer, where a reset would undo your classes. Forced colors keep a system Highlight outline.

A resting `field-box` is a raised control: `component-on-container-strong`, lifted by `shadow-default`, with a 0.5px inset edge that stays clear until a state colors it. `field-hover` moves it a step under the pointer, darker in light mode and lighter in dark. `field-focus` rings it in the accent inside and out. `field-invalid` tints it `critical-subtle` with a critical inset edge and no lift, and `field-invalid-focus` adds the outer ring while keeping the critical color. `field-disabled` takes its own fill and ink. Forced colors keep a visible system-colored resting boundary.

Radii nest by subtraction: a corner inside a corner is the outer radius less the inset between them, so a 12px (`2xl`) well with a 4px inset holds an 8px (`lg`) control.

CSS motion follows system reduced motion. For an application preference, set `data-reduced-motion="true"` on the document element. This public theme attribute suppresses transitions, repeated animation and smooth scrolling across the page, and sets `--press-scale` to 1.

- Motion of your own app's takes MotionConfig `reducedMotion="always"` alongside it.
- Script of your own can read `document.documentElement.dataset.reducedMotion` and `matchMedia("(prefers-reduced-motion: reduce)")` to answer for both triggers.
- A result or a reading interval keeps its normal duration.

### Skin utilities

The registry's skins draw their controls from a second set of utilities that carry their states as well as their paint. Each one binds the state utilities above to the attributes the headless parts write (`:disabled` or `data-disabled`, `aria-invalid="true"`, `data-state`, `data-active`, `:focus-visible`) in nested rules under the selector that applies it. A skin applies a utility to a part and writes only what's its own, so how a field or a trigger answers the pointer, focus and validation is decided once, in the theme.

| Utility | What it draws |
| --- | --- |
| `field-control` | A field drawn as its own box: an `input`, a `textarea` or a select's button. Rest, hover, focus, invalid and disabled. An open list holds the hover and drops the focus ring. |
| `field-host` | A box that holds its field beside marks or buttons of its own (an affix, a combobox, a sensitive input), and takes its states from the field inside it. |
| `field-quiet-ink` | The ink of what a field says quietly beside its value: a unit, a sign, the placeholder. |
| `field-affix` | A unit, sign or currency in a field's box: the quiet ink, its own width as written and out of the pointer's way. |
| `field-size` | The 4 field heights, read from `data-size` on the box or on the `input`/`textarea` it holds: the control heights `sm` 24px, `md` 28px, `lg` 32px with no attribute, `xl` 40px. Sets `--field-height`, and the corner and mark of a control inside the box. |
| `field-inset-control` | A button inside a field's box: 8px less than the box, on a corner 4px tighter, both from `field-size`. |
| `field-ghost`, `field-inline` | A field with no box at rest, applied after `field-control`. `field-inline` also fills under the pointer and while focused. Invalid rings in critical. |
| `trigger-control` | The secondary button as the trigger of a panel or a disclosure. Refused on `:disabled`, `data-disabled` or `aria-disabled="true"`. Its forced-colors edge is `forced-button-edge`, in `GrayText` while it refuses. |
| `primary-control`, `tertiary-control`, `transparent-control` | The button looks, for a control another item draws: at rest, under the pointer, pressed and refused. The 2 that draw a box, a fill, keep `forced-button-edge` under forced colors. The transparent one has no box to keep. |
| `button-shape` | A button's words and mark side by side in its middle, in a control's words. A look and a size complete it. |
| `control-sm`, `control-md`, `control-lg` | The button sizes, for a control another item draws: the `sm`, `md` and `lg` control heights, 24px, 28px and 32px. Under a coarse pointer, `md` and `lg` take the touch height, 40px. Each also sets `--control-size` to its height. |
| `control-size` | What `control-md` and `control-lg` share: the height `--control-size` states, its mark at the control's icon size and the touch height under a coarse pointer. A size of your own states `--control-size` and its corner. |
| `control-square` | A control that holds only its mark: as wide as `--control-size`, with no inset, and its own width in a row that shrinks. Apply it with a size. |
| `control-label` | The words of a control: the medium weight of the small body. |
| `control-icon` | A 16px icon in a control, which keeps its size however its row shrinks. |
| `icon-edge` | An icon at an edge of a box sits `--icon-offset` closer to it than the words keep (`--edge-inset`), at the start, at the end or at both for an icon alone. It sees an icon as an `svg` child of the box, so words beside one are wrapped in an element of their own, and `data-icon="start"`, `"end"` or `"only"` says where one it can't see is. What it sees weighs no more than the box, so a rule of the skin's after it still wins. |
| `paint-transition` | Ink, fill and shadow, fast on `--ease-standard`, and the press on its own curve. The list is also `--paint-transition`, for a part that moves something else too. |
| `press-give` | The press: 97% under the finger. Less motion sets `--press-scale` to 1. |
| `focus-ring-outer` | `focus-ring` on the part's own `:focus-visible`: keyboard focus on its edge, bound by the utility rather than by the skin. |
| `focus-ring-inset` | Keyboard focus inside the edge, for a part whose edge is the edge of something else. |
| `focus-ring-inside` | The same ring with no `:focus-visible` of its own, for a skin that says when it shows. |
| `disclosure-mark` | A 16px chevron that turns over while what it opens is open. |
| `popup-surface` | The surface of a panel that pops out of a control: corners, sunken fill, lift and `forced-edge` under forced colors. |
| `modal-surface` | The surface of a modal window, a dialog's: 16px corners, the modal fill and the default lift, in the body type, on the modal layer. The window takes the focus itself, so it rings inside its edge, and forced colors keep its edge. Where it stands and how wide it is are the part's. |
| `modal-veil` | The veil behind a modal window: the overlay fill over the screen on the modal layer, in on `animate-overlay-in` and out while `data-state="closed"`, both timed by `--veil-duration` and `--veil-ease` (the normal duration on the standard curve unless the part sets them). |
| `popup-row`, `popup-row-marked` | A row of a popup list, a listbox's or a menu's, and the look of the row a key would take. The skin says which row that is. |
| `option-row`, `option-caption` | A listbox row, marked while `data-active`, and the caption of a group of rows. |
| `option-indicator` | The 16px check of the chosen row, 8px in from the row's end, in the secondary ink. In a row that says `data-disabled`, the gray of the row's words (`GrayText` in forced colors). The row pads its end for it. |
| `choice-label`, `choice-label-checked` | The words of a checkbox, radio or switch. The skin says when the choice is made. |
| `choice-group`, `choice-row` | A list of choices and a row of it: the rows of a checkbox group or a radio group, over the bar of `highlight`. |
| `choice-chip` | The raised chip under the choice of a set of segments: a pressed toggle, a chosen mode, the bar under a chosen row. |
| `choice-chip-disabled` | That chip while its choice refuses a press, over `choice-chip`: the muted fill of a refusal, with no edge, as `primary-control` and `tertiary-control` refuse. |
| `segmented-track` | The gray well a set of segments sits in, edge to edge, on its middle line: a toolbar of toggles, a field's modes, a slider's track. Its corners are the skin's, from the size of its segments. |
| `segment-button` | A segment of the set: quiet ink at rest and the primary ink under the pointer. `choice-chip` in the primary ink while it's `chosen`, which the pointer leaves as it is. `control-disabled` on a refusal, chosen or not, with `choice-chip-disabled` on a chosen one that refuses. Under forced colors the chosen one takes `forced-chosen`, and a chosen one that refuses takes `forced-chosen-disabled`. |
| `check-box`, `check-box-on`, `check-box-disabled`, `check-box-on-disabled`, `check-box-off` | The box of a checkbox, alone or in a menu row, in each state. The skin says when, forced colors take the palette and an empty box takes the strong edge under more contrast. |
| `drawn-mark`, `drawn-mark-shown` | An icon used as a mark, hidden and then wiped in from its start. Any icon, whatever its strokes. |
| `loader-mark` | The turning `loader` icon, on `animate-turn`. Held still under less motion. |
| `forced-edge` | A 1px `CanvasText` outline under forced colors, nothing else. |
| `forced-button-edge` | The same edge in `ButtonText`, for a button look that draws a box. |
| `forced-fill` | A line or a bar drawn as a fill keeps it in `CanvasText` under forced colors. |
| `forced-chosen` | The current page, tab, day or row takes `Highlight` and `HighlightText` under forced colors, and keeps them while the pointer rests on it or presses it, whatever a skin's hover rule says. |
| `forced-chosen-disabled` | A chosen thing that refuses a press keeps `Canvas` under it, its words in `GrayText` and a 1px edge inside it in `GrayText` under forced colors, which tells it from the things beside it that aren't chosen. A part that takes it sets `forced-color-adjust: none`, as a part that takes `forced-chosen` does. |
| `data-surface` | The surface rows of data sit on, a table's or a grouped table's: the container with an 8px corner, no edge and no lift. |
| `data-band` | A band across rows of data, a table's head or a group's header: the component fill as a layer over the part's own fill, so a head that holds over rows paints the container under it and stays opaque. Forced colors drop the layer. |
| `data-row`, `data-row-press`, `data-row-tint` | A row of data, a table's or a grouped table's. `data-row` on the row sets `--data-row-tint` to the `transparent-hover` tint under the pointer, with focus inside it or while `aria-selected="true"`, and paints nothing, so its own fill, its stripe, stays. `data-row-press`, after it, deepens the tint to `component-hover` while the row is pressed. Apply it only where a row takes a press. `data-row-tint` paints the tint, as a fill, on what covers the row: a table's cells, or a layer a row that's 1 box lays over itself. |
| `chip-box` | The box of a chip, a badge or a grouped table's reference: 20px tall, 6px of room at each end, 4px corners, held in `--chip-height`, `--chip-room` and `--chip-corner`, which a part with sizes sets. |

Under forced colors, `control-disabled` grays the ink to `GrayText`, and a utility that applies it inherits that.

### States

The theme names the states a control answers once, as `@custom` variants over the attributes the headless parts write, and its utilities paint their states under those names. A skin, or an app, can put its own class under one too: `@a refused:opacity-50`.

| State | When |
| --- | --- |
| `refused` | The control refuses a press: `:disabled`, or `data-disabled` or `aria-disabled="true"` on one that keeps its focus. |
| `pressable` | The control takes a press, the opposite of `refused`. `hover:pressable:` is the pointer over it, and `active:pressable:` the press. |
| `field-held` | A field under the pointer while it takes input, or holding its list open (`data-state="open"`). |
| `field-focused` | A field's keyboard focus while no list is open: the open list's marked row shows where the keys are. |
| `host-field` | The `input` or `textarea` inside a box that holds its field (`field-host`). |
| `host-held`, `host-focused`, `host-invalid`, `host-refused` | That box under the pointer while its field takes input. While its field has keyboard focus, or the box holds its list open. While its field says `aria-invalid="true"`. While its field refuses input, or the box says `data-disabled`. |
| `chosen` | The one of a set that's chosen, as the parts write it: `data-status="pressed"` on a toggle, `data-status="checked"` on a mode or a radio. |

An invalid or a disabled field is the built-in `aria-invalid:` and `disabled:`. Inside a `@utility`, the classes an `@a` applies under a single state are one rule, as in a stylesheet, so a state is written `@a field-held:field-hover;` or `@a refused:(control-disabled bg-disabled);`, with 1 `@a` per state in the order the states win, the order a skin's rule takes its `@a` lines in too. Every rule an `@a` writes comes before the rules the body nests itself, wherever they stand, so a state that writes a declaration beside its classes is a nested rule after them, spelled as the named state is.

## `@preflight`

The preflight is on in any activated stylesheet, whether or not it says `@preflight;`. It sits in `@layer base`, or in the layer `@cascade` names for the base, so every rule of yours outranks it. Turn it off, or a category of it, here.

| Form | Effect |
| --- | --- |
| `@preflight;` | All 6 categories on. |
| `@preflight off;` | All off. |
| `@preflight { forms: off; }` | Selective. Merges with earlier `@preflight` bodies. |

The categories: `core` (box model and resets), `typography`, `content` (media and lists), `forms`, `interactive` (focus and dialog) and `modern` (the color-scheme wiring and modern properties). Each takes `on` or `off`, or `true` or `false`.

A category it doesn't know, a value it can't read and any word after `@preflight` other than `off` warn with `RI-1054` and change nothing, so `@preflight of;` reads as `@preflight;`.

The focus fallback in `interactive` is a 2px outline in the text color on any `:focus-visible` element, written as `:where(:focus-visible)` in `@layer base`. It weighs nothing, so a rule there that names the element, such as a component's `all: unset` reset, replaces it whatever order the stylesheets load in, with no `:focus-visible` copy of its own selector.

## `@source`

```css
@source "emails/**/*.html";
@source not "src/**/legacy/*";
@source inline("underline text-brand-500");
```

Patterns must stay inside the working directory. A `..` segment is rejected with `RI-1404`. `inline(…)` takes 1 quoted string. Written without its quotes, it warns with `RI-1055` and is skipped, rather than read as a file pattern.

See [source-scanning.md](source-scanning.md) for the full rules.

## `@cascade`

```css
@cascade utilities;              /* wrap all output in a single layer */
@cascade {
	order: base, components, utilities;
	utilities: utilities;
	base: base;
}
```

The simple form wraps all generated output in a single cascade layer. The body form declares the layer order and places the utility and base sections. The last `@cascade` directive wins. The output is ordinary `@layer` CSS. An unknown option warns with `RI-1120`.

A component stylesheet imported in the `components` layer needs the body form when the stylesheet puts its utilities in a layer, with `components` ahead of them.

`@layer` itself is standard CSS and passes through like `@media`: `@layer widgets { .card { … } }` stays as you wrote it.

## `@register`

```css
@register --glow, --lift {
	syntax: "<length>";
	inherits: false;
	initial-value: 0px;
}
```

Writes CSS `@property` rules. The defaults are `syntax: "*"` and `inherits: false`.

- A block can also list its properties, each with its own initial value: `@register { syntax: "<length>"; --a: 0px; --b: 8px; }`.
- `inherits` takes `true`/`false` or `on`/`off`, like every flag. Any other value warns with `RI-1031` and leaves the default.
- A typed syntax without `initial-value` is dropped with `RI-1029`, because browsers ignore such a registration.
- A name must start with `--`. Any other warns with `RI-1028` and is skipped.
- A name declared twice warns with `RI-1030`, and the last wins.
- An unknown entry, or a block that declares no properties, warns with `RI-1031`.

## Rules every directive follows

A CSS file activates Rainbow Index when it contains a directive or an import of `"rainbowindex"`, `"rainbowindex/index.css"`, `"rainbowindex/tailwind.css"` or a theme such as `"rainbowindex/themes/neutral.css"`. `rainbowindex/index.css` holds only `@preflight;`. `rainbowindex/tailwind.css` is the optional Tailwind preset.

- **Removals.** `key: initial;` removes a token in a body that names tokens. A name that isn't there warns with `RI-1103`. A body of options (`@fluid`, `@spacing`, `@preflight`, `@cascade`, `@register`, `@color dark`) and a `@font` body take no removals: `key: initial;` there warns with `RI-1054`.
- **Words after a directive.** A word after a directive that takes none, such as `@shadow card { … }` or `@color light { … }`, warns with `RI-1034`. The word is ignored, and the body still applies.
- **Taking a built-in class.** A scale entry named like a built-in class warns with `RI-1124`. `@rounded { full: 30px; }` replaces `rounded-full`, and the message says which side wins.
- **Nesting.** A directive nested inside a standard block at-rule such as `@media`, `@supports` or `@layer` still applies globally and warns with `RI-1036`. It's removed from the output like any other directive. The wrapper stays, with whatever else it holds.
- **Conditional imports.** An `@import` with a condition puts a file's directives in exactly that place: `@import "./tokens.css" layer(base);` and `@import "./dark.css" (prefers-color-scheme: dark);` are read, and their tokens apply everywhere. Write a dark value as the second half of a pair instead.
- **Standard at-rules.** They pass through untouched: `@font-face`, `@keyframes`, `@property`, `@import` of other files, `@media`, `@supports`, `@container`, `@page`, `@layer` and the rest.
- **Case.** A standard at-rule is read in any case, as CSS reads it: `@IMPORT "rainbowindex"` activates the file, is inlined and is taken out of the output like `@import "rainbowindex"`, on every surface. A directive's name is read as written: `@Color` and `@REFERENCE` are no directives, but unknown at-rules, which a browser drops. Keywords, function names, property names, units and color names are compared ASCII case-insensitively, as CSS compares them, so a non-ASCII letter never folds into an ASCII one: the Kelvin sign `K` (U+212A) isn't a `k`.
- **Input size.** The CSS input limit is 5 MB.

### Names

There's 1 set of name characters: letters, marks, digits, hyphens and underscores, [the set the source scanner reads in a class](source-scanning.md#what-gets-extracted). An entry key in any directive, a `@utility` name and a `@breakpoint` name are held to it, so `café` and `ふわっ` name a color, a shadow or a breakpoint as `brand` does, and `rainbowindex generate-types` types them as it types `brand`. A name outside it is skipped with `RI-1035`.

Case is what the scanner asks past the characters, and directives report it rather than refusing the name. The scan drops a mixed-case class, so `@color { Café: 0.18 330; }` makes a `.bg-Café-500` that `class="…"` can't reach. The token is kept, because `@a`/`@apply` and inline `@source` still reach it, and `RI-1038` says so. The exceptions are `@breakpoint`, whose names are variants (the scan reads `Café:p-1`), and the `DEFAULT` that names a bare `rounded`, `shadow` or `blur`.

A `@custom` variant name is narrower: ASCII letters, digits, hyphens and underscores, starting with a lowercase letter.

## Directive list

| Directive | Purpose |
| --- | --- |
| [`@color`](#color) | Color tokens and dark-mode options. |
| [`@text`](#text) | Text size tokens. |
| [`@spacing`](#spacing) | The spacing base unit. |
| [`@breakpoint`](#scale-directives) | Breakpoint tokens. |
| [`@rounded`](#rounded) | Corner shape and named radii. |
| [`@shadow`](#scale-directives) | Shadow tokens. |
| [`@weight`](#scale-directives) | Font weight tokens. |
| [`@ease`](#scale-directives) | Easing tokens. |
| [`@blur`](#scale-directives) | Blur tokens. |
| [`@z`](#scale-directives) | Named z-index tokens. |
| [`@leading`](#scale-directives) | Line-height tokens. |
| [`@tracking`](#scale-directives) | Letter-spacing tokens. |
| [`@opacity`](#scale-directives) | Named alpha tokens. |
| [`@duration`](#scale-directives) | Named duration tokens. |
| [`@animate`](#animate) | Named animations with keyframes. |
| [`@fluid`](#fluid) | Fluid type and spacing ranges. |
| `@font` | Font slots. See [fonts.md](fonts.md). |
| [`@preflight`](#preflight) | Base style control. |
| [`@utility`](#utility) | Custom utilities. |
| [`@custom`](#custom-and-slot) | Custom variants. `@slot` marks the insertion point. |
| [`@source`](#source) | Scan globs. See [source-scanning.md](source-scanning.md). |
| [`@cascade`](#cascade) | Cascade-layer placement of the output. |
| [`@register`](#register) | CSS `@property` registration. |
| `@apply` / `@a` | Utility composition inside a rule. See [postcss-plugin.md](postcss-plugin.md). |

## Default theme reference

| Scale | Default tokens |
| --- | --- |
| Colors | `theme` only, a generative neutral. Plus the fixed names `black`, `white`, `paper`, `ink`, `transparent`, `current`, `inherit`. |
| Text | No tokens. `text-[v]` still works. Named sizes come from `@text`. |
| Spacing | `base: 0.25rem`. |
| Breakpoints | No tokens. Responsive and container variants come from `@breakpoint`. |
| Rounded | No tokens. A radius is a spacing multiple: `rounded-4`. Plus `none` and `full`. Named radii, and the `DEFAULT` that bare `rounded` reads, come from `@rounded`. |
| Shadows | The [elevation shadows](#elevation-shadows): `px`, `1` to `7`, `1-inset` and `2-inset`. `shadow-none`, `shadow-{color}` and `shadow-[v]` still work. Other names, and the `DEFAULT` that bare `shadow` reads, come from `@shadow`. |
| Weights | No tokens. `font-500` and `font-[850]` still work. Names come from `@weight`. |
| Easing | No tokens. `ease-linear` and `ease-[v]` still work. Names come from `@ease`. |
| Blur | No tokens. `blur-none` and `blur-[v]` still work. Names come from `@blur`. |
| Leading | No tokens. `leading-px` and `leading-[v]` still work. Named values come from `@leading`. |
| Tracking | No tokens. `tracking-[v]` still works. Named values come from `@tracking`. |
| Animations | No tokens. `animate-none`, `animate-[v]` and the enter and exit effects still work. Names come from `@animate`. |
| Fonts | `sans`, `serif` and `mono`, each holding its system stack until `@font` gives it a family. |
| Z, opacity, duration | Empty. Numeric class forms are computed. |
| Fluid | No range. Every fluid utility needs `@fluid { min; max; }`. |

A token reaches `:root` only when something the build writes reads its variable: a class, your own CSS, another token's value, a `@keyframes` body or an `@register` initial value. The color, text, font and animation classes read theirs. The classes of every other scale write the value, so those variables reach `:root` only when something else reads them.

These are written whether or not anything reads them: `--spacing`, `--color-paper`, `--color-ink`, every radius and every `@fluid` range you declare. The preflight's `core` category reads `--font-sans` and `--font-mono`.

The output order is: imports, `@property` rules, `@font-face` rules, `:root`, `[data-theme]` overrides, corner shape, keyframes, preflight, utilities.

## Limits

- CSS input: 5 MB (`RI-1019`).
- `@color`: 500 entries per block (`RI-1101`).
- `@font`: 20 slots per block (`RI-1216`).
- `@utility` body: 10,000 characters (`RI-1015`).
- `@custom` selector: 2,000 characters (`RI-1016`).
- Color stops: integers 1 to 999. For the poles, use `paper` and `ink`.

## Removed spellings

These do nothing. Write the form in the middle instead. The ones that still read as CSS, a declaration in `@animate` and the 2 `@layer` forms, warn with `RI-1046`, which names the form to write. Every other one warns as what the grammar now says of it.

| You wrote | Write | Warns with |
| --- | --- | --- |
| `!key;` | `key: initial;` | `RI-1035` |
| `name: <shorthand>;` in `@animate` | `name { animation: <shorthand>; @keyframes name { … } }` | `RI-1046` |
| `name: <shorthand> { <keyframes> }` in `@animate` | `name { animation: <shorthand>; @keyframes name { … } }` | `RI-1053` |
| `key: <value> { … }` in `@color` | `key { ramp: <value>; … }` or `key { value: <value>; … }` | `RI-1053` |
| `inline;`, `parabolic;`, `no-parabolic;` in a `@color` block | `data-theme: true;`, `parabolic: true;`, `parabolic: false;` | `RI-1127` |
| `parabolic;`, `shift;` and their `no-` forms in `@fluid` | Delete them. They never had an effect. | `RI-1054` |
| `name-* { … }` in a directive's body | `name-\* { … }` | `RI-1035` |
| `@apply variant:{ … }` | `@apply variant:( … )` | `RI-1005`, for the `variant:` the statement ends at |
| `@layer { order: … }` | `@cascade { order: … }` | `RI-1046` |
| `@layer name;` | `@cascade name;` | `RI-1046` |

The last 2 are left as the standard CSS at-rules they are, so a `@layer name;` declares a cascade layer and wraps nothing. The `@font` spellings are in [fonts.md](fonts.md#removed-forms).

## Diagnostic codes on this page

The 10xx range covers compilation and directives. The 11xx range covers colors. The most common ones:

| Code | Meaning |
| --- | --- |
| `RI-1011` | A `//` line comment. The rest of the line is skipped. |
| `RI-1012` | A directive didn't parse and was skipped. |
| `RI-1020` | Invalid `@spacing` base. |
| `RI-1032` | A custom utility takes a built-in class name. Yours wins. |
| `RI-1036` | A directive is nested inside a standard at-rule. |
| `RI-1046` | A removed directive spelling that still reads as CSS. It does nothing. |
| `RI-1052` | An `@custom` states something a variant can't hold. |
| `RI-1053` | A `{ … }` block where a directive's body takes none. |
| `RI-1054` | An option `@fluid`, `@spacing`, `@preflight` or `@rounded` doesn't take, or a value it can't. |
| `RI-1101` | Invalid `@color` value, or too many entries. |
| `RI-1105` | A bare name is neither a color you declared nor one CSS has. |
| `RI-1106` | A color the build writes as text has low contrast against both paper and ink. A fill isn't measured. |
| `RI-1124` | A scale entry takes a built-in class name. |

The full table is in [diagnostics.md](diagnostics.md).
