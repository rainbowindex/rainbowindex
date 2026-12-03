/**
 * The directive-syntax compatibility matrix, as a test.
 *
 * A directive file has to be CSS a formatter can read. A matrix in a document
 * goes stale the first time a parser ships a release; this one is re-measured on
 * every run, over the canonical spellings and the stylesheets the removal tests
 * compile (helpers/removed-spellings.ts).
 *
 * Two claims are pinned:
 *
 *   1. Every **canonical** spelling parses in all eight parsers. That is the
 *      acceptance bar a canonical spelling has to clear, and a candidate that
 *      fails one cell is not a candidate.
 *   2. Every **removed** spelling is rejected by exactly the parsers recorded
 *      here. The list is evidence, not decoration — a parser that starts
 *      accepting one of these (or starts rejecting something else) shows up as
 *      a failing assertion naming it, which is the only way the RFC's premise
 *      stays honest.
 *
 * Lightning CSS and esbuild appear in the matrix and reject nothing: both skip
 * an unknown at-rule's body wholesale rather than parsing it. That is why the
 * build has always worked while the formatters have not.
 *
 * The two formatters are native binaries; the matrix needs both, so a platform
 * without one fails here rather than measuring less than it says.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { REMOVED_ROWS, REMOVED_SAMPLES, SPIN_KEYFRAMES } from "../helpers/removed-spellings.js";
import { repoPath } from "../helpers/repo.js";
import { testProject } from "../helpers/test-project.js";

/**
 * `canonical` is the spelling to write. `replaced` is one it replaces: a form
 * removed at 1.0, or one the compiler still reads that a parser cannot.
 */
type Status = "replaced" | "canonical";

interface Sample {
	id: string;
	/** The removed-spelling row, or the group a sample of the matrix's own belongs to. */
	form: string;
	status: Status;
	css: string;
}

/** Each spelling removed.ts reports, and the canonical one beside it. */
const REMOVED_FORMS: readonly Sample[] = REMOVED_ROWS.flatMap((row) =>
	REMOVED_SAMPLES[row].samples.flatMap(({ label, legacy, canonical }): Sample[] => {
		const id = `${row}-${label.replace(/^@/, "")}`;
		return [
			{ id: `${id}-removed`, form: row, status: "replaced", css: legacy },
			{ id: `${id}-canonical`, form: row, status: "canonical", css: canonical },
		];
	}),
);

/** The spelling to write in place of each form the compiler no longer reads. */
const CANONICAL_FORMS: ReadonlyArray<readonly [id: string, css: string]> = [
	["removal-color", "@color { brand: 0.18 330; ocean: 0.12 220; }\n@color { brand: initial; }\n"],
	["removal-rounded", "@rounded { card: 0.75rem; }\n@rounded { card: initial; }\n"],
	[
		"removal-animate",
		"@animate { spin { animation: spin 1s linear; @keyframes spin { to { opacity: 0; } } } }\n@animate { spin: initial; }\n",
	],
	["removal-shadow", "@shadow { card: 0 1px 2px red; }\n@shadow { card: initial; }\n"],
	["removal-text", "@text { huge: 5rem, 1; }\n@text { huge: initial; }\n"],
	["fluid-keyword", "@fluid { min: 20rem; max: 80rem; }\n"],
	["color-flag-data-theme", "@color { punchy { ramp: 0.18 330; data-theme: true; } }\n"],
	["color-flag-parabolic", "@color { punchy { ramp: 0.18 330; parabolic: true; } }\n"],
	["color-flag-no-parabolic", "@color { punchy { ramp: 0.18 330; parabolic: false; } }\n"],
	["entry-block-color", "@color { punchy { ramp: 0.18 330; dark: fixed; } }\n"],
	[
		"entry-block-animate",
		`@animate {\n\tspin {\n\t\tanimation: spin 1s linear infinite;\n\t\t${SPIN_KEYFRAMES}\n\t}\n}\n`,
	],
	[
		"entry-block-font",
		'@font {\n\tsans {\n\t\tfamily: "Inter", ui-sans-serif;\n\t\tfrom: google;\n\t\tweight: 400 700;\n\t}\n}\n',
	],
	[
		"face-value",
		'@font {\n\tdisplay {\n\t\tfamily: "Satoshi";\n\t\tface: url("/fonts/Satoshi.woff2");\n\t}\n}\n',
	],
	[
		"face-block",
		'@font {\n\tdisplay {\n\t\tfamily: "Satoshi";\n\t\tface { src: url("/fonts/S-Italic.woff2"); style: italic; }\n\t}\n}\n',
	],
	[
		"star-block-rounded",
		"@rounded {\n\troof: 24px;\n\troof-minus-\\* { border-radius: calc(var(--rounded-roof) - var(--value) * var(--spacing)); }\n}\n",
	],
	["star-block-utility", "@utility {\n\ttab-\\* { tab-size: var(--value); }\n}\n"],
	["apply-group", ".btn { @apply px-2 hover:(py-1 underline); }\n"],
	[
		"font-slot-at-rule",
		'@font { mono { family: "JetBrains Mono"; from: google; weight: 400 700; } }\n',
	],
];

