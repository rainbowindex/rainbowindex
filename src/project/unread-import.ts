/**
 * What the compiler says about an `@import` it could not read: RI-1041, and the
 * fix RI-1620 repeats. IO-free.
 */

import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { MAX_DIRECTIVE_INPUT_SIZE } from "../directives/extract.js";
import { megabytes } from "../text.js";
import { type AliasMatch, GIVEN_ALIASES } from "./path-aliases.js";
import type { ImportMiss } from "./resolver.js";
import { aliasShape } from "./specifiers.js";

/** How to make an alias the compiler reads: the end of every hint about an undeclared one. */
const ALIAS_FIX =
	"declare the alias where the compiler reads one: tsconfig.json `paths` or rainbowindex.json `aliases`";

/**
 * What to do about an `@import` no file answered, as an imperative: the fix
 * RI-1041 and RI-1620 both give. A declared alias that maps nowhere is a path to
 * correct where it is declared; an undeclared alias takes {@link ALIAS_FIX}; a
 * scoped name may be either, so both are said.
 */
export function unreadImportFix(specifier: string, misses: readonly AliasMatch[]): string {
	const mapped = misses.filter((miss) => miss.files.length > 0);
	if (mapped.length > 0) {
		const where = mapped.map(
			(miss) =>
				`the alias "${miss.key}", declared in ${miss.declaredIn === GIVEN_ALIASES ? miss.declaredIn : `"${miss.declaredIn}"`}, maps "${specifier}" to ${miss.files.map((file) => `"${file}"`).join(" and ")}`,
		);
		return `correct the path or the alias: ${where.join("; ")}, and no file is there`;
	}
	switch (aliasShape(specifier)) {
		case "alias":
			return ALIAS_FIX;
		case "scoped":
			return `install the package, or, if "${specifier}" is an alias, ${ALIAS_FIX}`;
		default:
			return "check the path, or install the package";
	}
}

/** The aliases that matched a miss and pointed nowhere: none, unless it is an alias's. */
export function aliasesOf(miss: ImportMiss): readonly AliasMatch[] {
	return miss.reason === "alias" ? miss.matches : [];
}

/**
 * RI-1041 for an `@import` the inliner could not read, saying which: nothing
 * there ({@link unreadImportFix}), too large, or there and unopenable.
 */
export function unreadImportWarning(
	target: string,
	from: string | undefined,
	miss: ImportMiss,
): Diagnostic {
	const at = `@import "${target}"${from ? ` from "${from}"` : ""}`;
	const left = "The at-rule was left in place and its directives weren't read.";
	switch (miss.reason) {
		case "missing":
		case "alias":
			return diagnostic(
				"RI-1041",
				`Couldn't resolve ${at}. ${left} To read it, ${unreadImportFix(target, aliasesOf(miss))}.`,
			);
		case "too-large":
			return diagnostic(
				"RI-1041",
				`Couldn't read ${at}: "${miss.path}" is ${megabytes(miss.bytes)} MB, over the ${megabytes(MAX_DIRECTIVE_INPUT_SIZE)} MB a stylesheet may be. ${left} To read it, split the file.`,
			);
		case "unreadable":
			return diagnostic(
				"RI-1041",
				`Couldn't read ${at}: "${miss.path}" is there and couldn't be opened (${miss.message}). ${left} To read it, make the file readable.`,
			);
	}
}
