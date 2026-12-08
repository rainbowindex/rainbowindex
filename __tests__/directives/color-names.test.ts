/**
 * A colour name in an `@color` value, read once every block is in
 * (`finishColors`, directives/color-entry-value.ts): a CSS colour name as a
 * value, an alias to a colour another block declares, and the `--color-*`
 * variables a build declares for what its output reads.
 *
 * Each case reads or compiles the whole stylesheet, since only the merged
 * palette says what a name is.
 */

import { transform } from "lightningcss";
import { describe, expect, it } from "vitest";
import { declared, expectNoRules, readRules } from "../helpers/compiled-css.js";
import { colorMix, colorVar } from "../helpers/emitted.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { entry } from "../helpers/test-project.js";
import { readTheme } from "../helpers/theme.js";

describe("a CSS colour name as an @color value", () => {
	/** Compile one `@color` body: the compile, and what it declares for `--color-<name>`. */
	async function build(css: string, classNames: string[]) {
		const compiled = await compileStylesheet(entry(css), classNames);
		return { compiled, vars: (name: string) => declared(compiled.css, `color-${name}`) };
	}

	it("compiles, with the name as the value", async () => {
		// The single-value form is the alias spelling, so `tomato` arrives as an
		// alias source; a word CSS already has a colour for is that colour.
		const { compiled, vars } = await build("@color { danger: tomato; sys: Canvas; }", [
			"bg-danger",
			"text-sys",
		]);
		expect(compiled.codes).toEqual([]);
		expect(vars("danger")).toContain("tomato");
		// A system colour, and the case CSS matches names in.
		expect(vars("sys")).toContain("Canvas");
		expect(compiled.css).toContain("background-color: var(--color-danger)");
	});

	it("keeps an alias to a declared colour of that name, whichever block declares it", async () => {
		const kept = await build("@color { tomato: oklch(0.7 0.2 30); danger: tomato; }", [
			"bg-danger",
		]);
		expect(kept.compiled.codes).toEqual([]);
		expect(kept.vars("danger")).toContain("var(--color-tomato)");
		// Declared in a LATER block: the name is read once the whole palette is in,
		// so the order of the two blocks cannot change the answer.
		const later = await build("@color { danger: tomato; }\n@color { tomato: 0.2 30; }", [
			"bg-danger-500",
		]);
		expect(later.compiled.codes).toEqual([]);
		expect(later.compiled.css).toContain("--color-danger-500: var(--color-tomato-500);");
	});

	it("still reports RI-1105 for a name that is neither", async () => {
		const { compiled } = await build("@color { bad: notacolor; }", ["bg-bad"]);
		expect(compiled.codes).toEqual(["RI-1105"]);
	});

	it("does not give the name a palette entry of its own", async () => {
		// `@color { danger: tomato }` declares `danger`, not `tomato`.
		const { compiled } = await build("@color { danger: tomato; }", ["bg-tomato"]);
		expectNoRules(compiled.css, ["bg-tomato"]);
	});

	it("reads the same in a pair, with an alpha, and inside light-dark()", async () => {
		// Every other form is expanded while the body is parsed, where the palette
		// is not known yet, so each of these emitted `var(--color-tomato)` — a
		// variable nothing declares, with no warning. The name is resolved after
		// the merge, like the single-value form.
		const { compiled, vars } = await build(
			"@color { duo: tomato / darkred; soft: tomato/50; mid: light-dark(tomato, darkred); sys: Canvas / CanvasText; }",
			["text-duo", "text-soft", "text-mid", "text-sys"],
		);
		expect(compiled.codes).toEqual([]);
		expect(vars("duo")).toContain("light-dark(tomato, darkred)");
		expect(vars("soft")).toContain(colorMix("tomato", "50%"));
		expect(vars("mid")).toContain("light-dark(tomato, darkred)");
		expect(vars("sys")).toContain("light-dark(Canvas, CanvasText)");
		expect(compiled.css).not.toContain("var(--color-tomato)");
	});

	it("keeps a declared colour of that name winning in those forms too", async () => {
		const kept = await build(
			"@color { tomato: #123456; duo: tomato / darkred; soft: tomato/50; }",
			["text-duo", "text-soft"],
		);
		expect(kept.compiled.codes).toEqual([]);
		expect(kept.vars("duo")).toContain("light-dark(var(--color-tomato), darkred)");
		expect(kept.vars("soft")).toContain(colorMix(colorVar("tomato"), "50%"));
		// Declared in a LATER block, which only a check after the merge can see:
		// a generative `tomato` still earns RI-1109 for the missing stop.
		const later = await build("@color { duo: tomato / darkred; }\n@color { tomato: 0.2 30; }", [
			"text-duo",
		]);
		expect(later.compiled.css).toContain("--color-duo: light-dark(var(--color-tomato), darkred);");
		expect(later.compiled.codes).toEqual(["RI-1109"]);
	});

	it("reports a ramp named with no stop (RI-1109), and nothing for a stop, an explicit colour or a variable", () => {
		// A ramp writes `--color-brand-<stop>` and no bare `--color-brand`, so a
		// value naming the ramp alone can never resolve. Both halves here say one
		// sentence at one entry, which is one problem (`placeKey`).
		expect(readTheme("@color { brand: 0.18 330; duo: brand / brand; }").codes).toEqual(["RI-1109"]);
		expect(
			readTheme(
				"@color { brand: 0.18 330; surface: oklch(0.98 0.01 250); a: brand-500/50; b: surface/50; c: var(--color-from-my-own-css); }",
			).codes,
		).toEqual([]);
	});

	it("leaves a name that is neither, and a fallback chain the author wrote", async () => {
		// An unknown name may be a variable the author declares in their own CSS,
		// which is the reason RI-1109 only reports what it can prove wrong; and a
		// fallback chain already says what to do when the variable is missing.
		const { vars } = await build(
			"@color { unknown: notacolor / red; chain: var(--color-tomato, tomato) / red; }",
			["text-unknown", "text-chain"],
		);
		expect(vars("unknown")).toContain("light-dark(var(--color-notacolor), red)");
		expect(vars("chain")).toContain("light-dark(var(--color-tomato, tomato), red)");
	});
});

