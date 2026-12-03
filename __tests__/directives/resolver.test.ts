/**
 * The resolver (directives/resolver.ts): the theme it starts from, how each
 * directive's row merges into it, the rules each row decides — whether its
 * body takes removals, whether its prelude is its own — run over every row,
 * and the directive every warning it raises is filed under, which is what the
 * analysis gives each diagnostic its span from.
 */

import { describe, expect, it } from "vitest";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import type { Diagnostic } from "../../src/diagnostics.js";
import { extractDirectives } from "../../src/directives/extract.js";
import { type DirectiveSpec, isEntriesBody } from "../../src/directives/foundation.js";
import { DIRECTIVE_TYPE_NAMES, type DirectiveType } from "../../src/directives/names.js";
import { DIRECTIVES } from "../../src/directives/registry.js";
import { resolveDirectives } from "../../src/directives/resolver.js";
import { collect, DISCARD } from "../../src/report.js";
import { DEFAULT_COLORS } from "../../src/theme/colors.js";
import { defaultTheme } from "../../src/theme/defaults.js";
import type { ResolvedTheme, ThemeScales } from "../../src/theme/resolved-theme.js";
import { codesOf, messagesOf, withCode } from "../helpers/diagnostics.js";
import { scaleEntry } from "../helpers/directive-samples.js";
import { rows } from "../helpers/rows.js";
import { spanned } from "../helpers/spans.js";
import { readTheme, themeOf } from "../helpers/theme.js";

/**
 * What every theme starts with, by the resolver's field name: the shipped
 * colours and spacing base, and every named scale empty until its directive
 * fills it. Keyed by `ThemeScales`, so a scale added there without a starting
 * value here is a compile error.
 */
const STARTS: { readonly [K in keyof ThemeScales]: ThemeScales[K] } = {
	spacing: { base: "0.25rem" },
	colors: DEFAULT_COLORS,
	text: {},
	breakpoints: {},
	shadows: {},
	weights: {},
	easing: {},
	fluid: {},
	familyFluid: {},
	animations: {},
	blur: {},
	radii: {},
	z: {},
	leading: {},
	tracking: {},
	opacity: {},
	duration: {},
	fluidRanges: {},
	fonts: [],
};

const FIELDS = Object.keys(STARTS) as Array<keyof ThemeScales>;

/**
 * One entry each body the resolver scans takes, keyed by the registry, so a
 * directive added there needs one here: the entry, and `name`, what a removal
 * in the body names — the entry's own name where the body takes removals, one
 * of its options where it takes none. `prelude` is the directive's own, for a
 * row that needs one. Null for a `raw` row, whose body is not entries.
 *
 * Whether a body takes removals and whether a prelude is the directive's own
 * are the row's to say (registry.ts), and the resolver reports from those two
 * fields, so the rules below run over every row rather than a few picked by
 * hand: a row added, or a flag flipped, is tested with nothing here but its
 * sample.
 */
interface Sample {
	readonly name: string;
	readonly entry: string;
	readonly prelude?: string;
}

const SAMPLE: { readonly [D in DirectiveType]: Sample | null } = {
	color: { name: "brand", entry: scaleEntry("color", "brand") },
	text: { name: "hero", entry: scaleEntry("text", "hero") },
	spacing: { name: "base", entry: scaleEntry("spacing", "base") },
	breakpoint: { name: "tablet", entry: scaleEntry("breakpoint", "tablet") },
	rounded: { name: "card", entry: scaleEntry("rounded", "card") },
	shadow: { name: "card", entry: scaleEntry("shadow", "card") },
	weight: { name: "bold", entry: scaleEntry("weight", "bold") },
	ease: { name: "snap", entry: scaleEntry("ease", "snap") },
	blur: { name: "soft", entry: scaleEntry("blur", "soft") },
	z: { name: "modal", entry: scaleEntry("z", "modal") },
	animate: {
		name: "fade",
		entry: "fade { animation: fade 1s ease; @keyframes fade { to { opacity: 0; } } }",
	},
	fluid: { name: "min", entry: "max: 80rem;" },
	font: { name: "sans", entry: "mono: system;" },
	preflight: { name: "core", entry: "forms: off;" },
	utility: { name: "card", entry: "card { padding: 1rem; }" },
	custom: null,
	source: null,
	leading: { name: "snug", entry: scaleEntry("leading", "snug") },
	tracking: { name: "wide", entry: scaleEntry("tracking", "wide") },
	opacity: { name: "dim", entry: scaleEntry("opacity", "dim") },
	duration: { name: "quick", entry: scaleEntry("duration", "quick") },
	cascade: { name: "utilities", entry: "order: base, utilities;" },
	register: { name: "inherits", entry: 'syntax: "*"; inherits: false;', prelude: "--a" },
};

