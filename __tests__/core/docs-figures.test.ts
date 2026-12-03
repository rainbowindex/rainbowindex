/**
 * The figures and lists the docs quote from the code.
 *
 * `docs/editor-api.md` is the contract an editor integration codes against, so
 * a capability that exists but is undocumented is as good as missing, and a
 * documented one that no longer exists is worse. These tests read the prose
 * and compare it to the code, so adding a capability without a doc line fails
 * the same gate that runs the unit suite.
 *
 * Counts drift on every utility addition, which is expected; the guards allow
 * 5% so they catch a stale figure rather than nagging about a rounding. A page
 * that quotes one count twice is held at both spellings, not at whichever the
 * pattern reaches first. The diagnostics reference is held to the code in
 * diagnostics-parity.test.ts.
 */

import { describe, expect, it } from "vitest";
import { editorCapabilities } from "../../src/entries/editor.js";
import { type ClassEnumeration, enumerateClassNames } from "../../src/utilities/enumerate.js";
import { readRepoFile } from "../helpers/repo.js";
import { defaultTheme } from "../helpers/theme.js";

const EDITOR_API = readRepoFile("docs/editor-api.md");
const README = readRepoFile("README.md");
const UTILITIES = readRepoFile("docs/utilities.md");

let enumerated: ClassEnumeration | undefined;
/** What the default theme enumerates, which every count below is held to: built once. */
const enumeration = (): ClassEnumeration => (enumerated ??= enumerateClassNames(defaultTheme()));

/** The `n%` band the documented counts are allowed to lag the real ones by. */
const TOLERANCE = 0.05;

/** The names of the capability table — the one whose header starts `| Capability |` — in order. */
function documentedCapabilities(markdown: string): string[] {
	const lines = markdown.split("\n");
	const header = lines.findIndex((line) => line.startsWith("| Capability |"));
	if (header === -1) throw new Error("docs/editor-api.md: no `| Capability |` table found");
	const names: string[] = [];
	for (const line of lines.slice(header + 2)) {
		if (!line.startsWith("|")) break;
		names.push(line.split("|")[1].trim().replace(/^`|`$/g, ""));
	}
	return names;
}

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

function expectWithinTolerance(documented: number, actual: number, what: string): void {
	const drift = Math.abs(documented - actual) / actual;
	expect(
		drift,
		`${what}: docs say ${documented}, code yields ${actual} (${(drift * 100).toFixed(1)}% drift). ` +
			"Update the docs, or the number in this test's message is the one to write.",
	).toBeLessThanOrEqual(TOLERANCE);
}

/**
 * Holds every figure a page quotes for the enumeration, not the first match of
 * one phrasing. The README carries the count twice — the feature bullet near the
 * top and the `enumerate()` comment — and only the second spelling was guarded,
 * so the bullet a reader sees first sat at ~3,900 against a real 4,141 for a
 * round and went out to the site and the agent corpus that way. `spellings` is
 * how many figures the page is known to carry, so a rewording that hides one
 * from `CLASS_COUNT` fails here instead of quietly going unchecked.
 */
function expectEveryCountWithinTolerance(
	markdown: string,
	spellings: number,
	actual: number,
	what: string,
): void {
	const documented = documentedCounts(markdown, CLASS_COUNT, what);
	expect(
		documented.length,
		`${what}: ${documented.length} figure(s) matched where ${spellings} are expected. ` +
			"Keep the sentence matchable, or widen CLASS_COUNT to cover the new wording.",
	).toBe(spellings);
	for (const count of documented) expectWithinTolerance(count, actual, what);
}

describe("docs/editor-api.md stays in sync with rainbowindex/editor", () => {
	it("documents exactly the capabilities the entry exports, in order", () => {
		expect(documentedCapabilities(EDITOR_API)).toEqual(editorCapabilities);
	});

	it("quotes a class count within 5% of the real enumeration, in every spelling", () => {
		expectEveryCountWithinTolerance(
			EDITOR_API,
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
		expectEveryCountWithinTolerance(
			README,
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
		const section = /\n## Differences from Tailwind\n([\s\S]*?)\n## /.exec(UTILITIES);
		if (!section) throw new Error("docs/utilities.md: no 'Differences from Tailwind' section");
		const quoted = /These (\d+) behaviors don't/.exec(section[1]);
		if (!quoted) throw new Error("docs/utilities.md: no 'These <n> behaviors don't' sentence");
		const listed = section[1].split("\n").filter((line) => line.startsWith("- **")).length;
		expect(
			listed,
			`docs/utilities.md lists ${listed} divergences and the sentence above them ` +
				`says "${quoted[1]}".`,
		).toBe(Number(quoted[1]));
	});
});
