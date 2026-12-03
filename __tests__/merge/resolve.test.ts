/**
 * What `ri()` keeps, family by family: the claims merge/resolve.ts reads for a
 * class, seen through the merge they decide.
 *
 * Each family is a list of merges — what `ri()` is handed, and what it returns —
 * run against one theme, which declares the text sizes the dual-mode `text-*`
 * rows need (no type scale ships, so a size is a name a theme declares). A merge
 * that needs a theme of its own is a test of its own below the table, beside the
 * family it belongs to.
 *
 * A new case is a row in its family. A row whose comment names a bug is the
 * regression test for it.
 */

import { describe, expect, test } from "vitest";
import { analyzeMerge } from "../../src/merge/analyze.js";
import { claimsFor, type Merge, merges, riFor, snapshotOf } from "../helpers/merge.js";
import { resolveClass } from "../helpers/resolve.js";
import { presetTheme } from "../helpers/preset.js";
import { themeOf } from "../helpers/theme.js";

const TEXT_SIZES =
	"@text { xs: 0.75rem, 1.33; sm: 0.875rem, 1.43; base: 1rem, 1.5; lg: 1.125rem, 1.56; xl: 1.25rem, 1.4; }";

const ri = riFor(TEXT_SIZES);

/** `[a, b]` both ways round: two classes that claim nothing of each other's keep both. */
const apart = (a: string, b: string): Merge[] => [
	[`${a} ${b}`, `${a} ${b}`],
	[`${b} ${a}`, `${b} ${a}`],
];