/**
 * A sample of each body a prelude keyword reads by another grammar, by what a
 * warning names it. A keyword whose variant takes no body (`@preflight off`)
 * has none.
 */
const VARIANT_SAMPLE: Readonly<Record<string, Sample>> = {
	"color dark": { name: "mode", entry: "hue-shift: 4;" },
	"fluid text": { name: "min", entry: "max: 80rem;" },
	"fluid spacing": { name: "min", entry: "multiplier: 2;" },
};

/** Every prelude keyword a row names a body of another grammar by, with that body. */
const VARIANTS = DIRECTIVE_TYPE_NAMES.flatMap((type) => {
	const { prelude }: DirectiveSpec = DIRECTIVES[type];
	return Object.entries(prelude.keywords ?? {}).map(([word, variant]) => ({ type, word, variant }));
});

/** A scanned body, as a stylesheet writes it: its at-rule and prelude, and whether it takes removals. */
interface Scanned extends Sample {
	readonly at: string;
	readonly removals: boolean;
}

/**
 * Every body the resolver scans as entries, by what a warning names it: each
 * row's own, and each body a modifier reads instead (`color dark`).
 */
const SCANNED: ReadonlyMap<string, Scanned> = new Map(
	DIRECTIVE_TYPE_NAMES.flatMap((type) => {
		const row: DirectiveSpec = DIRECTIVES[type];
		const sample = SAMPLE[type];
		if (!isEntriesBody(row.body) || sample === null) return [];
		const prelude = sample.prelude === undefined ? "" : ` ${sample.prelude}`;
		const own: [string, Scanned] = [
			type,
			{ ...sample, at: `@${type}${prelude}`, removals: row.body.removals },
		];
		const variants = VARIANTS.filter((v) => v.type === type).flatMap(
			({ word, variant }): Array<[string, Scanned]> =>
				!isEntriesBody(variant.body)
					? []
					: [
							[
								variant.about,
								{
									...VARIANT_SAMPLE[variant.about],
									at: `@${type} ${word}`,
									removals: variant.body.removals,
								},
							],
						],
		);
		return [own, ...variants];
	}),
);

/** What the resolver reported resolving `css`, in order. */
function filedFor(css: string): readonly Diagnostic[] {
	const filed = collect();
	resolveDirectives(extractDirectives(css, DISCARD), filed);
	return filed.found;
}

/** The scales of a theme no directive has touched, as {@link defaultTheme} starts every one. */
const scalesOf = (theme: ResolvedTheme): ThemeScales =>
	Object.fromEntries(FIELDS.map((field) => [field, theme[field]])) as unknown as ThemeScales;

describe("the scales every theme starts from (defaultTheme())", () => {
	it("are what every theme starts with", () => {
		expect(scalesOf(defaultTheme())).toEqual(STARTS);
	});

	it("are a fresh copy every call, sharing nothing between two", () => {
		const a = defaultTheme();
		const b = defaultTheme();
		for (const field of FIELDS) expect(a[field], field).not.toBe(b[field]);
		// The resolver replaces a record rather than writing into it; written
		// into anyway, one theme's record is still no other theme's.
		Object.assign(a.text, { hero: { fontSize: "4rem", lineHeight: "1" } });
		Object.assign(a.spacing, { base: "1px" });
		expect(b.text).toEqual({});
		expect(b.spacing.base).toBe("0.25rem");
		// Nor did the write reach the base every later theme starts from.
		expect(defaultTheme().spacing.base).toBe("0.25rem");
	});
});

describe("a resolved theme", () => {
	const theme = resolveDirectives([]);

	it("starts from defaultTheme()'s scales, with no directive", () => {
		for (const field of FIELDS) expect(theme[field], field).toEqual(STARTS[field]);
	});

	it("shares no object with another theme", () => {
		const again = resolveDirectives([]);
		for (const field of FIELDS) expect(theme[field], field).not.toBe(again[field]);
	});

	it("is frozen, its records and dark-mode config included", () => {
		expect(Object.isFrozen(theme)).toBe(true);
		for (const field of ["breakpoints", "colors", "text", "darkConfig"] as const) {
			expect(Object.isFrozen(theme[field]), field).toBe(true);
		}
	});

	it("fills a scale from its directive without touching the start", () => {
		const themed = themeOf("@text { hero: 4rem, 1; }\n@z { modal: 50; }");
		expect(Object.keys(themed.text)).toEqual(["hero"]);
		expect(themed.z).toEqual({ modal: "50" });
		expect(defaultTheme().text).toEqual({});
		expect(defaultTheme().z).toEqual({});
	});

	it("merges a scale's blocks, a later one adding to the earlier", () => {
		expect(
			themeOf("@breakpoint { sm: 40rem; }\n@breakpoint { tablet: 50rem; }").breakpoints,
		).toEqual({ sm: "40rem", tablet: "50rem" });
	});
});

