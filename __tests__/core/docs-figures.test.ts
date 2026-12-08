/**
 * The figures and lists the docs quote from the code.
 *
 * `docs/editor-api.md` is the contract an editor integration codes against, so
 * a capability that exists but is undocumented is as good as missing, and a
 * documented one that no longer exists is worse. These tests read the prose
 * and compare it to the code, so adding a capability without a doc line fails
 * the same gate that runs the unit suite.
 *
 * Class counts drift on every utility addition, which is expected; those
 * guards allow 5% so they catch a stale figure rather than nagging about a
 * rounding. A count that moves one at a time, by hand — the scales that ship,
 * the numbered diagnostics — is held exactly. A page that quotes one count
 * twice is held at both spellings, not at whichever the pattern reaches first.
 * The diagnostics reference's table is held to the code in
 * diagnostics-parity.test.ts.
 */

import { describe, expect, it } from "vitest";
import { sectionOf, tableRows } from "../../scripts/lib/docs.mjs";
import { diagnosticRows } from "../../scripts/lib/diagnostics-reference.mjs";
import { editorCapabilities } from "../../src/entries/editor.js";
import { FLAT_SCALES } from "../../src/theme/scales.js";
import { type ClassEnumeration, enumerateClassNames } from "../../src/utilities/enumerate.js";
import { underSrc } from "../helpers/module-graph.js";
import { readRepoFile, repoFiles, sourceFiles } from "../helpers/repo.js";
import { shippedDefaults } from "../helpers/theme.js";

const EDITOR_API = readRepoFile("docs/editor-api.md");
const README = readRepoFile("README.md");
const UTILITIES = readRepoFile("docs/utilities.md");
const GETTING_STARTED = readRepoFile("docs/getting-started.md");
const WHY = readRepoFile("docs/why.md");
const CONTRIBUTING = readRepoFile("CONTRIBUTING.md");

let enumerated: ClassEnumeration | undefined;
/** What the default theme enumerates, which every count below is held to: built once. */
const enumeration = (): ClassEnumeration => (enumerated ??= enumerateClassNames(shippedDefaults()));

/** The `n%` band the documented class counts are allowed to lag the real ones by. */
const TOLERANCE = 0.05;

/**
 * How many scales a theme with no directives holds a value in: each flat scale
 * (`FLAT_SCALES`), the spacing base, the palette, and the other scales a
 * directive fills.
 */
function shippedScales(): number {
	const theme = shippedDefaults();
	const scales: object[] = [
		...Object.values(FLAT_SCALES).map(({ field }) => theme[field]),
		theme.spacing,
		theme.colors,
		theme.text,
		theme.weights,
		theme.animations,
		theme.radii,
		theme.fluidRanges,
		theme.fonts,
	];
	return scales.filter((scale) => Object.keys(scale).length > 0).length;
}

/** The names of the capability table — the one whose header starts `| Capability |` — in order. */
const documentedCapabilities = (markdown: string): string[] =>
	tableRows(markdown, "| Capability |").map(([name]) => name.replace(/^`|`$/g, ""));

/**
 * Every way the docs quote how many classes the default theme enumerates: the
 * prose sentence in `docs/editor-api.md`, the README's feature bullet and the
 * comment in its `enumerate()` block are one measurement, whether the wording
 * says classes or completions. A marker word — `enumerates`/`yields` before it,
 * `probe-verified` after it — is what separates this count from an unrelated
 * cap such as "more than 500 classes in one `@apply`", and `\s+` spans the line
 * wrap the README's own bullet puts between the figure and the word.
 */
const CLASS_COUNT =
	/(?:enumerates|yields)\s+~?([\d,]+)\s+(?:classes|completions)\b|~?([\d,]+)\s+probe-verified\s+(?:classes|completions)\b/g;

/**
 * Every number the sentences matching `pattern` quote — the first group that
 * matched in each — with thousands separators stripped. Read as a global
 * pattern whether or not it is written as one, so a page that quotes a figure
 * twice has both read.
 */
