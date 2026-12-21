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
 * is made of every place a directive names a class, read off the registry, so
 * one left behind is a trap the table catches.
 */

import { describe, expect, it } from "vitest";
import { escapeSelector } from "../../src/css/escape.js";
import { DIRECTIVES } from "../../src/directives/registry.js";
import { readFile } from "../helpers/engine/candidates.js";
import { expectRules } from "../helpers/engine/compiled-css.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { SCALE_VALUES } from "../helpers/fixtures/directive-samples.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";
import { readTheme } from "../helpers/engine/theme.js";
import { type NamedDirective, OPENERS, SAMPLE_ENTRY, sampleSheet } from "./kit.js";

/**
 * How a directive names a class, where it is not what its sample entry and
 * its registry row say: a stylesheet that declares `name`, the class it makes,
 * and what a name no scanner reads draws.
 */
interface Naming {
	/** A stylesheet that declares `name`: the directive's sample entry, by default. */
	readonly css?: (name: string) => string;
	/**
	 * The class `name` makes, for a directive whose registry row names no class
	 * prefix: a variant, a font slot, a utility's own name.
	 */
	readonly reaches?: (name: string) => string;
	/** A value for the `DEFAULT` key, for a scale that gives one to its bare class. */
	readonly bare?: string;
	/** What a name no scanner reads draws, where it is not RI-1035 alone. */
	readonly refused?: readonly string[];
}

/**
 * Every place the registry names a class, by how a stylesheet opens it: each
 * body whose keys name one — a row's own, or a prelude keyword's — and the
 * name any other prelude gives the body it opens (the row's `otherwise`),
 * which is the name of what that body defines.
 */
const NAMERS_OPENED = OPENERS.filter(({ named, spec }) => named || spec.keys !== "options");

/**
 * How each opener that names a class names it, where it differs from the
 * sample. `@custom` names a variant too, and is not among them: its name is a
 * prelude of its own (`read`), and ASCII by RI-1017, which pins it so.
 */
const NAMING: Readonly<Record<string, Naming>> = {
	color: {},
	text: {},
	rounded: { bare: SCALE_VALUES.rounded },
	shadow: { bare: SCALE_VALUES.shadow },
	weight: {},
	ease: {},
	blur: { bare: SCALE_VALUES.blur },
	z: {},
	leading: {},
	tracking: {},
	opacity: {},
	duration: {},
	animate: {},
	// A breakpoint names a variant rather than a class family, so the class
	// parser's variant grammar has to read the names the key predicate admits —
	// `a_b` was a key it took and a variant it could not parse. A refused one
	// leaves its class a variant nothing defines.
	breakpoint: { reaches: (n) => `${n}:p-1`, refused: ["RI-1035", "RI-1004"] },
	font: { reaches: (n) => `font-${n}` },
	// The group form, a block per utility.
	utility: { reaches: (n) => n },
	"utility <name>": { css: (n) => `@utility ${n} { color: red; }`, reaches: (n) => n },
	// A range name is refused under the code the docs give one, and leaves its
	// class a range nothing defines.
	"fluid <name>": {
		css: (n) => `@fluid ${n} { max: 80rem; }`,
		reaches: (n) => `fluid-${n}`,
		refused: ["RI-1027", "RI-1503"],
	},
};

/** Whether `directive` has a sample entry, so a row of it may leave its stylesheet out. */
const isSampled = (directive: string): directive is NamedDirective =>
	Object.hasOwn(SAMPLE_ENTRY, directive);

const NAMERS = NAMERS_OPENED.flatMap(({ opener, type, named, spec }) => {
	const naming: Naming | undefined = NAMING[opener];
	// An opener with no naming is the check below's to report.
	if (naming === undefined) return [];
	const css =
		naming.css ??
		(isSampled(opener)
			? (name: string) => sampleSheet(opener, name)
			: () => {
					throw new Error(`@${opener} names a class and has no stylesheet: give it a css`);
				});
	const prefix = DIRECTIVES[type].classes?.prefix;
	const reaches = naming.reaches ?? ((name: string) => `${prefix}-${name}`);
	const inVariant = !named && spec.keys === "variants";
	return [
		{ opener, type, inVariant, ...naming, css, reaches, refused: naming.refused ?? ["RI-1035"] },
	];
});

/** Whether markup naming `className` yields it, undivided. */
const scans = (className: string): boolean =>
	readFile({ path: "/app/index.html", content: `<div class="${className}">x</div>` }).classes.has(
		className,
	);

describe("the directives that name a class", () => {
	it("are every body whose keys reach one, and every name a prelude gives", () => {
		expect(Object.keys(NAMING).sort()).toEqual(NAMERS_OPENED.map(({ opener }) => opener).sort());
	});
});

describe.each(NAMERS)("a name @$opener gives a class", (namer) => {
	const { type, inVariant, css, reaches, bare, refused } = namer;

	it.each(["café", "ふわっ", "a_b"])(
		"may be %s: scanned whole, and compiled with nothing said",
		async (name) => {
			const className = reaches(name);
			expect(scans(className)).toBe(true);
			const compiled = await compileStylesheet(entry(`${css(name)}\n`), [className]);
			expect(compiled.codes).toEqual([]);
			expectRules(compiled.css, [className]);
		},
	);

	it.each(["🌀", "①"])(
		"may not be %s: no scanner reads it, so it is reported and emits nothing",
		async (name) => {
			const className = reaches(name);
			expect(scans(className)).toBe(false);
			const compiled = await compileStylesheet(entry(`${css(name)}\n`), [className]);
			expect(compiled.codes).toEqual(refused);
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
			expect(scans(className)).toBe(inVariant);
			expect(withCode(compiled, "RI-1038")).toEqual(
				inVariant ? [] : [expect.stringContaining(`"${name}"`)],
			);
			expectRules(compiled.css, [className]);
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
			const compiled = await compileStylesheet(entry(`@${type} { DEFAULT: ${bare}; }\n`), [type]);
			expect(compiled.codes).toEqual([]);
			expectRules(compiled.css, [type]);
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
		// A range name keeps the code the docs give it, and says the same rule.
		expect(withCode(readTheme("@fluid bad name { max: 80rem; }"), "RI-1027")).toEqual([
			`[RI-1027] Invalid @fluid range name "bad name". ${RULE} "text" and "spacing" configure the built-in ranges. The range was skipped.`,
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
