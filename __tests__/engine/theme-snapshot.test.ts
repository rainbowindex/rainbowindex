/**
 * The merge snapshot a theme publishes (engine/theme-snapshot.ts): built once
 * per theme object, and holding what each custom `@utility` claims as a value —
 * the properties its root declares and what the classes it applies claim, or a
 * deferral to the built-in family standing under it.
 */

import { describe, expect, it } from "vitest";
import { createCompiler } from "../../src/engine/index.js";
import { createThemeSnapshot } from "../../src/engine/theme-snapshot.js";
import { createRi } from "../../src/merge/index.js";
import { MAX_CUSTOM_APPLY_DEPTH } from "../../src/utilities/custom.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";

/**
 * The claim the snapshot records for the `@utility` called `name` in `css`
 * (the last one, when there is one `@utility`), which reports exactly `codes`.
 */
function claimOf(css: string, codes: readonly string[] = [], name?: string) {
	const read = readTheme(css);
	expect(read.codes).toEqual(codes);
	const cu = read.theme.customUtilities.findLast((u) => name === undefined || u.name === name);
	if (cu === undefined) throw new Error(`claimOf(): no @utility ${name} in ${css}`);
	const snapshot = createThemeSnapshot(read.theme);
	return cu.functional
		? snapshot.customFunctionalProps.find(([root]) => root === cu.name)?.[1]
		: snapshot.customStaticProps[cu.name];
}

describe("a custom utility's claim", () => {
	it("claims the root's own properties, transitive @apply included", () => {
		expect(claimOf("@utility card { padding: 1rem; @apply flex; }")).toEqual({
			kind: "props",
			props: ["padding", "display"],
		});
	});

	it("claims the custom properties of a root that declares nothing else", () => {
		// Taking over the built-in `bottom-*` family is said (RI-1032).
		expect(claimOf("@utility bottom-* { --probe: var(--value); }", ["RI-1032"])).toEqual({
			kind: "props",
			props: ["--probe"],
		});
	});

	it("defers to the built-in standing under a nested-only body", () => {
		expect(claimOf("@utility p-4 { &:hover { color: red; } }")).toEqual({ kind: "defer" });
		expect(claimOf("@utility flex-* { &:hover { color: red; } }")).toEqual({ kind: "defer" });
	});

	it("claims nothing for a nested-only body nothing stands under", () => {
		expect(claimOf("@utility bg-noise { &::before { content: ''; } }")).toEqual({
			kind: "props",
			props: [],
		});
	});

	it("is what the snapshot registers, once per theme object, for every compile against it", () => {
		const theme = themeOf("@utility card { padding: 1rem; }");
		expect(createThemeSnapshot(theme)).toBe(createThemeSnapshot(theme));
		expect(createThemeSnapshot({ ...theme })).not.toBe(createThemeSnapshot(theme));
		// A compiler's `ri()` merges by the snapshot of the theme it compiled.
		const compiler = createCompiler();
		compiler.compile(["card", "p-2"], theme);
		expect(compiler.createRi()("p-2 card")).toBe("card");
	});

	it("is recorded as one tagged value, for a static and for a root", () => {
		const snapshot = createThemeSnapshot(
			themeOf(
				"@utility card { padding: 1rem; }\n@utility flex-* { &:hover { gap: var(--value); } }",
			),
		);
		expect(snapshot.customStaticProps.card).toEqual({ kind: "props", props: ["padding"] });
		expect(snapshot.customFunctionalProps).toEqual([["flex", { kind: "defer" }]]);
	});
});

describe("a graph of @utility layers", () => {
	/** `count` layers, each utility applying the next layer's `width` utilities `twice`. */
	const layers = (count: number, width: number, twice = false): string => {
		const lines: string[] = [];
		for (let layer = 0; layer < count; layer++) {
			for (let i = 0; i < width; i++) {
				const next = Array.from({ length: width }, (_, j) => `u${layer + 1}-${j}`).join(" ");
				const body = layer === count - 1 ? "padding: 1rem;" : `@apply ${next}; @apply ${next};`;
				lines.push(`@utility u${layer}-${i} { ${twice ? body : body.split(";")[0]}; }`);
			}
		}
		return lines.join("\n");
	};

	it.each([
		["two utilities a layer, within the depth a compile reaches", 3, 2, false, ["padding"]],
		["one utility a layer, applying the next twice", 18, 1, true, []],
		["two utilities a layer, each applying both of the next", 18, 2, false, []],
		["far past any depth a compile reaches", 60, 2, false, []],
	])("compiles and builds its snapshot: %s", (_name, count, width, twice, props) => {
		const theme = themeOf(layers(count, width, twice));
		const compiler = createCompiler();
		expect(() => compiler.compile(["flex"], theme)).not.toThrow();
		expect(() => compiler.createRi()("flex")).not.toThrow();
		expect(createThemeSnapshot(theme).customStaticProps["u0-0"]).toEqual({ kind: "props", props });
	});

	it("is not read by a compile, which has no use for what it claims", () => {
		const compiled = compileClasses(["u58-0"], layers(60, 2));
		expect(compiled.selectors).toEqual([".u58-0"]);
	});
});

