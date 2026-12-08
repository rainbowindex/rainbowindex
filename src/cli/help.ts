/**
 * The two help screens: the global one, and one per subcommand. Both are
 * rendered from the command table (cli/commands.ts), the specs the parser reads,
 * and the prose around them is the table's too.
 */

import { DEFAULT_DOCS_ORIGIN, diagnosticUrl, docsUrl } from "../diagnostics.js";
import { type CommandHelp, COMMANDS, DEFAULT_COMMAND, SPECS, type Subcommand } from "./commands.js";
import { type FlagHelp, GLOBAL_FLAGS, HELP_FLAG } from "./flags.js";

/** Column where flag descriptions start ("  " + names + padding). */
const HELP_DESCRIBE_COLUMN = 25;

/** Column where a command's summary starts on the global screen. */
const SYNOPSIS_COLUMN = 37;

function renderFlagLines(flags: readonly FlagHelp[]): string {
	const lines: string[] = [];
	for (const flag of flags) {
		const label = flag.helpLabel ?? flag.names.join(", ");
		const heading = `  ${label}${flag.valueName ? ` ${flag.valueName}` : ""}`;
		const [first, ...rest] = flag.describe.split("\n");
		lines.push(`${heading.padEnd(HELP_DESCRIBE_COLUMN)}${first}`);
		for (const continuation of rest) {
			lines.push(`${" ".repeat(HELP_DESCRIBE_COLUMN)}${continuation}`);
		}
	}
	return lines.join("\n");
}

/** A command's usage lines, set in under the heading. */
const usageLines = (usage: string): string =>
	usage
		.split("\n")
		.map((line) => `  ${line}`)
		.join("\n");

/** Each command but the default one, and the flags it takes. */
function commandOptionLines(): string {
	return SPECS.filter(([command]) => command !== DEFAULT_COMMAND)
		.map(([command, spec]) => {
			const flags = spec.flags.map((flag) => flag.helpLabel ?? flag.names.join(", "));
			return `  ${command.padEnd(HELP_DESCRIBE_COLUMN - 2)}${flags.join(", ") || "(none)"}`;
		})
		.join("\n");
}

/** Print the help screen for `subcommand`, or the global one without it. */
export function printHelp(subcommand?: Subcommand): void {
	if (subcommand) {
		const spec: CommandHelp = COMMANDS[subcommand];
		const sections = [
			`rainbowindex ${subcommand}: ${spec.summary}`,
			`Usage:\n${usageLines(spec.usage)}`,
			...(spec.intro ? [spec.intro] : []),
			// `--version` is the global screen's alone: it says the same of every command.
			`Options:\n${renderFlagLines([...spec.flags, HELP_FLAG])}`,
			spec.body,
		];
		console.log(`\n${sections.join("\n\n")}\n`);
		return;
	}
	console.log(`
Rainbow Index CLI

Usage:
${SPECS.map(([, spec]) => `  ${spec.synopsis.padEnd(SYNOPSIS_COLUMN)}${spec.summary}`).join("\n")}

Run \`rainbowindex <subcommand> --help\` for subcommand-specific options.

Options (of \`${DEFAULT_COMMAND}\`, the command a run without one is):
${renderFlagLines([...COMMANDS[DEFAULT_COMMAND].flags, ...GLOBAL_FLAGS])}

What each other command takes:
${commandOptionLines()}

Environment variables:
  RI_CACHE_DIR           Override font metadata cache directory (default: node_modules/.cache/rainbowindex)
  RI_FONT_CACHE_TTL      Font cache max age in seconds (default: 604800 = 7 days)
  RI_FETCH_FONTS=0       Disable network requests for Google Fonts metadata (default: enabled)
  RI_OFFLINE=1           Skip network requests: cached font data only, installs printed not run
  RI_DEBUG=1             Enable debug logging
  RI_DOCS_ORIGIN         Origin for documentation links (default: ${DEFAULT_DOCS_ORIGIN})

Diagnostics:
  Warnings carry [RI-NNNN] codes. One page each: ${diagnosticUrl("RI-1106")}
  Full table: ${docsUrl("diagnostics")}

Examples:
  rainbowindex init
  rainbowindex create my-app --template react-ts
  rainbowindex "src/**/*.tsx" -o dist/styles.css
  rainbowindex "src/**/*.tsx" --watch -o dist/styles.css
  rainbowindex generate-types --strict
`);
}
