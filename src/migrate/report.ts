/**
 * What a migration says it came to: the lines the terminal prints before the
 * files it writes, and the Markdown report written beside the entry. Pure: it
 * reads what the migration and the class check found, and touches nothing.
 */

import { DOCS_ORIGIN } from "../diagnostics.js";
import { printDarkVariant } from "./print.js";
import type { TailwindDetection } from "./detect.js";
import type { ManualStep } from "./steps.js";
import type { MigrationResult } from "./tailwind.js";

/** How the project's own classes fare against the migrated theme. */
export interface ClassCheck {
	/**
	 * Whether `rainbowindex/tailwind.css` was read. It carries Tailwind's own
	 * scales, and without it every `text-sm` and `shadow-md` in the project
	 * reads as unresolved — a report that would be alarming and wrong — so the
	 * check is made only when it was.
	 */
	readonly presetResolved: boolean;
	/** The classes that do not resolve, grouped by why. */
	readonly rejected: ReadonlyMap<string, readonly string[]>;
	/** How many distinct classes were checked, and across how many files. */
	readonly scanned: number;
	readonly files: number;
}

/**
 * What a {@link ClassCheck} came to, decided once for the terminal and the
 * report: not checked (no preset to check against), nothing scanned, every
 * class resolving, or `count` of them not.
 */
type ClassVerdict =
	| { readonly kind: "unchecked" }
	| { readonly kind: "none-scanned" }
	| { readonly kind: "all-resolve"; readonly scanned: number }
	| { readonly kind: "rejected"; readonly count: number; readonly scanned: number };

function classVerdict({ presetResolved, rejected, scanned }: ClassCheck): ClassVerdict {
	if (!presetResolved) return { kind: "unchecked" };
	if (scanned === 0) return { kind: "none-scanned" };
	const count = [...rejected.values()].reduce((n, classes) => n + classes.length, 0);
	return count === 0 ? { kind: "all-resolve", scanned } : { kind: "rejected", count, scanned };
}

/** How many classes of one reason the report lists before it counts the rest. */
const MAX_LISTED_CLASSES = 40;

function bullet(step: ManualStep): string {
	return `- \`${step.found}\`\n  - ${step.reason}${step.action ? `\n  - ${step.action}` : ""}`;
}

/** What the terminal says a migration came to, before the files it writes. */
export function summary(shownEntry: string, result: MigrationResult, check: ClassCheck): string[] {
	const tokens = result.translated.reduce((n, t) => n + t.entries, 0);
	const lines = [
		`Migrated ${shownEntry}: ${tokens} tokens across ${result.translated.length} directives`,
	];
	if (result.dark?.kind === "selector") {
		lines.push(`  dark: follows ${result.dark.selector}, as it did.`);
	}
	lines.push(
		result.manual.length === 1
			? "  1 thing needs a person."
			: `  ${result.manual.length} things need a person.`,
	);
	const verdict = classVerdict(check);
	switch (verdict.kind) {
		case "unchecked":
			lines.push(
				"  Couldn't resolve rainbowindex/tailwind.css. Install the package to have\n  your classes checked against the migrated theme.",
			);
			break;
		case "rejected":
			lines.push(`  ${verdict.count} of ${verdict.scanned} classes in your source don't resolve.`);
			break;
		case "all-resolve":
			lines.push(`  All ${verdict.scanned} classes in your source resolve.`);
			break;
		case "none-scanned":
			break;
	}
	return lines;
}

/** The line every report opens with, whatever the migration came to: how the command knows its own. */
export const REPORT_TITLE = "# Tailwind → Rainbow Index";

/** The Markdown report a migration writes beside the entry. */
export function buildReport(input: {
	entry: string;
	detection: TailwindDetection;
	result: MigrationResult;
	check: ClassCheck;
}): string {
	const { entry, detection, result, check } = input;
	const lines: string[] = [
		REPORT_TITLE,
		"",
		`Entry: \`${entry}\``,
		`Detected by: ${[...detection.entrySignals, ...detection.projectSignals].map((s) => `\`${s}\``).join(", ")}`,
		"",
	];

	if (detection.legacyConfig) {
		lines.push(
			"> [!WARNING]",
			`> \`${detection.legacyConfig}\` is a Tailwind v3 JavaScript config. It was **not** read.`,
			"> Anything defined only there has to be moved into the CSS entry by hand.",
			"",
		);
	}

	lines.push("## Translated", "", "| Directive | Tokens |", "| --- | --- |");
	for (const { directive, entries } of result.translated) {
		lines.push(`| \`${directive}\` | ${entries} |`);
	}
	lines.push("");

	if (result.dark !== null) {
		lines.push(
			"## Dark mode",
			"",
			result.dark.kind === "selector"
				? `Your \`dark\` custom variant followed a selector, so the theme now says\n\`@color dark { ${printDarkVariant(result.dark.selector)} }\`. \`dark:\` and the color tokens\nboth follow \`${result.dark.selector}\`, as they did.`
				: "Your `dark` custom variant used `prefers-color-scheme`, which is already the\ndefault here. Nothing was added.",
			"",
		);
	}

	lines.push("## Needs a person", "");
	if (result.manual.length === 0) {
		lines.push("Nothing. Every construct in the entry had a counterpart.", "");
	} else {
		lines.push(...result.manual.map(bullet), "");
	}

	lines.push("## Classes in your source", "");
	const verdict = classVerdict(check);
	if (verdict.kind === "unchecked") {
		lines.push(
			"> [!NOTE]",
			"> `rainbowindex/tailwind.css` couldn't be resolved, so this check was",
			"> skipped. Install the package (`pnpm add -D rainbowindex`) and re-run.",
			"> Without the preset every class from Tailwind's own scales would read as",
			"> unresolved, which would be alarming and wrong.",
			"",
		);
	} else if (verdict.kind === "none-scanned") {
		lines.push(
			'No source files were scanned. Pass globs, as in `rainbowindex migrate tailwind "src/**/*.tsx"`,',
			"to have every class checked against the migrated theme.",
			"",
		);
	} else if (verdict.kind === "all-resolve") {
		lines.push(
			`All ${verdict.scanned} classes found in your source resolve against the new theme.`,
			"",
		);
	} else {
		const more = (n: number) =>
			n > MAX_LISTED_CLASSES ? `\n- …and ${n - MAX_LISTED_CLASSES} more` : "";
		lines.push(
			`${verdict.count} of ${verdict.scanned} classes across ${check.files} file${check.files === 1 ? "" : "s"} don't resolve. Grouped by why:`,
			"",
			...[...check.rejected].map(
				([reason, classes]) =>
					`### ${reason} (${classes.length})\n\n${classes
						.slice(0, MAX_LISTED_CLASSES)
						.map((c) => `- \`${c}\``)
						.join("\n")}${more(classes.length)}`,
			),
			"",
		);
	}

	lines.push(
		"## Differences to expect",
		"",
		"These are by design, not migration defects:",
		"",
		"- **Directional utilities emit logical properties.** `pl-4` is",
		"  `padding-inline-start`, not `padding-left`. Identical in LTR; mirrored in RTL.",
		"- **`opacity-50` emits `50%`**, where Tailwind emits `0.5`. Same rendering.",
		"- **Colour tokens are one `light-dark()` declaration**, not a `:root` block plus",
		`  a \`.dark\` block. See [theming.md](${DOCS_ORIGIN}/docs/theming.md).`,
		"- **Only what you name exists.** The preset import restores Tailwind's scales;",
		"  drop it and the theme is exactly your own directives.",
		"",
	);

	return `${lines.join("\n")}\n`;
}