describe("a claim at the depth an @apply chain is cut", () => {
	/** `a0` applying `a1` and so on to `a<links>`, whose body is `last`. */
	const chain = (links: number, last = "padding: 1rem;"): string =>
		[
			...Array.from({ length: links }, (_, i) => `@utility a${i} { @apply a${i + 1}; }`),
			`@utility a${links} { ${last} }`,
		].join("\n");
	const riOf = (css: string) => createRi(createThemeSnapshot(themeOf(css)));
	const selectors = (css: string, cls: string) => compileClasses([cls], css).selectors;
	/** The most links the resolver expands: what the snapshot claims is held to it. */
	const DEPTH = MAX_CUSTOM_APPLY_DEPTH;

	it("claims what the deepest body the resolver expands declares", () => {
		const css = chain(DEPTH);
		expect(selectors(css, "a0")).toEqual([".a0"]);
		// One link more, and the resolver cuts the chain.
		expect(selectors(chain(DEPTH + 1), "a0")).toEqual([]);
		expect(riOf(css)("p-4 a0")).toBe("a0");
	});

	it("claims nothing past the cut, where the resolver expands nothing", () => {
		const css = chain(DEPTH + 2);
		expect(selectors(css, "a0")).toEqual([]);
		expect(riOf(css)("p-4 a0")).toBe("p-4 a0");
	});

	it("keeps the cut body's own declarations, as the resolver does", () => {
		const css = [
			...Array.from({ length: DEPTH }, (_, i) => `@utility a${i} { @apply a${i + 1}; }`),
			`@utility a${DEPTH} { margin: 0; @apply a${DEPTH + 1}; }`,
			`@utility a${DEPTH + 1} { padding: 1rem; }`,
		].join("\n");
		expect(riOf(css)("m-4 a0")).toBe("a0");
		expect(riOf(css)("p-4 a0")).toBe("p-4 a0");
	});

	it("reads each utility from its own depth, not from the one that reached it first", () => {
		// `a2` is `DEPTH` links from the last body, `a1` one more.
		const css = chain(DEPTH + 2);
		expect(riOf(css)("p-4 a2")).toBe("a2");
		expect(riOf(css)("p-4 a1")).toBe("p-4 a1");
	});
});

describe("a class a custom utility applies claims what that class claims", () => {
	it.each([
		// An outline width reads the style slot and does not claim the style.
		["@utility focus-ring { @apply outline-2; }", ["outline-width"]],
		// A space between lands on the children.
		[
			"@utility spaced { @apply space-x-4; }",
			["~space:margin-inline-start", "~space:margin-inline-end"],
		],
		// A class with no rule under this theme claims nothing: no `@shadow { sm }`.
		["@utility card { color: red; @apply shadow-sm; }", ["color"]],
	])("under %s", (css, props) => {
		expect(claimOf(css)).toEqual({ kind: "props", props });
	});

	it("reads an applied @utility by its own claim", () => {
		const css =
			"@utility focus-ring { @apply outline-2; }\n@utility field { color: red; @apply focus-ring; }";
		expect(claimOf(css, [], "field")).toEqual({ kind: "props", props: ["color", "outline-width"] });
	});

	it("claims nothing for the class at a cut in a cycle, as the resolver applies nothing there", () => {
		const css = "@utility a { color: red; @apply b; }\n@utility b { gap: 1rem; @apply a; }";
		const read = readTheme(css);
		expect(claimOf(css, read.codes, "a")).toEqual({ kind: "props", props: ["color", "gap"] });
		expect(claimOf(css, read.codes, "b")).toEqual({ kind: "props", props: ["gap", "color"] });
	});

	it("keeps what ri() merges on the applied class's claim", () => {
		const ri = createRi(
			createThemeSnapshot(
				themeOf("@utility focus-ring { @apply outline-2; }\n@utility spaced { @apply space-x-4; }"),
			),
		);
		// The rule reads the style slot `outline-dashed` fills, so both apply.
		expect(ri("outline-dashed focus-ring")).toBe("outline-dashed focus-ring");
		expect(ri("outline-4 focus-ring")).toBe("focus-ring");
		// The children's margins are not the element's.
		expect(ri("mx-4 spaced")).toBe("mx-4 spaced");
		expect(ri("space-x-8 spaced")).toBe("spaced");
	});
});