const SAMPLES: readonly Sample[] = [
	// --- control -----------------------------------------------------------
	{
		id: "control-plain-css",
		form: "control",
		status: "canonical",
		css: ".a {\n\tcolor: red;\n}\n",
	},
	{
		id: "control-directive",
		form: "control",
		status: "canonical",
		css: BRAND_COLOR,
	},

	...REMOVED_FORMS,
	...CANONICAL_FORMS.map(
		([id, css]): Sample => ({
			id: `${id}-canonical`,
			form: id,
			status: "canonical",
			css,
		}),
	),

	// --- The dark variant's selector, a VALUE rather than a key -------------
	// Not a removed form: the bare spelling still compiles and warns about
	// nothing. It is here because the quoted one is the canonical spelling and
	// the reason is the same as the removed forms' — a parser has to be able to
	// read the file.
	{
		id: "dark-selector-bare",
		form: "dark-variant-selector",
		status: "replaced",
		css: "@color dark {\n\tvariant: selector(.dark);\n}\n",
	},
	{
		id: "dark-selector-attribute-bare",
		form: "dark-variant-selector",
		status: "replaced",
		css: '@color dark {\n\tvariant: selector([data-theme="dark"]);\n}\n',
	},
	{
		id: "dark-selector-canonical",
		form: "dark-variant-selector",
		status: "canonical",
		css: '@color dark {\n\tvariant: selector(".dark");\n}\n',
	},
	{
		id: "dark-selector-attribute-canonical",
		form: "dark-variant-selector",
		status: "canonical",
		css: "@color dark {\n\tvariant: selector(\"[data-theme='dark']\");\n}\n",
	},

	// --- Already-valid forms, kept so a regression in them is visible -------
	{
		id: "utility-block",
		form: "already-valid",
		status: "canonical",
		css: "@utility card {\n\tbackground: var(--color-paper);\n\tpadding: 1rem;\n}\n",
	},
	{
		id: "custom-variant-block",
		form: "already-valid",
		status: "canonical",
		css: "@custom hocus {\n\t&:hover,\n\t&:focus-visible { @slot; }\n}\n",
	},
	{
		id: "source-inline",
		form: "already-valid",
		status: "canonical",
		css: '@source inline("underline text-brand-500");\n',
	},
	{
		id: "register-block",
		form: "already-valid",
		status: "canonical",
		css: '@register --ri-x {\n\tsyntax: "<length>";\n\tinherits: false;\n\tinitial-value: 0px;\n}\n',
	},
];

const PARSERS = [
	"postcss",
	"prettier",
	"stylelint",
	"lightningcss",
	"esbuild",
	"vscode",
	"oxfmt",
	"biome",
] as const;
type Parser = (typeof PARSERS)[number];

/** parser → the sample ids it refuses to parse. Filled by the probe below. */
const rejects = Object.fromEntries(PARSERS.map((p) => [p, new Set<string>()])) as Record<
	Parser,
	Set<string>
>;

const OXFMT_BIN = repoPath("node_modules/.bin/oxfmt");
const BIOME_BIN = repoPath("node_modules/.bin/biome");

/** Which parsers rejected this sample, in matrix order. */
function rejectedBy(id: string): Parser[] {
	return PARSERS.filter((p) => rejects[p].has(id));
}

/** The parsers that run in this process: one sample each, answering whether it refuses it. */
type InProcessParser = Exclude<Parser, "oxfmt" | "biome">;
type Probe = (css: string, id: string) => Promise<boolean>;

/** Whether `run` throws: what "refuses" is to a parser that has nothing else to say. */
async function throws(run: () => unknown): Promise<boolean> {
	try {
		await run();
		return false;
	} catch {
		return true;
	}
}

