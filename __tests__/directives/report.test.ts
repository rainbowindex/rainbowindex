/**
 * The one name grammar (directives/report.ts, `checkName`): every name a
 * directive gives a class is held to the characters the source scanner reads
 * in a class, and its case to what the scanner reads in a class base, so a
 * token the theme holds is a token a class can reach.
 *
 * The two halves used to disagree. The directive predicate was ASCII, so
 * `café` and `ふわっ` — names CSS accepts and the scanner has always read —
 * were skipped with RI-1035 everywhere but `@animate`; and `@animate`'s own
 * predicate was CSS's whole identifier alphabet, so `🌀` compiled
 * `.animate-🌀` while `class="animate-🌀"` scanned as the truncated `animate-`.
 * The case rule drifted the same way: `@utility Café` warned while
 * `@color { Café: … }` emitted `.bg-Café-500` in silence. Every assertion here
 * is made of every directive that names a class, keyed by the registry, so a
 * directive left behind is a trap the table catches.
 */

import { describe, expect, it } from "vitest";
import { escapeSelector } from "../../src/css/escape.js";
import { DIRECTIVE_TYPE_NAMES, type DirectiveType } from "../../src/directives/names.js";
import type { DirectiveSpec } from "../../src/directives/foundation.js";
import { DIRECTIVES } from "../../src/directives/registry.js";
import { readFile } from "../helpers/candidates.js";
import { withCode } from "../helpers/diagnostics.js";
import { SCALE_VALUES, scaleEntry } from "../helpers/directive-samples.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { readTheme } from "../helpers/theme.js";
import { entry } from "../helpers/test-project.js";

/** How a directive names a class: a stylesheet that declares `name`, and the class it makes. */
interface Naming {
	readonly css: (name: string) => string;
	/**
	 * The class `name` makes, for a directive whose registry row names no class
	 * prefix: a variant, a font slot, a utility's own name.
	 */
	readonly reaches?: (name: string) => string;
	/** A value for the `DEFAULT` key, for a scale that gives one to its bare class. */
	readonly bare?: string;
}

/**
 * Every directive, by the registry's names: how it names a class, or null for
 * one whose names reach none. `@custom` names a variant too, and is null here:
 * its names are ASCII by RI-1017, which pins them so.
 */
const NAMING: { readonly [D in DirectiveType]: Naming | null } = {
	color: { css: (n) => `@color { ${scaleEntry("color", n)} }` },
	text: { css: (n) => `@text { ${scaleEntry("text", n)} }` },
	rounded: { css: (n) => `@rounded { ${scaleEntry("rounded", n)} }`, bare: SCALE_VALUES.rounded },
	shadow: { css: (n) => `@shadow { ${scaleEntry("shadow", n)} }`, bare: SCALE_VALUES.shadow },
	weight: { css: (n) => `@weight { ${scaleEntry("weight", n)} }` },
	ease: { css: (n) => `@ease { ${scaleEntry("ease", n)} }` },
	blur: { css: (n) => `@blur { ${scaleEntry("blur", n)} }`, bare: SCALE_VALUES.blur },
	z: { css: (n) => `@z { ${scaleEntry("z", n)} }` },
	leading: { css: (n) => `@leading { ${scaleEntry("leading", n)} }` },
	tracking: { css: (n) => `@tracking { ${scaleEntry("tracking", n)} }` },
	opacity: { css: (n) => `@opacity { ${scaleEntry("opacity", n)} }` },
	duration: { css: (n) => `@duration { ${scaleEntry("duration", n)} }` },
	animate: {
		css: (n) =>
			`@animate {\n\t${n} { animation: ${n} 1s ease; @keyframes ${n} { to { opacity: 0 } } }\n}`,
	},
	// A breakpoint names a variant rather than a class family, so the class
	// parser's variant grammar has to read the names the key predicate admits —
	// `a_b` was a key it took and a variant it could not parse.
	breakpoint: {
		css: (n) => `@breakpoint { ${scaleEntry("breakpoint", n)} }`,
		reaches: (n) => `${n}:p-1`,
	},
	font: { css: (n) => `@font { ${n}: system; }`, reaches: (n) => `font-${n}` },
	utility: { css: (n) => `@utility ${n} { color: red; }`, reaches: (n) => n },
	spacing: null,
	fluid: null,
	preflight: null,
	custom: null,
	source: null,
	cascade: null,
	register: null,
};

const NAMERS = DIRECTIVE_TYPE_NAMES.flatMap((directive) => {
	const naming = NAMING[directive];
	if (naming === null) return [];
	const row: DirectiveSpec = DIRECTIVES[directive];
	const prefix = row.classes?.prefix;
	const reaches = naming.reaches ?? ((name: string) => `${prefix}-${name}`);
	return [{ directive, ...naming, reaches }];
});

/** Whether markup naming `className` yields it, undivided. */
const scans = (className: string): boolean =>
	readFile({ path: "/app/index.html", content: `<div class="${className}">x</div>` }).classes.has(
		className,
	);