const FAMILIES: Readonly<Record<string, readonly Merge[]>> = {
	display: [
		[["block", "flex"], "flex"],
		[["flex", "hidden"], "hidden"],
		[["inline-flex", "grid"], "grid"],
		// Display and logical sizing share the `inline`/`block` prefixes and set
		// different properties.
		["inline-block inline-4", "inline-block inline-4"],
		["inline inline-4", "inline inline-4"],
		// Bare `flex` is display; `flex-1` is the `flex` shorthand.
		["flex flex-1", "flex flex-1"],
	],
	position: [
		[["relative", "absolute"], "absolute"],
		[["fixed", "sticky"], "sticky"],
	],
	visibility: [
		[["visible", "invisible"], "invisible"],
		["sr-only not-sr-only", "not-sr-only"],
	],
	"z-index and order": [
		["z-10 z-50", "z-50"],
		["order-1 order-2", "order-2"],
	],
	overflow: [
		[["overflow-hidden", "overflow-auto"], "overflow-auto"],
		[["scrollbar-auto", "scrollbar-thin"], "scrollbar-thin"],
		[["scrollbar-thin", "scrollbar-none"], "scrollbar-none"],
		// The thumb and the track are two parts, each claimed on its own.
		[
			"scrollbar-thumb-[#f00] scrollbar-track-[#0f0]",
			"scrollbar-thumb-[#f00] scrollbar-track-[#0f0]",
		],
		["scrollbar-thumb-[#f00] scrollbar-thumb-[#00f]", "scrollbar-thumb-[#00f]"],
	],
	"flex and grid": [
		[["flex-row", "flex-col"], "flex-col"],
		[["items-start", "items-center"], "items-center"],
		[["justify-start", "justify-between"], "justify-between"],
		["flex-3 flex-5", "flex-5"],
		["flex-3 flex-auto", "flex-auto"],
		["grow-2 grow-3", "grow-3"],
		["shrink-0 shrink-2", "shrink-2"],
		["col-2 col-3", "col-3"],
		["row-2 row-3", "row-3"],
		["grid-cols-2 grid-cols-3", "grid-cols-3"],
		["col-span-2 col-span-full", "col-span-full"],
		// `place-self` is the shorthand of `align-self` and `justify-self`: it
		// overrides both to its left, and a longhand to its right is kept.
		[["self-center", "place-self-start"], "place-self-start"],
		[["justify-self-end", "place-self-start"], "place-self-start"],
		[["place-self-start", "self-center"], "place-self-start self-center"],
	],
	padding: [
		[["p-2", "p-4"], "p-4"],
		[["p-2 bg-red-500", "p-4"], "bg-red-500 p-4"],
		[["px-3.75", "px-4"], "px-4"],
		["p-[20px] p-4", "p-4"],
		["pt-2 pb-4", "pt-2 pb-4"],
		["px-2 py-4", "px-2 py-4"],
		// The shorthand wins over the longhands to its left; a longhand to its
		// right is kept.
		[["px-2 py-1", "p-4"], "p-4"],
		[["pt-2 pb-2 pl-2 pr-2", "p-4"], "p-4"],
		[["pl-2 pr-2", "px-4"], "px-4"],
		[["p-4", "px-2"], "p-4 px-2"],
		// A fluid pair is padding too.
		[["p-fluid-4/8", "p-4"], "p-4"],
		[["p-4", "p-fluid-4/8"], "p-fluid-4/8"],
	],
	margin: [
		[["m-0.75", "m-1"], "m-1"],
		[["m-2", "m-4"], "m-4"],
		[["mx-2 my-1", "m-4"], "m-4"],
	],
	sign: [
		// A negative shares its claims with the positive form, in both directions.
		[["-mt-2", "-mt-8"], "-mt-8"],
		[["-z-10", "-z-20"], "-z-20"],
		[["mt-4", "-mt-4"], "-mt-4"],
		[["-mt-4", "mt-4"], "mt-4"],
		[["-z-10", "z-50"], "z-50"],
		[["-mt-[2px]", "-mt-4"], "-mt-4"],
		[["-translate-x-[10px]", "translate-x-4"], "translate-x-4"],
		[["hover:-mt-2", "hover:mt-8"], "hover:mt-8"],
		[["-mt-2", "hover:-mt-8"], "-mt-2 hover:-mt-8"],
		[["-mt-2", "-mb-2"], "-mt-2 -mb-2"],
		[["-mt-2!", "-mt-8!"], "-mt-8!"],
	],
	gap: [
		[["gap-2", "gap-4"], "gap-4"],
		["gap-x-2 gap-y-4", "gap-x-2 gap-y-4"],
		[["gap-x-2 gap-y-4", "gap-8"], "gap-8"],
	],
	"space and divide": [
		["space-x-4 space-x-8", "space-x-8"],
		// `reverse` sets a scoped property of its own, so it composes with a width.
		["space-x-4 space-x-reverse", "space-x-4 space-x-reverse"],
		// Space margins are scoped (`~space:`), so they never merge with the
		// element's own margins.
		["space-x-4 mx-2", "space-x-4 mx-2"],
		["divide-x-2 divide-x-4", "divide-x-4"],
		["divide-x-2 divide-y-4", "divide-x-2 divide-y-4"],
		["divide-x-4 divide-x-reverse", "divide-x-4 divide-x-reverse"],
		// Divider widths are scoped (`~divide:`) away from the element's border.
		["divide-x-4 border-2", "divide-x-4 border-2"],
		// The divider styles share one scoped border-style key, `hidden` included.
		["divide-solid divide-hidden", "divide-hidden"],
	],
	fluid: [
		[["fluid-compact", "fluid-wide"], "fluid-wide"],
		[["fluid-compact", "p-4"], "fluid-compact p-4"],
	],
	sizing: [
		[["w-full", "w-1/2"], "w-1/2"],
		[["h-screen", "h-full"], "h-full"],
		["w-10 h-10 size-20", "size-20"],
		["w-full min-w-0 max-w-lg", "w-full min-w-0 max-w-lg"],
		["inline-4 inline-8", "inline-8"],
		["block-4 block-8", "block-8"],
		// Logical and physical sizes are distinct properties, as `ms` and `ml` are.
		["w-8 inline-4", "w-8 inline-4"],
	],
	inset: [
		[["top-0", "top-4"], "top-4"],
		[["inset-x-2 inset-y-4", "inset-0"], "inset-0"],
	],
	"text size and colour": [
		["text-lg text-red-500", "text-lg text-red-500"],
		["text-lg text-xl", "text-xl"],
		// The colour between two sizes survives, so the sizes conflict as sizes:
		// read as colours, all three would, and only `text-xl` would be left.
		["text-lg text-red-500 text-xl", "text-red-500 text-xl"],
		["text-red-500 text-blue-500", "text-blue-500"],
		["text-red-500/50 text-blue-500/75", "text-blue-500/75"],
		["text-sm text-black", "text-sm text-black"],
		["text-base text-inherit", "text-base text-inherit"],
		["hover:text-lg hover:text-red-500", "hover:text-lg hover:text-red-500"],
		// A line-height modifier keeps a size a size.
		["text-lg/7 text-xl/8", "text-xl/8"],
		["text-lg/7 text-red-500", "text-lg/7 text-red-500"],
		// A `color:` hint makes an arbitrary value a colour, and any other hint a size.
		[["text-[color:var(--x)]", "text-red-500"], "text-red-500"],
		[["text-red-500", "text-[color:var(--x)]"], "text-[color:var(--x)]"],
		[["text-[color:var(--x)]", "text-lg"], "text-[color:var(--x)] text-lg"],
		[["text-[length:var(--x)]", "text-lg"], "text-lg"],
		[["text-[length:var(--x)]", "text-red-500"], "text-[length:var(--x)] text-red-500"],
		// `text`'s modifier is a line height, so an arbitrary size takes it.
		["leading-6 text-[3px]/7", "text-[3px]/7"],
	],
	"text alignment": [
		[["text-left", "text-center"], "text-center"],
		["text-lg text-left", "text-lg text-left"],
		["text-red-500 text-left", "text-red-500 text-left"],
	],
	font: [
		["font-bold font-sans", "font-bold font-sans"],
		["font-bold font-350", "font-350"],
		["font-350 font-bold", "font-bold"],
		["font-350 font-sans", "font-350 font-sans"],
		["font-bold font-semibold", "font-semibold"],
		["font-sans font-mono", "font-mono"],
		// An arbitrary font stack is a family, not a weight; a number is a weight.
		[["font-[Georgia,_serif]", "font-bold"], "font-[Georgia,_serif] font-bold"],
		[["font-bold", "font-[Georgia,_serif]"], "font-bold font-[Georgia,_serif]"],
		[["font-[Georgia,_serif]", "font-sans"], "font-sans"],
		[["font-sans", "font-[Georgia,_serif]"], "font-[Georgia,_serif]"],
		[["font-[family-name:var(--f)]", "font-mono"], "font-mono"],
		[['font-["Inter"]', "font-bold"], 'font-["Inter"] font-bold'],
		[["font-[650]", "font-bold"], "font-bold"],
	],
	"leading and tracking": [
		["leading-tight leading-loose", "leading-loose"],
		["tracking-tight tracking-wide", "tracking-wide"],
	],
	decoration: [
		["decoration-2 decoration-red-500", "decoration-2 decoration-red-500"],
		["decoration-2 decoration-4", "decoration-4"],
		["decoration-2 decoration-[3px]", "decoration-[3px]"],
	],
	placeholder: [
		// Both emit `color`, but a placeholder's lands in `&::placeholder`: scoped,
		// so it never fights the text colour. Unscoped, the merge saw one property
		// claimed twice and dropped a class the author meant to keep.
		["text-red-500 placeholder-gray-400", "text-red-500 placeholder-gray-400"],
		["placeholder-gray-400 placeholder-blue-500", "placeholder-blue-500"],
		["placeholder-gray-400 text-red-500", "placeholder-gray-400 text-red-500"],
	],
	background: [
		["bg-red-500 bg-blue-500", "bg-blue-500"],
		["bg-transparent bg-red-500", "bg-red-500"],
		["bg-cover bg-contain", "bg-contain"],
		["bg-repeat bg-no-repeat", "bg-no-repeat"],
		// A colour, a size and an image set three properties; `bg` never claims the
		// `background` shorthand.
		[["bg-red-500 bg-cover", "bg-[url(/x.png)]"], "bg-red-500 bg-cover bg-[url(/x.png)]"],
		[["bg-red-500", "bg-[url(/x.png)]"], "bg-red-500 bg-[url(/x.png)]"],
		// A custom property is a colour.
		[["bg-(--brand)", "bg-red-500"], "bg-red-500"],
		[["bg-red-500", "bg-(--brand)"], "bg-(--brand)"],
		[["bg-[url(/a.png)]", "bg-[url(/b.png)]"], "bg-[url(/b.png)]"],
		[["bg-none", "bg-[url(/x.png)]"], "bg-[url(/x.png)]"],
		// An `image:` hint forces the image reading; a gradient is an image.
		[["bg-(image:--pattern)", "bg-[url(/x.png)]"], "bg-[url(/x.png)]"],
		[
			["bg-[image:linear-gradient(red,blue)]", "bg-red-500"],
			"bg-[image:linear-gradient(red,blue)] bg-red-500",
		],
		[["bg-[linear-gradient(red,blue)]", "bg-[url(/x.png)]"], "bg-[url(/x.png)]"],
		// A gradient direction's modifier is its interpolation method, so an
		// arbitrary direction takes it.
		["bg-linear-to-r bg-linear-[3px]/7", "bg-linear-[3px]/7"],
	],
	"gradient stops": [
		["from-red-500 from-blue-500", "from-blue-500"],
		["via-red-500 via-blue-500", "via-blue-500"],
		["from-red-500 via-green-500 to-blue-500", "from-red-500 via-green-500 to-blue-500"],
		// A stop honours a colour hint and a length hint: `[color:var(--c)]` was
		// read as a position, and `(length:--p)` as a colour.
		["from-10% from-[color:var(--c)]", "from-10% from-[color:var(--c)]"],
		["from-red-500 from-[color:var(--c)]", "from-[color:var(--c)]"],
		["via-30% via-(color:--c)", "via-30% via-(color:--c)"],
		["to-red-500 to-(length:--p)", "to-red-500 to-(length:--p)"],
		["to-90% to-(length:--p)", "to-(length:--p)"],
		// `via-none` merges with the via colours and composes with a position.
		[["via-none", "via-red-500"], "via-red-500"],
		[["via-red-500", "via-none"], "via-none"],
		[["via-30%", "via-none"], "via-30% via-none"],
	],
	"border width and colour": [
		["border-2 border-red-500", "border-2 border-red-500"],
		["border-2 border-4", "border-4"],
		["border-red-500 border-blue-500", "border-blue-500"],
		[["border-t border-b", "border-2"], "border-2"],
		// The block-start/-end width and colour set different logical properties.
		["border-bs-2 border-bs-[#f00]", "border-bs-2 border-bs-[#f00]"],
		["border-bs-[#f00] border-bs-[#00f]", "border-bs-[#00f]"],
		// A colour hint is a colour, beside a width.
		[["border-[color:var(--x)]", "border-red-500"], "border-red-500"],
		[["border-[color:var(--x)]", "border-2"], "border-[color:var(--x)] border-2"],
		[["border-(color:--x)", "border-red-500"], "border-red-500"],
		[["border-(color:--x)", "border-2"], "border-(color:--x) border-2"],
		[["border-t-[color:var(--x)]", "border-t-red-500"], "border-t-red-500"],
		[["border-t-[color:var(--x)]", "border-t-2"], "border-t-[color:var(--x)] border-t-2"],
		// An arbitrary length replaces the width.
		["border-2 border-[3px]", "border-[3px]"],
		["border-t-2 border-t-(length:--w)", "border-t-(length:--w)"],
		// The colour reading takes the alpha, on both halves of the family.
		["border-red-500 border-[50%]/7", "border-[50%]/7"],
		["border-2 border-[50%]/7", "border-2 border-[50%]/7"],
		// The `border` shorthand overrides the width, the style, the colour and
		// every side.
		[["border-2", "[border:1px_solid_red]"], "[border:1px_solid_red]"],
		[["border-red-500", "[border:1px_solid_red]"], "[border:1px_solid_red]"],
		[["border-dashed", "[border:1px_solid_red]"], "[border:1px_solid_red]"],
		[["border-t-2", "[border:1px_solid_red]"], "[border:1px_solid_red]"],
		[["border-t-red-500", "[border:1px_solid_red]"], "[border:1px_solid_red]"],
	],
	"border radius": [
		["rounded-sm rounded-lg", "rounded-lg"],
		[["rounded-tl-lg rounded-tr-lg", "rounded-lg"], "rounded-lg"],
		[["rounded-tl-lg rounded-tr-lg", "rounded-t-lg"], "rounded-t-lg"],
	],
	"border spacing": [
		// Each axis has a slot of its own; the bare form claims both.
		["border-spacing-x-2 border-spacing-y-4", "border-spacing-x-2 border-spacing-y-4"],
		["border-spacing-x-2 border-spacing-4", "border-spacing-4"],
		["border-spacing-x-2 border-spacing-x-8", "border-spacing-x-8"],
	],
	outline: [
		// The bare form is a width, as `border` is.
		["outline outline-2", "outline-2"],
		// `outline-none` sets only the style, apart from the width.
		["outline outline-none", "outline outline-none"],
		["outline-2 outline-[#f00]", "outline-2 outline-[#f00]"],
		// A length hint in the shorthand spelling was read as a style.
		["outline-dashed outline-(length:--w)", "outline-dashed outline-(length:--w)"],
		["outline-2 outline-(length:--w)", "outline-(length:--w)"],
	],
	ring: [
		["ring-2 ring-4", "ring-4"],
		["ring-blue-500 ring-red-500", "ring-red-500"],
		["ring-2 ring-blue-500", "ring-2 ring-blue-500"],
		["ring ring-error-500", "ring ring-error-500"],
		// `ring-offset-*` and `ring-inset` fell into the `ring` prefix and claimed
		// its `box-shadow`, so `ri("ring-2 ring-offset-2 ring-offset-white")`
		// returned `"ring-offset-white"`. Found by the Tailwind class-surface
		// parity sweep; the claims were written against the slots the family
		// would use before it landed, and hold now that it has.
		["ring-2 ring-offset-2 ring-offset-white", "ring-2 ring-offset-2 ring-offset-white"],
		["ring-offset-2 ring-2", "ring-offset-2 ring-2"],
		["ring-2 ring-inset", "ring-2 ring-inset"],
		["ring-blue-500 ring-offset-red-500", "ring-blue-500 ring-offset-red-500"],
		["inset-ring-2 ring-offset-2", "inset-ring-2 ring-offset-2"],
		// Among themselves they still merge: width with width, colour with colour,
		// the inset flag with itself, and a width apart from its colour.
		["ring-offset-2 ring-offset-4", "ring-offset-4"],
		["ring-offset-white ring-offset-black", "ring-offset-black"],
		["ring-inset ring-inset", "ring-inset"],
		["ring-offset-2 ring-offset-white", "ring-offset-2 ring-offset-white"],
	],
	shadow: [
		["shadow-sm shadow-lg", "shadow-lg"],
		["shadow shadow-lg", "shadow-lg"],
		// A size and a colour write different slots.
		["shadow-lg shadow-red-500", "shadow-lg shadow-red-500"],
		["shadow-md shadow-error-500", "shadow-md shadow-error-500"],
		["shadow-red-500 shadow-blue-500", "shadow-blue-500"],
		// Each family has a slot of its own, so they layer together: a shared
		// `box-shadow` is not enough to clobber.
		[
			"shadow-md inset-shadow-sm ring-2 inset-ring-2",
			"shadow-md inset-shadow-sm ring-2 inset-ring-2",
		],
		// A text shadow is another property, with a colour slot of its own.
		["text-shadow-sm text-shadow-lg", "text-shadow-lg"],
		["shadow-md text-shadow-md", "shadow-md text-shadow-md"],
		["shadow-error-500 text-shadow-info-500", "shadow-error-500 text-shadow-info-500"],
		// `*-initial` sets only the family's colour slot: it overrides a colour and
		// leaves the shadow alone. Read as the default branch, it claimed the whole
		// box-shadow — dropping an unrelated `shadow-md`, and failing to drop the
		// `shadow-red-500` it does override.
		["shadow-red-500 shadow-initial", "shadow-initial"],
		["shadow-initial shadow-blue-500", "shadow-blue-500"],
		["shadow-md shadow-initial", "shadow-md shadow-initial"],
		["text-shadow-red-500 text-shadow-initial", "text-shadow-initial"],
		["inset-shadow-red-500 inset-shadow-initial", "inset-shadow-initial"],
		[
			"shadow-initial inset-shadow-initial text-shadow-initial",
			"shadow-initial inset-shadow-initial text-shadow-initial",
		],
	],
	opacity: [["opacity-50 opacity-100", "opacity-100"]],
	filters: [
		// A drop shadow's size and its colour slot are apart; one family dedupes.
		["drop-shadow-md drop-shadow-error-500", "drop-shadow-md drop-shadow-error-500"],
		["drop-shadow-sm drop-shadow-lg", "drop-shadow-lg"],
		["grayscale-50 backdrop-grayscale-50", "grayscale-50 backdrop-grayscale-50"],
		// Filter functions compose, the way transform axes do. Every composable
		// filter emits the shared `filter` shorthand as its second declaration,
		// and that property used to expand to all nine slot variables, so any
		// filter claimed every other's slot: `ri("blur-sm grayscale")` was
		// `"grayscale"`. Found by the Tailwind class-surface parity sweep.
		["blur-sm grayscale", "blur-sm grayscale"],
		["blur-sm brightness-50 contrast-125", "blur-sm brightness-50 contrast-125"],
		["grayscale invert sepia", "grayscale invert sepia"],
		["backdrop-blur-sm backdrop-invert", "backdrop-blur-sm backdrop-invert"],
		["blur-sm backdrop-blur-lg", "blur-sm backdrop-blur-lg"],
		// One slot still dedupes: composing is not keeping everything.
		["blur-sm blur-md", "blur-md"],
		["backdrop-invert backdrop-invert-0", "backdrop-invert-0"],
		// A reset of the chain dominates every function to its left.
		["blur-sm grayscale filter-none", "filter-none"],
		["blur-md filter-[blur(1px)]", "filter-[blur(1px)]"],
		["backdrop-blur-sm backdrop-invert backdrop-filter-none", "backdrop-filter-none"],
		// `*-blur-none` resets the blur slot, not the chain.
		["backdrop-blur-sm backdrop-blur-none", "backdrop-blur-none"],
		["backdrop-blur-none backdrop-blur-lg", "backdrop-blur-lg"],
		["backdrop-invert backdrop-blur-none", "backdrop-invert backdrop-blur-none"],
		["backdrop-opacity-50 backdrop-blur-none", "backdrop-opacity-50 backdrop-blur-none"],
		["invert blur-none", "invert blur-none"],
		["blur-none blur-lg", "blur-lg"],
		// A reset of one chain leaves the other alone, and a function after a
		// reset survives it.
		["blur-sm backdrop-filter-none", "blur-sm backdrop-filter-none"],
		["filter-none blur-sm", "filter-none blur-sm"],
		// Bare `filter`, the v3 spelling, enables the chain without resetting it:
		// it claims the shorthand alone, so no function loses its slot. It is
		// dropped when a function to its right writes the identical shorthand —
		// a redundant class, the rendered CSS unchanged — and kept wherever
		// nothing else claims the shorthand in its scope, as behind a variant.
		["filter blur-sm grayscale", "blur-sm grayscale"],
		["blur-sm filter", "blur-sm filter"],
		["backdrop-filter backdrop-blur-sm", "backdrop-blur-sm"],
		["filter", "filter"],
		["filter hover:blur-sm", "filter hover:blur-sm"],
		["filter filter", "filter"],
		["filter filter-none", "filter-none"],
	],
	transforms: [
		["translate-x-2 translate-x-4", "translate-x-4"],
		// Each axis writes a variable of its own.
		["translate-x-2 translate-y-4", "translate-x-2 translate-y-4"],
		// Bare translate conflicts with itself and overrides both axes: the
		// stylesheet emits translate-8 after translate-4, so keeping both let the
		// left class win.
		["translate-8 translate-4", "translate-4"],
		["translate-full translate-1/2", "translate-1/2"],
		["translate-[3px] translate-(--t)", "translate-(--t)"],
		["translate-x-2 translate-4", "translate-4"],
		["translate-4 translate-x-2", "translate-4 translate-x-2"],
		["scale-50 scale-100", "scale-100"],
		// Per-axis classes set their own variables beside the identical `scale:`
		// shorthand, so neither dominates the other.
		["scale-x-50 scale-y-75", "scale-x-50 scale-y-75"],
		["rotate-45 rotate-90", "rotate-90"],
		// rotate-x/y/z and the skew axes share `transform` and write a slot each.
		["rotate-x-2 rotate-y-3", "rotate-x-2 rotate-y-3"],
		["skew-x-2 skew-y-3", "skew-x-2 skew-y-3"],
		// Bare `rotate` is the `rotate` property, apart from `transform`.
		["rotate-45 rotate-x-2", "rotate-45 rotate-x-2"],
		["rotate-x-2 rotate-x-8", "rotate-x-8"],
		["zoom-50 zoom-75", "zoom-75"],
		["origin-[10%_20%] origin-center", "origin-center"],
	],
	transitions: [
		["duration-100 duration-300", "duration-300"],
		["delay-100 delay-200", "delay-200"],
		["transition transition-all", "transition-all"],
		["transition-[opacity] transition", "transition"],
		["transition-colors transition-[opacity]", "transition-[opacity]"],
		// `duration-*` and `delay-*` write only the transition properties, so they
		// leave the `animation-*` half alone: `duration-500` used to delete
		// `animate-duration-300`, leaving the animation on the shorthand's timing.
		["animate-duration-300 duration-500", "animate-duration-300 duration-500"],
		["duration-500 animate-duration-300", "duration-500 animate-duration-300"],
		["animate-delay-500 delay-300", "animate-delay-500 delay-300"],
	],
	animation: [
		["animate-spin animate-bounce", "animate-bounce"],
		["animate-spin animate-none", "animate-none"],
		["fade-in-0 fade-in-50", "fade-in-50"],
		["fade-in zoom-in", "fade-in zoom-in"],
		// A slide's axis is its own.
		["slide-in-from-top-4 slide-in-from-left-4", "slide-in-from-top-4 slide-in-from-left-4"],
		["slide-in-from-top-4 slide-in-from-bottom-4", "slide-in-from-bottom-4"],
		// The shorthand overrides its longhands to its left; one to its right composes.
		[["animate-infinite", "animate-spin"], "animate-spin"],
		[["animate-paused", "animate-spin"], "animate-spin"],
		[
			["animate-duration-300", "[animation:spin_1s_linear_infinite]"],
			"[animation:spin_1s_linear_infinite]",
		],
		[["animate-spin", "animate-infinite"], "animate-spin animate-infinite"],
	],
	interactivity: [
		[["cursor-pointer", "cursor-not-allowed"], "cursor-not-allowed"],
		["cursor-[url(/c.png),_auto] cursor-pointer", "cursor-pointer"],
		["cursor-pointer cursor-(--c)", "cursor-(--c)"],
		["select-none select-text", "select-text"],
		["resize resize-none", "resize-none"],
		["accent-red-500 accent-blue-500", "accent-blue-500"],
		["caret-red-500 caret-blue-500", "caret-blue-500"],
		// A colour-only family claims what its generator emits for, which is every
		// colour spelling: a hex, a function, a CSS name, a `color:` hint, and a
		// bare custom property, which only the utility can resolve.
		...["[red]", "[#fff]", "[rgb(0_0_0)]", "[color:var(--x)]", "(color:--x)", "(--x)"].map(
			(shape): Merge => [["accent-red-500", `accent-${shape}`], `accent-${shape}`],
		),
	],
	"aspect and object": [
		["aspect-square aspect-video", "aspect-video"],
		["object-cover object-contain", "object-contain"],
		["object-center object-top", "object-top"],
	],
	svg: [
		["fill-red-500 stroke-blue-500", "fill-red-500 stroke-blue-500"],
		// A stroke's width and its colour are two properties.
		["stroke-2 stroke-red-500", "stroke-2 stroke-red-500"],
		["stroke-red-500 stroke-1.5", "stroke-red-500 stroke-1.5"],
		["stroke-[3px] stroke-current", "stroke-[3px] stroke-current"],
		["stroke-2 stroke-4", "stroke-4"],
		["stroke-2 stroke-[3px]", "stroke-[3px]"],
		["stroke-red-500 stroke-blue-500", "stroke-blue-500"],
		["stroke-red-500 stroke-none", "stroke-none"],
		// A length hint in the shorthand spelling was read as a colour.
		["stroke-red-500 stroke-(length:--w)", "stroke-red-500 stroke-(length:--w)"],
		["stroke-2 stroke-(length:--w)", "stroke-(length:--w)"],
	],
	masks: [
		[["mask-add", "mask-subtract"], "mask-subtract"],
		[["mask-intersect", "mask-exclude"], "mask-exclude"],
		// The composite is a slot apart from the radial shape's variable.
		["mask-circle mask-add", "mask-circle mask-add"],
		// `from` and `to` write different stop variables (a shared `mask-image` is
		// fine); one end twice dedupes; a colour and a position on one end are two
		// slots.
		["mask-linear-from-20% mask-linear-to-80%", "mask-linear-from-20% mask-linear-to-80%"],
		["mask-linear-from-20% mask-linear-from-50%", "mask-linear-from-50%"],
		[
			"mask-linear-from-20% mask-linear-from-red-500",
			"mask-linear-from-20% mask-linear-from-red-500",
		],
		["mask-clip-border mask-clip-padding", "mask-clip-padding"],
		[["mask-alpha", "mask-luminance"], "mask-luminance"],
		[["mask-type-alpha", "mask-type-luminance"], "mask-type-luminance"],
		[["mask-cover", "mask-contain"], "mask-contain"],
		// A stop honours a colour hint in both spellings; an untyped custom
		// property is a position.
		["mask-t-from-50% mask-t-from-(color:--c)", "mask-t-from-50% mask-t-from-(color:--c)"],
		[
			"mask-t-from-50% mask-t-from-[color:var(--c)]",
			"mask-t-from-50% mask-t-from-[color:var(--c)]",
		],
		["mask-t-from-20% mask-t-from-(--p)", "mask-t-from-(--p)"],
		// The stop's colour takes the alpha, of a value that reads as a colour; an
		// untyped custom property is the position's, which takes none, so with an
		// alpha it is nothing (as it compiles to nothing) and claims no slot.
		["mask-t-from-red-500 mask-t-from-(color:--x)/50", "mask-t-from-(color:--x)/50"],
		["mask-t-from-red-500 mask-t-from-(--x)/50", "mask-t-from-red-500 mask-t-from-(--x)/50"],
		// A radial size is a length or a percentage, as the engine reads it: a
		// made-up unit is a whole gradient, which replaces another.
		["mask-radial-[20px] mask-radial-[30%]", "mask-radial-[30%]"],
		["mask-radial-[circle_at_top] mask-radial-[10foo]", "mask-radial-[10foo]"],
		["mask-radial-[10foo] mask-radial-[20px]", "mask-radial-[10foo] mask-radial-[20px]"],
	],
};