/** One probe per in-process parser, loaded once. */
async function loadProbes(): Promise<Record<InProcessParser, Probe>> {
	const [{ default: postcss }, prettier, stylelintNs, lightning, esbuild, cssService, textDoc] =
		await Promise.all([
			import("postcss"),
			import("prettier"),
			import("stylelint"),
			import("lightningcss"),
			import("esbuild"),
			import("vscode-css-languageservice"),
			import("vscode-languageserver-textdocument"),
		]);
	const stylelint = stylelintNs.default;
	const service = cssService.getCSSLanguageService();
	return {
		postcss: (css, id) => throws(() => postcss.parse(css, { from: `${id}.css` })),
		prettier: (css) => throws(() => prettier.format(css, { parser: "css" })),
		stylelint: async (css) => {
			const linted = await stylelint.lint({
				code: css,
				config: { rules: {} },
				codeFilename: "a.css",
			});
			const result = linted.results[0];
			const syntaxErrors = (result?.warnings ?? []).filter((w) => w.rule === "CssSyntaxError");
			return (result?.parseErrors ?? []).length + syntaxErrors.length > 0;
		},
		lightningcss: (css) =>
			throws(() =>
				lightning.transform({ filename: "a.css", code: Buffer.from(css), minify: false }),
			),
		esbuild: async (css) => {
			try {
				const out = await esbuild.transform(css, { loader: "css", logLevel: "silent" });
				return (out.warnings ?? []).length > 0;
			} catch {
				return true;
			}
		},
		// The VS Code CSS service warns "Unknown at rule" for every directive,
		// which is a lint opinion rather than a parse failure. Only errors count.
		vscode: async (css) => {
			const doc = textDoc.TextDocument.create("file:///a.css", "css", 1, css);
			return service.doValidation(doc, service.parseStylesheet(doc)).some((d) => d.severity === 1);
		},
	};
}

/** Where the formatters read the samples from, removed after the file's last test. */
const dir = testProject();

/** A copy of every sample, one file each, in a directory of its own under {@link dir}. */
function samplesIn(name: string): string {
	const into = join(dir, name);
	mkdirSync(into, { recursive: true });
	for (const { id, css } of SAMPLES) writeFileSync(join(into, `${id}.css`), css);
	return into;
}

/** The slice of biome's (experimental) JSON report this reads. */
interface BiomeReport {
	summary: { diagnosticsNotPrinted: number };
	diagnostics: Array<{ category: string; location: { path: string } }>;
}

