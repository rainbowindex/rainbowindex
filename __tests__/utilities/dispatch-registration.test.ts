import { describe, expect, it } from "vitest";
import type { UtilityRequest } from "../../src/utilities/result.js";
import { arbitraryParts } from "../../src/vocabulary/arbitrary.js";
import { declsOf, resolveClass, resolveRequest } from "../helpers/engine/resolve.js";
import { emits } from "../helpers/engine/emits.js";
import { themeOf } from "../helpers/engine/theme.js";
import { sheetTheme } from "./custom-utility/sheets.js";

/**
 * Dispatch: a class reads the resolvers registered (utilities/roots/) for the
 * longest root its name begins with (vocabulary/roots.ts), so the name alone
 * decides what reads a class, wherever it is split. This is the one suite
 * that hands the resolver a split the parser does not make, stated field by
 * field: the split is its subject. Every other request is a parse.
 */

const theme = themeOf(`
@color { red: 0.2 25; }
@shadow { sm: 0 1px 2px rgb(0 0 0 / 0.1); }
@blur { sm: 4px; }
@duration { quick: 90ms; }
@ease { swift: cubic-bezier(0.2, 0, 0, 1); }
@opacity { muted: 65%; }
@z { modal: 50; }
`);

/** `utility` and `value` as one request, the value taken apart as written. */
function split(utility: string, value: string | null): UtilityRequest {
	const parts = value === null ? null : arbitraryParts(value);
	const name = value === null ? utility : `${utility}-${value}`;
	return { value, name, negative: false, parts, arbitraryProperty: null, physical: false };
}

/** Every request that spells `name`, each with the value it was split at: whole, and at each dash. */
function requestsFor(name: string): UtilityRequest[] {
	const requests = [split(name, null)];
	for (let dash = name.indexOf("-"); dash !== -1; dash = name.indexOf("-", dash + 1)) {
		requests.push(split(name.slice(0, dash), name.slice(dash + 1)));
	}
	return requests;
}

/** One class per functional root of the two families, plus the roots that share a first segment. */
const CLASSES = [
	// layout
	"z-modal",
	"order-first",
	"grid-cols-3",
	"col-span-2",
	"row-start-2",
	"auto-cols-min",
	"columns-3",
	"aspect-16/9",
	"object-[center_top]",
	"cursor-[grab]",
	"basis-1/2",
	"flex-2",
	"grow-2",
	"shrink-2",
	"break-after-page",
	"position-area-[top_left]",
	"anchor-scope-card",
	"border-spacing-2",
	"scrollbar-thumb-red-500",
	// effects
	"transition-[height]",
	"shadow-sm",
	"text-shadow-[0_1px_red]",
	"ring-2",
	"ring-offset-2",
	"inset-shadow-[0_1px_red]",
	"inset-shadow-none",
	"inset-ring-2",
	"opacity-muted",
	"blur-sm",
	"duration-quick",
	"delay-150",
	"ease-swift",
	"translate-x-4",
	"rotate-45",
	"scale-50",
	"skew-x-6",
	"mask-linear-45",
	"filter-[url(#f)]",
	"brightness-50",
	"hue-rotate-90",
	"drop-shadow-[0_1px_red]",
	"backdrop-blur-sm",
	"perspective-origin-top",
	"transform-[scale(2)]",
	"zoom-[1.5]",
	"origin-[10%_20%]",
	"will-change-[opacity]",
];

describe("dispatch by the longest registered root", () => {
	it.each(CLASSES)("%s resolves the same wherever the name is split", (name) => {
		const parsed = resolveClass(name, theme);
		expect(parsed.result, `${name} resolves`).not.toBeNull();
		const requests = requestsFor(name);
		expect(requests.map((request) => [request.value, resolveRequest(request, theme)])).toEqual(
			requests.map((request) => [request.value, parsed]),
		);
	});

	it("resolves a custom static the same wherever its name is split", () => {
		// Not a functional custom root: a request with no value is a name the
		// parser kept whole, which no `name-*` root may swallow (custom-index.ts).
		const custom = themeOf("@utility pg-mg { @apply px-8 py-7; }");
		const parsed = resolveClass("pg-mg", custom);
		expect(parsed.result).not.toBeNull();
		const requests = requestsFor("pg-mg");
		expect(requests.map((request) => [request.value, resolveRequest(request, custom)])).toEqual(
			requests.map((request) => [request.value, parsed]),
		);
	});

	describe("reads a root only as a whole segment", () => {
		// `text-shadow` and `inset-shadow` are roots, not prefixes of a longer
		// word: a name that runs on past one without a dash is no class.
		emits(
			[
				["text-shadowxnone", null],
				["text-shadowxred-500", null],
				["inset-shadowxnone", null],
			],
			theme,
		);
	});
});

describe("the resolver's request", () => {
	const shadowed = sheetTheme(
		"@utility flex { gap: 1rem; }\n@utility p-* { &:hover { outline: 0; } }",
	);
	const BUILTINS_ONLY = { builtinsOnly: true };

	it("split by hand, reads as the class written whole does", () => {
		// The type hint is the parser's to take off the value: a hand-split
		// request carries none, so it reads as the unhinted class.
		expect(resolveRequest(split("border", "[var(--x)]"), shadowed)).toEqual(
			resolveClass("border-[var(--x)]", shadowed),
		);
		expect(declsOf("border-[length:var(--x)]", shadowed)).toEqual({
			"border-width": "var(--x)",
		});
	});

	it("asks the built-ins alone through builtinsOnly, on the same theme object", () => {
		expect(resolveClass("flex", shadowed).declarations).toEqual([
			{ property: "gap", value: "1rem" },
		]);
		expect(resolveClass("flex", shadowed, BUILTINS_ONLY).declarations).toEqual([
			{ property: "display", value: "flex" },
		]);
		// A nested-only functional root leaves the built-in standing under it for
		// the ordinary entry; the built-ins-only entry answers without the nesting.
		const p4 = resolveClass("p-4", shadowed);
		const builtIn = resolveClass("p-4", shadowed, BUILTINS_ONLY);
		expect(p4.result?.nested).toHaveLength(1);
		expect(builtIn.result?.nested).toEqual([]);
		expect(builtIn.declarations).toEqual(p4.declarations);
		expect([...p4.codes, ...builtIn.codes]).toEqual([]);
	});

	it("does not let a custom static admit a sign the built-ins refuse when only the built-ins are asked", () => {
		const signed = themeOf("@utility -flex { color: red; }");
		expect(resolveClass("-flex", signed).declarations).toEqual([
			{ property: "color", value: "red" },
		]);
		expect(resolveClass("-flex", signed, BUILTINS_ONLY)).toMatchObject({
			result: null,
			codes: [],
		});
	});
});
