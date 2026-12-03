/**
 * `rainbowindex/tailwind.css` — the optional Tailwind-default preset.
 *
 * The preset exists so a project arriving from Tailwind gets Tailwind's names
 * without the engine shipping opinions of its own. That promise is only worth
 * something if it is measured, so this file asserts three things:
 *
 * 1. **The compatibility table.** The classes a real Tailwind v4 codebase
 *    writes must all pass `createClassInspector(theme).validate` with the
 *    preset loaded.
 * 2. **The known gaps.** Classes Tailwind has that Rainbow Index does not are
 *    recorded with the reason, and asserted to fail, on purpose. A gap that
 *    quietly closes shows up as a failure here and gets promoted into the
 *    table above, not go unnoticed.
 * 3. **The shadow sizes.** The preset defines `inset-shadow-*`,
 *    `text-shadow-*`, and `drop-shadow-*` as `@utility` blocks because those
 *    families read no theme namespace. The generator writes each body as the
 *    engine emits the arbitrary-value spelling of the same value
 *    (`src/migrate/shadows.ts`), and `__tests__/generated.test.ts` fails when
 *    the file falls behind the engine, so what is left to check here is that
 *    every size is a block, and that `/alpha` reaches a block's body as it
 *    reaches the arbitrary form.
 *
 * The preset is read from `src/styles/tailwind.css`, not from `dist`, so this
 * suite runs under `pnpm test` with no build.
 */

import { describe, expect, it } from "vitest";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { scanAtRules } from "../../src/css/at-rules.js";
import { withoutComments } from "../../src/css/comments.js";
import { STYLESHEET } from "../../src/css/lexer.js";
import { parseDeclaration, parseRuleBody } from "../../src/css/rule-body.js";
import { balancedCalls } from "../../src/css/calls.js";
import { createClassInspector } from "../../src/engine/inspector.js";
import { shadowKey } from "../../src/migrate/shadows.js";
import type { ShadowFamily } from "../../src/migrate/model.js";
import { messagesOf } from "../helpers/diagnostics.js";
import { type Allowed, holdRule } from "../helpers/policy.js";
import { readRepoFile } from "../helpers/repo.js";
import { entry } from "../helpers/test-project.js";

const PRESET = readRepoFile("src/styles/tailwind.css");

const analysis = analyzeProjectCSS(entry(PRESET));
const withPreset = createClassInspector(analysis.theme);
const bare = createClassInspector(analyzeProjectCSS(entry()).theme);

/**
 * Classes a real Tailwind v4 codebase writes, which the preset must make work.
 * Grouped by the section of Tailwind's own documentation they come from.
 *
 * The Tailwind migrator's compatibility registry starts here: a class in this
 * list is one the migrator may report as preserved. Neither table is
 * exported, because a test file is the wrong place to import from; a reader in
 * `src/` that needs them moves both there.
 */