/** The rule `className` compiles to, in the CSS of a build that asks for it. */
const ruleFor = (className: string) => `.${escapeSelector(className)} {`;

describe("the directives that name a class", () => {
	it("are every directive whose body's keys reach one", () => {
		expect(NAMERS.map(({ directive }) => directive).sort()).toEqual(
			DIRECTIVE_TYPE_NAMES.filter((directive) => DIRECTIVES[directive].keys !== "options").sort(),
		);
	});
});

describe.each(NAMERS)("a name @$directive gives a class", ({ directive, css, reaches, bare }) => {
	it.each(["café", "ふわっ", "a_b"])(
		"may be %s: scanned whole, and compiled with nothing said",
		async (name) => {
			const className = reaches(name);
			expect(scans(className)).toBe(true);
			const compiled = await compileStylesheet(entry(`${css(name)}\n`), [className]);
			expect(compiled.codes).toEqual([]);
			expect(compiled.css).toContain(ruleFor(className));
		},
	);

	it.each(["🌀", "①"])(
		"may not be %s: no scanner reads it, so it is reported and emits nothing",
		async (name) => {
			const className = reaches(name);
			expect(scans(className)).toBe(false);
			const compiled = await compileStylesheet(entry(`${css(name)}\n`), [className]);
			// A refused breakpoint leaves its class a variant nothing defines.
			expect(compiled.codes).toEqual(
				directive === "breakpoint" ? ["RI-1035", "RI-1004"] : ["RI-1035"],
			);
			expect(compiled.css).not.toContain(escapeSelector(className));
		},
	);

	/**
	 * Reported, not refused, because `@a`/`@apply` and inline `@source` still
	 * reach it. A name that lands in a variant prefix is reachable and has
	 * nothing to report: the scanner's capital test reads a token's utility
	 * half, so `bg-Café-500` is dropped and `Café:p-1` is read. The registry
	 * row says which half the name lands in.
	 */
	it.each(["Café", "cardHeader"])(
		"with a capital, %s, is kept, and reported where no class reaches it",
		async (name) => {
			const className = reaches(name);
			const compiled = await compileStylesheet(entry(`${css(name)}\n`), [className]);
			const inVariant = DIRECTIVES[directive].keys === "variants";
			expect(scans(className)).toBe(inVariant);
			expect(withCode(compiled, "RI-1038")).toEqual(
				inVariant ? [] : [expect.stringContaining(`"${name}"`)],
			);
			expect(compiled.css).toContain(ruleFor(className));
		},
	);

	/**
	 * `DEFAULT` is the key a scale gives the *bare* class — `@rounded
	 * { DEFAULT: … }` is what `rounded` reads — and no class carries it, so it
	 * is the one uppercase name RI-1038 leaves alone. `src/styles/tailwind.css`
	 * ships three of them.
	 */
	if (bare !== undefined) {
		it("may be DEFAULT, which names its bare class", async () => {
			const compiled = await compileStylesheet(entry(`@${directive} { DEFAULT: ${bare}; }\n`), [
				directive,
			]);
			expect(compiled.codes).toEqual([]);
			expect(compiled.css).toContain(`.${directive} {`);
		});
	}
});

describe("the name rule", () => {
	it("refuses a key that is no name, and names the directive (RI-1035)", () => {
		const { theme, codes } = readTheme("@shadow { bad key: 0 0 1px red; }");
		expect(codes).toEqual(["RI-1035"]);
		expect(theme.shadows["bad key"]).toBeUndefined();
	});

	// One predicate, one description of it: `docs/diagnostics.md` carries one row.
	it("is stated in one sentence, wherever it reports", () => {
		const RULE =
			"Use letters, marks, digits, hyphens and underscores, the characters the source scanner reads in a class name.";
		const utility = readTheme("@utility my util { color: red; }");
		expect(withCode(readTheme("@shadow { bad key: 0 0 1px red; }"), "RI-1035")).toEqual([
			`[RI-1035] Invalid @shadow entry key "bad key". ${RULE} The entry was skipped.`,
		]);
		// The one clause a `@utility` name adds is its own grammar, not the rule.
		expect(utility.warnings).toEqual([
			`[RI-1035] Invalid @utility name "my util". ${RULE} A functional utility may also end in "-*". The utility was skipped.`,
		]);
	});

	/**
	 * A key that names no token names no class either, so the case rule does
	 * not reach it: a `@font` face descriptor is a descriptor spelling, and
	 * RI-1217 is what says it is not one RI knows.
	 */
	it("asks no case question of a body's option keys", async () => {
		const compiled = await compileStylesheet(
			entry(
				'@font { sans { family: "Inter"; face { src: url("/a.woff2"); fontDisplay: swap; } } }\n',
			),
			["font-sans"],
		);
		expect(compiled.codes).toEqual(["RI-1217"]);
	});
});
