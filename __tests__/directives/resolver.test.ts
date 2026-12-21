/**
 * The resolver (directives/resolver.ts): how each directive's row merges into a
 * theme, the rules each row decides — whether its body takes removals, whether
 * its prelude is its own — run over every body a stylesheet opens, and the
 * directive every warning it raises is filed under, which is what the analysis
 * gives each diagnostic its span from.
 */

import { describe, expect, it } from "vitest";
import { resolveDirectives } from "../../src/directives/resolver.js";
import { DIRECTIVES } from "../../src/directives/registry.js";
import { hearing, messagesOf, withCode } from "../helpers/kit/diagnostics.js";
import { rows } from "../helpers/kit/rows.js";
import { spanned } from "../helpers/kit/spans.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";
import { type NamedDirective, OPENERS, ownEntries, SAMPLE_ENTRY } from "./kit.js";

/**
 * A sample of one body the resolver scans as entries: `entry(name)` writes an
 * entry of it, `name` is what a removal in the body names — the entry's own
 * where the body takes removals, one of its options where it takes none — and
 * `prelude` opens a body that needs one: the directive's own, or a name of the
 * author's.
 */
interface Sample {
	readonly name: string;
	readonly entry: (name: string) => string;
	readonly prelude?: string;
}

/** A body of named entries, sampled by the directive's sample entry. */
const named = (directive: NamedDirective): Sample => ({
	name: "probe",
	entry: SAMPLE_ENTRY[directive],
});

/** A body of options: `entry`, holding one, and `name`, an option of the body. */
const options = (name: string, entry: string, prelude?: string): Sample => ({
	name,
	entry: () => entry,
	prelude,
});

/**
 * One sample for each body the resolver scans as entries, by how a stylesheet
 * opens it ({@link OPENERS}), so a body the registry gains needs one here.
 *
 * Whether a body takes removals and whether a prelude is the directive's own
 * are the row's to say (registry.ts), and the resolver reports from those two
 * fields, so the rules below run over every body rather than a few picked by
 * hand: a row added, or a flag flipped, is tested with nothing here but its
 * sample.
 */
const SAMPLE: Readonly<Record<string, Sample>> = {
	color: named("color"),
	"color dark": options("mode", "hue-shift: 4;"),
	text: named("text"),
	spacing: options("base", "base: 1px;"),
	breakpoint: named("breakpoint"),
	rounded: named("rounded"),
	shadow: named("shadow"),
	weight: named("weight"),
	ease: named("ease"),
	blur: named("blur"),
	z: named("z"),
	animate: named("animate"),
	fluid: options("min", "max: 80rem;"),
	"fluid text": options("min", "max: 80rem;"),
	"fluid spacing": options("min", "multiplier: 2;"),
	"fluid <name>": options("min", "max: 80rem;", "compact"),
	font: named("font"),
	preflight: options("core", "forms: off;"),
	utility: named("utility"),
	leading: named("leading"),
	tracking: named("tracking"),
	opacity: named("opacity"),
	duration: named("duration"),
	cascade: options("utilities", "order: base, utilities;"),
	register: options("inherits", 'syntax: "*"; inherits: false;', "--a"),
};

/** The bodies a stylesheet opens that the resolver scans as entries. */
const ENTRY_BODIES = OPENERS.filter(({ spec }) => spec.body.kind === "entries");

/**
 * A scanned body, as a stylesheet writes it: its at-rule and prelude, what a
 * warning names it, and whether it takes removals.
 */
interface Scanned extends Sample {
	readonly at: string;
	readonly about: string;
	readonly removals: boolean;
}

/** Every body the resolver scans as entries, by how a stylesheet opens it. */
const SCANNED: ReadonlyMap<string, Scanned> = new Map(
	ENTRY_BODIES.flatMap(({ opener, type, keyword, about, spec }): Array<[string, Scanned]> => {
		const sample: Sample | undefined = SAMPLE[opener];
		// A body with no sample is the completeness check's to report.
		if (spec.body.kind !== "entries" || sample === undefined) return [];
		const prelude = keyword ?? sample.prelude;
		const at = prelude === undefined ? `@${type}` : `@${type} ${prelude}`;
		return [[opener, { ...sample, at, about, removals: spec.body.removals }]];
	}),
);

/** What the resolver alone reported resolving `css`'s directives, in order. */
const filedFor = (css: string) =>
	hearing((report) => resolveDirectives(readTheme(css).directives, report)).found;

describe("a resolved theme", () => {
	const theme = resolveDirectives([]);

	it("shares no object with another theme", () => {
		const again = resolveDirectives([]);
		for (const [field, value] of Object.entries(theme)) {
			if (typeof value === "object" && value !== null) {
				expect(value, field).not.toBe(again[field as keyof typeof again]);
			}
		}
	});

	it("is frozen, its records and dark-mode config included", () => {
		expect(Object.isFrozen(theme)).toBe(true);
		for (const field of ["breakpoints", "colors", "text", "darkConfig"] as const) {
			expect(Object.isFrozen(theme[field]), field).toBe(true);
		}
	});

	it("fills a scale from its directive without touching the start every theme takes", () => {
		const themed = themeOf("@text { hero: 4rem, 1; }\n@z { modal: 50; }");
		expect(Object.keys(ownEntries(themed, "text"))).toEqual(["hero"]);
		expect(ownEntries(themed, "z")).toEqual({ modal: "50" });
		expect(resolveDirectives([])).toEqual(theme);
	});

	it("merges a scale's blocks, a later one adding to the earlier", () => {
		const themed = themeOf("@breakpoint { sm: 40rem; }\n@breakpoint { tablet: 50rem; }");
		expect(ownEntries(themed, "breakpoints")).toEqual({ sm: "40rem", tablet: "50rem" });
	});
});

