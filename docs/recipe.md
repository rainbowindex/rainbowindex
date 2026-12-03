# Recipes

`recipe()` lets you say "a button has a size and a tone, and these are the only valid values", with types, and get an ordinary class string back. Nothing is styled at runtime and nothing is injected.

```ts
import { recipe } from "rainbowindex/recipe";

export const button = recipe({
	base: "inline-flex items-center justify-center rounded-card font-medium transition",
	variants: {
		tone: {
			solid: "bg-brand-600 text-white hover:bg-brand-700",
			quiet: "text-brand-700 hover:bg-brand-50",
			danger: "bg-red-600 text-white hover:bg-red-700",
		},
		size: {
			sm: "h-8 px-3 text-sm",
			md: "h-10 px-4",
			lg: "h-12 px-6 text-lg",
		},
		block: { true: "w-full" },
	},
	compoundVariants: [{ tone: "solid", size: "sm", class: "shadow-sm" }],
	defaultVariants: { tone: "solid", size: "md" },
});

button();                            // base + solid + md
button({ size: "sm" });              // base + solid + sm + shadow-sm
button({ tone: "quiet", block: true });
button({ size: "xl" });              // ✗ Type error: "xl" isn't a size
```

The classes live in the config, and the scanner reads them there: `recipe` sits beside `cva` and `tv` on its variant-helper list, so a build finds them with no configuration. The cost is the one every class has: write whole class names, because the scanner doesn't run your code.

## The config

