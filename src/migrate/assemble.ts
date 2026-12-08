/**
 * The migrated stylesheet, put together: the lead, what the translation wrote,
 * then everything it did not replace, carried through as written.
 *
 * Each step of the translation decides what goes where, and print.ts how each
 * block it wrote reads; {@link printMigration} decides where the lead ends, in
 * which order the blocks follow it, and how the carried-through CSS is spliced.
 */

import { trimCSSWhitespace } from "../css/whitespace.js";
import { HEADER } from "./imports.js";
import type { DarkVariant, MigrationModel, SettledVariant, Splice, Theme } from "./model.js";
import { printBucket, printDarkBlock, printShadowUtility } from "./print.js";
import { headerPlacement, splice } from "./statements.js";

const PREFLIGHT_OFF =
	"/* Tailwind's preflight wasn't imported, so it stays off. */\n@preflight off;";

/** The `@color dark` block a selector strategy becomes, or `""` when there is nothing to say. */
function printDark(dark: DarkVariant | null): string {
	if (dark?.strategy.kind !== "selector") return "";
	const { selector } = dark.strategy;
	return [
		...dark.comments,
		`/* \`dark:\` follows \`${selector}\`, as it did under Tailwind. */`,
		printDarkBlock(selector),
	].join("\n");
}

/** What the steps after the read settled, for {@link printMigration} to print. */
export interface Translation {
	/** The theme every step after the read gave back. */
	readonly theme: Theme;
	/** Every splice, the read's and the steps', in the order they were made. */
	readonly splices: readonly Splice[];
	/** What each `@custom-variant` but `dark` became, in source order. */
	readonly variants: readonly SettledVariant[];
}

/**
 * The migrated stylesheet: the lead, what the translation wrote, then
 * everything it did not replace, in source order and as written.
 *
 * The header goes where {@link headerPlacement} puts it, in the lead. The
 * imports that followed a rule are moved up to the lead's end.
 */
export function printMigration(
	model: MigrationModel,
	{ theme, splices, variants }: Translation,
): string {
	const { input, imports, tailwindFiles } = model;
	const { header, end } = headerPlacement(model, splices);
	// What follows the header keeps the blank line it opens with, so a second run
	// reads what the first wrote.
	const beforeHeader = trimCSSWhitespace(splice(input, splices, 0, header));
	const afterHeader = splice(input, splices, header, end).replace(/^[ \t]+/, "");
	const lines = [HEADER.activation, HEADER.presetComment, HEADER.preset].join("\n");
	const top = [`${beforeHeader}\n${lines}\n${afterHeader}`, ...imports]
		.map(trimCSSWhitespace)
		.filter((part) => part !== "")
		.join("\n");
	const preflightOff =
		tailwindFiles.size > 0 && !tailwindFiles.has("index") && !tailwindFiles.has("preflight");
	const written = [
		preflightOff ? PREFLIGHT_OFF : "",
		printDark(model.dark),
		...[...theme.directives].map(([directive, bucket]) => printBucket(`@${directive}`, bucket)),
		variants.map(({ text }) => text).join("\n"),
		[...theme.utilities].map(([name, utility]) => printShadowUtility(name, utility)).join("\n"),
		theme.root.size > 0 ? printBucket(":root", theme.root) : "",
	];
	const rest = trimCSSWhitespace(splice(input, splices, end));
	return `${[top, ...written, rest]
		.filter((part) => part !== "")
		.join("\n\n")
		.replace(/\n{3,}/g, "\n\n")}\n`;
}