function documentedCounts(markdown: string, pattern: RegExp, label: string): number[] {
	const global = pattern.global ? pattern : new RegExp(pattern.source, `${pattern.flags}g`);
	const counts = [...markdown.matchAll(global)].map((match) =>
		Number((match.slice(1).find((group) => group !== undefined) ?? "").replace(/[,_]/g, "")),
	);
	if (counts.length === 0) throw new Error(`${label}: no sentence matched ${pattern}`);
	return counts;
}

/** The first number {@link documentedCounts} reads. */
const documentedCount = (markdown: string, pattern: RegExp, label: string): number =>
	documentedCounts(markdown, pattern, label)[0];

function expectWithinTolerance(
	documented: number,
	actual: number,
	what: string,
	tolerance = TOLERANCE,
): void {
	const drift = Math.abs(documented - actual) / actual;
	expect(
		drift,
		`${what}: docs say ${documented}, code yields ${actual} (${(drift * 100).toFixed(1)}% drift). ` +
			"Update the docs, or the number in this test's message is the one to write.",
	).toBeLessThanOrEqual(tolerance);
}

/**
 * Holds every figure a page quotes for one measurement, not the first match of
 * one phrasing. The README carries the class count twice — the feature bullet
 * near the top and the `enumerate()` comment — and only the second spelling was
 * guarded, so the bullet a reader sees first sat at ~3,900 against a real 4,141
 * for a round and went out to the site and the agent corpus that way.
 * `spellings` is how many figures the page is known to carry, so a rewording
 * that hides one from `pattern` fails here instead of quietly going unchecked.
 */
function expectEveryCount(
	markdown: string,
	pattern: RegExp,
	spellings: number,
	actual: number,
	what: string,
	tolerance = TOLERANCE,
): void {
	const documented = documentedCounts(markdown, pattern, what);
	expect(
		documented.length,
		`${what}: ${documented.length} figure(s) matched where ${spellings} are expected. ` +
			`Keep the sentence matchable, or widen ${pattern} to cover the new wording.`,
	).toBe(spellings);
	for (const count of documented) expectWithinTolerance(count, actual, what, tolerance);
}

describe("docs/editor-api.md stays in sync with rainbowindex/editor", () => {
	it("documents exactly the capabilities the entry exports, in order", () => {
		expect(documentedCapabilities(EDITOR_API)).toEqual(editorCapabilities);
	});

	it("quotes a class count within 5% of the real enumeration, in every spelling", () => {
		expectEveryCount(
			EDITOR_API,
			CLASS_COUNT,
			1,
			enumeration().classes.length,
			"editor-api.md class count",
		);
	});

	it("quotes a template-family count within 5% of the real enumeration", () => {
		expectWithinTolerance(
			documentedCount(EDITOR_API, /`templates` holds the ([\d,]+) families/, "editor-api.md"),
			enumeration().templates.length,
			"editor-api.md template count",
		);
	});
});

describe("README.md stays in sync", () => {
	it("quotes a completion count within 5% of the real enumeration, in every spelling", () => {
		// Both spellings: the feature bullet at the top of the page and the
		// `enumerate()` comment in the editor block, which are the same figure.
		expectEveryCount(
			README,
			CLASS_COUNT,
			2,
			enumeration().classes.length,
			"README.md completion count",
		);
	});

	it("writes the benchmark output figure in kilobytes and in bytes that agree", () => {
		// The Output cell of the benchmark table and the provenance note under it
		// are one measurement written twice, in two units. They disagreed in
		// public for a round — the cell said 982 KB while the note under it
		// already said the corpus minifies to 954,219 bytes — so a re-record that
		// edits one and forgets the other fails here instead of shipping.
		const kilobytes = documentedCount(README, /\*\*([\d,]+) KB\*\*/, "README.md");
		const bytes = documentedCount(README, /([\d,]+) bytes for\s+rainbowindex/, "README.md");
		expect(
			Math.round(bytes / 1024),
			`README.md: the benchmark table says ${kilobytes} KB and the note under it ` +
				`says ${bytes} bytes, which is ${Math.round(bytes / 1024)} KB.`,
		).toBe(kilobytes);
	});

	it("counts the Tailwind divergences docs/utilities.md lists", () => {
		// The section says outright that the list is complete, and quotes the
		// number in words. Both halves have gone stale: the count said seven while
		// the list held eight, and a round later a lane deleted the number rather
		// than correct it. This is exact, not within a tolerance — a divergence is
		// added one at a time, by hand, with the sentence right above it.
		const section = sectionOf(UTILITIES, "Differences from Tailwind");
		const quoted = /These (\d+) behaviors don't/.exec(section);
		if (!quoted) throw new Error("docs/utilities.md: no 'These <n> behaviors don't' sentence");
		const listed = section.split("\n").filter((line) => line.startsWith("- **")).length;
		expect(
			listed,
			`docs/utilities.md lists ${listed} divergences and the sentence above them ` +
				`says "${quoted[1]}".`,
		).toBe(Number(quoted[1]));
	});
});