| Field | Type | Default | What it does |
| --- | --- | --- | --- |
| `base` | anything `ri()` accepts | none | The classes every call starts from. |
| `variants` | `{ group: { option: classes } }` | none | The variant groups. Their declaration order is their merge order. |
| `compoundVariants` | array of rules | none | Classes that apply when several variants take given values. See [compound variants](#compound-variants). |
| `defaultVariants` | `{ group: option }` | none | The value a group takes when the caller passes none. |

All 4 are optional. `recipe(config, options)` takes one option: `merge`, a function of type `(...inputs: ClassInput[]) => string`, which defaults to the module-level `ri()`. See [SSR and client bundles](#ssr-and-client-bundles).

## Props

Each variant group becomes one optional prop.

| You write | The prop accepts |
| --- | --- |
| `size: { sm: …, md: … }` | `"sm" \| "md"` |
| `block: { true: … }` | `boolean` |
| `block: { true: …, false: … }` | `boolean` |

A group whose only option names are `true` and `false` takes a boolean, which is what a React component wants to forward. Any other group takes its option names, and a name that isn't one of them is a type error. At runtime, an option that isn't in the group adds no classes and doesn't throw.

Two props aren't variants:

```ts
button({ size: "sm", class: "mt-4", className: "self-end" });
```

`class` and `className` are the caller's own classes. Both spellings are accepted and both are applied, last, so they override what the recipe produced by the rules of [`ri()`](class-merge.md#conflict-rules): `button({ class: "px-2" })` drops the size's `px-4`. A longhand doesn't drop a shorthand to its left, and neither a variant nor `!` crosses over, so a caller's `p-2` doesn't replace a recipe's `hover:p-4` or `p-4!`.

### Opting out of a default

`undefined` means "not passed", so the default applies. `null` means "none" and suppresses the default:

```ts
button({ size: undefined }); // md, the default
button({ size: null });      // no size classes at all
```

## Merge order

1. `base`
2. each variant group, **in the order the groups are declared**
3. each compound rule, in array order
4. the caller's `class` and `className`

Later wins where 2 classes conflict, because that's what `ri()` does. So a compound rule beats the plain variants it refines where they set the same properties, and the caller beats the recipe the same way.

```ts
const padded = recipe({ base: "p-2", variants: { size: { lg: "p-8" } } });
padded({ size: "lg" }); // → "p-8", not "p-2 p-8"
```

## Compound variants

A compound rule applies when each variant it names has the value it names. Defaults count: the first rule below fires for `button({ size: "sm" })` because `tone` defaults to `solid`.

```ts
compoundVariants: [
	{ tone: "solid", size: "sm", class: "shadow-sm" },
	{ size: ["sm", "md"], class: "gap-1" },   // an array matches any of its values
];
```

A rule takes `class`, `className` or both, and both are applied. A group that's unset with no default, or set to `null`, matches nothing, because a compound rule states a combination and an absent variant isn't part of one. A rule that names no group applies on each call.

A rule that names a group the recipe doesn't define can never apply, so it warns with [`RI-2013`](diagnostics.md), once at definition, in development only.

## Typing a component's props

```tsx
import { type PropsOf, recipe } from "rainbowindex/recipe";

type ButtonProps = PropsOf<typeof button> & React.ComponentProps<"button">;

export function Button({ tone, size, block, class: _c, className, ...rest }: ButtonProps) {
	return <button className={button({ tone, size, block, className })} {...rest} />;
}
```

`PropsOf` gives the variant props plus `class` and `className`, so a typo in a call site is caught at the call site. This component forwards `className` and drops `class`, which keeps `class` off the DOM element.

The package also exports `Recipe`, `RecipeConfig`, `RecipeOptions`, `RecipeProps`, `VariantProps`, `VariantValue`, `VariantGroup`, `VariantShape`, `CompoundVariant`, `RecipeClassValue` and `ClassInput` from `rainbowindex/recipe`.

## Extending a recipe

A recipe exposes the config it was built from:

```ts
const outlinedButton = recipe({
	...button.config,
	base: [button.config.base, "border border-current"],
});
```

That's the object you passed, not a copy. Treat it as read-only.

## SSR and client bundles

By default a recipe merges through the module-level `ri()`, which reads the published theme. With the Vite plugin or a bundler plugin there's nothing to do: they publish it in the browser and in SSR, and they cover modules that import `rainbowindex/recipe`. Without one of those plugins, follow [`ri()` versus `createRi()`](class-merge.md#ri-versus-createri).

Two cases need a bound merge, and both take the same option:

```ts
import { createRi } from "rainbowindex";

const button = recipe(config, { merge: createRi(snapshot) });
```

- **Multi-tenant SSR**, where one process renders more than one theme. See [many themes in one process](class-merge.md#many-themes-in-one-process).
- **A Next.js `"use client"` component**, where the client-boundary bundle doesn't reliably see the module state `publishSnapshot` wrote. Pass the bound `ri` your generated snapshot exports. See [frameworks.md](frameworks.md).

## What it doesn't do

- **No slots.** `tv()` can style several elements from one config, and `recipe()` returns one string. Compose 2 recipes instead.
- **No responsive prop values.** A per-breakpoint object as a prop value isn't supported. Write the variant classes with the breakpoint prefixes they need: `sm:h-8 lg:h-12`.
- **No runtime style injection.** The output is class names.

## Why not `cva` or `tv`

Both are good libraries with the same config shape, and you may not need to leave them. `cva` joins classes through `clsx` and leaves conflicts to you. `tv` merges with compiled tables of Tailwind CSS utilities, so a `@utility` you defined or a `@color` name needs an entry in its `twMergeConfig`. `recipe()` merges through [`ri()`](class-merge.md), which reads those names from your compiled theme, so `p-2` and `p-8` behave in a recipe as they do everywhere else.

The cost: `tv` has slots and `recipe()` doesn't, and `recipe()` needs a published theme to read your names. It warns with `[RI-2004]` when the default `ri()` has to guess about one.

`cva` and `tv` keep working: they're still on the scanner's helper list, and a project can use all 3. Only the merge differs.

## Diagnostic codes on this page

| Code | Meaning |
| --- | --- |
| `RI-2004` | The default `ri()` merged a theme-dependent class with no theme published. |
| `RI-2013` | A compound rule names a variant group the recipe doesn't define. Dev only. |

The full table is in [diagnostics.md](diagnostics.md).