// biome-ignore format: a compatibility table reads as a table — one line per
// Tailwind docs section, not one line per class.
const TAILWIND_COMMON: readonly string[] = Object.freeze([
	// Layout
	"block", "inline-block", "inline", "flex", "inline-flex", "grid", "inline-grid",
	"hidden", "contents", "flow-root", "table", "table-cell", "table-row",
	"static", "fixed", "absolute", "relative", "sticky",
	"isolate", "overflow-hidden", "overflow-auto", "overflow-x-auto", "overflow-y-scroll",
	"overscroll-contain", "float-left", "clear-both", "box-border", "box-content",
	"container", "aspect-video", "aspect-square", "aspect-auto",
	"columns-3", "columns-2xs", "break-after-page", "break-inside-avoid",
	"object-cover", "object-contain", "object-center",
	"visible", "invisible", "collapse",

	// Flexbox and grid
	"flex-row", "flex-row-reverse", "flex-col", "flex-col-reverse",
	"flex-wrap", "flex-nowrap", "flex-1", "flex-auto", "flex-none", "flex-initial",
	"grow", "grow-0", "shrink", "shrink-0", "basis-1/2", "basis-full", "basis-px",
	"order-1", "order-first", "order-last",
	"grid-cols-1", "grid-cols-3", "grid-cols-12", "grid-rows-2", "grid-flow-col",
	"col-span-2", "col-span-full", "col-start-1", "row-span-3", "row-start-2",
	"gap-4", "gap-x-2", "gap-y-8", "gap-px",
	"justify-start", "justify-center", "justify-between", "justify-around", "justify-evenly",
	"justify-items-center", "justify-self-end",
	"items-start", "items-center", "items-end", "items-baseline", "items-stretch",
	"content-center", "content-between", "self-start", "self-center", "self-stretch",
	"place-items-center", "place-content-center", "place-self-center",

	// Spacing and sizing
	"p-0", "p-4", "px-6", "py-3", "pt-2", "pb-8", "ps-4", "pe-4", "p-1.5", "p-px",
	"m-0", "m-auto", "mx-auto", "my-4", "mt-1", "-mt-2", "-mx-4",
	"space-x-4", "space-y-2", "space-y-reverse",
	"w-full", "w-screen", "w-1/2", "w-4", "w-auto", "w-fit", "w-min", "w-max",
	"h-full", "h-screen", "h-4", "h-auto", "h-dvh", "size-10", "size-full",
	"min-w-0", "min-w-full", "max-w-md", "max-w-7xl", "max-w-full", "max-w-prose", "max-w-none",
	"min-w-auto", "min-h-auto", "min-inline-auto", "min-block-auto",
	"w-md", "w-3xs", "min-w-md", "max-w-3xs", "basis-md", "columns-3xs",
	"min-h-0", "min-h-screen", "max-h-96", "max-h-full",
	"inset-0", "inset-x-0", "top-0", "bottom-4", "start-0", "end-2", "-top-1", "inset-1/2",

	// Typography
	"text-xs", "text-sm", "text-base", "text-lg", "text-xl", "text-2xl", "text-4xl", "text-9xl",
	"font-thin", "font-light", "font-normal", "font-medium", "font-semibold", "font-bold",
	"font-extrabold", "font-black",
	"font-sans", "font-serif", "font-mono",
	"leading-none", "leading-tight", "leading-snug", "leading-normal", "leading-relaxed",
	"leading-loose", "leading-6", "text-sm/6", "text-[20px]/7",
	"tracking-tighter", "tracking-tight", "tracking-normal", "tracking-wide", "tracking-widest",
	"text-left", "text-center", "text-right", "text-justify",
	"uppercase", "lowercase", "capitalize", "normal-case",
	"underline", "line-through", "no-underline", "overline",
	"decoration-2", "decoration-dotted", "underline-offset-4",
	"truncate", "text-ellipsis", "text-wrap", "text-nowrap", "text-balance", "break-words",
	"align-middle", "align-baseline", "whitespace-nowrap", "whitespace-pre-line",
	"list-disc", "list-decimal", "list-none", "list-inside",
	"indent-4", "antialiased", "subpixel-antialiased", "italic", "not-italic",
	"tabular-nums", "slashed-zero",

	// Color
	"text-white", "text-black", "text-slate-900", "text-gray-500", "text-red-600",
	"bg-white", "bg-transparent", "bg-current", "bg-red-500", "bg-blue-600", "bg-emerald-50",
	"bg-zinc-900", "bg-stone-100", "bg-fuchsia-400", "bg-rose-700",
	"bg-red-500/50", "text-slate-900/75", "border-zinc-200/25",
	"accent-blue-600", "caret-pink-500", "decoration-sky-400",
	"placeholder-gray-400", "placeholder-gray-400/50",
	"fill-current", "fill-red-500", "stroke-blue-500", "stroke-2",
	"bg-linear-to-r", "bg-linear-to-br", "from-blue-500", "via-purple-500", "to-pink-500",
	"bg-radial", "bg-conic",

	// Borders and radii
	"rounded", "rounded-none", "rounded-xs", "rounded-sm", "rounded-md", "rounded-lg",
	"rounded-xl", "rounded-2xl", "rounded-4xl", "rounded-full",
	"rounded-t", "rounded-b-lg", "rounded-tl", "rounded-tr-xl", "rounded-s-md",
	"border", "border-0", "border-2", "border-4", "border-t", "border-b-2", "border-s",
	"border-solid", "border-dashed", "border-dotted", "border-none",
	"border-white", "border-gray-300",
	"divide-x", "divide-y-2", "divide-gray-200",
	"outline", "outline-2", "outline-none", "outline-offset-2", "outline-blue-500",
	"ring", "ring-2", "ring-blue-500",
	"ring-inset", "ring-offset-2", "ring-offset-4", "ring-offset-white", "ring-offset-blue-500",

	// Effects and filters
	"shadow", "shadow-2xs", "shadow-xs", "shadow-sm", "shadow-md", "shadow-lg", "shadow-xl",
	"shadow-inner",
	"shadow-2xl", "shadow-none",
	"inset-shadow-2xs", "inset-shadow-xs", "inset-shadow-sm", "inset-shadow-none",
	"text-shadow-2xs", "text-shadow-xs", "text-shadow-sm", "text-shadow-md", "text-shadow-lg",
	"text-shadow-none",
	"drop-shadow", "drop-shadow-xs", "drop-shadow-sm", "drop-shadow-md", "drop-shadow-lg",
	"drop-shadow-xl", "drop-shadow-2xl", "drop-shadow-none",
	"opacity-0", "opacity-50", "opacity-100",
	"mix-blend-multiply", "bg-blend-overlay",
	"blur", "blur-xs", "blur-sm", "blur-lg", "blur-3xl", "blur-none",
	"brightness-110", "contrast-125", "grayscale", "invert", "saturate-150", "sepia",
	"hue-rotate-15", "backdrop-blur-sm", "backdrop-brightness-50",

	// Transitions, transforms, interactivity
	"transition", "transition-all", "transition-colors", "transition-opacity",
	"transition-transform", "transition-none",
	"duration-150", "duration-300", "delay-100",
	"ease-in", "ease-out", "ease-in-out", "ease-linear",
	"animate-none", "animate-spin", "animate-ping", "animate-pulse", "animate-bounce",
	"scale-95", "scale-x-110", "rotate-45", "-rotate-90", "translate-x-4", "-translate-y-2",
	"skew-x-6", "transform-gpu", "origin-center", "origin-top-left",
	// Closed by the Tailwind class-surface parity sweep: the bare chain-enablers,
	// the translate fractions beyond the one hardcoded `1/2`, and translate-3d.
	"transform", "filter", "backdrop-filter",
	"translate-x-1/3", "-translate-y-2/3", "translate-5/12", "translate-3d",
	"perspective-normal", "perspective-dramatic",
	"cursor-pointer", "cursor-not-allowed", "pointer-events-none", "select-none",
	"resize-none", "appearance-none", "touch-pan-y", "will-change-transform",
	"scroll-smooth", "snap-x", "snap-center", "scroll-mt-16",
	"sr-only", "not-sr-only", "z-0", "z-10", "z-50", "z-auto",

	// Variants
	"hover:bg-blue-600", "focus:outline-none", "focus-visible:ring-2", "active:scale-95",
	"disabled:opacity-50", "checked:bg-blue-600", "first:pt-0", "last:pb-0", "odd:bg-gray-50",
	"before:content-none", "after:absolute", "placeholder:text-gray-400", "selection:bg-blue-200",
	"file:mr-4", "marker:text-gray-400",
	"sm:flex", "md:grid", "lg:block", "xl:hidden", "2xl:flex",
	"dark:bg-zinc-900", "print:hidden", "motion-reduce:transition-none",
	"group-hover:underline", "peer-checked:block", "peer-focus:ring-2",
	"data-[state=open]:block", "data-open:block", "aria-expanded:rotate-180",
	"has-[:checked]:bg-blue-50", "not-hover:opacity-75", "supports-[display:grid]:grid",
	"group-data-[state=open]:rotate-180", "group-data-open:block", "group-aria-expanded:rotate-180",
	"peer-data-[open]:block", "peer-has-[:checked]:block", "group-has-[:checked]:bg-blue-50",
	"group-hover/item:underline", "peer-checked/sidebar:block",
	"group", "peer", "group/item", "peer/sidebar",
	"has-checked:bg-blue-50", "not-data-[open]:block", "not-supports-[display:grid]:block",
	"in-focus:underline", "nth-3:underline", "nth-of-type-2:underline",
	"@md:flex", "@container", "@max-md:flex", "@min-md:flex",
	"max-sm:hidden", "min-md:flex", "sm:max-md:flex",
	"sm:hover:bg-red-500", "dark:hover:bg-zinc-800", "md:focus:ring-2",
	"[&>*]:m-0", "[&_p]:leading-relaxed",

	// Arbitrary values and modifiers
	"w-[32px]", "bg-[#ff0000]", "text-[18px]", "p-[3.5rem]", "top-[-4px]",
	"grid-cols-[1fr_auto]", "text-lg/loose", "bg-red-500/[0.06]", "shadow-[0_0_0_1px_black]",
	"shadow-md/20", "inset-shadow-sm/50", "text-shadow-lg/50", "drop-shadow-md/25",
	"blur-[2px]", "rounded-[3px]", "min-w-[600px]", "min-[600px]:flex", "max-[600px]:hidden",
	"font-600", "rounded-4", "z-30",
]);