describe("the rules a row decides", () => {
	it("are sampled for every body the resolver scans, and no other", () => {
		expect(DIRECTIVE_TYPE_NAMES.filter((type) => SAMPLE[type] !== null)).toEqual(
			DIRECTIVE_TYPE_NAMES.filter((type) => isEntriesBody(DIRECTIVES[type].body)),
		);
		expect(Object.keys(VARIANT_SAMPLE)).toEqual(
			VARIANTS.flatMap(({ variant }) => (isEntriesBody(variant.body) ? [variant.about] : [])),
		);
	});
});

describe("a removal in a body that takes none is reported (RI-1054), and the rest reads as if it were not there", () => {
	// `name: initial` is the removal spelling, and every body used to read it
	// as one: a body that takes none dropped it in silence — the option the
	// author cannot see. Written after an entry, so a removal read as the
	// option's value would show.
	rows(
		[...SCANNED].filter(([, body]) => !body.removals),
		(about, { at, name, entry }) => {
			const read = readTheme(`${at} { ${entry} ${name}: initial; }`);
			expect(read.codes).toEqual(["RI-1054"]);
			expect(withCode(read, "RI-1054")).toEqual([
				expect.stringContaining(`@${about} takes no removals. "${name}: initial"`),
			]);
			expect(read.theme).toEqual(themeOf(`${at} { ${entry} }`));
		},
	);
});

describe("a removal in a body that takes them", () => {
	const takes = [...SCANNED].filter(([, body]) => body.removals);

	describe("takes off what an earlier block defined, and nothing else, without a word", () => {
		rows(takes, (_about, { at, name, entry }) => {
			const kept = entry.replaceAll(name, "kept");
			const read = readTheme(`${at} { ${entry} ${kept} }\n${at} { ${name}: initial; }`);
			expect(read.codes).toEqual([]);
			expect(read.theme).toEqual(themeOf(`${at} { ${kept} }`));
		});
	});

	describe("of a name nothing defined is reported (RI-1103), and the rest stands", () => {
		// A value of `initial` is no token either: a custom property set to it
		// was always invalid at computed-value time.
		rows(takes, (about, { at, entry }) => {
			const read = readTheme(`${at} { ${entry} }\n${at} { nothing: initial; }`);
			expect(read.codes).toEqual(["RI-1103"]);
			expect(withCode(read, "RI-1103")).toEqual([
				expect.stringContaining(`"nothing" in @${about}. It doesn't exist`),
			]);
			expect(read.theme).toEqual(themeOf(`${at} { ${entry} }`));
		});
	});
});

describe("a modifier on a directive whose prelude is not its own", () => {
	// `none` reads no prelude, and a row of variants reads only its variants'
	// names: `@shadow card { … }` would otherwise read as a named block. Any
	// other is reported (RI-1034), naming it, and the body applies as if it
	// were not there.
	rows(
		DIRECTIVE_TYPE_NAMES.flatMap((type) => {
			const sample = SAMPLE[type];
			return DIRECTIVES[type].prelude.otherwise === "refuse" && sample !== null
				? [[type, sample] as const]
				: [];
		}),
		(type, { entry }) => {
			const read = readTheme(`@${type} card { ${entry} }`);
			expect(read.codes).toEqual(["RI-1034"]);
			expect(withCode(read, "RI-1034")).toEqual([
				expect.stringMatching(new RegExp(`@${type} .*"card"`)),
			]);
			expect(read.theme).toEqual(themeOf(`@${type} { ${entry} }`));
		},
	);

	// A variant is looked up among the row's own: read off the object, a
	// modifier every object answers to was taken for a variant body, and the
	// compile threw.
	it.each(["constructor", "toString", "__proto__"])(
		"names no variant when it is %s, which every object has",
		(modifier) => {
			const read = readTheme(`@color ${modifier} { accent: 0.2 100; }`);
			expect(read.codes).toEqual(["RI-1034"]);
			expect(withCode(read, "RI-1034")).toEqual([expect.stringContaining(`"${modifier}"`)]);
			expect(read.theme.colors.accent).toEqual({
				type: "generative",
				chroma: 0.2,
				hue: 100,
				parabolic: true,
			});
		},
	);
});

describe("a prelude keyword", () => {
	// CSS reads a keyword in any case, and `@preflight OFF` always turned
	// preflight off — while `@color DARK` was refused and merged into the
	// palette. One rule now: every prelude keyword a row names is read as
	// `keyword()` reads it, ASCII case-insensitive.
	it.each(
		VARIANTS.flatMap(({ type, word, variant }) => [[type, word.toUpperCase(), variant.about]]),
	)("@%s %s names the same body as its lower-case spelling", (type, upper, about) => {
		const sample = VARIANT_SAMPLE[about];
		const body = sample === undefined ? ";" : ` { ${sample.entry} }`;
		const read = readTheme(`@${type} ${upper}${body}`);
		expect(read.codes).toEqual([]);
		expect(read.theme).toEqual(themeOf(`@${type} ${upper.toLowerCase()}${body}`));
	});

	it("names the keywords there are when it names none of them (RI-1034)", () => {
		expect(withCode(readTheme("@color warm { accent: 0.2 100; }"), "RI-1034")).toEqual([
			expect.stringContaining('Unknown @color modifier "warm". Only "dark" is supported.'),
		]);
	});
});