// One test per merge, and no merge listed twice across the families.
merges(FAMILIES, ri);

/**
 * An unhinted custom property in a width-or-colour family: the engine compiles
 * each of these to the family's colour property, so it keeps a width or a style
 * beside it and replaces a colour.
 */
merges(
	Object.fromEntries(
		[
			["border-2", "border-(--c)", "border-red-500"],
			["border-2", "border-[var(--c)]", "border-red-500"],
			["border-t-2", "border-t-(--c)", "border-t-red-500"],
			["border-x-2", "border-x-[var(--c)]", "border-x-red-500"],
			["outline-dashed", "outline-(--c)", "outline-red-500"],
			["outline-2", "outline-[var(--c)]", "outline-red-500"],
			["stroke-2", "stroke-[var(--c)]", "stroke-red-500"],
			["stroke-1.5", "stroke-(--c)", "stroke-red-500"],
			["decoration-2", "decoration-[var(--c)]", "decoration-red-500"],
			["decoration-2", "decoration-(--c)", "decoration-red-500"],
		].map(([width, custom, color]): [string, Merge[]] => [
			`an unhinted custom property: ${width}, ${custom}, ${color}`,
			[...apart(width, custom), [[color, custom], custom], [[custom, color], color]],
		]),
	),
	ri,
);

