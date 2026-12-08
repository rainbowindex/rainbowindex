// @ts-check

/**
 * How the diagnostics reference, `docs/diagnostics.md`, is read: its table, which
 * is where a code is named and explained, and the two lists that name the codes
 * the warning stream never carries — the console's, and the ones no comment
 * reaches.
 */

import { proseLines } from "./docs.mjs";

/**
 * One row of the reference: its code, cause and fix as written, the `## NNxx ·
 * Subsystem` heading it sits under, and whether the compiler emits it.
 *
 * @typedef {object} DiagnosticRow
 * @property {string} code
 * @property {string} cause
 * @property {string} fix
 * @property {string} section
 * @property {string} range
 * @property {boolean} emitted
 */

/** A section heading: `## 11xx · Colors and resolver catch-alls`, a middle dot between. */
const SECTION_RE = /^##\s+(\d{2}xx)\s+·\s+(.+)$/;

/** Any heading that opens a range, well-formed or not: what {@link SECTION_RE} must read. */
const RANGE_HEADING_RE = /^##\s+\d{2}xx\b/;

/** A row: `| \`RI-NNNN\` | cause | fix |`. */
const ROW_RE = /^\|\s*`(RI-\d{4})`\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$/;

/** A cause that opens so names a number nothing emits. */
const NEVER_EMITTED_RE = /^(Reserved|Retired)\./;

/**
 * Every row of the reference, in table order. A Reserved or Retired row keeps
 * its page — a retired code's link, printed by an older compiler, still lands —
 * but names a number nothing emits. A code listed twice throws, and so does a
 * reference with no rows: a code has one row, which is its one page. So does a
 * range heading not written `## NNxx · Subsystem`: read as no heading, it would
 * file the rows under it in the section before.
 *
 * @param {string} markdown The text of docs/diagnostics.md.
 * @returns {DiagnosticRow[]}
 */
export function diagnosticRows(markdown) {
	/** @type {DiagnosticRow[]} */
	const rows = [];
	const seen = new Set();
	let section = "";
	let range = "";
	for (const { text: line } of proseLines(markdown)) {
		const heading = SECTION_RE.exec(line);
		if (heading) {
			range = heading[1];
			section = heading[2].trim();
			continue;
		}
		if (RANGE_HEADING_RE.test(line)) {
			throw new Error(
				`docs/diagnostics.md: the heading "${line}" is not \`## NNxx · Subsystem\`, so its rows would be filed under the section before it.`,
			);
		}
		const row = ROW_RE.exec(line);
		if (row === null) continue;
		const [, code, cause, fix] = row;
		if (seen.has(code)) throw new Error(`docs/diagnostics.md lists ${code} twice.`);
		seen.add(code);
		rows.push({ code, cause, fix, section, range, emitted: !NEVER_EMITTED_RE.test(cause) });
	}
	if (rows.length === 0) throw new Error("docs/diagnostics.md: no diagnostic rows found");
	return rows;
}

/** The bullet that lists the codes said on the console alone. */
const DEV_ONLY_BULLET_RE = /^- Dev-only messages go to the console and nowhere else\b.*$/m;

/**
 * The numbered codes the reference says go to the console and nowhere else, in
 * the order its "Dev-only messages" bullet names them: the one statement of the
 * console channel, which the `RiCode` generator turns into `DevOnlyCode`. The
 * bullet's unnumbered lines (`RI-DEV`, `RI-DEBUG`) are no code. A missing bullet
 * throws, and so does a code no row emits.
 *
 * @param {string} markdown The text of docs/diagnostics.md.
 * @returns {string[]}
 */
export function devOnlyCodes(markdown) {
	const bullet = DEV_ONLY_BULLET_RE.exec(markdown);
	if (bullet === null) {
		throw new Error('docs/diagnostics.md: no "- Dev-only messages go to the console …" bullet');
	}
	const emitted = new Set(
		diagnosticRows(markdown)
			.filter((row) => row.emitted)
			.map((row) => row.code),
	);
	const codes = [...new Set([...bullet[0].matchAll(/`(RI-\d{4})`/g)].map((match) => match[1]))];
	for (const code of codes) {
		if (!emitted.has(code)) {
			throw new Error(`docs/diagnostics.md lists ${code} as dev-only, but no row emits it.`);
		}
	}
	return codes;
}

/** The line that opens the list of codes no comment reaches. */
const UNREACHED_LEAD = "Comments don't reach these either:";

/** A code the list names for one case of it: "the `RI-1404` for a candidate that can't be read". */
const ONE_CASE_RE = /\b[Tt]he `(RI-\d{4})` for\b/g;

/**
 * The codes the reference says no `ri-disable` comment reaches, in the order
 * its "Comments don't reach these either" list names them: the bullets right
 * after that line, which the `RiCode` generator turns into
 * `UNSILENCEABLE_CODES`. A code the list names for one case only — written
 * "the `RI-NNNN` for …" — is left out, because a comment still reaches its
 * other cases. A missing list throws, and so does a code no row emits.
 *
 * @param {string} markdown The text of docs/diagnostics.md.
 * @returns {string[]}
 */
export function unsilenceableCodes(markdown) {
	const lines = markdown.split("\n");
	const lead = lines.indexOf(UNREACHED_LEAD);
	if (lead === -1) throw new Error(`docs/diagnostics.md: no "${UNREACHED_LEAD}" list`);
	let first = lead + 1;
	while (lines[first]?.trim() === "") first++;
	let end = first;
	while (lines[end]?.startsWith("- ")) end++;
	if (end === first) throw new Error(`docs/diagnostics.md: "${UNREACHED_LEAD}" has no bullets`);
	const list = lines.slice(first, end).join("\n");
	const oneCase = new Set([...list.matchAll(ONE_CASE_RE)].map((match) => match[1]));
	const emitted = new Set(
		diagnosticRows(markdown)
			.filter((row) => row.emitted)
			.map((row) => row.code),
	);
	const codes = [...new Set([...list.matchAll(/`(RI-\d{4})`/g)].map((match) => match[1]))].filter(
		(code) => !oneCase.has(code),
	);
	for (const code of codes) {
		if (!emitted.has(code)) {
			throw new Error(
				`docs/diagnostics.md lists ${code} as out of a comment's reach, but no row emits it.`,
			);
		}
	}
	return codes;
}