/**
 * Tailwind v4 classes the engine has no answer for, and the preset cannot
 * supply because they are utilities rather than tokens, each with why the gap
 * stands. Empty, and that is the assertion: a class added here has to come
 * with its reason (`why`), and one that starts to resolve fails as an entry
 * that matches nothing (`holdRule`), so it moves up into TAILWIND_COMMON.
 *
 * A Tailwind v3 spelling that v4 itself renamed or removed (`bg-gradient-to-*`,
 * `max-w-screen-*`) is no gap: it belongs to the migrator's rename table.
 */
const TAILWIND_UNSUPPORTED: readonly Allowed[] = Object.freeze([]);

describe("rainbowindex/tailwind.css", () => {
	it("parses with no warnings", () => {
		expect(messagesOf(analysis)).toEqual([]);
	});

	it("covers at least 200 classes in the compatibility table", () => {
		// A table that shrank silently would make every assertion below weaker
		// without failing anything.
		expect(TAILWIND_COMMON.length).toBeGreaterThanOrEqual(200);
		expect(new Set(TAILWIND_COMMON).size).toBe(TAILWIND_COMMON.length);
	});

	it("resolves every class in the compatibility table, and none of the recorded gaps", () => {
		// Collected, not thrown on first failure: one run names every reject,
		// because that list is the actual work item.
		const classes = [...TAILWIND_COMMON, ...TAILWIND_UNSUPPORTED.map(({ where }) => where)];
		holdRule(
			classes.filter((cls) => !withPreset.validate(cls).ok).map((cls) => ({ where: cls })),
			{ allowed: TAILWIND_UNSUPPORTED },
			"make the class resolve with the preset, or record it in TAILWIND_UNSUPPORTED with why",
		);
	});

	it("supplies the scales the bare engine does not have", () => {
		// The whole reason the preset exists: each of these renders nothing on a
		// fresh install. If one starts passing bare, the engine grew a default
		// scale and the preset's framing in the docs is out of date.
		const presetOnly = [
			"text-lg",
			"font-bold",
			"shadow-md",
			"rounded-lg",
			"rounded",
			"blur-sm",
			"ease-in",
			"animate-spin",
			"leading-tight",
			"tracking-widest",
			"bg-red-500",
			"sm:flex",
			"container",
		];
		expect(presetOnly.filter((c) => bare.validate(c).ok)).toEqual([]);
		expect(presetOnly.filter((c) => !withPreset.validate(c).ok)).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// Shadow-family @utility blocks
// ---------------------------------------------------------------------------

/**
 * The preset's shadow-family `@utility` blocks, as [name, declarations]. The
 * `container` block is a different animal — nested media queries, no composed
 * chain — and has no arbitrary-value twin to compare against.
 *
 * Read with the compiler's own readers: its at-rule scan, its rule-body reader
 * and its declaration reader, which normalises a value the way the engine
 * does, so a formatter that wraps a long chain across lines changes nothing.
 */
function presetUtilities(): Array<[string, Array<[string, string]>]> {
	return scanAtRules(PRESET)
		.filter(
			(rule) =>
				rule.name === "utility" && rule.body !== null && shadowKey(`--${rule.prelude}`) !== null,
		)
		.map((rule) => [
			rule.prelude,
			parseRuleBody(withoutComments(rule.body ?? "", STYLESHEET)).statements.flatMap(
				(statement) => {
					const declaration = parseDeclaration(statement);
					return declaration ? [[declaration.property, declaration.value] as [string, string]] : [];
				},
			),
		]);
}

/**
 * The arbitrary-value class that emits the same declarations as the preset's
 * named one. Spaces become underscores, which is how the class grammar spells
 * a value containing whitespace.
 */
function arbitraryTwin(name: string, declarations: Array<[string, string]>): string {
	const family = shadowKey(`--${name}`)?.family;
	if (family === undefined) throw new Error(`${name} is no shadow-family utility`);
	const held = declarations.find(([property]) => property === SHADOW_VALUE[family])?.[1] ?? "";
	// drop-shadow: the utility wraps EACH layer in its own drop-shadow(…),
	// because the function takes exactly one shadow. The arbitrary form takes
	// the bare layers, comma-separated — so unwrapping has to be per layer, or
	// the two-layer default turns into a value whose delimiters do not close.
	const value = family === "drop-shadow" ? dropShadowLayers(held).join(", ") : held;
	return `${family}-[${value.replace(/ /g, "_")}]`;
}

/** The declaration each family's utility writes its value into, as the engine emits it. */
const SHADOW_VALUE: Readonly<Record<ShadowFamily, string>> = {
	"inset-shadow": "--ri-inset-shadow",
	"text-shadow": "text-shadow",
	"drop-shadow": "--ri-drop-shadow",
};

/** The inner value of each `drop-shadow(…)` call in a composed chain. */
const dropShadowLayers = (composed: string): string[] =>
	balancedCalls(composed, "drop-shadow").map((call) => call.inner);

describe("the preset's shadow-family @utility blocks", () => {
	const utilities = presetUtilities();

	it("finds every shadow-family utility block", () => {
		// A reading that silently matched nothing would make this whole block a
		// no-op: 3 inset-shadow, 5 text-shadow, 7 drop-shadow.
		expect(utilities.map(([name]) => name)).toEqual([
			"inset-shadow-2xs",
			"inset-shadow-xs",
			"inset-shadow-sm",
			"text-shadow-2xs",
			"text-shadow-xs",
			"text-shadow-sm",
			"text-shadow-md",
			"text-shadow-lg",
			"drop-shadow",
			"drop-shadow-xs",
			"drop-shadow-sm",
			"drop-shadow-md",
			"drop-shadow-lg",
			"drop-shadow-xl",
			"drop-shadow-2xl",
		]);
	});

	for (const [name, declarations] of utilities) {
		it(`${name}/50 sets the shadow's alpha, as the arbitrary form does`, () => {
			// These sizes are `@utility` blocks, so the `/alpha` modifier has to
			// reach a custom-utility body — and it must land on the same value the
			// built-in resolver produces for the arbitrary spelling, or the same
			// shadow written two ways would take an alpha only one way.
			const tinted = withPreset.explain(`${name}/50`);
			expect(tinted, `${name}/50 did not resolve`).not.toBeNull();
			const twin = bare.explain(`${arbitraryTwin(name, declarations)}/50`);
			expect(twin, `${name}: arbitrary twin did not resolve`).not.toBeNull();
			expect(tinted?.declarations.map((d) => [d.property, d.value])).toEqual(
				twin?.declarations.map((d) => [d.property, d.value]),
			);
			// Every colour slot the body reads now falls back to its baked colour at
			// the alpha — each one, not just the first, since a size can be several
			// layers — and the family's alpha slot is declared once beside them.
			for (const [property, value] of declarations) {
				const slots = value.match(/var\(--ri-[a-z-]*-color,/g)?.length ?? 0;
				const after = tinted?.declarations.find((d) => d.property === property)?.value ?? "";
				const tintedSlots = after.match(/var\(--ri-[a-z-]*-color, oklab\(from /g)?.length ?? 0;
				expect(tintedSlots, `${property} in ${name}/50`).toBe(slots);
			}
			const alphaSlots = (tinted?.declarations ?? []).filter((d) => d.property.endsWith("-alpha"));
			expect(
				alphaSlots.map((d) => d.value),
				`${name}/50 alpha slot`,
			).toEqual(["50%"]);
		});
	}
});