describe("a body beside a prelude", () => {
	it("is refused where the prelude is the whole directive, and the directive with it (RI-1055)", () => {
		const read = readTheme('@source "./src/**/*.tsx" { underline }');
		expect(read.codes).toEqual(["RI-1055"]);
		expect(withCode(read, "RI-1055")).toEqual([expect.stringContaining('"{ underline }"')]);
		expect(read.theme.sources).toEqual([]);
	});

	it("is no body when it holds only a comment", () => {
		// `@cascade <layer>` and a body are one or the other, and a comment is
		// neither: the layer name stands, and nothing is said.
		const read = readTheme("@cascade utilities { /* the one layer */ }");
		expect(read.codes).toEqual([]);
		expect(read.theme.layer).toEqual({ mode: "one", name: "utilities" });
	});
});

describe("a body's cap", () => {
	it("reads the first entries a body holds and drops the rest, said once (RI-1101)", () => {
		const entries = Array.from({ length: 501 }, (_, i) => `c${i}: 0.1 ${i % 360};`).join(" ");
		const read = readTheme(`@color { ${entries} }`);
		expect(read.codes).toEqual(["RI-1101"]);
		expect(withCode(read, "RI-1101")).toEqual([expect.stringContaining("exceeds 500 entries")]);
		expect(read.theme.colors).toHaveProperty("c499");
		expect(read.theme.colors).not.toHaveProperty("c500");
	});
});

describe("the resolver's warnings", () => {
	it("are what the analysis reports, each spanning the directive it is filed under, in order", () => {
		const directives = [
			"@shadow card { x: 0 1px red; }",
			"@fluid { min: initial; }",
			'@font { sans: "Inter"; }',
			'@font { sans: "Roboto"; }',
		];
		const css = directives.join("\n");
		const filed = filedFor(css);
		expect(filed).toEqual(analyzeProjectCSS(css).diagnostics);
		expect(filed.map((found) => [found.code, spanned(css, found.span)])).toEqual([
			["RI-1034", directives[0]],
			["RI-1054", directives[1]],
			["RI-1215", directives[3]],
		]);
	});

	it("file a warning raised after the merge under the directive that declared the name it is about", () => {
		const css = '@font { sans: "Inter"; }\n@font { sans: "Roboto"; }';
		const dupe = filedFor(css).find((found) => found.code === "RI-1215");
		expect(spanned(css, dupe?.span)).toBe('@font { sans: "Roboto"; }');
	});

	it("span nothing for a directive built by hand", () => {
		const filed = collect();
		resolveDirectives([{ type: "shadow", modifier: "card", body: "x: 0 1px red;" }], filed);
		expect(codesOf(filed)).toEqual(["RI-1034"]);
		expect(filed.found[0].span).toBeNull();
	});

	it("file a warning about a name no directive declared under the directive that read it", () => {
		// `@color { a: b; }` aliases a colour nothing defines: the merge check
		// files RI-1105 under the directive that declared `a`, which is this one.
		const css = "@color { a: b; }";
		const [missing] = analyzeProjectCSS(css).diagnostics;
		expect(missing.code).toBe("RI-1105");
		expect(spanned(css, missing.span)).toBe(css);
	});

	it("give two directives raising the same text two entries, and two spans", () => {
		// Not a parallel index array and a map keyed by message text, which could
		// only give the two one span between them.
		const css = "@shadow card { x: 0 1px red; }\n@shadow card { y: 0 2px red; }";
		const ignored = filedFor(css).filter((found) => found.code === "RI-1034");
		expect(ignored.map((found) => spanned(css, found.span))).toEqual([
			"@shadow card { x: 0 1px red; }",
			"@shadow card { y: 0 2px red; }",
		]);
		expect(ignored[0].message).toBe(ignored[1].message);

		const { diagnostics, sink } = analyzeProjectCSS(css);
		const spans = diagnostics
			.filter((diagnostic) => diagnostic.code === "RI-1034")
			.map((diagnostic) => spanned(css, diagnostic.span));
		expect(spans).toEqual(["@shadow card { x: 0 1px red; }", "@shadow card { y: 0 2px red; }"]);
		// The sink's list is the analysis's own, one for one.
		expect(messagesOf(diagnostics)).toEqual(messagesOf(sink));
	});
});
