// @ts-check

/**
 * Regenerates `src/diagnostic-codes.generated.ts` — `RiCode`, every code the compiler
 * can emit — from the table in `docs/diagnostics.md`, which is where a code is
 * named and explained. The table is read by `diagnosticRows`
 * (lib/diagnostics-reference.mjs).
 *
 * `diagnostic(code, …)` (src/diagnostics.ts) takes only a code this type
 * lists, so `tsc` refuses a code the table has no row for, and the link a
 * diagnostic carries cannot lead to a page that does not exist. A row the table
 * marks Reserved or Retired names a number nothing emits, and is left out. A
 * code added to the table is a code of the type once this runs, and
 * `__tests__/generated.test.ts` fails until it has.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { devOnlyCodes, diagnosticRows } from "./lib/diagnostics-reference.mjs";
import { command, moduleDoc, ROOT } from "./lib/generated.mjs";

const DOC_PATH = join(ROOT, "docs/diagnostics.md");

/**
 * The module: one union member per line, then the console's codes.
 *
 * @param {readonly string[]} codes
 * @param {readonly string[]} devOnly
 * @returns {string}
 */
function renderDiagnosticCodes(codes, devOnly) {
	return [
		...moduleDoc(import.meta.url, {
			lead: [
				"Every code the compiler can emit: the rows of docs/diagnostics.md, less the",
				"ones it marks Reserved or Retired. `diagnostic()` (diagnostics.ts) takes one,",
				"so a code without a row — and so without the page its link leads to — does",
				"not compile.",
			],
			why: "a code is added to the table, and this follows.",
		}),
		"export type RiCode =",
		...codes.map((code, i) => `\t| ${JSON.stringify(code)}${i === codes.length - 1 ? ";" : ""}`),
		"",
		"/**",
		" * The codes said on the console and nowhere else, as the reference's",
		' * "Dev-only messages" bullet lists them: what the console channel takes',
		" * (report.ts, `DEV_CONSOLE`), so a code reported there that the reference",
		" * does not call dev-only does not compile.",
		" */",
		`export type DevOnlyCode = ${devOnly.map((code) => JSON.stringify(code)).join(" | ")};`,
		"",
		"/** The {@link DevOnlyCode}s, as a list. */",
		`export const DEV_ONLY_CODES: readonly DevOnlyCode[] = [${devOnly.map((code) => JSON.stringify(code)).join(", ")}];`,
		"",
	].join("\n");
}

/**
 * The module, as path → source.
 *
 * @returns {Map<string, string>}
 */
export function generate() {
	const markdown = readFileSync(DOC_PATH, "utf8");
	const codes = diagnosticRows(markdown)
		.filter((row) => row.emitted)
		.map((row) => row.code);
	return new Map([
		["src/diagnostic-codes.generated.ts", renderDiagnosticCodes(codes, devOnlyCodes(markdown))],
	]);
}

await command(import.meta.url, generate);