describe("a colour variable the output reads", () => {
	/**
	 * The `--color-*` variables `css` reads with `var()` and never declares, as
	 * lightningcss parses the reads: the oracle shares no pattern with the
	 * build it checks.
	 */
	function undeclared(css: string): string[] {
		const read = new Set<string>();
		transform({
			filename: "x.css",
			code: Buffer.from(css),
			visitor: { Variable: ({ name }) => void read.add(name.ident) },
		});
		return [...read]
			.filter((name) => name.startsWith("--color-"))
			.filter((name) => declared(css, name.slice(2)).length === 0);
	}

	/** The declarations of each rule `css` writes for `selector`, at any depth. */
	const rulesFor = (css: string, selector: string) =>
		readRules(css)
			.filter((rule) => rule.selector === selector)
			.map(({ own }) => own);

	it("is declared when an @color value names a stop with a leading zero", async () => {
		// A stop is written without a leading zero (docs/theming.md), so
		// `grey-0450` is no stop of `grey`: it names nothing, as `grey-1000`
		// does. Read as a stop, it was stored as `var(--color-grey-0450)` while
		// the build wrote `--color-grey-450`.
		const compiled = await compileStylesheet(entry("@color { grey: 0.02 250; mid: grey-0450; }"), [
			"bg-mid",
			"bg-grey-450",
		]);
		expect(undeclared(compiled.css)).toEqual([]);
		expect(compiled.codes).toEqual(["RI-1105"]);
	});

	it("writes no stop for a reference that is not one", async () => {
		// The token scan reads stops by the same grammar as a class does, so a
		// reference outside 1–999, or with a leading zero, writes no variable
		// that `--theme()`, the swatch and the class grammar all refuse.
		const compiled = await compileStylesheet(
			entry(
				"@color { grey: 0.02 250; }\n.a { color: var(--color-grey-0450); }\n.b { color: var(--color-grey-1000); }\n.c { color: var(--color-grey-450); }",
			),
		);
		expect(declared(compiled.css, "color-grey-450")).toHaveLength(1);
		expect(declared(compiled.css, "color-grey-1000")).toEqual([]);
	});

	it("is declared for every bare colour class", async () => {
		// A ramp writes only its stops, and an alias whose chain ends nowhere
		// writes nothing, so neither names a colour as a bare class: the
		// variable it would read is one the build never declares.
		const compiled = await compileStylesheet(
			entry(
				"@color { brand: 0.18 330; lost: missing; surface: #fafafa; via: surface; clear: transparent; }",
			),
			["bg-brand", "bg-brand-500", "bg-lost", "bg-surface", "bg-via", "bg-clear"],
		);
		expect(undeclared(compiled.css)).toEqual([]);
		expect(rulesFor(compiled.css, ".bg-brand")).toEqual([]);
		expect(rulesFor(compiled.css, ".bg-lost")).toEqual([]);
		for (const written of [".bg-brand-500", ".bg-surface", ".bg-via"]) {
			expect(rulesFor(compiled.css, written), written).toHaveLength(1);
		}
		expect(rulesFor(compiled.css, ".bg-clear")).toEqual([{ "background-color": "transparent" }]);
	});
});
