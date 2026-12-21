/**
 * The snapshot `ri()` reads (merge/snapshot.ts): made one way whatever it is
 * made from — parts, a theme, the wire form a generated module carries — and
 * shipped to a client through JSON.
 *
 * `ri()` decides whether `text-lg` is a font size or a colour by asking the
 * snapshot. A browser bundle never compiles, so the wire format is what carries
 * the theme there. Nothing here publishes: what the default `ri()` reads is
 * published.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { createCompiler } from "../../src/engine/index.js";
import { BUILT_IN_FONT_SLOTS } from "../../src/fonts/model.js";
import { createRi } from "../../src/merge/index.js";
import {
	type CompilationSnapshot,
	hydrateSnapshot,
	makeSnapshot,
	SNAPSHOT_FORMAT,
	serializeSnapshot,
	type UtilityClaim,
} from "../../src/merge/snapshot.js";
import { captureConsole } from "../helpers/kit/console.js";
import { codesOf } from "../helpers/kit/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { overTheWire, snapshotOf } from "../helpers/engine/merge.js";
import { rows } from "../helpers/kit/rows.js";
import { themeOf } from "../helpers/engine/theme.js";

const NO_PARTS = {
	customStaticProps: {},
	customFunctionalProps: [],
	textSizes: [],
	fontFamilies: [],
	colorNames: [],
	movingVariants: [],
};

const RICH_THEME = `
	@text { lg: 1.125rem, 1.5; xl: 1.25rem, 1.5; }
	${BRAND_COLOR}
	@font { display: "Satoshi"; }
	@utility card { border-radius: 4px; box-shadow: 0 0 1px black; }
	@utility glow-* { box-shadow: 0 0 var(--value) gold; }
`;

describe("a snapshot", () => {
	it("holds the built-in font slots whatever it was made from", () => {
		expect([...makeSnapshot(NO_PARTS).fontFamilies]).toEqual(BUILT_IN_FONT_SLOTS);
		const hydrated = hydrateSnapshot({
			format: SNAPSHOT_FORMAT,
			...NO_PARTS,
			fontFamilies: ["display"],
		});
		expect([...hydrated.fontFamilies].sort()).toEqual(["display", ...BUILT_IN_FONT_SLOTS].sort());
		// A family, not a weight: `font-sans` and `font-bold` set different properties.
		expect(createRi(hydrated)("font-sans font-bold")).toBe("font-sans font-bold");
	});

	it("reads a one-shot iterable of names once", () => {
		const names = function* () {
			yield "display";
		};
		for (const set of ["textSizes", "fontFamilies", "colorNames", "movingVariants"] as const) {
			expect(makeSnapshot({ ...NO_PARTS, [set]: names() })[set].has("display")).toBe(true);
		}
	});

	it("runs its functional roots longest first, and owns what it was made from", () => {
		const props = ["box-shadow"];
		const fontFamilies = new Set(["display"]);
		const snapshot = makeSnapshot({
			...NO_PARTS,
			customFunctionalProps: [
				["glow", { kind: "props", props }],
				["glow-outer", { kind: "props", props: ["filter"] }],
			],
			fontFamilies,
		});
		expect(snapshot.customFunctionalProps.map(([root]) => root)).toEqual(["glow-outer", "glow"]);

		fontFamilies.add("later");
		expect(snapshot.fontFamilies.has("later")).toBe(false);
	});
});

describe("the snapshot a compile makes", () => {
	const out = captureConsole();

	it("records an empty claim for a utility with only nested rules, and says nothing of it", () => {
		snapshotOf("@utility bg-noise { &::before { content: ''; } }");
		// The builder's RI-1302 is for a hand-registered empty list; a compile
		// records one on purpose.
		expect(out.warns).toEqual([]);
	});

	it("registers the theme's colour names for the compiler's own ri()", () => {
		const compiler = createCompiler();
		compiler.compile(["border-accent"], themeOf("@color { accent: oklch(0.72 0.21 330); }"));
		const bound = compiler.createRi();
		expect(bound("border-accent", "border-red-500")).toBe("border-red-500");
		expect(bound("border-accent", "border-2")).toBe("border-accent border-2");
		// A palette's stops are colours by their shade.
		expect(bound("border-accent-500", "border-red-500")).toBe("border-red-500");
	});

	it("knows the shipped palette after any compile", () => {
		const compiler = createCompiler();
		compiler.compile(["flex"], themeOf());
		expect(compiler.createRi()("border-theme", "border-red-500")).toBe("border-red-500");
	});

	it("binds a compiler's ri() that takes what the module's ri() takes, nested arrays included", () => {
		const compiler = createCompiler();
		compiler.compile(["flex"], themeOf());
		expect(compiler.createRi()(["p-2", ["p-4", false]], null)).toBe("p-4");
	});
});

describe("the snapshot wire format", () => {
	const out = captureConsole();

	it("survives JSON.stringify, which a raw snapshot does not", () => {
		const snapshot = snapshotOf(RICH_THEME);
		// The bug this exists to prevent: Sets serialize to {}, silently.
		const naive = JSON.parse(JSON.stringify(snapshot)) as Record<string, unknown>;
		expect(naive.textSizes).toEqual({});
		expect(JSON.parse(JSON.stringify(serializeSnapshot(snapshot))).textSizes).toEqual(["lg", "xl"]);
	});

	it.each([
		["a theme", RICH_THEME],
		["an empty theme", ""],
	])("round-trips %s deep-equal through JSON", (_what, css) => {
		const snapshot = snapshotOf(css);
		expect(overTheWire(snapshot)).toEqual(snapshot);
	});

	it("round-trips a hand-made snapshot to the same wire form", () => {
		const wire = serializeSnapshot(
			makeSnapshot({
				...NO_PARTS,
				customStaticProps: { card: { kind: "props", props: ["border-radius"] } },
				fontFamilies: ["display"],
			}),
		);
		expect(serializeSnapshot(hydrateSnapshot(JSON.parse(JSON.stringify(wire))))).toEqual(wire);
	});

	it("serializes deterministically, so a generated module does not churn", () => {
		const a = serializeSnapshot(snapshotOf("@color { zed: 0.1 20; alpha: 0.1 20; }"));
		const b = serializeSnapshot(snapshotOf("@color { alpha: 0.1 20; zed: 0.1 20; }"));
		expect(JSON.stringify(a)).toBe(JSON.stringify(b));
		expect(a.colorNames).toEqual([...a.colorNames].sort());
	});

	// The three answers a claim can be, each written by the engine and read back
	// through JSON as the same tagged value, for a static and for a root: the
	// wire form carries the claim as the snapshot holds it, so no boundary has to
	// tell `[]` from a deferral — `defer`, "defer to the built-in for this value",
	// above all, which JSON is the one boundary that could quietly turn into
	// something else. A static's claim is filed under its name, a root's (`-*`)
	// in the list of roots.
	describe("round-trips", () => {
		/** Where `snapshot` files `utility`'s claim: a static's under its name, a root's (`-*`) in the list of roots. */
		const filedIn = (snapshot: CompilationSnapshot, utility: string): unknown =>
			utility.endsWith("-*") ? snapshot.customFunctionalProps : snapshot.customStaticProps[utility];
		rows<readonly [utility: string, body: string, claim: UtilityClaim]>(
			{
				"a static's properties": [
					"card",
					"{ padding: 1rem; }",
					{ kind: "props", props: ["padding"] },
				],
				"a static that claims nothing": [
					"bg-noise",
					"{ &::before { content: ''; } }",
					{ kind: "props", props: [] },
				],
				"a static that defers": ["inset-auto", "{ &:hover { color: red; } }", { kind: "defer" }],
				"a root's properties": [
					"glow-*",
					"{ box-shadow: 0 0 var(--value) gold; }",
					{ kind: "props", props: ["box-shadow"] },
				],
				"a root that claims nothing": [
					"bg-grain-*",
					"{ &::before { opacity: 0.5; } }",
					{ kind: "props", props: [] },
				],
				"a root that defers": ["flex-*", "{ &:hover { gap: var(--value); } }", { kind: "defer" }],
			},
			(_, [utility, body, claim]) => {
				const filed = utility.endsWith("-*") ? [[utility.slice(0, -2), claim]] : claim;
				const snapshot = snapshotOf(`@utility ${utility} ${body}`);
				expect(filedIn(snapshot, utility)).toEqual(filed);
				const hydrated = overTheWire(snapshot);
				expect(filedIn(hydrated, utility)).toEqual(filed);
				expect(hydrated).toEqual(snapshot);
			},
		);
	});

	it("keeps functional roots longest-first, the order the resolver needs", () => {
		const wire = serializeSnapshot(
			snapshotOf(
				"@utility glow-* { box-shadow: 0 0 1px gold; }\n@utility glow-outer-* { box-shadow: 0 0 2px gold; }",
			),
		);
		expect(wire.customFunctionalProps.map(([root]) => root)).toEqual(["glow-outer", "glow"]);
	});

	it("stamps the format it was written for", () => {
		expect(serializeSnapshot(snapshotOf("@text { lg: 1.125rem; }")).format).toBe(SNAPSHOT_FORMAT);
	});

	it("ignores a payload from another format rather than throwing in a client bundle", () => {
		// The one way producer and consumer can disagree: a generated module
		// committed or cached from an older release. Throwing here would throw at
		// import time inside someone's bundle, so it warns and forgets the theme,
		// which leaves `ri()` guessing, and saying so with RI-2004.
		const stale = { ...serializeSnapshot(snapshotOf("@text { lg: 1.125rem; }")), format: 0 };
		const snapshot = hydrateSnapshot(stale);
		expect(snapshot.textSizes.size).toBe(0);
		// Its own code: RI-2007 is compile()'s thrown theme check, and a code keeps
		// one meaning (docs/stability.md).
		expect(codesOf(out.warns)).toEqual(["RI-2014"]);
	});

	// `hydrateSnapshot` takes anything: what it reads is a generated module, and
	// this is where a module that holds no snapshot is found out.
	it.each([null, undefined, 42, "nope", [], { textSizes: "no" }])(
		"treats %j, which has no format, the same way",
		(junk) => {
			const snapshot = hydrateSnapshot(junk);
			expect(snapshot.textSizes.size).toBe(0);
			expect(snapshot.colorNames.size).toBe(0);
			// The built-in slots are not project state; they always exist.
			expect([...snapshot.fontFamilies].sort()).toEqual([...BUILT_IN_FONT_SLOTS].sort());
			expect(codesOf(out.warns)).toEqual(["RI-2014"]);
		},
	);
});