describe("the rules a row decides", () => {
	it("are sampled for every body the resolver scans, and no other", () => {
		expect(Object.keys(SAMPLE).sort()).toEqual(ENTRY_BODIES.map(({ opener }) => opener).sort());
	});
});

describe("a removal in a body that takes none is reported (RI-1054), and the rest reads as if it were not there", () => {
	// `name: initial` is the removal spelling, and every body used to read it
	// as one: a body that takes none dropped it in silence — the option the
	// author cannot see. Written after an entry, so a removal read as the
	// option's value would show.
	rows(
		[...SCANNED].filter(([, body]) => !body.removals),
		(_opener, { at, about, name, entry }) => {
			const read = readTheme(`${at} { ${entry(name)} ${name}: initial; }`);
			expect(read.codes).toEqual(["RI-1054"]);
			expect(withCode(read, "RI-1054")).toEqual([
				expect.stringContaining(`@${about} takes no removals. "${name}: initial"`),
			]);
			expect(read.theme).toEqual(themeOf(`${at} { ${entry(name)} }`));
		},
	);
});

describe("a removal in a body that takes them", () => {
	const takes = [...SCANNED].filter(([, body]) => body.removals);

	describe("takes off what an earlier block defined, and nothing else, without a word", () => {
		rows(takes, (_opener, { at, name, entry }) => {
			const read = readTheme(
				`${at} { ${entry(name)} ${entry("kept")} }\n${at} { ${name}: initial; }`,
			);
			expect(read.codes).toEqual([]);
			expect(read.theme).toEqual(themeOf(`${at} { ${entry("kept")} }`));
		});
	});

	describe("of a name nothing defined is reported (RI-1103), and the rest stands", () => {
		// A value of `initial` is no token either: a custom property set to it
		// was always invalid at computed-value time.
		rows(takes, (_opener, { at, about, name, entry }) => {
			const read = readTheme(`${at} { ${entry(name)} }\n${at} { nothing: initial; }`);
			expect(read.codes).toEqual(["RI-1103"]);
			expect(withCode(read, "RI-1103")).toEqual([
				expect.stringContaining(`"nothing" in @${about}. It doesn't exist`),
			]);
			expect(read.theme).toEqual(themeOf(`${at} { ${entry(name)} }`));
		});
	});
});

describe("a modifier on a directive whose prelude is not its own", () => {
	// `none` reads no prelude, and a row of variants reads only its variants'
	// names: `@shadow card { … }` would otherwise read as a named block. Any
	// other is reported (RI-1034), naming it, and the body applies as if it
	// were not there.
	rows(
		ENTRY_BODIES.flatMap(({ opener, type, keyword, named }) => {
			const sample: Sample | undefined = SAMPLE[opener];
			const { otherwise } = DIRECTIVES[type].prelude;
			const own = keyword === null && !named;
			return own && otherwise.kind === "refuse" && otherwise.say === undefined && sample
				? [[type, sample] as const]
				: [];
		}),
		(type, { name, entry }) => {
			const read = readTheme(`@${type} card { ${entry(name)} }`);
			expect(read.codes).toEqual(["RI-1034"]);
			expect(withCode(read, "RI-1034")).toEqual([
				expect.stringMatching(new RegExp(`@${type} .*"card"`)),
			]);
			expect(read.theme).toEqual(themeOf(`@${type} { ${entry(name)} }`));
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
	// `asciiLowercase()` reads it, ASCII case-insensitive.
	it.each(
		OPENERS.flatMap(({ type, keyword, opener }) =>
			keyword === null ? [] : [[type, keyword.toUpperCase(), opener]],
		),
	)("@%s %s names the same body as its lower-case spelling", (type, upper, opener) => {
		const sample: Sample | undefined = SAMPLE[opener];
		const body = sample === undefined ? ";" : ` { ${sample.entry(sample.name)} }`;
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
		expect(filed).toEqual(readTheme(css).diagnostics);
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
		const { found, codes } = hearing((report) =>
			resolveDirectives([{ type: "shadow", modifier: "card", body: "x: 0 1px red;" }], report),
		);
		expect(codes).toEqual(["RI-1034"]);
		expect(found[0].span).toBeNull();
	});

	it("file a warning about a name no directive declared under the directive that read it", () => {
		// `@color { a: b; }` aliases a colour nothing defines: the merge check
		// files RI-1105 under the directive that declared `a`, which is this one.
		const css = "@color { a: b; }";
		const [missing] = readTheme(css).diagnostics;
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

		const { diagnostics, sink } = readTheme(css);
		const spans = diagnostics
			.filter((diagnostic) => diagnostic.code === "RI-1034")
			.map((diagnostic) => spanned(css, diagnostic.span));
		expect(spans).toEqual(["@shadow card { x: 0 1px red; }", "@shadow card { y: 0 2px red; }"]);
		// The sink's list is the analysis's own, one for one.
		expect(messagesOf(diagnostics)).toEqual(messagesOf(sink));
	});
});