describe("a side of a border, under its axis", () => {
	test.each(["width", "style", "color"])(
		"the axis's %s covers the side's, whichever it is",
		(part) => {
			const side = `[border-inline-start-${part}:a]`;
			const axis = `[border-inline-${part}:b]`;
			expect(ri(side, axis)).toBe(axis);
			expect(ri(axis, side)).toBe(`${axis} ${side}`);
		},
	);
});

/**
 * A class that compiles to no rule claims nothing, or `ri()` keeps it and drops
 * the class beside it that styles the element.
 *
 * - A `/modifier` is an alpha, and an alpha lands on a colour: a padding, a
 *   width, a radius, a border width and a weight have none, so the class
 *   compiles to nothing — which Tailwind 4.3.3 agrees with. Claiming the
 *   family's property for it dropped the live class, and
 *   `extractClassesFromSource` takes these names out of markup, so a build saw
 *   them too.
 * - An arbitrary value that names nothing — `` ri(`text-[${size}]`) `` with an
 *   empty `size`, and `text-()` read out of markup — compiles to nothing on
 *   every family.
 * - A colour-only family has no value of its own, so `accent-[50%]` compiles to
 *   nothing.
 *
 * merge-parity-props.test.ts holds every root to "emits nothing, claims nothing"
 * over these shapes; these are the merges that rule protects.
 */