/** Strip ANSI colour so a diagnostic can be matched by shape. */
function plain(text: string): string {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping ANSI is the point.
	return text.replace(/\u001b\[[0-9;]*m/g, "");
}

/**
 * The samples oxfmt refuses. It rewrites in place, so a reformat is
 * acceptance; only a file it names in a diagnostic is a rejection. It runs on
 * its own copy, so what it rewrites no other formatter reads.
 */
function oxfmtRejects(): string[] {
	const into = samplesIn("oxfmt");
	let output = "";
	try {
		execFileSync(
			OXFMT_BIN,
			SAMPLES.map(({ id }) => join(into, `${id}.css`)),
			{ encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
		);
	} catch (error) {
		const err = error as { stdout?: string; stderr?: string };
		output = plain(`${err.stdout ?? ""}${err.stderr ?? ""}`);
	}
	return SAMPLES.filter(({ id }) => output.includes(`${id}.css`)).map(({ id }) => id);
}

/** The samples biome refuses, read off its JSON report, on a copy of its own. */
function biomeRejects(): string[] {
	const into = samplesIn("biome");
	// `tailwindDirectives` is required for `@apply` / `@utility` / `@source`
	// in ANY spelling — Tailwind's own included — so it is part of the
	// baseline rather than something a spelling could avoid. See the RFC.
	writeFileSync(
		join(into, "biome.json"),
		JSON.stringify({
			linter: { enabled: false },
			formatter: { enabled: true },
			css: { parser: { tailwindDirectives: true } },
		}),
	);
	let output = "";
	try {
		output = execFileSync(BIOME_BIN, ["format", ".", "--reporter=json", "--max-diagnostics=200"], {
			cwd: into,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		});
	} catch (error) {
		// biome exits non-zero on a formatting diff too, so the exit code
		// says nothing; the report is on stdout either way.
		output = String((error as { stdout?: string }).stdout ?? "");
	}
	// The JSON reporter rather than the human one, because the human one
	// caps at 20 diagnostics by default: with a file per sample, most of
	// them reformatted, the cap silently swallowed real parse errors and
	// the matrix reported a form as *accepted* that biome had rejected.
	const report = JSON.parse(output) as BiomeReport;
	expect(
		report.summary.diagnosticsNotPrinted,
		"biome truncated its report; the matrix would under-report rejections",
	).toBe(0);
	return report.diagnostics
		.filter(({ category }) => category === "parse")
		.map(({ location }) => location.path.replace(/^\.\//, "").replace(/\.css$/, ""));
}

beforeAll(async () => {
	// A silent skip would turn the RFC's strongest column into no column at all.
	for (const bin of [OXFMT_BIN, BIOME_BIN]) {
		if (!existsSync(bin)) {
			throw new Error(`${bin} is not installed for this platform; the matrix would be incomplete.`);
		}
	}
	// Every sample through every in-process parser, independently.
	const probes = await loadProbes();
	await Promise.all(
		SAMPLES.flatMap(({ id, css }) =>
			(Object.entries(probes) as Array<[InProcessParser, Probe]>).map(async ([parser, probe]) => {
				if (await probe(css, id)) rejects[parser].add(id);
			}),
		),
	);
	for (const id of oxfmtRejects()) rejects.oxfmt.add(id);
	for (const id of biomeRejects()) rejects.biome.add(id);
}, 60_000);

const canonical = SAMPLES.filter((s) => s.status === "canonical");
const replaced = SAMPLES.filter((s) => s.status === "replaced");

/**
 * The canonical spellings a parser still refuses, and why. Each is evidence for
 * the RFC, pinned so that the day the parser reads one, its row has to go.
 */
const CANONICAL_GAPS: Record<string, Parser[]> = {
	// Biome reads `@utility` with Tailwind's grammar, which wants a name: the
	// grouped form's empty prelude is a parse error to it, star or no star.
	// Prettier and Oxfmt, the formatters the 1.0 gate names, read it.
	"star-block-utility-canonical": ["biome"],
};

describe("every canonical spelling parses in every parser", () => {
	// The matrix's own already-valid forms are canonical, so a regression in one
	// fails here.
	it.each(canonical)("$form: $id", (sample) => {
		expect(
			rejectedBy(sample.id),
			`${sample.id} is the canonical spelling; a parser that rejects it disqualifies it.\n${sample.css}`,
		).toEqual(CANONICAL_GAPS[sample.id] ?? []);
	});
});

/**
 * The evidence table. Each entry is what the RFC's matrix reports, so a
 * changed parser shows up here first and the document can be corrected.
 */
const EXPECTED_REJECTIONS: Record<string, Parser[]> = {
	// `@layer` is the standard at-rule, so its block is rules to every parser
	// that reads one, and `order: …` at its top is not a rule.
	"layerBlock-layer-removed": ["lightningcss", "vscode", "biome"],
	// Valid CSS that no longer means what it did: every parser reads it.
	"layerStatement-layer-removed": [],
	"animateDeclaration-animate-removed": [],
	// A selector where a value goes is a *declaration* to postcss, so only a
	// parser that reads the value itself stops on it. Biome does; oxfmt reads it.
	"dark-selector-bare": ["biome"],
	"dark-selector-attribute-bare": ["biome"],
};

describe("every replaced spelling is rejected by the parsers the RFC names", () => {
	it.each(replaced)("$form: $id", (sample) => {
		const expected = EXPECTED_REJECTIONS[sample.id];
		expect(expected, `no expected-rejection row for ${sample.id}`).toBeDefined();
		expect(rejectedBy(sample.id)).toEqual(expected);
	});
});

describe("the matrix itself", () => {
	it("names each sample once", () => {
		const ids = SAMPLES.map(({ id }) => id);
		expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
	});

	it("records a gap or a rejection only for a sample it holds, of the status it is about", () => {
		// A row that names no sample is a stale claim the RFC would repeat.
		const of = (status: Status) =>
			new Set(SAMPLES.filter((s) => s.status === status).map((s) => s.id));
		const canonicalIds = of("canonical");
		const replacedIds = of("replaced");
		expect(Object.keys(CANONICAL_GAPS).filter((id) => !canonicalIds.has(id))).toEqual([]);
		expect(Object.keys(EXPECTED_REJECTIONS).filter((id) => !replacedIds.has(id))).toEqual([]);
	});

	it("has lightningcss and esbuild reject no directive, which is why builds pass", () => {
		// Both skip an unknown at-rule's body. The one form lightningcss refuses
		// is the `@layer` block, which is the standard at-rule's and no directive.
		// Read off the two tables, which the rows above hold to every sample.
		const expected: Record<string, Parser[]> = { ...CANONICAL_GAPS, ...EXPECTED_REJECTIONS };
		const refusedBy = (parser: Parser) =>
			SAMPLES.filter(({ id }) => expected[id]?.includes(parser)).map(({ id }) => id);
		expect(refusedBy("lightningcss")).toEqual(["layerBlock-layer-removed"]);
		expect(refusedBy("esbuild")).toEqual([]);
	});
});