describe("the scales a fresh project ships", () => {
	// Each page that says what ships names how many scales hold a value before
	// any directive runs: exact, since a scale ships or does not.
	it.each([
		["README.md", README],
		["docs/getting-started.md", GETTING_STARTED],
		["docs/why.md", WHY],
	])("are counted in %s", (page, markdown) => {
		expectEveryCount(
			markdown,
			/ships (\d+) scales\b/,
			1,
			shippedScales(),
			`${page} scale count`,
			0,
		);
	});
});

describe("docs/why.md's count of numbered diagnostics", () => {
	it("is the number of codes docs/diagnostics.md lists, in every spelling", () => {
		// The figure is quoted twice — once in the comparison table, once in the
		// prose under it — and it had drifted twice by the time this guard was
		// written (134 against 137, then against 138). The reference has one row
		// per code: `diagnosticRows` refuses a code listed twice.
		const published = diagnosticRows(readRepoFile("docs/diagnostics.md")).length;
		expectEveryCount(WHY, /(\d+) numbered/, 2, published, "docs/why.md diagnostic count", 0);
	});
});

describe("CONTRIBUTING.md's repository layout", () => {
	// The guide names the places the layer order (layering.test.ts) orders. Read
	// against the tree, so a place added, moved or renamed fails here rather
	// than leaving the guide describing one that is gone.
	const section = sectionOf(CONTRIBUTING, "Repository layout");
	const fence = section.indexOf("```");
	const tree = section.slice(fence, section.indexOf("```", fence + 3));
	const files = repoFiles("**/*", { under: "src" }).map(underSrc);
	const modules = sourceFiles().map(underSrc);

	it("names every area under src/, in order, and only those", () => {
		const named = [...tree.matchAll(/^ {2}([a-z]+)\/ /gm)].map(([, area]) => area);
		const areas = [
			...new Set(files.filter((file) => file.includes("/")).map((file) => file.split("/")[0])),
		];
		expect(named).toEqual(areas.sort());
	});

	it("names every module at the root of src/, and only those", () => {
		const sentence = section.slice(section.indexOf("A file sits at the root"));
		const listed = sentence.slice(sentence.indexOf("("), sentence.indexOf(")"));
		const named = [...listed.matchAll(/`([^`]+)`/g)].map(([, name]) => name);
		const roots = modules
			.filter((module) => !module.includes("/"))
			.map((module) => module.slice(0, -3));
		expect(named.sort()).toEqual(roots.sort());
	});

	it("names files that are there", () => {
		const inTree = [...tree.matchAll(/\b[a-z][\w./-]*\.ts\b/g)].map(([file]) => file);
		const placed = [...section.matchAll(/`([\w-]+)` in `([\w-]+)\/`/g)].map(
			([, name, area]) => `${area}/${name}.ts`,
		);
		const missing = [...inTree, ...placed].filter(
			(file) => !modules.some((module) => module === file || module.endsWith(`/${file}`)),
		);
		expect(placed.length).toBeGreaterThan(0);
		expect(missing).toEqual([]);
	});
});