describe("a class that compiles to no rule leaves the class beside it", () => {
	const COLOR_ONLY = [
		["accent", "accent-red-500"],
		["caret", "caret-red-500"],
		["fill", "fill-red-500"],
		["placeholder", "placeholder-red-500"],
		["divide", "divide-red-500"],
		["bg", "bg-red-500"],
	];
	const STYLES_NOTHING: readonly (readonly [live: string, dead: string])[] = [
		["p-4", "p-[3px]/7"],
		["w-4", "w-[3px]/7"],
		["rounded-md", "rounded-[3px]/7"],
		["border-2", "border-[length:1px]/7"],
		["font-bold", "font-[3px]/7"],
		["mask-radial-at-top", "mask-radial-[3px]/7"],
		["text-red-500", "text-[]"],
		["text-red-500", "text-()"],
		["bg-red-500", "bg-[]"],
		["bg-red-500", "bg-(--)"],
		["shadow-md", "shadow-[]"],
		["p-4", "p-[]"],
		...COLOR_ONLY.flatMap(([root, live]) =>
			["[3px]", "[50%]", "[length:var(--x)]", "(length:--x)"].map(
				(shape) => [live, `${root}-${shape}`] as const,
			),
		),
	];

	test.each(STYLES_NOTHING)("%s beside %s", (live, dead) => {
		expect(resolveClass(dead).order).toEqual([]);
		expect(ri(live, dead)).toBe(`${live} ${dead}`);
		expect(ri(dead, live)).toBe(`${dead} ${live}`);
	});
});

describe("a shadow family's alpha", () => {
	// The shadow utilities the Tailwind preset writes, read from the preset
	// itself: a copy of them drifted from every body it claimed to be.
	const PRESET = presetTheme();
	const preset = riFor(PRESET);

	test("conflicts with the same size without one", () => {
		// `inset-shadow-sm/50` resolves the preset's `@utility inset-shadow-sm`
		// and changes what it emits, not which properties — so the claim is the
		// utility's. Read as a prefix instead, the modifier form claimed the
		// family's slot variable where the size claims only `box-shadow`, and the
		// two stopped conflicting while the emitted rules fought over one property.
		expect(preset("shadow-md/20 shadow-lg")).toBe("shadow-lg");
		expect(preset("inset-shadow-sm/50 inset-shadow-xs")).toBe("inset-shadow-xs");
		// A colour is still a colour beside a size: the alpha wraps the slot the
		// colour writes, so each class does work the other does not.
		expect(preset("shadow-md/20 shadow-theme-500")).toBe("shadow-md/20 shadow-theme-500");
	});

	test.each([
		["shadow-md", "shadow-md/20", "--ri-shadow-alpha"],
		["inset-shadow-sm", "inset-shadow-sm/50", "--ri-inset-shadow-alpha"],
		["text-shadow-lg", "text-shadow-lg/50", "--ri-text-shadow-alpha"],
		["drop-shadow-md", "drop-shadow-md/25", "--ri-drop-shadow-alpha"],
		["shadow-[0_1px_2px_red]", "shadow-[0_1px_2px_red]/50", "--ri-shadow-alpha"],
		["text-shadow-[0_1px_red]", "text-shadow-[0_1px_red]/50", "--ri-text-shadow-alpha"],
	])(
		"adds only an alpha slot nothing claims: %s and %s claim the same",
		(plain, tinted, alphaSlot) => {
			// The modifier changes values and adds the family's own alpha slot, ahead
			// of what the plain form emits. No class claims that slot, so no merge can
			// drop it from under a colour class that reads it, and the two spellings
			// stay indistinguishable to `ri()`. A claim that drifted either way would
			// keep two classes the CSS has fighting over one property, or drop one that
			// styles something the other does not.
			const claims = claimsFor(PRESET);
			expect(resolveClass(tinted, PRESET).order).toEqual([
				alphaSlot,
				...resolveClass(plain, PRESET).order,
			]);
			expect(claims(tinted)).toEqual(claims(plain));
		},
	);
});

/**
 * The merges that need a theme of their own: each row is the theme's CSS — `""`
 * for none — and the merges it decides, with the reason beside the row.
 */
const THEMED: Readonly<Record<string, readonly [css: string, merges: readonly Merge[]]>> = {
	// The built-in families all claim `box-shadow` and a slot variable, so an
	// over-broad `box-shadow` claim on ring-offset is invisible among them —
	// neither set is a superset of the other, and every ring row passes. A
	// project `@utility` that emits only `box-shadow` tells them apart: give
	// ring-offset the shorthand and it dominates that utility outright, deleting
	// a shadow the user wrote. Found by mutating the claim and watching every
	// other test stay green. The control: a family that does emit the shorthand
	// still wins, so this is not asserting that nothing ever merges.
	"ring-offset claims no box-shadow, so a project's own shadow utility survives it": [
		"@utility lifted { box-shadow: 0 2px 6px #0003; }",
		[
			["lifted ring-offset-2", "lifted ring-offset-2"],
			["lifted ring-offset-white", "lifted ring-offset-white"],
			["lifted shadow-none", "shadow-none"],
		],
	],
	// `ring-inset` compiles to nothing by default, so it claims a flag nothing
	// else wants. A project may write `@color { inset: … }`, and then
	// `ring-inset` compiles — to `--ri-ring-color` — and merges as the colour it
	// is. So the colour reading is asked first; a width is still apart from a
	// colour.
	"ring-inset, with a theme colour of its name, conflicts with another ring colour": [
		"@color { inset: 0.2 250; brand: 0.2 25; }",
		[
			["ring-inset ring-brand", "ring-brand"],
			["ring-brand ring-inset", "ring-inset"],
			["ring-2 ring-inset", "ring-2 ring-inset"],
		],
	],
	"ring-inset, without one, claims only its own flag": [
		"",
		[
			["ring-2 ring-inset", "ring-2 ring-inset"],
			["ring-blue-500 ring-inset", "ring-blue-500 ring-inset"],
			["ring-inset ring-inset", "ring-inset"],
		],
	],
	// `p-8` and `bg-black` each set a property `card` writes.
	"a custom utility claims the properties it writes, so it covers each class before it that sets one":
		[
			"@utility card { padding: 1rem; background: white; border-radius: 4px; box-shadow: none; }",
			[["p-8 bg-black card", "card"]],
		],
	// Undeclared, `card` is a class no family claims, and conflicts with nothing.
	"an undeclared custom utility claims nothing": ["", [["p-8 bg-black card", "p-8 bg-black card"]]],
};

for (const [what, [css, table]] of Object.entries(THEMED)) merges({ [what]: table }, riFor(css));

test("a custom utility with only nested rules claims nothing, so it neither drops nor inherits a built-in prefix's claim", () => {
	const theme = themeOf(`
@color { brand: oklch(0.6 0.2 250); }
@utility bg-noise { &::before { content: ""; background-image: url(/noise.png); } }
@utility text-link { &:hover { text-decoration-line: underline; } }
@utility bg-grain-* { &::before { opacity: 0.5; } }
`);
	const project = riFor(theme);
	// `bg-noise` fell through to the `bg` prefix and claimed background-color.
	expect(project("bg-brand bg-noise")).toBe("bg-brand bg-noise");
	expect(project("bg-noise bg-brand")).toBe("bg-noise bg-brand");
	expect(project("text-brand text-link")).toBe("text-brand text-link");
	expect(project("bg-brand bg-grain-4")).toBe("bg-brand bg-grain-4");
	expect(analyzeMerge(["bg-brand", "bg-noise"], snapshotOf(theme)).dropped).toEqual([]);
});
